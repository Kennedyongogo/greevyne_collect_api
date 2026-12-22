const crypto = require("crypto");
const { Op, fn, col } = require("sequelize");
const {
  ChatConversation,
  ChatMessage,
  SupportTicket,
  User,
  Booking,
  Delivery,
  KnowledgeArticle,
} = require("../models");
const { respond, welcomeReply, STATUS_LABEL, DELIVERY_LABEL } = require("../services/chat/chatEngine");
const { KNOWLEDGE_ARTICLES } = require("../services/chat/knowledgeSeed");

const BOOKING_REF_RE = /\b[A-Z]{2}-\d{6,}\b/i;
const MAX_MESSAGE_LENGTH = 1000;
const GUEST_DAILY_MESSAGE_CAP = 60;

// ---- Helpers ----------------------------------------------------------------

let knowledgeReady = null;
function ensureKnowledge() {
  if (!knowledgeReady) {
    knowledgeReady = (async () => {
      for (const article of KNOWLEDGE_ARTICLES) {
        await KnowledgeArticle.findOrCreate({ where: { slug: article.slug }, defaults: article });
      }
    })().catch((error) => {
      knowledgeReady = null;
      throw error;
    });
  }
  return knowledgeReady;
}

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const conversationDto = (c) => ({
  id: c.id,
  status: c.status,
  role_context: c.role_context,
  assigned_admin_id: c.assigned_admin_id,
  last_message_at: c.last_message_at,
  created_at: c.created_at,
});

const messageDto = (m) => ({
  id: m.id,
  sender_type: m.sender_type,
  sender_id: m.sender_id,
  content: m.content,
  metadata: m.metadata || {},
  created_at: m.created_at,
});

/** Who the admin is talking to. Guests have no account, so use the details they shared. */
function contactOf(conversation, userRow) {
  if (userRow) {
    return { id: userRow.id, full_name: userRow.full_name, phone: userRow.phone, role: userRow.role };
  }
  return {
    id: null,
    full_name: conversation.guest_name || "Guest visitor",
    phone: conversation.guest_phone || null,
    role: "guest",
  };
}

function makeTicketNumber() {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `LOD-SUP-${stamp}${rand}`;
}

