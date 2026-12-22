const { Op } = require("sequelize");
const {
  Booking,
  Delivery,
  Payment,
  Invoice,
  DriverProfile,
  Transporter,
  Vehicle,
  VehicleDocument,
  KnowledgeArticle,
} = require("../../models");
const llm = require("./llmProvider");

const STATUS_LABEL = {
  pending_payment: "Awaiting payment",
  confirmed: "Confirmed",
  in_transit: "In transit",
  completed: "Completed",
  cancelled: "Cancelled",
};

const DELIVERY_LABEL = {
  assigned: "Driver assigned",
  picked_up: "Picked up",
  in_transit: "On the way",
  delivered: "Delivered",
  failed: "Could not deliver",
};

const ACTIVE_DELIVERY = ["assigned", "picked_up", "in_transit"];
const BOOKING_REF_RE = /\b[A-Z]{2}-\d{6,}\b/i;
const GREET_RE = /^(hi|hello|hey|habari|jambo|mambo|niaje|good (morning|afternoon|evening))\b/i;

// Requests for a person. Always escalate.
const HUMAN_RE =
  /\b(human|live agent|real person|representative|customer (care|service)|support (team|agent)|speak (to|with) (a |an |someone|somebody|an? agent|an? human)|talk (to|with) (a |an |someone|somebody|an? agent|an? human)|mtu halisi|binadamu|mhudumu)\b/i;

// Serious issues. Escalate immediately, never answer with guesses.
const ESCALATION_RULES = [
  {
    re: /(injur|accident|unsafe|danger|threat|assault|harass|robbed|police)/i,
    category: "safety",
    priority: "urgent",
    reason: "Safety concern",
  },
  {
    re: /(paid but|deducted|double charg|charged twice|not reflect|overcharg|refund)/i,
    category: "payment",
    priority: "high",
    reason: "Payment problem",
  },
  {
    re: /(\blost (my |the )?(cargo|goods|package|parcel|box|items?|load)\b|missing (cargo|goods|package|parcel|items?|load)|\bstolen\b|\btheft\b|disappear|imepotea|imeibiwa)/i,
    category: "loss",
    priority: "urgent",
    reason: "Missing cargo",
  },
  {
    re: /(damag|broken|broke|smashed|torn|spoil|imeharib)/i,
    category: "damage",
    priority: "high",
    reason: "Damaged cargo",
  },
  {
    re: /(\blate\b|\bdelayed?\b|hasn'?t arrived|not arrived|still not|haijafika|imechelew)/i,
    category: "delivery_delay",
    priority: "high",
    reason: "Delivery delay",
  },
  {
    re: /(complain|rude|unprofessional|dispute)/i,
    category: "driver",
    priority: "normal",
    reason: "Complaint",
  },
];

const GUEST_MENU = ["How do I book?", "Price estimate", "Cargo insurance", "Sign in to my account", "Talk to a human"];
const CUSTOMER_MENU = ["Track my delivery", "Payment status", "Price estimate", "Talk to a human"];
const DRIVER_MENU = ["My active jobs", "My documents", "My earnings", "Talk to a human"];

const kes = (v) => `KES ${Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" }) : "";

const latestDelivery = (booking) =>
  [...(booking.deliveries || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];

function bookingLine(booking) {
  const delivery = latestDelivery(booking);
  const parts = [`${booking.booking_number}: ${STATUS_LABEL[booking.status] || booking.status}`];
  if (delivery) parts.push(DELIVERY_LABEL[delivery.status] || delivery.status);
  return parts.join(" · ");
}

function menuFor(role) {
  if (role === "guest") return GUEST_MENU;
  return role === "driver" ? DRIVER_MENU : CUSTOMER_MENU;
}

/** Audience used for knowledge articles. Guests read customer content. */
const audienceFor = (role) => (role === "driver" ? "driver" : "customer");

async function loadKnowledge(role) {
  return KnowledgeArticle.findAll({
    where: { is_active: true, audience: { [Op.in]: [audienceFor(role), "both"] } },
  });
}

function matchKnowledge(text, articles) {
  let best = null;
  let bestScore = 0;
  for (const article of articles) {
    const keywords = String(article.keywords || "")
      .split(",")
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    const score = keywords.reduce((sum, k) => sum + (text.includes(k) ? 1 : 0), 0);
    if (score > bestScore) {
      best = article;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : null;
}

async function knowledgeReply(slug, role, intent) {
  const article = await KnowledgeArticle.findOne({ where: { slug, is_active: true } });
  if (!article) return null;
  return { reply: article.content, intent, quickReplies: menuFor(role) };
}

function signInReply(topic) {
  return {
    reply: `To see ${topic} for your own account, please sign in. I can still explain how it works, or connect you to our team.`,
    intent: "sign_in_required",
    quickReplies: ["Sign in to my account", "How do I book?", "Talk to a human"],
  };
}

const notFoundReply = (ref, intent, role) => ({
  reply: `I couldn't find booking ${ref} on your account. Please check the reference, or type "talk to a human".`,
  intent,
  quickReplies: menuFor(role),
});

