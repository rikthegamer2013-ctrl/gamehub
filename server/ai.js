import express, { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { limited, parseCookies, clientIp } from './auth.js';
import { MAX_FILE, addFile, cleanName, getFile } from './files.js';
import { LANGUAGES } from '../src/i18n/languages.js';

export const aiRouter = Router();

// Provider is chosen in .env (see .env.example):
//   AI_PROVIDER=anthropic  -> Anthropic Messages API (uses ANTHROPIC_API_KEY or AI_API_KEY)
//   AI_PROVIDER=openai     -> any OpenAI-compatible API (OpenAI, Groq, OpenRouter, Gemini, Together, ...)
const provider = () => (process.env.AI_PROVIDER || 'anthropic').toLowerCase();
const apiKey = () => process.env.AI_API_KEY || process.env.ANTHROPIC_API_KEY;

const SYSTEM =
  'You are the friendly assistant of GameHub, a website with browser games, chat and more. ' +
  'Help with game tips, strategy, recommendations and general questions, including school and university problems. Keep answers concise. ' +
  'You may use Markdown. Write formulas in LaTeX between $ signs ($$ for a formula on its own line).';

// Small models drift into German or Spanish when a message is short ("ok", "ciao", a number), so the
// rule spells out what to do then, and names the language the visitor uses the site in.
const languageRule = (code) => {
  const site = typeof code === 'string' && Object.hasOwn(LANGUAGES, code) ? `${LANGUAGES[code]} (${code})` : 'English (en)';
  return (
    '\n\nLANGUAGE RULE. Before answering, look at which language the latest message of the visitor is written in.\n' +
    '1. If it is a sentence or a question, answer in exactly that language, whatever language the website or the earlier messages are in.\n' +
    '2. If it is too short to tell (one word, "ok", a number, a name, an emoji, code, only a file), answer in the language of the visitor\'s earlier messages. ' +
    `If there are none, answer in ${site}, the language of the website.\n` +
    '3. Use another language only if the visitor asks for it. Earlier answers of yours in a wrong language, and the language of attached files, do not count.'
  );
};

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

// Gemini's own API: unlike its OpenAI-compatible one, it takes PDFs, audio and video
const isGemini = () => provider() === 'openai' && /^https:\/\/generativelanguage\.googleapis\.com\//.test(process.env.AI_BASE_URL || '');

async function askGemini(key, messages, system, maxTokens) {
  const base = process.env.AI_BASE_URL.replace(/\/+$/, '').replace(/\/openai$/, '');
  const model = process.env.AI_MODEL.replace(/^models\//, '');
  const r = await fetch(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [...m.files.map((f) => ({ inlineData: { mimeType: f.mime, data: f.data.toString('base64') } })), { text: m.content }],
      })),
      generationConfig: { maxOutputTokens: maxTokens },
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} ${data?.error?.message || ''}`);
  return (data.candidates?.[0]?.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join('');
}

// which attachments the chosen service can take directly
const accepts = (kind) => (kind === 'media' ? isGemini() : kind === 'image' || kind === 'pdf');

function withFiles(m) {
  if (!m.files.length) return { role: m.role, content: m.content };
  const parts = m.files.map((f) => {
    const b64 = f.data.toString('base64');
    if (provider() !== 'openai') return { type: f.kind === 'pdf' ? 'document' : 'image', source: { type: 'base64', media_type: f.mime, data: b64 } };
    const url = `data:${f.mime};base64,${b64}`;
    return f.kind === 'pdf' ? { type: 'file', file: { filename: f.name, file_data: url } } : { type: 'image_url', image_url: { url } };
  });
  return { role: m.role, content: [...parts, { type: 'text', text: m.content }] };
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

// Upload one file for the AI. The body is the file itself; the answer is an id to use in the next question.
aiRouter.post(
  '/file',
  (req, res, next) => {
    req.who = whoIs(req, res);
    if (limited('aif:' + req.who.id, req.who.guest ? 5 : 30, 10 * 60_000) || (req.who.guest && limited('aif-guests', 200, 3600_000)))
      return res.status(429).json({ error: 'Too many files. Try again in a few minutes.' });
    if (Number(req.headers['content-length']) > MAX_FILE) return res.status(413).json({ error: 'That file is too big (14 MB at most).' });
    next();
  },
  express.raw({ type: () => true, limit: MAX_FILE }),
  async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'That file is empty.' });
    try {
      res.json(await addFile(req.who.id, cleanName(req.headers['x-file-name']), req.body));
    } catch (e) {
      console.error('file for the AI failed:', e.message);
      res.status(400).json({ error: "Couldn't read that file." });
    }
  },
);

const clip = (s, n) => s.slice(0, n).replace(/[\ud800-\udbff]$/, ''); // never cut an emoji in half

/** Puts the text of attached files into the message, and keeps the ones the AI looks at itself. */
function prepare(raw, owner) {
  let bytes = 0;
  let chars = 0;
  const out = [];
  // newest first, so when there is too much, old files are the ones left out
  for (const m of [...raw].reverse()) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') continue;
    const files = [];
    let notes = '';
    for (const id of m.role === 'user' && Array.isArray(m.files) ? m.files.slice(0, 5) : []) {
      const f = getFile(id, owner);
      if (!f) notes += '[A file attached here is no longer available. If it matters, ask the user to attach it again.]\n';
      else if (f.kind === 'text' && chars + f.text.length <= 200_000) {
        chars += f.text.length;
        notes += `[Attached file "${f.name}"]\n${f.text}\n[End of "${f.name}"]\n`;
      } else if (f.data && accepts(f.kind) && bytes + f.data.length <= MAX_FILE) {
        bytes += f.data.length;
        files.push(f);
        notes += `[Attached file "${f.name}"]\n`;
      } else if (f.kind === 'other' || (f.data && !accepts(f.kind))) notes += `[Attached file "${f.name}": its contents cannot be read. Say so, and do not guess them.]\n`;
      else notes += `[The file "${f.name}" was left out because there are too many big files in this conversation.]\n`;
    }
    const content = clip(m.content, 8000).trim();
    if (content || notes) out.unshift({ role: m.role, content: (notes + (content || '(no text, only the attachment)')).trim(), files });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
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

  const messages = prepare(Array.isArray(req.body?.messages) ? req.body.messages.slice(-20) : [], who.id);
  if (!messages.length || messages[messages.length - 1].role !== 'user') return res.status(400).json({ error: 'Send a message first.' });

  const system = SYSTEM + languageRule(req.body.lang);
  const ask = () =>
    isGemini()
      ? askGemini(key, messages, system, 8192)
      : (provider() === 'openai' ? askOpenAICompatible : askAnthropic)(key, messages.map(withFiles), system, 4096);
  try {
    // free AI services are often overloaded for a second or two: try again before giving up
    const reply = await ask()
      .catch(async (e) => {
        if (!/^(429|500|502|503|504)\b/.test(e.message)) throw e;
        await new Promise((r) => setTimeout(r, 2000));
        return ask();
      });
    res.json({ reply: reply || '(no answer)' });
  } catch (e) {
    console.error('AI request failed', e.message);
    if (/^(429|500|502|503|504)\b/.test(e.message)) return res.status(503).json({ error: 'The AI is busy right now. Try again in a moment.' });
    if (messages.some((m) => m.files.length) && /^400\b/.test(e.message)) return res.status(400).json({ error: "The AI couldn't open that file. Try another format." });
    res.status(502).json({ error: 'The AI service returned an error. Check the key, model and base URL in .env.' });
  }
});