/** Accepts Kenyan numbers (07.., 01.., +254.., 254..) and returns +254XXXXXXXXX. */
function parseContact(text) {
  const match = text.match(/(\+?254[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{3}|0[17][\d\s-]{8,11})/);
  if (!match) return null;
  let digits = match[0].replace(/[^\d+]/g, "");
  if (digits.startsWith("0")) digits = `+254${digits.slice(1)}`;
  else if (digits.startsWith("254")) digits = `+${digits}`;
  if (!/^\+254\d{9}$/.test(digits)) return null;
  const name = text
    .replace(match[0], " ")
    .replace(/[,;|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return { name: /[a-z]/i.test(name) ? name : "Visitor", phone: digits };
}

async function bookingIdForText(text, userId) {
  const match = text.match(BOOKING_REF_RE);
  if (!match || !userId) return null;
  const booking = await Booking.findOne({
    where: { booking_number: match[0].toUpperCase(), customer_id: userId },
    attributes: ["id"],
  });
  return booking ? booking.id : null;
}

async function loadConversationOr404(id, res) {
  const conversation = await ChatConversation.findByPk(id, {
    include: [{ model: User, as: "user", attributes: ["id", "full_name", "phone", "role"] }],
  });
  if (!conversation) {
    res.status(404).json({ success: false, message: "Conversation not found" });
    return null;
  }
  return conversation;
}

async function createWelcome(conversation, user, role) {
  const welcome = await welcomeReply(user, role);
  await ChatMessage.create({
    conversation_id: conversation.id,
    sender_type: "bot",
    content: welcome.reply,
    metadata: { intent: "welcome", quick_replies: welcome.quickReplies },
  });
}

async function getOrCreateConversation(user) {
  let conversation = await ChatConversation.findOne({
    where: { user_id: user.id },
    order: [["created_at", "DESC"]],
  });
  if (!conversation) {
    conversation = await ChatConversation.create({
      user_id: user.id,
      role_context: user.role === "driver" ? "driver" : "customer",
      status: "bot_active",
      last_message_at: new Date(),
      context: {},
    });
    await createWelcome(conversation, user, user.role);
  }
  return conversation;
}

async function getOrCreateGuestConversation(tokenHash) {
  let conversation = await ChatConversation.findOne({
    where: { guest_token_hash: tokenHash },
    order: [["created_at", "DESC"]],
  });
  if (!conversation) {
    conversation = await ChatConversation.create({
      user_id: null,
      guest_token_hash: tokenHash,
      role_context: "guest",
      status: "bot_active",
      last_message_at: new Date(),
      context: {},
    });
    await createWelcome(conversation, null, "guest");
  }
  return conversation;
}

// "Speak to Lewis" style requests. Starts the inquiry flow instead of escalating straight away.
const HUMAN_REQUEST_RE =
  /\b(speak|talk|chat)\s+(to|with)\s+(lewis|an?\s+(human|agent|person|support\s+agent)|human|someone|support)\b/i;

function awaitingOf(conversation) {
  return (conversation.context || {}).awaiting || null;
}

/** Asks the visitor to type their inquiry. The next message becomes the ticket. */
async function startInquiry(conversation, now, pending = null) {
  await conversation.update({
    last_message_at: now,
    context: { awaiting: "inquiry", pending: pending || (conversation.context || {}).pending || null, misses: 0 },
  });
  return ChatMessage.create({
    conversation_id: conversation.id,
    sender_type: "bot",
    content: "Sure, I'll lodge your inquiry with Lewis. Please type your message below and I'll pass it straight to him.",
    metadata: { intent: "inquiry_request", quick_replies: [] },
  });
}

/** Turns the typed inquiry into a support ticket, then offers optional contact details. */
async function completeInquiry({ conversation, user, content, now }) {
  const pending = (conversation.context || {}).pending || {
    category: "general",
    priority: "normal",
    summary: "Visitor enquiry",
  };
  const text = String(content).trim();
  const ticket = await SupportTicket.create({
    ticket_number: makeTicketNumber(),
    conversation_id: conversation.id,
    user_id: user ? user.id : null,
    booking_id: await bookingIdForText(text, user ? user.id : null),
    category: pending.category || "general",
    priority: pending.priority || "normal",
    status: "open",
    summary: `${pending.summary || "Inquiry"}: ${text}`.slice(0, 1000),
  });
  await conversation.update({
    status: "waiting_for_human",
    subject: text.slice(0, 160),
    last_message_at: now,
    context: { awaiting: "contact_optional", ticket: ticket.ticket_number },
  });
  const bot = await ChatMessage.create({
    conversation_id: conversation.id,
    sender_type: "bot",
    content: `Thank you. Your inquiry is with Lewis and your ticket is ${ticket.ticket_number}. Would you like to leave your name and phone number so he can follow up? For example: Jane Wanjiku, 0712 345 678. This is optional. You can also just send a message to skip.`,
    metadata: { intent: "contact_optional", quick_replies: [] },
  });
  const system = await ChatMessage.create({
    conversation_id: conversation.id,
    sender_type: "system",
    content: `Escalated to support · ${ticket.ticket_number} · ${ticket.priority} priority`,
    metadata: { ticket_number: ticket.ticket_number },
  });
  return [bot, system];
}

/** Handles the optional name and number after an inquiry. Any other message is just a note for Lewis. */
async function handleOptionalContact({ conversation, content, now }) {
  const ctx = conversation.context || {};
  const contact = parseContact(content);
  const nextContext = { ...ctx, awaiting: null };

  if (!contact) {
    await conversation.update({ last_message_at: now, context: nextContext });
    const bot = await ChatMessage.create({
      conversation_id: conversation.id,
      sender_type: "bot",
      content: "No problem. Lewis will see your message here and reply shortly.",
      metadata: { intent: "contact_skipped", quick_replies: [] },
    });
    return [bot];
  }

  nextContext.contact = contact;
  const updates = { last_message_at: now, context: nextContext };
  if (!conversation.user_id) {
    updates.guest_name = contact.name;
    updates.guest_phone = contact.phone;
  }
  await conversation.update(updates);

  if (ctx.ticket) {
    const ticket = await SupportTicket.findOne({ where: { ticket_number: ctx.ticket } });
    if (ticket) {
      await ticket.update({
        summary: `${ticket.summary || "Inquiry"} (contact: ${contact.name}, ${contact.phone})`.slice(0, 1000),
      });
    }
  }

  const bot = await ChatMessage.create({
    conversation_id: conversation.id,
    sender_type: "bot",
    content: `Thanks, ${contact.name.split(" ")[0]}. I've added your details to ticket ${ctx.ticket || ""}. Lewis will reply here or contact you on ${contact.phone}.`,
    metadata: { intent: "contact_saved", quick_replies: [] },
  });
  return [bot];
}

/**
 * Core message pipeline shared by members and guests.
 * Returns the saved messages and the (possibly updated) conversation.
 */
async function processIncoming({ conversation, role, user, content }) {
  const now = new Date();
  const created = [];
  const isGuest = role === "guest";

  const userMessage = await ChatMessage.create({
    conversation_id: conversation.id,
    sender_type: "user",
    sender_id: user ? user.id : null,
    content,
  });
  created.push(userMessage);

  // Visitor is answering the optional name/number question after an inquiry.
  if (conversation.status === "waiting_for_human" && awaitingOf(conversation) === "contact_optional") {
    created.push(...(await handleOptionalContact({ conversation, content, now })));
    return { conversation, created };
  }

  // A human owns this thread. The bot stays silent until the agent returns it.
  if (conversation.status === "waiting_for_human" || conversation.status === "human_active") {
    await conversation.update({ last_message_at: now });
    return { conversation, created };
  }

  if (conversation.status === "resolved") {
    await conversation.update({ status: "bot_active", assigned_admin_id: null });
  }

  // A short "Speak to Lewis" (even while already waiting for the inquiry) asks for the inquiry again.
  const askingForLewis = HUMAN_REQUEST_RE.test(content) && content.trim().length <= 40;
  if (askingForLewis) {
    created.push(await startInquiry(conversation, now));
    return { conversation, created };
  }

  // Any other message after "Speak to Lewis" is the inquiry itself.
  const awaiting = awaitingOf(conversation);
  if (awaiting === "inquiry" || awaiting === "contact") {
    created.push(...(await completeInquiry({ conversation, user, content, now })));
    return { conversation, created };
  }

  const result = await respond({
    user,
    role,
    text: content,
    context: conversation.context || {},
  });

  // Guest escalation: ask for the inquiry first, then open the ticket.
  if (result.escalate && isGuest) {
    created.push(await startInquiry(conversation, now, result.escalate));
    return { conversation, created };
  }

  let replyText = result.reply;
  let quickReplies = result.quickReplies || [];
  let ticket = null;

  if (result.escalate) {
    ticket = await SupportTicket.create({
      ticket_number: makeTicketNumber(),
      conversation_id: conversation.id,
      user_id: user ? user.id : null,
      booking_id: await bookingIdForText(content, user ? user.id : null),
      category: result.escalate.category,
      priority: result.escalate.priority,
      status: "open",
      summary: isGuest
        ? `${result.escalate.summary} (visitor: ${conversation.guest_name || "Visitor"}, ${conversation.guest_phone || ""})`
        : result.escalate.summary,
    });
    replyText = `${replyText} Your ticket is ${ticket.ticket_number}. A support agent will reply here shortly.`;
    quickReplies = [];
  }

  created.push(
    await ChatMessage.create({
      conversation_id: conversation.id,
      sender_type: "bot",
      content: replyText,
      metadata: { intent: result.intent, quick_replies: quickReplies },
    })
  );

  if (ticket) {
    created.push(
      await ChatMessage.create({
        conversation_id: conversation.id,
        sender_type: "system",
        content: `Escalated to support · ${ticket.ticket_number} · ${ticket.priority} priority`,
        metadata: { ticket_number: ticket.ticket_number },
      })
    );
    await conversation.update({
      status: "waiting_for_human",
      subject: String(result.escalate.summary).slice(0, 160),
      last_message_at: now,
      context: {},
    });
  } else {
    await conversation.update({
      last_message_at: now,
      subject: conversation.subject || content.slice(0, 160),
      context: { ...(conversation.context || {}), misses: result.misses ?? 0 },
    });
  }

  return { conversation, created };
}

function validContent(raw) {
  const content = String(raw || "").trim();
  if (!content) return { error: "Message cannot be empty" };
  if (content.length > MAX_MESSAGE_LENGTH) {
    return { error: `Message is longer than ${MAX_MESSAGE_LENGTH} characters` };
  }
  return { content };
}

// ---- Member endpoints (customer and driver) --------------------------------------

/** GET /api/chat/conversation  — returns the user's thread (creates it on first visit). */
exports.getMyConversation = async (req, res, next) => {
  try {
    await ensureKnowledge();
    const conversation = await getOrCreateConversation(req.user);
    const messages = await ChatMessage.findAll({
      where: { conversation_id: conversation.id },
      order: [["created_at", "ASC"]],
      limit: 200,
    });
    return res.json({
      success: true,
      data: { conversation: conversationDto(conversation), messages: messages.map(messageDto) },
    });
  } catch (error) {
    return next(error);
  }
};

/** GET /api/chat/conversation/updates?after=ISO */
exports.getUpdates = async (req, res, next) => {
  try {
    const conversation = await ChatConversation.findOne({
      where: { user_id: req.user.id },
      order: [["created_at", "DESC"]],
    });
    if (!conversation) return res.json({ success: true, data: { conversation: null, messages: [] } });
    return res.json({
      success: true,
      data: await updatesFor(conversation, req.query.after),
    });
  } catch (error) {
    return next(error);
  }
};

async function updatesFor(conversation, afterRaw) {
  const after = afterRaw ? new Date(String(afterRaw)) : null;
  const where = { conversation_id: conversation.id };
  if (after && !Number.isNaN(after.getTime())) where.created_at = { [Op.gt]: after };
  const messages = await ChatMessage.findAll({ where, order: [["created_at", "ASC"]], limit: 100 });
  return { conversation: conversationDto(conversation), messages: messages.map(messageDto) };
}

/** POST /api/chat/conversation/messages */
exports.sendMessage = async (req, res, next) => {
  try {
    const { content, error } = validContent(req.body?.content);
    if (error) return res.status(400).json({ success: false, message: error });

    await ensureKnowledge();
    const conversation = await getOrCreateConversation(req.user);
    const result = await processIncoming({
      conversation,
      role: req.user.role === "driver" ? "driver" : "customer",
      user: req.user,
      content,
    });
    return res.status(201).json({
      success: true,
      data: { conversation: conversationDto(result.conversation), messages: result.created.map(messageDto) },
    });
  } catch (error) {
    return next(error);
  }
};

// ---- Guest endpoints (before login) ---------------------------------------------

/**
 * Reads the browser's guest token from the X-Guest-Token header. Only a hash
 * is stored, so the raw token never sits in the database.
 */
exports.requireGuestToken = (req, res, next) => {
  const token = String(req.header("X-Guest-Token") || "");
  if (token.length < 16 || token.length > 80) {
    return res.status(400).json({ success: false, message: "Missing or invalid guest session" });
  }
  req.guestTokenHash = hashToken(token);
  return next();
};

/** GET /api/chat/guest/conversation */
exports.getGuestConversation = async (req, res, next) => {
  try {
    await ensureKnowledge();
    const conversation = await getOrCreateGuestConversation(req.guestTokenHash);
    const messages = await ChatMessage.findAll({
      where: { conversation_id: conversation.id },
      order: [["created_at", "ASC"]],
      limit: 200,
    });
    return res.json({
      success: true,
      data: { conversation: conversationDto(conversation), messages: messages.map(messageDto) },
    });
  } catch (error) {
    return next(error);
  }
};

/** GET /api/chat/guest/conversation/updates?after=ISO */
exports.getGuestUpdates = async (req, res, next) => {
  try {
    const conversation = await ChatConversation.findOne({
      where: { guest_token_hash: req.guestTokenHash },
      order: [["created_at", "DESC"]],
    });
    if (!conversation) return res.json({ success: true, data: { conversation: null, messages: [] } });
    return res.json({ success: true, data: await updatesFor(conversation, req.query.after) });
  } catch (error) {
    return next(error);
  }
};

/** POST /api/chat/guest/conversation/messages */
exports.sendGuestMessage = async (req, res, next) => {
  try {
    const { content, error } = validContent(req.body?.content);
    if (error) return res.status(400).json({ success: false, message: error });

    await ensureKnowledge();
    const conversation = await getOrCreateGuestConversation(req.guestTokenHash);

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const sentToday = await ChatMessage.count({
      where: { conversation_id: conversation.id, sender_type: "user", created_at: { [Op.gt]: since } },
    });
    if (sentToday >= GUEST_DAILY_MESSAGE_CAP) {
      return res.status(429).json({
        success: false,
        message: "You've reached today's chat limit. Please try again tomorrow.",
      });
    }

    const result = await processIncoming({ conversation, role: "guest", user: null, content });
    return res.status(201).json({
      success: true,
      data: { conversation: conversationDto(result.conversation), messages: result.created.map(messageDto) },
    });
  } catch (error) {
    return next(error);
  }
};

// ---- Admin support inbox -------------------------------------------------------

const FILTER_STATUS = {
  attention: ["waiting_for_human"],
  active: ["human_active"],
  bot: ["bot_active"],
  resolved: ["resolved"],
};

/** GET /api/chat/admin/conversations?filter=attention|active|bot|resolved|all */
exports.listConversations = async (req, res, next) => {
  try {
    const filter = String(req.query.filter || "attention");
    const where = FILTER_STATUS[filter] ? { status: { [Op.in]: FILTER_STATUS[filter] } } : {};

    const conversations = await ChatConversation.findAll({
      where,
      include: [{ model: User, as: "user", attributes: ["id", "full_name", "phone", "role"] }],
      order: [["last_message_at", "DESC"]],
      limit: 100,
    });

    const previews = await Promise.all(
      conversations.map((c) =>
        ChatMessage.findOne({
          where: { conversation_id: c.id },
          order: [["created_at", "DESC"]],
          attributes: ["content", "sender_type", "created_at"],
        })
      )
    );

    const counts = await ChatConversation.findAll({
      attributes: ["status", [fn("COUNT", col("id")), "count"]],
      group: ["status"],
      raw: true,
    });
    const countMap = Object.fromEntries(counts.map((row) => [row.status, Number(row.count)]));

    return res.json({
      success: true,
      data: {
        counts: {
          attention: countMap.waiting_for_human || 0,
          active: countMap.human_active || 0,
          bot: countMap.bot_active || 0,
          resolved: countMap.resolved || 0,
        },
        conversations: conversations.map((c, idx) => {
          const last = previews[idx];
          return {
            ...conversationDto(c),
            subject: c.subject,
            user: contactOf(c, c.user),
            last_message: last
              ? { content: last.content, sender_type: last.sender_type, created_at: last.created_at }
              : null,
          };
        }),
      },
    });
  } catch (error) {
    return next(error);
  }
};

/** GET /api/chat/admin/conversations/:id */
exports.getConversationForAdmin = async (req, res, next) => {
  try {
    const conversation = await loadConversationOr404(req.params.id, res);
    if (!conversation) return undefined;

    const messages = await ChatMessage.findAll({
      where: { conversation_id: conversation.id },
      order: [["created_at", "ASC"]],
      limit: 500,
    });
    const tickets = await SupportTicket.findAll({
      where: { conversation_id: conversation.id },
      order: [["created_at", "DESC"]],
    });

    let recent = [];
    if (conversation.user?.role === "driver") {
      const deliveries = await Delivery.findAll({
        where: { driver_user_id: conversation.user_id },
        include: [{ model: Booking, as: "booking", attributes: ["booking_number", "status", "total_amount"] }],
        order: [["created_at", "DESC"]],
        limit: 5,
      });
      recent = deliveries.map((d) => ({
        booking_number: d.booking?.booking_number || "—",
        status: STATUS_LABEL[d.booking?.status] || d.booking?.status,
        delivery_status: DELIVERY_LABEL[d.status] || d.status,
        total_amount: Number(d.booking?.total_amount || 0),
      }));
    } else if (conversation.user_id) {
      const bookings = await Booking.findAll({
        where: { customer_id: conversation.user_id },
        include: [{ model: Delivery, as: "deliveries" }],
        order: [["created_at", "DESC"]],
        limit: 5,
      });
      recent = bookings.map((b) => {
        const latest = [...(b.deliveries || [])].sort((x, y) => new Date(y.created_at) - new Date(x.created_at))[0];
        return {
          booking_number: b.booking_number,
          status: STATUS_LABEL[b.status] || b.status,
          delivery_status: latest ? DELIVERY_LABEL[latest.status] || latest.status : null,
          total_amount: Number(b.total_amount || 0),
        };
      });
    }

    return res.json({
      success: true,
      data: {
        conversation: { ...conversationDto(conversation), subject: conversation.subject },
        user: contactOf(conversation, conversation.user),
        messages: messages.map(messageDto),
        tickets: tickets.map((t) => ({
          id: t.id,
          ticket_number: t.ticket_number,
          category: t.category,
          priority: t.priority,
          status: t.status,
          summary: t.summary,
          resolution_notes: t.resolution_notes,
          created_at: t.created_at,
        })),
        recent,
      },
    });
  } catch (error) {
    return next(error);
  }
};

async function assignOpenTickets(conversationId) {
  await SupportTicket.update(
    { status: "assigned" },
    { where: { conversation_id: conversationId, status: "open" } }
  );
}

/** POST /api/chat/admin/conversations/:id/takeover */
exports.takeOver = async (req, res, next) => {
  try {
    const conversation = await loadConversationOr404(req.params.id, res);
    if (!conversation) return undefined;

    await conversation.update({
      status: "human_active",
      assigned_admin_id: req.userId,
      last_message_at: new Date(),
    });
    await assignOpenTickets(conversation.id);
    const system = await ChatMessage.create({
      conversation_id: conversation.id,
      sender_type: "system",
      content: `${req.user.full_name || "A support agent"} joined the conversation.`,
      metadata: { event: "takeover", agent_id: req.userId },
    });
    return res.json({
      success: true,
      data: { conversation: conversationDto(conversation), messages: [messageDto(system)] },
    });
  } catch (error) {
    return next(error);
  }
};

/** POST /api/chat/admin/conversations/:id/messages  body: { content } */
exports.agentReply = async (req, res, next) => {
  try {
    const { content, error } = validContent(req.body?.content);
    if (error) return res.status(400).json({ success: false, message: error });

    const conversation = await loadConversationOr404(req.params.id, res);
    if (!conversation) return undefined;

    const created = [];
    if (conversation.status !== "human_active") {
      await conversation.update({ status: "human_active", assigned_admin_id: req.userId });
      await assignOpenTickets(conversation.id);
      created.push(
        await ChatMessage.create({
          conversation_id: conversation.id,
          sender_type: "system",
          content: `${req.user.full_name || "A support agent"} joined the conversation.`,
          metadata: { event: "takeover", agent_id: req.userId },
        })
      );
    }

    created.push(
      await ChatMessage.create({
        conversation_id: conversation.id,
        sender_type: "agent",
        sender_id: req.userId,
        content,
        metadata: { agent_name: req.user.full_name || "Support agent" },
      })
    );
    await conversation.update({ last_message_at: new Date() });

    return res.status(201).json({
      success: true,
      data: { conversation: conversationDto(conversation), messages: created.map(messageDto) },
    });
  } catch (error) {
    return next(error);
  }
};

/** POST /api/chat/admin/conversations/:id/resolve  body: { notes } */
exports.resolveConversation = async (req, res, next) => {
  try {
    const conversation = await loadConversationOr404(req.params.id, res);
    if (!conversation) return undefined;

    const notes = String(req.body?.notes || "").trim().slice(0, 1000) || null;
    const now = new Date();
    await conversation.update({ status: "resolved", last_message_at: now });
    await SupportTicket.update(
      { status: "resolved", resolved_by: req.userId, resolved_at: now, resolution_notes: notes },
      { where: { conversation_id: conversation.id, status: { [Op.ne]: "resolved" } } }
    );
    const system = await ChatMessage.create({
      conversation_id: conversation.id,
      sender_type: "system",
      content: `Resolved by ${req.user.full_name || "support"}. Send a new message to reopen the chat.`,
      metadata: { event: "resolved" },
    });
    return res.json({
      success: true,
      data: { conversation: conversationDto(conversation), messages: [messageDto(system)] },
    });
  } catch (error) {
    return next(error);
  }
};

/** POST /api/chat/admin/conversations/:id/return-to-bot */
exports.returnToBot = async (req, res, next) => {
  try {
    const conversation = await loadConversationOr404(req.params.id, res);
    if (!conversation) return undefined;

    await conversation.update({ status: "bot_active", assigned_admin_id: null, last_message_at: new Date() });
    const system = await ChatMessage.create({
      conversation_id: conversation.id,
      sender_type: "system",
      content: "Conversation returned to LODIT Assistant.",
      metadata: { event: "returned_to_bot" },
    });
    return res.json({
      success: true,
      data: { conversation: conversationDto(conversation), messages: [messageDto(system)] },
    });
  } catch (error) {
    return next(error);
  }
};