// ---- Customer data lookups (always scoped to the logged-in customer) --------

async function customerBookings(user, ref) {
  const where = { customer_id: user.id };
  if (ref) where.booking_number = ref;
  return Booking.findAll({
    where,
    include: [{ model: Delivery, as: "deliveries" }],
    order: [["created_at", "DESC"]],
    limit: ref ? 1 : 5,
  });
}

async function customerTracking(user, ref) {
  const bookings = await customerBookings(user, ref);
  if (ref && bookings.length === 0) return notFoundReply(ref, "tracking", "customer");
  if (bookings.length === 0) {
    return {
      reply: "You don't have any bookings yet. Tap Book a move to get a quote.",
      intent: "tracking",
      quickReplies: CUSTOMER_MENU,
    };
  }
  const lines = bookings.map(bookingLine).join("\n• ");
  return {
    reply: `Here is the latest on your ${bookings.length > 1 ? "bookings" : "booking"}:\n• ${lines}\n\nTrack it live on the Live map or in My deliveries.`,
    intent: "tracking",
    quickReplies: CUSTOMER_MENU,
  };
}

async function customerPayments(user, ref) {
  const bookings = await customerBookings(user, ref);
  if (ref && bookings.length === 0) return notFoundReply(ref, "payments", "customer");
  if (bookings.length === 0) {
    return { reply: "You don't have any bookings yet, so there is nothing to pay.", intent: "payments", quickReplies: CUSTOMER_MENU };
  }

  const ids = bookings.map((b) => b.id);
  const payments = await Payment.findAll({ where: { booking_id: { [Op.in]: ids } } });
  const paidByBooking = new Map();
  for (const p of payments) {
    if (p.status !== "paid") continue;
    paidByBooking.set(p.booking_id, (paidByBooking.get(p.booking_id) || 0) + Number(p.amount || 0));
  }

  const rows = bookings
    .filter((b) => b.status !== "cancelled")
    .map((b) => {
      const total = Number(b.total_amount || 0);
      const paid = paidByBooking.get(b.id) || 0;
      return { booking: b, total, paid, balance: Math.max(total - paid, 0) };
    });

  if (ref) {
    const row = rows[0];
    if (!row) return { reply: `Booking ${ref} is cancelled, so no payment is due.`, intent: "payments", quickReplies: CUSTOMER_MENU };
    const tail =
      row.balance > 0 ? `Balance due: ${kes(row.balance)}. Pay from My deliveries.` : "This booking is fully paid.";
    return {
      reply: `${ref}: total ${kes(row.total)}, paid ${kes(row.paid)}. ${tail}`,
      intent: "payments",
      quickReplies: CUSTOMER_MENU,
    };
  }

  const due = rows.filter((r) => r.balance > 0);
  if (due.length === 0) {
    return { reply: "All your active bookings are fully paid. Thank you!", intent: "payments", quickReplies: CUSTOMER_MENU };
  }
  const lines = due.map((r) => `${r.booking.booking_number}: ${kes(r.balance)} due`).join("\n• ");
  return {
    reply: `You have ${due.length} booking${due.length > 1 ? "s" : ""} with a balance due:\n• ${lines}\n\nPay with M-Pesa from My deliveries.`,
    intent: "payments",
    quickReplies: CUSTOMER_MENU,
  };
}

