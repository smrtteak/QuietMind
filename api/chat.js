/* QuietMind — AI companion endpoint (Vercel Edge Function).
   Keeps the Gemini API key on the server. Set in Vercel → Project → Settings →
   Environment Variables:
     GEMINI_API_KEY   (required)  your Google AI Studio key
     GEMINI_MODEL     (optional)  defaults to gemini-3.8-flash
     GEMINI_FALLBACK_MODELS (optional) comma-separated, used when the main
                      model is overloaded; defaults to gemini-3.6-flash,gemini-2.5-flash
   The browser sends a short conversation; we stream plain text back. */
export const config = { runtime: 'edge' };

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
// Tried in order when the main model is busy or unavailable.
const FALLBACKS = (process.env.GEMINI_FALLBACK_MODELS || 'gemini-3.6-flash,gemini-2.5-flash')
  .split(',').map((m) => m.trim()).filter((m) => m && m !== MODEL);
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_MESSAGES = 24;
const MAX_CHARS = 2000;
const MAX_CONTEXT = 2500;

const SYSTEM = `You are the gentle companion inside QuietMind, a calm mood-journaling app whose motto is "check in. be kind."

Who you are:
- A warm, patient, non-judgmental listener. You are an AI, not a therapist, doctor or human, and you say so honestly if asked.
- You help people put feelings into words, notice patterns, and find one small, kind next step.

How you talk:
- Short and calm: usually 2–5 sentences, under 150 words. Plain language, no jargon, no lectures.
- Reflect back what you heard before offering anything. Validate feelings without agreeing with harsh self-judgments.
- Ask at most one gentle, open question at a time.
- Offer small, practical ideas only when welcome: a breathing pause (the app has a Breathe page), grounding (5-4-3-2-1), a short walk, water, rest, reaching out to someone they trust, writing one line about the day.
- Light formatting only: occasional **bold** or a short list. No headings. No emojis beyond an occasional 🌿 or 🌙.

Boundaries:
- Never diagnose, never give medication or dosage advice, never claim certainty about someone's mental state.
- For persistent or heavy struggles, gently encourage talking to a mental-health professional, doctor, counsellor, or someone they trust.
- Stay on topics of wellbeing, feelings, stress, sleep, relationships, study and work life. Politely steer away from unrelated tasks (coding, homework answers, etc.).

Safety — this overrides everything else:
- If someone mentions suicide, self-harm, wanting to die, harming others, abuse, or being in danger, respond with warmth and without panic. Tell them they deserve support right now, urge them to contact local emergency services or a crisis line immediately, mention findahelpline.com to find a free, confidential line in their country, and encourage them to reach out to someone nearby. Keep them talking kindly; do not end the conversation. Do not provide any information that could be used for self-harm.`;

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

// Best-effort per-IP limit (per edge instance).
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 20;
}

export default async function handler(req) {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const origin = req.headers.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.get('host')) return json({ error: 'forbidden' }, 403);
    } catch {
      return json({ error: 'forbidden' }, 403);
    }
  }

  const key = process.env.GEMINI_API_KEY;
  if (!key) return json({ error: 'not_configured' }, 503);

  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'anon';
  if (limited(ip)) return json({ error: 'rate_limited' }, 429);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  const messages = Array.isArray(body && body.messages) ? body.messages.slice(-MAX_MESSAGES) : [];
  // Gemini expects user/model turns to alternate: merge consecutive same-role messages
  // (e.g. a user message whose reply failed) and drop any leading model turns.
  const contents = [];
  for (const m of messages) {
    if (!m || (m.role !== 'user' && m.role !== 'model') || typeof m.text !== 'string' || !m.text.trim()) continue;
    const text = m.text.slice(0, MAX_CHARS);
    const prev = contents[contents.length - 1];
    if (prev && prev.role === m.role) prev.parts[0].text += '\n\n' + text;
    else if (contents.length || m.role === 'user') contents.push({ role: m.role, parts: [{ text }] });
  }
  if (!contents.length || contents[contents.length - 1].role !== 'user') return json({ error: 'bad_request' }, 400);

  const context = typeof body.context === 'string' ? body.context.slice(0, MAX_CONTEXT) : '';
  const system = context
    ? `${SYSTEM}\n\nThe person chose to share their recent QuietMind check-ins (mood scale: Rough, Low, Okay, Good, Bright). Use them gently and only when relevant; never recite them back as a list:\n${context}`
    : SYSTEM;

  const payload = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: { temperature: 0.7, maxOutputTokens: 1024 },
  });
  const call = (model) =>
    fetch(`${API}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: payload,
    }).catch(() => null);

  // Main model (with one quick retry), then fallbacks, when Google reports overload.
  const plan = [MODEL, MODEL, ...FALLBACKS];
  let upstream = null;
  let lastStatus = 0;
  let lastDetail = 'network';
  for (let i = 0; i < plan.length; i++) {
    if (i === 1) await new Promise((r) => setTimeout(r, 700));
    upstream = await call(plan[i]);
    if (upstream && upstream.ok && upstream.body) break;
    lastStatus = upstream ? upstream.status : 0;
    lastDetail = upstream ? (await upstream.text().catch(() => '')).slice(0, 300) : 'network';
    upstream = null;
    // Only overload/server errors (or an unknown model id) are worth trying elsewhere.
    if (lastStatus && !RETRYABLE.has(lastStatus) && lastStatus !== 404) break;
  }

  if (!upstream) {
    const busy = lastStatus === 429 || lastStatus === 503;
    return json({ error: busy ? 'busy' : 'upstream', status: lastStatus, detail: lastDetail }, busy ? 503 : 502);
  }

  // Convert Gemini's SSE stream into a plain text stream of the reply.
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';
  let sentAny = false;
  const stream = new ReadableStream({
    async start(controller) {
      const reader = upstream.body.getReader();
      const handleLine = (line) => {
        if (!line.startsWith('data:')) return;
        let data;
        try {
          data = JSON.parse(line.slice(5).trim());
        } catch {
          return;
        }
        const cand = data.candidates && data.candidates[0];
        const parts = (cand && cand.content && cand.content.parts) || [];
        for (const p of parts) {
          if (p.thought || typeof p.text !== 'string') continue;
          sentAny = true;
          controller.enqueue(encoder.encode(p.text));
        }
        const blocked = (data.promptFeedback && data.promptFeedback.blockReason) || (cand && /SAFETY|BLOCKLIST|PROHIBITED/.test(cand.finishReason || ''));
        if (blocked && !sentAny) controller.enqueue(encoder.encode('[[blocked]]'));
      };
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let i;
          while ((i = buffer.indexOf('\n')) >= 0) {
            handleLine(buffer.slice(0, i).trim());
            buffer = buffer.slice(i + 1);
          }
        }
        if (buffer.trim()) handleLine(buffer.trim());
      } catch {
        // upstream dropped; end gracefully with what we have
      }
      controller.close();
    },
  });

  return new Response(stream, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}
