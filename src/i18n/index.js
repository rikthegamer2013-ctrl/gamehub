// Shows the site in the visitor's language. The source code stays in English; this translates what
// appears on screen (DOM text, titles, placeholders, and canvas HUD text through tr()).
import italian from './it.js';
import { LANGUAGES } from './languages.js';

const KEY = 'gh_lang';
const detect = () => {
  let saved = '';
  try {
    saved = localStorage.getItem(KEY) || '';
  } catch {}
  if (LANGUAGES[saved]) return saved;
  for (const l of navigator.languages || [navigator.language]) {
    const code = String(l || '').slice(0, 2).toLowerCase();
    if (LANGUAGES[code]) return code;
  }
  return 'en';
};

export const lang = detect();
export const setLang = (code) => {
  try {
    localStorage.setItem(KEY, code);
  } catch {}
  location.reload();
};

let exact = new Map();
let patterns = [];
const cache = new Map();

const norm = (s) => s.replace(/\s+/g, ' ').trim();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function load(dict) {
  exact = new Map();
  patterns = [];
  cache.clear();
  for (const [en, to] of Object.entries(dict)) {
    if (!to) continue;
    if (en.includes('{}')) patterns.push({ re: new RegExp('^' + en.split('{}').map(escapeRe).join('(.*?)') + '$'), to, size: en.replaceAll('{}', '').length });
    else exact.set(en, to);
  }
  patterns.sort((a, b) => b.size - a.size); // most specific first
}

function lookup(text, depth = 0) {
  const hit = exact.get(text);
  if (hit !== undefined) return hit;
  if (depth > 1) return text;
  for (const p of patterns) {
    const m = p.re.exec(text);
    if (!m) continue;
    let i = 1;
    return p.to.replaceAll('{}', () => {
      const v = m[i++] ?? '';
      return v ? lookup(v, depth + 1) : v;
    });
  }
  return text;
}

export function tr(s) {
  if (!exact.size || typeof s !== 'string') return s;
  let out = cache.get(s);
  if (out !== undefined) return out;
  const core = norm(s);
  if (!core) return s;
  const t = lookup(core);
  out = t === core ? s : s.match(/^\s*/)[0] + t + s.match(/\s*$/)[0];
  if (cache.size > 3000) cache.clear();
  cache.set(s, out);
  return out;
}

// ------------------------------------------------------------------ page translation
// text written by people or by the AI must never be changed
const SKIP = '.chat-list .msg, .chat-list .bubble:not(.muted), .chat-side li, .board, script, style, textarea, [data-noi18n]';
const seen = new WeakMap(); // text node -> what we wrote

function text(node) {
  if (!node.parentElement || node.parentElement.closest(SKIP)) return;
  const v = node.nodeValue;
  if (seen.get(node) === v) return;
  const t = tr(v);
  seen.set(node, t);
  if (t !== v) node.nodeValue = t;
}

function attrs(el) {
  for (const a of ['title', 'placeholder']) {
    const v = el.getAttribute?.(a);
    if (!v) continue;
    const t = tr(v);
    if (t !== v) el.setAttribute(a, t);
  }
}

function walk(root) {
  if (root.nodeType === 3) return text(root);
  if (root.nodeType !== 1) return;
  attrs(root);
  root.querySelectorAll('[title], [placeholder]').forEach(attrs);
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = it.nextNode(); n; n = it.nextNode()) text(n);
}

function observe() {
  walk(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') text(m.target);
      else if (m.type === 'attributes') attrs(m.target);
      else m.addedNodes.forEach(walk);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'placeholder'] });
}

export async function startTranslation() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' || lang === 'he' ? 'rtl' : 'ltr';
  if (lang === 'en') return;
  if (lang === 'it') {
    load(italian);
    observe();
    return;
  }
  // other languages are prepared by the server; the page shows English until they arrive
  const note = document.createElement('div');
  note.className = 'lang-note';
  note.dataset.noi18n = '';
  const show = (msg) => {
    note.textContent = msg;
    if (!note.isConnected) document.body.appendChild(note);
  };
  const wait = (ms) => new Promise((res) => setTimeout(res, ms));
  const until = Date.now() + 10 * 60_000;
  while (Date.now() < until) {
    try {
      const r = await fetch('/api/i18n/' + lang);
      if (r.status === 202) {
        const d = await r.json();
        show(`${LANGUAGES[lang]}… ${Math.round((100 * d.done) / d.total)}%`);
        await wait(3000);
        continue;
      }
      if (r.status === 503) {
        // the translator is busy: keep trying
        show(`${LANGUAGES[lang]}… ⏳`);
        await wait(15000);
        continue;
      }
      if (!r.ok) break;
      load((await r.json()).strings);
      observe();
      break;
    } catch {
      await wait(5000);
    }
  }
  note.remove();
}