async function customerInvoices(user) {
  const invoices = await Invoice.findAll({
    where: { customer_id: user.id },
    order: [["issued_at", "DESC"]],
    limit: 5,
  });
  if (invoices.length === 0) {
    return { reply: "No invoices yet. A VAT invoice is issued once a booking is paid.", intent: "invoices", quickReplies: CUSTOMER_MENU };
  }
  const lines = invoices
    .map((i) => `${i.invoice_number}: ${kes(i.total)} (incl. VAT ${kes(i.vat_amount)}) · ${String(i.status).toUpperCase()}`)
    .join("\n• ");
  return {
    reply: `Your latest invoices:\n• ${lines}\n\nYou can open them from My deliveries.`,
    intent: "invoices",
    quickReplies: CUSTOMER_MENU,
  };
}

// ---- Driver data lookups -----------------------------------------------------

async function driverDeliveries(user, ref) {
  const rows = await Delivery.findAll({
    where: { driver_user_id: user.id },
    include: [{ model: Booking, as: "booking" }],
    order: [["created_at", "DESC"]],
    limit: 30,
  });
  return ref ? rows.filter((d) => d.booking?.booking_number === ref) : rows;
}

async function driverJobs(user, ref) {
  const rows = await driverDeliveries(user, ref);
  if (ref && rows.length === 0) return notFoundReply(ref, "jobs", "driver");
  const active = rows.filter((d) => ACTIVE_DELIVERY.includes(d.status));
  if (active.length === 0) {
    return { reply: "You have no active jobs right now. New offers appear in Driver Jobs.", intent: "jobs", quickReplies: DRIVER_MENU };
  }
  const lines = active
    .map((d) => `${d.booking?.booking_number || "Job"}: ${DELIVERY_LABEL[d.status] || d.status}`)
    .join("\n• ");
  return {
    reply: `You have ${active.length} active job${active.length > 1 ? "s" : ""}:\n• ${lines}\n\nUpdate each step in your Workspace.`,
    intent: "jobs",
    quickReplies: DRIVER_MENU,
  };
}

async function driverEarnings(user) {
  const delivered = await Delivery.findAll({
    where: { driver_user_id: user.id, status: "delivered" },
    include: [{ model: Booking, as: "booking", attributes: ["total_amount"] }],
  });
  if (delivered.length === 0) {
    return {
      reply: "You have no completed deliveries yet. Your earnings will appear here and on your Home dashboard.",
      intent: "earnings",
      quickReplies: DRIVER_MENU,
    };
  }
  const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let total = 0;
  let month = 0;
  for (const d of delivered) {
    const fare = Number(d.booking?.total_amount || 0);
    total += fare;
    if (new Date(d.delivered_at || d.updated_at || d.created_at) >= startOfMonth) month += fare;
  }
  return {
    reply: `You have completed ${delivered.length} deliver${delivered.length > 1 ? "ies" : "y"}, with delivery fares totalling ${kes(total)} (${kes(month)} this month). The full breakdown is on your Home dashboard.`,
    intent: "earnings",
    quickReplies: DRIVER_MENU,
  };
}

async function driverCompliance(user) {
  const profile = await DriverProfile.findOne({ where: { user_id: user.id } });
  const warnings = [];
  const checkDate = (label, date) => {
    if (!date) return;
    const days = Math.ceil((new Date(date).getTime() - Date.now()) / 86400000);
    if (days <= 0) warnings.push(`${label} expired ${fmtDate(date)}`);
    else if (days <= 30) warnings.push(`${label} expires in ${days} day${days > 1 ? "s" : ""}`);
  };

  checkDate("Driver licence", profile?.license_expiry_date);
  checkDate("Goods licence", profile?.goods_license_expires_at);

  const transporter = await Transporter.findOne({ where: { owner_user_id: user.id } });
  if (transporter) {
    const vehicles = await Vehicle.findAll({
      where: { transporter_id: transporter.id, is_active: true },
      attributes: ["id", "registration_number"],
    });
    if (vehicles.length) {
      const plates = new Map(vehicles.map((v) => [v.id, v.registration_number]));
      const docs = await VehicleDocument.findAll({
        where: {
          vehicle_id: { [Op.in]: vehicles.map((v) => v.id) },
          document_type: { [Op.in]: ["insurance", "inspection"] },
        },
      });
      for (const doc of docs) {
        const name = doc.document_type === "inspection" ? "NTSA inspection" : "Vehicle insurance";
        checkDate(`${name} (${plates.get(doc.vehicle_id)})`, doc.expires_at);
      }
    }
  }

  const status = profile?.verification_status || "pending";
  const tail =
    warnings.length > 0
      ? `Needs attention: ${warnings.join("; ")}. Update them in Driver setup.`
      : "All checked documents are up to date.";
  return { reply: `Your verification status is ${status}. ${tail}`, intent: "documents", quickReplies: DRIVER_MENU };
}

