/**
 * Pure aggregation for the admin dashboard. All inputs are plain rows so this
 * can be unit-tested without a database.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const STATUS_LABELS = { draft: "Draft", published: "Published", closed: "Closed" };
const ROLE_LABELS = { admin: "Admins", enumerator: "Enumerators" };

/** Shift a UTC date into the viewer's local wall-clock time (read it back with getUTC*). */
function toLocal(date, tzOffset) {
  return new Date(new Date(date).getTime() - tzOffset * 60 * 1000);
}

function dayKey(local) {
  return local.toISOString().slice(0, 10);
}

function percentChange(current, previous) {
  if (!previous) return current ? null : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * @param {object} input
 * @param {Array<{id,title,code,status,created_at}>} input.forms
 * @param {Array<{id,name,role,created_at}>} input.users
 * @param {Array<{form_id,user_id}>} input.assignments
 * @param {Record<string, number>} input.allTimeByForm  submission count per form id
 * @param {Array<{form_id,submitted_by,created_at,started_at,completed_at}>} input.submissions
 *        submissions from the start of the previous period onwards
 * @param {number} input.days     period length in days
 * @param {number} input.tzOffset viewer's Date#getTimezoneOffset() in minutes
 * @param {Date}   [input.now]
 */
function buildDashboard({ forms, users, assignments, allTimeByForm, submissions, days, tzOffset = 0, now = new Date() }) {
  const nowLocal = toLocal(now, tzOffset);
  const todayStartLocal = Date.UTC(nowLocal.getUTCFullYear(), nowLocal.getUTCMonth(), nowLocal.getUTCDate());
  const periodStartLocal = todayStartLocal - (days - 1) * DAY_MS;
  const previousStartLocal = periodStartLocal - days * DAY_MS;

  const formById = new Map(forms.map((f) => [f.id, f]));
  const enumerators = users.filter((u) => u.role === "enumerator");

  const totalSubmissions = Object.values(allTimeByForm).reduce((sum, n) => sum + Number(n || 0), 0);

  // Bucket every recent submission once.
  const timelineCounts = new Map();
  const weekday = WEEKDAYS.map((label) => ({ label, submissions: 0 }));
  const hourly = Array.from({ length: 24 }, (_, h) => ({ hour: h, label: `${String(h).padStart(2, "0")}:00`, submissions: 0 }));
  const periodByForm = {};
  const periodByUser = {};
  const lastByUser = {};
  const activeByForm = {};
  const durations = [];
  let periodCount = 0;
  let previousCount = 0;
  let todayCount = 0;

  for (const s of submissions) {
    const local = toLocal(s.created_at, tzOffset);
    const t = local.getTime();
    if (t >= previousStartLocal && t < periodStartLocal) {
      previousCount += 1;
      continue;
    }
    if (t < periodStartLocal) continue;

    periodCount += 1;
    if (t >= todayStartLocal) todayCount += 1;

    const key = dayKey(local);
    timelineCounts.set(key, (timelineCounts.get(key) || 0) + 1);
    weekday[(local.getUTCDay() + 6) % 7].submissions += 1;
    hourly[local.getUTCHours()].submissions += 1;

    periodByForm[s.form_id] = (periodByForm[s.form_id] || 0) + 1;
    if (s.submitted_by) {
      periodByUser[s.submitted_by] = (periodByUser[s.submitted_by] || 0) + 1;
      const prev = lastByUser[s.submitted_by];
      if (!prev || new Date(s.created_at) > new Date(prev)) lastByUser[s.submitted_by] = s.created_at;
      (activeByForm[s.form_id] ||= new Set()).add(s.submitted_by);
    }

    if (s.started_at && s.completed_at) {
      const minutes = (new Date(s.completed_at) - new Date(s.started_at)) / 60000;
      if (minutes > 0 && minutes <= 24 * 60) durations.push(minutes);
    }
  }

  // Daily line, with a running total that continues from everything before the period.
  let cumulative = totalSubmissions - periodCount;
  const timeline = [];
  for (let t = periodStartLocal; t <= todayStartLocal; t += DAY_MS) {
    const d = new Date(t);
    const key = dayKey(d);
    const count = timelineCounts.get(key) || 0;
    cumulative += count;
    timeline.push({ date: key, label: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`, submissions: count, cumulative });
  }

  const assignedByForm = {};
  const assignedByUser = {};
  for (const a of assignments) {
    if (!formById.has(a.form_id)) continue;
    assignedByForm[a.form_id] = (assignedByForm[a.form_id] || 0) + 1;
    assignedByUser[a.user_id] = (assignedByUser[a.user_id] || 0) + 1;
  }

  const byForm = forms
    .map((f) => ({
      id: f.id,
      title: f.title,
      code: f.code || null,
      status: f.status,
      submissions: Number(allTimeByForm[f.id] || 0),
      period: periodByForm[f.id] || 0,
      assigned: assignedByForm[f.id] || 0,
      active: activeByForm[f.id]?.size || 0,
    }))
    .sort((a, b) => b.submissions - a.submissions || b.period - a.period || a.title.localeCompare(b.title));

  const formStatus = ["published", "draft", "closed"].map((status) => ({
    status,
    label: STATUS_LABELS[status],
    value: forms.filter((f) => f.status === status).length,
  }));

  const userRoles = ["enumerator", "admin"].map((role) => ({
    role,
    label: ROLE_LABELS[role],
    value: users.filter((u) => u.role === role).length,
  }));

  const enumeratorRows = enumerators
    .map((u) => ({
      id: u.id,
      name: u.name,
      submissions: periodByUser[u.id] || 0,
      assignedForms: assignedByUser[u.id] || 0,
      lastSubmission: lastByUser[u.id] || null,
    }))
    .sort((a, b) => b.submissions - a.submissions || a.name.localeCompare(b.name));

  const activeEnumerators = enumeratorRows.filter((e) => e.submissions > 0).length;
  const published = forms.filter((f) => f.status === "published");
  const publishedAssigned = published.filter((f) => assignedByForm[f.id]).length;
  const newUsers = users.filter((u) => toLocal(u.created_at, tzOffset).getTime() >= periodStartLocal).length;
  const medianMinutes = median(durations);

  return {
    period: {
      days,
      from: new Date(periodStartLocal).toISOString().slice(0, 10),
      to: new Date(todayStartLocal).toISOString().slice(0, 10),
    },
    kpis: {
      totalSubmissions,
      periodSubmissions: periodCount,
      previousPeriodSubmissions: previousCount,
      submissionsChange: percentChange(periodCount, previousCount),
      today: todayCount,
      avgPerDay: Math.round((periodCount / days) * 10) / 10,
      forms: forms.length,
      liveForms: published.length,
      enumerators: enumerators.length,
      activeEnumerators,
      newUsers,
      assignments: assignments.length,
      publishedAssigned,
      assignmentCoverage: published.length ? Math.round((publishedAssigned / published.length) * 100) : null,
      medianMinutes: medianMinutes == null ? null : Math.round(medianMinutes * 10) / 10,
      timedSubmissions: durations.length,
    },
    timeline,
    byForm,
    formStatus,
    userRoles,
    enumerators: enumeratorRows.slice(0, 10),
    inactiveEnumerators: enumeratorRows.filter((e) => e.submissions === 0).length,
    weekday,
    hourly,
  };
}

module.exports = { buildDashboard, percentChange, median };
