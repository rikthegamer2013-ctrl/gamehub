// Machine translation of the site's own strings, once per language, then cached in data/i18n/.
// Visitors can only ask for a language from the list; they cannot send text to be translated.
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import italian from '../src/i18n/it.js';
import { LANGUAGES } from '../src/i18n/languages.js';
import { askModel } from './ai.js';

export const i18nRouter = Router();

const CATALOG = Object.keys(italian);
const BATCH = 80;
const dir = path.resolve('data', 'i18n');
const ready = new Map(); // lang -> strings
const running = new Set();
const failedAt = new Map();

const read = (lang) => {
  if (ready.has(lang)) return ready.get(lang);
  let d = {};
  // translations shipped with the code first, then the ones made on this server
  for (const file of [new URL(`./i18n-cache/${lang}.json`, import.meta.url), path.join(dir, lang + '.json')]) {
    try {
      Object.assign(d, JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch {}
  }
  ready.set(lang, d);
  return d;
};

const holes = (s) => s.split('{}').length;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WAITS = [3000, 6000, 12000, 20000, 30000, 45000];

// free AI tiers are often briefly overloaded or rate limited: wait and try again
async function withRetry(fn) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      // a wrong key or model (400, 401, 403, 404) will not fix itself
      if (/^(400|401|403|404)\b/.test(e.message) || i >= WAITS.length) throw e;
      console.log(`translation: ${e.message.slice(0, 80)} - retrying in ${WAITS[i] / 1000}s`);
      await sleep(WAITS[i]);
    }
  }
}

export async function translate(lang) {
  const strings = read(lang);
  const missing = CATALOG.filter((s) => !strings[s]);
  for (let i = 0; i < missing.length; i += BATCH) {
    const part = missing.slice(i, i + BATCH);
    const out = await withRetry(async () => {
    const reply = await askModel(
      [{ role: 'user', content: JSON.stringify(part) }],
      `You translate the interface of a website with video games into ${LANGUAGES[lang]} (language code "${lang}"). ` +
        'You get a JSON array of English strings. Answer with ONLY a JSON array of the translations, same length and order. ' +
        'Keep {} placeholders, emoji, symbols, key names (WASD, Esc, Shift) and product names (GameHub, Turbo GP, Arena Five) unchanged. Keep it short, like a game UI.',
      8000,
    );
      const out = JSON.parse(reply.slice(reply.indexOf('['), reply.lastIndexOf(']') + 1));
    if (!Array.isArray(out) || out.length !== part.length) throw new Error('unexpected translation shape');
      return out;
    });
    part.forEach((en, k) => {
      const t = out[k];
      strings[en] = typeof t === 'string' && t.length < 800 && holes(t) === holes(en) ? t : en;
    });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, lang + '.json'), JSON.stringify(strings));
  }
}

i18nRouter.get('/:lang', (req, res) => {
  const { lang } = req.params;
  if (!Object.hasOwn(LANGUAGES, lang) || lang === 'en') return res.status(404).json({ error: 'Not found.' });
  if (lang === 'it') return res.json({ strings: italian });
  const strings = read(lang);
  const missing = CATALOG.filter((s) => !strings[s]).length;
  if (!missing) return res.json({ strings });
  // nearly complete: show it now (the few new texts stay English until the next visit)
  const usable = missing <= 40;
  if (!process.env.AI_API_KEY && !process.env.ANTHROPIC_API_KEY) return usable ? res.json({ strings }) : res.status(503).json({ error: 'Translation needs the AI key.' });
  if (Date.now() - (failedAt.get(lang) || 0) < 30_000) return usable ? res.json({ strings }) : res.status(503).json({ error: 'Translation failed, try later.' });
  if (!running.has(lang) && running.size < 2) {
    running.add(lang);
    translate(lang)
      .catch((e) => {
        failedAt.set(lang, Date.now());
        console.error(`translation to ${lang} failed:`, e.message);
      })
      .finally(() => running.delete(lang));
  }
  if (usable) return res.json({ strings });
  res.status(202).json({ preparing: true, done: CATALOG.filter((s) => strings[s]).length, total: CATALOG.length });
});
