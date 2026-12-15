import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { limited, parseCookies, clientIp } from './auth.js';

export const aiRouter = Router();

// Provider is chosen in .env (see .env.example):
//   AI_PROVIDER=anthropic  -> Anthropic Messages API (uses ANTHROPIC_API_KEY or AI_API_KEY)
//   AI_PROVIDER=openai     -> any OpenAI-compatible API (OpenAI, Groq, OpenRouter, Gemini, Together, ...)
const provider = () => (process.env.AI_PROVIDER || 'anthropic').toLowerCase();
const apiKey = () => process.env.AI_API_KEY || process.env.ANTHROPIC_API_KEY;

const SYSTEM =
  'You are the friendly assistant of GameHub, a website with browser games, chat and more. ' +
  'Help with game tips, strategy, recommendations and general questions. Keep answers concise. Always answer in the language the user writes in.';

async function askAnthropic(key, messages, system = SYSTEM, maxTokens = 1024) {
  const r = await fetch((process.env.AI_BASE_URL || 'https://api.anthropic.com') + '/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-haiku-5-5', max_tokens: maxTokens, system, messages }),
    signal: AbortSignal.timeout(60_000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} ${(Array.isArray(data) ? data[0] : data)?.error?.message || ''}`);
  return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
}

async function askOpenAICompatible(key, messages, system = SYSTEM, maxTokens = 1024) {
  const base = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const r = await fetch(base + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
    body: JSON.stringify({
      model: process.env.AI_MODEL,
      max_tokens: maxTokens,
      messages: [{ role: 'system', content: system }, ...messages],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} ${(Array.isArray(data) ? data[0] : data)?.error?.message || ''}`);
  return data.choices?.[0]?.message?.content || '';
}

// used by the translator too
export const askModel = (messages, system, maxTokens) =>
  (provider() === 'openai' ? askOpenAICompatible : askAnthropic)(apiKey(), messages, system, maxTokens);

const GUEST_COOKIE = 'gh_guest';
const secure = process.env.SECURE_COOKIES === '1';

// Who is asking? A logged-in user, or a guest identified by an anonymous cookie.
function whoIs(req, res) {
  if (req.user) return { id: 'u:' + req.user.name, guest: false };
  let g = parseCookies(req.headers.cookie)[GUEST_COOKIE];
  if (!g || !/^[a-f0-9]{32}$/.test(g)) {
    g = randomBytes(16).toString('hex');
    res.append('Set-Cookie', `${GUEST_COOKIE}=${g}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${365 * 86400}${secure ? '; Secure' : ''}`);
  }
  return { id: 'g:' + g, guest: true };
}

aiRouter.post('/', async (req, res) => {
  const key = apiKey();
  if (!key) return res.status(503).json({ error: 'The AI is not set up yet (the site owner must add an API key in .env).' });
  if (provider() === 'openai' && !process.env.AI_MODEL) return res.status(503).json({ error: 'The AI is not set up yet (AI_MODEL is missing in .env).' });
  // Limits are per account (or per guest cookie), not per IP, so many players sharing one IP are fine.
  const who = whoIs(req, res);
  if (limited('ai:' + who.id, 12, 60_000)) return res.status(429).json({ error: 'Slow down a little, try again in a minute.' });
  const daily = who.guest ? Number(process.env.AI_DAILY_GUEST) || 10 : Number(process.env.AI_DAILY_PER_USER) || 100;
  if (limited('aid:' + who.id, daily, 86_400_000))
    return res.status(429).json({ error: who.guest ? 'Guest limit reached for today. Log in for more, or come back tomorrow.' : "You reached today's AI limit. Come back tomorrow." });
  if (who.guest) {
    // Guests can clear cookies, so guests as a whole are capped too (protects your free quota / bill).
    if (limited('aig-ip:' + clientIp(req), Number(process.env.AI_GUEST_PER_IP_DAY) || 300, 86_400_000))
      return res.status(429).json({ error: 'Too many guest requests from your network today. Log in to keep going.' });
    if (limited('aig-all', Number(process.env.AI_GUEST_GLOBAL_DAY) || 1500, 86_400_000))
      return res.status(429).json({ error: 'Guest AI is full for today. Log in to use it, or try tomorrow.' });
  }
  if (limited('aiall', Number(process.env.AI_GLOBAL_PER_MIN) || 120, 60_000))
    return res.status(429).json({ error: 'The AI is busy right now. Try again in a moment.' });

  const raw = Array.isArray(req.body?.messages) ? req.body.messages.slice(-20) : [];
  const messages = raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (!messages.length || messages[messages.length - 1].role !== 'user')
    return res.status(400).json({ error: 'Send a message first.' });
  while (messages.length && messages[0].role !== 'user') messages.shift();

  try {
    const reply = provider() === 'openai' ? await askOpenAICompatible(key, messages) : await askAnthropic(key, messages);
    res.json({ reply: reply || '(no answer)' });
  } catch (e) {
    console.error('AI request failed', e.message);
    res.status(502).json({ error: 'The AI service returned an error. Check the key, model and base URL in .env.' });
  }
});
