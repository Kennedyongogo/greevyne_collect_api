/**
 * Optional AI layer for the LODIT assistant.
 *
 * Off by default. The assistant works fully without it, using the rule-based
 * engine and database lookups. To enable AI later, set in .env:
 *   CHAT_AI_PROVIDER=openai
 *   OPENAI_API_KEY=sk-...
 *   OPENAI_MODEL=gpt-4o-mini        (optional)
 *
 * The model only answers open-ended questions from the knowledge articles. It
 * never reads or invents booking, payment or delivery facts.
 */
const PROVIDER = String(process.env.CHAT_AI_PROVIDER || "none").toLowerCase();

function isEnabled() {
  return PROVIDER === "openai" && Boolean(process.env.OPENAI_API_KEY);
}

async function answerFromKnowledge({ question, articles, role }) {
  if (!isEnabled()) return null;

  const knowledge = articles
    .map((a) => `## ${a.title}\n${a.content}`)
    .join("\n\n")
    .slice(0, 6000);

  const system =
    `You are LODIT Assistant, the support assistant for LODIT, a Kenyan logistics marketplace. ` +
    `The user is a ${role}. Reply briefly (at most 4 sentences), warmly, in the language the user wrote in (English or Kiswahili). ` +
    `Use ONLY the company information below. Never invent prices, statuses, payments or delivery facts. ` +
    `If the answer is not in the information, say you are not sure and suggest typing "talk to a human".\n\n` +
    `Company information:\n${knowledge}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const baseUrl = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        temperature: 0.2,
        max_tokens: 300,
        messages: [
          { role: "system", content: system },
          { role: "user", content: question },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json.choices?.[0]?.message?.content?.trim() || null;
  } catch (_error) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { isEnabled, answerFromKnowledge, provider: PROVIDER };
