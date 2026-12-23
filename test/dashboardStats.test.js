const test = require("node:test");
const assert = require("node:assert/strict");
const { buildDashboard, percentChange, median } = require("../src/services/dashboardStats");

const now = new Date("2026-12-23T12:00:00Z");
const hoursAgo = (h) => new Date(now.getTime() - h * 3600 * 1000).toISOString();

const forms = [
  { id: "f1", title: "CAF2014", code: "CAF", status: "published", created_at: hoursAgo(2000) },
  { id: "f2", title: "Soil", code: null, status: "draft", created_at: hoursAgo(10) },
  { id: "f3", title: "Old", code: null, status: "closed", created_at: hoursAgo(3000) },
];
const users = [
  { id: "a", name: "Admin", role: "admin", created_at: hoursAgo(5000) },
  { id: "e1", name: "Alice", role: "enumerator", created_at: hoursAgo(48) },
  { id: "e2", name: "Bob", role: "enumerator", created_at: hoursAgo(5000) },
];
const assignments = [
  { form_id: "f1", user_id: "e1" },
  { form_id: "f1", user_id: "e2" },
];

function build(submissions, extra = {}) {
  return buildDashboard({
    forms,
    users,
    assignments,
    allTimeByForm: { f1: 10, f3: 2 },
    submissions,
    days: 7,
    tzOffset: 0,
    now,
    ...extra,
  });
}

test("counts period, previous period and today", () => {
  const data = build([
    { form_id: "f1", submitted_by: "e1", created_at: hoursAgo(1) },
    { form_id: "f1", submitted_by: "e1", created_at: hoursAgo(30) },
    { form_id: "f1", submitted_by: "e1", created_at: hoursAgo(24 * 9) }, // previous period
  ]);
  assert.equal(data.kpis.periodSubmissions, 2);
  assert.equal(data.kpis.previousPeriodSubmissions, 1);
  assert.equal(data.kpis.today, 1);
  assert.equal(data.kpis.submissionsChange, 100);
  assert.equal(data.kpis.totalSubmissions, 12);
});

test("timeline covers every day and the running total ends at the all-time count", () => {
  const data = build([
    { form_id: "f1", submitted_by: "e1", created_at: hoursAgo(1) },
    { form_id: "f1", submitted_by: "e2", created_at: hoursAgo(50) },
  ]);
  assert.equal(data.timeline.length, 7);
  assert.equal(data.timeline.at(-1).date, "2026-12-23");
  assert.equal(data.timeline.at(-1).cumulative, 12);
  assert.equal(data.timeline.reduce((s, d) => s + d.submissions, 0), 2);
});

test("enumerator activity, assignment coverage and form breakdown", () => {
  const data = build([{ form_id: "f1", submitted_by: "e1", created_at: hoursAgo(3) }]);
  assert.equal(data.kpis.activeEnumerators, 1);
  assert.equal(data.inactiveEnumerators, 1);
  assert.equal(data.enumerators[0].name, "Alice");
  assert.equal(data.enumerators[0].assignedForms, 1);
  assert.equal(data.kpis.assignmentCoverage, 100);
  assert.deepEqual(
    data.formStatus.map((s) => s.value),
    [1, 1, 1]
  );
  const caf = data.byForm.find((f) => f.id === "f1");
  assert.deepEqual([caf.submissions, caf.period, caf.assigned, caf.active], [10, 1, 2, 1]);
  assert.equal(data.kpis.newUsers, 1);
});

test("weekday and hour buckets respect the viewer's timezone", () => {
  // 23:30 UTC on Tue 22 Dec is 02:30 Wed 23 Dec in UTC+3 (getTimezoneOffset = -180).
  const data = build([{ form_id: "f1", submitted_by: "e1", created_at: "2026-12-22T23:30:00Z" }], { tzOffset: -180 });
  assert.equal(data.hourly[2].submissions, 1);
  assert.equal(data.weekday[2].submissions, 1); // Wed
  assert.equal(data.kpis.today, 1);
});

test("median fill time ignores missing and unrealistic durations", () => {
  const data = build([
    { form_id: "f1", submitted_by: "e1", created_at: hoursAgo(1), started_at: hoursAgo(1.5), completed_at: hoursAgo(1) },
    { form_id: "f1", submitted_by: "e1", created_at: hoursAgo(2), started_at: hoursAgo(2.25), completed_at: hoursAgo(2) },
    { form_id: "f1", submitted_by: "e1", created_at: hoursAgo(3), started_at: hoursAgo(80), completed_at: hoursAgo(3) },
    { form_id: "f1", submitted_by: "e1", created_at: hoursAgo(4) },
  ]);
  assert.equal(data.kpis.timedSubmissions, 2);
  assert.equal(data.kpis.medianMinutes, 22.5);
});

test("helpers", () => {
  assert.equal(percentChange(5, 0), null);
  assert.equal(percentChange(0, 0), 0);
  assert.equal(percentChange(5, 10), -50);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([]), null);
});