// ---- Main router ---------------------------------------------------------------

function escalation(category, priority, reason, summary) {
  return { category, priority, reason, summary };
}

const GUEST_SCOPE_TOPICS = {
  tracking: "delivery tracking",
  invoices: "invoices",
  payments: "payment status",
};

/**
 * Decide how to answer one message.
 * role: "customer" | "driver" | "guest". Guests get general knowledge only.
 * Returns { reply, intent, quickReplies?, escalate?, misses? }.
 */
async function respond({ user, role, text, context = {} }) {
  const lower = text.toLowerCase();
  const refMatch = text.match(BOOKING_REF_RE);
  const ref = refMatch ? refMatch[0].toUpperCase() : null;
  const isGuest = role === "guest";
  const isDriver = role === "driver";
  const menu = menuFor(role);
  const refNote = ref ? ` for ${ref}` : "";

  if (HUMAN_RE.test(lower)) {
    return {
      reply: "Of course. I'm connecting you to a support agent now.",
      intent: "human_request",
      escalate: escalation("general", "normal", "Customer requested a human", `Customer asked for a human${refNote}: "${text}"`),
    };
  }

  for (const rule of ESCALATION_RULES) {
    if (rule.re.test(lower)) {
      return {
        reply: `I'm sorry you're dealing with this. I've passed it to our support team${refNote} so a person can look into it.`,
        intent: "escalation",
        escalate: escalation(rule.category, rule.priority, rule.reason, `${rule.reason}${refNote}: "${text}"`),
      };
    }
  }

  if (isGuest) {
    // Guests have no account, so anything about their own data needs a sign-in.
    if (/(\btrack|\bwhere\b|status|located|location|\beta\b|arriv|progress|my delivery|my shipment|my cargo|iko wapi|\bwapi\b|nifike)/.test(lower)) {
      return signInReply(GUEST_SCOPE_TOPICS.tracking);
    }
    if (/(\binvoice|\bvat\b|\breceipt|\btax\b|etims)/.test(lower)) {
      return signInReply(GUEST_SCOPE_TOPICS.invoices);
    }
    if (/\b(my|i paid|is it|was it|complete|confirmed|balance|owe)\b/.test(lower) && /(pay|payment|paid|mpesa|m-pesa)/.test(lower)) {
      return signInReply(GUEST_SCOPE_TOPICS.payments);
    }
  } else if (isDriver) {
    if (/(\bearn(s|ed|ing|ings)?\b|payout|paid out|\bincome\b)/.test(lower)) return driverEarnings(user);
    if (/(job|jobs|offer|accept|decline|assignment|active|where|track|status)/.test(lower)) {
      return driverJobs(user, ref);
    }
    if (/(document|licen[cs]e|expir|ntsa|inspection|insurance|verif|registration|register|onboard|setup)/.test(lower)) {
      return driverCompliance(user);
    }
    if (/(picked|on the way|otp|proof|photo|deliver|could not deliver|cannot deliver)/.test(lower)) {
      const kb = await knowledgeReply("driver_delivery_steps", role, "knowledge");
      if (kb) return kb;
    }
    if (/(\brate\b|per km|loading|offloading|\bfees?\b)/.test(lower)) {
      const kb = await knowledgeReply("driver_earnings", role, "knowledge");
      if (kb) return kb;
    }
  } else {
    if (/(\btrack|\bwhere\b|status|located|location|\beta\b|arriv|progress|my delivery|my shipment|my cargo|iko wapi|\bwapi\b|nifike)/.test(lower)) {
      return customerTracking(user, ref);
    }
    if (/(\binvoice|\bvat\b|\breceipt|\btax\b|etims)/.test(lower)) return customerInvoices(user);
    if (/(\bpay\b|\bpaid\b|payment|mpesa|m-pesa|malipo|\blipa\b|balance|\bowe\b)/.test(lower)) {
      return customerPayments(user, ref);
    }
  }

  // Knowledge intents shared by guests and customers.
  if (!isDriver) {
    if (/(insur|bima)/.test(lower)) {
      const kb = await knowledgeReply("cargo_insurance", role, "knowledge");
      if (kb) return kb;
    }
    if (/(cancel|ghairi|reschedule)/.test(lower)) {
      const kb = await knowledgeReply("cancellation", role, "knowledge");
      if (kb) return kb;
    }
    if (/(price|cost|how much|quote|quotation|estimate|bei|gharama|kiasi|fare)/.test(lower)) {
      const kb = await knowledgeReply("pricing", role, "knowledge");
      if (kb) return kb;
    }
    if (/(book|booking|send|transport|how do i|how to)/.test(lower)) {
      const kb = await knowledgeReply("booking_how_to", role, "knowledge");
      if (kb) return kb;
    }
    if (isGuest && /(pay|payment|mpesa|m-pesa)/.test(lower)) {
      const kb = await knowledgeReply("payments", role, "knowledge");
      if (kb) return kb;
    }
  }

  const greeting = GREET_RE.test(lower) && text.length <= 60;
  const articles = await loadKnowledge(role);
  const matched = matchKnowledge(lower, articles);
  if (matched) {
    return { reply: matched.content, intent: "knowledge", quickReplies: menu };
  }

  if (greeting) {
    if (isGuest) {
      return {
        reply: "Hi there! I'm LODIT Assistant. I can explain how to book, prices, cargo insurance and payments. To track a delivery or see your bookings, sign in. What would you like to know?",
        intent: "greeting",
        quickReplies: menu,
      };
    }
    const first = String(user?.full_name || "").trim().split(/\s+/)[0] || "there";
    const scope = isDriver
      ? "I can check your jobs, documents and earnings, or answer questions about LODIT."
      : "I can track your deliveries, check payments and invoices, explain prices and insurance, or connect you to our support team.";
    return {
      reply: `Hi ${first}! I'm LODIT Assistant. ${scope} What would you like to do?`,
      intent: "greeting",
      quickReplies: menu,
    };
  }

  // Open-ended question. Use the AI layer when it is enabled.
  if (llm.isEnabled()) {
    const aiReply = await llm.answerFromKnowledge({ question: text, articles, role: isGuest ? "visitor" : role });
    if (aiReply) return { reply: aiReply, intent: "ai_answer", quickReplies: menu };
  }

  const misses = Number(context.misses || 0) + 1;
  if (misses >= 2) {
    return {
      reply: "I still can't answer that. I've passed your question to our support team so a person can help.",
      intent: "unknown",
      escalate: escalation("other", "normal", "Assistant could not answer", `Unanswered question after ${misses} attempts: "${text}"`),
      misses,
    };
  }

  const scopeText = isGuest
    ? "how to book, prices, cargo insurance or payments"
    : isDriver
      ? "your jobs, documents, earnings or delivery steps"
      : "tracking, payments, invoices, prices or insurance";
  return {
    reply: `I'm not sure I understood that. You can ask about ${scopeText}. Or type "talk to a human" to reach our support team.`,
    intent: "unknown",
    quickReplies: menu,
    misses,
  };
}

async function welcomeReply(user, role) {
  if (role === "guest") {
    return {
      reply: "Hi there, welcome to LODIT! I'm LODIT Assistant. Ask me about booking, prices, cargo insurance or how to pay. Sign in to see your own bookings.",
      quickReplies: GUEST_MENU,
    };
  }
  const first = String(user?.full_name || "").trim().split(/\s+/)[0] || "there";
  return {
    reply: `Hi ${first}, welcome to LODIT! I'm LODIT Assistant. How can I help you today?`,
    quickReplies: menuFor(role),
  };
}

module.exports = { respond, welcomeReply, STATUS_LABEL, DELIVERY_LABEL, GUEST_MENU };
