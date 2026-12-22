// Turns a file someone gives the AI into something the AI can read:
//   image / pdf / media (audio, video) -> sent as it is
//   text, code, Word, PowerPoint, Excel, OpenDocument, zip -> the text inside
//   anything else -> only its name and size
// Files are kept in memory for a while (never written to disk) so follow-up questions work.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const inflate = promisify(zlib.inflateRaw);

export const MAX_FILE = 14 * 1024 * 1024; // Gemini takes about 20 MB per request, and base64 adds a third
const MAX_TEXT = 120_000; // characters
const MAX_ENTRY = 8 * 1024 * 1024; // unpacked size of one file inside a zip
const MAX_UNPACKED = 24 * 1024 * 1024; // unpacked size of everything read from one zip
const KEEP_MS = 60 * 60 * 1000;
const MAX_STORE = 200 * 1024 * 1024;

const store = new Map(); // id -> { owner, name, kind, mime, data | text, size, at } (oldest first)
let stored = 0;

function forget(id) {
  const f = store.get(id);
  if (!f) return;
  stored -= f.size;
  store.delete(id);
}
setInterval(() => {
  for (const [id, f] of store) if (Date.now() - f.at > KEEP_MS) forget(id);
}, 60_000).unref();

/** The file, if it still exists and belongs to this person. */
export function getFile(id, owner) {
  const f = typeof id === 'string' ? store.get(id) : null;
  return f && f.owner === owner ? f : null;
}

export async function addFile(owner, name, data) {
  const f = await readFile(name, data);
  const id = crypto.randomUUID();
  const size = f.data ? f.data.length : (f.text?.length || 0) * 2;
  store.set(id, { ...f, owner, name, size, at: Date.now() });
  stored += size;
  for (const old of store.keys()) {
    if (stored <= MAX_STORE || old === id) break;
    forget(old);
  }
  return { id, kind: f.kind };
}

export function cleanName(raw) {
  let name = String(raw || '');
  try {
    name = decodeURIComponent(name);
  } catch {}
  return name.replace(/[\u0000-\u001f\u007f"<>\\/]/g, '_').trim().slice(-120) || 'file';
}

const MEDIA = {
  mp3: 'audio/mp3', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac', m4a: 'audio/m4a', aiff: 'audio/aiff',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mov', webm: 'video/webm', mpg: 'video/mpeg', mpeg: 'video/mpeg', avi: 'video/avi', wmv: 'video/wmv', '3gp': 'video/3gpp',
};

// what a file is, from its first bytes (names and types sent by browsers can be wrong)
function imageType(b) {
  const at = (i, s) => b.toString('latin1', i, i + s.length) === s;
  if (at(1, 'PNG')) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  if (at(4, 'ftyp') && /^(hei|hev|mif1|msf1)/.test(b.toString('latin1', 8, 12))) return 'image/heic';
  return null;
}

async function readFile(name, data) {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() || '';
  const img = imageType(data);
  if (img) return { kind: 'image', mime: img, data };
  if (data.toString('latin1', 0, 5) === '%PDF-') return { kind: 'pdf', mime: 'application/pdf', data };
  if (data.toString('latin1', 0, 4) === 'PK\u0003\u0004') {
    try {
      const text = await readZip(ext, data);
      if (text.trim()) return { kind: 'text', text: cut(text) };
    } catch (e) {
      console.warn('could not read zip-type file:', e.message);
    }
    return { kind: 'other' };
  }
  if (MEDIA[ext]) return { kind: 'media', mime: MEDIA[ext], data };
  const text = decodeText(data);
  return text === null ? { kind: 'other' } : { kind: 'text', text: cut(text) };
}

const cut = (t) => (t.length > MAX_TEXT ? t.slice(0, MAX_TEXT) + '\n[… the rest of the file was cut because it is too long]' : t);

/** Text in whatever encoding it was saved in, or null for binary files. */
export function decodeText(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  if (b.subarray(0, 8192).includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    // old Windows files: è, à, € are single bytes. Many control characters mean it isn't text at all.
    let odd = 0;
    const head = b.subarray(0, 8192);
    for (const c of head) if (c < 9 || (c > 13 && c < 32)) odd++;
    return odd > head.length / 100 ? null : new TextDecoder('windows-1252').decode(b);
  }
}

// ------------------------------------------------------------------ zip-type files
function zipEntries(b) {
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('no zip directory');
  const count = Math.min(b.readUInt16LE(end + 10), 5000);
  let p = b.readUInt32LE(end + 16);
  const out = new Map();
  for (let i = 0; i < count && p + 46 <= b.length && b.readUInt32LE(p) === 0x02014b50; i++) {
    const nameLen = b.readUInt16LE(p + 28);
    out.set(b.toString('utf8', p + 46, p + 46 + nameLen), {
      locked: (b.readUInt16LE(p + 8) & 1) === 1,
      method: b.readUInt16LE(p + 10),
      packed: b.readUInt32LE(p + 20),
      size: b.readUInt32LE(p + 24),
      offset: b.readUInt32LE(p + 42),
    });
    p += 46 + nameLen + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return out;
}

async function readZip(ext, b) {
  const entries = zipEntries(b);
  let budget = MAX_UNPACKED; // a tiny zip can unpack to gigabytes: never unpack more than this
  const unpack = async (name) => {
    const e = entries.get(name);
    if (!e || e.locked || e.size > MAX_ENTRY || budget <= 0) return null;
    const start = e.offset + 30 + b.readUInt16LE(e.offset + 26) + b.readUInt16LE(e.offset + 28);
    const raw = b.subarray(start, start + e.packed);
    if (e.method !== 0 && e.method !== 8) return null;
    const out = e.method === 0 ? raw : await inflate(raw, { maxOutputLength: Math.min(MAX_ENTRY, budget) });
    budget -= out.length;
    return out;
  };
  const xml = async (name) => (await unpack(name))?.toString('utf8') || '';
  const numbered = (re) =>
    [...entries.keys()].filter((n) => re.test(n)).sort((x, y) => Number(/(\d+)\.xml$/.exec(x)[1]) - Number(/(\d+)\.xml$/.exec(y)[1]));

  if (entries.has('word/document.xml')) return plain(await xml('word/document.xml'));
  if (entries.has('ppt/presentation.xml')) {
    let out = '';
    for (const [i, n] of numbered(/^ppt\/slides\/slide\d+\.xml$/).entries()) out += `--- slide ${i + 1} ---\n${plain(await xml(n))}\n`;
    return out;
  }
  if (entries.has('xl/workbook.xml')) {
    const shared = [...(await xml('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => plain(m[1]).trim());
    let out = '';
    for (const [i, n] of numbered(/^xl\/worksheets\/sheet\d+\.xml$/).entries()) out += `--- sheet ${i + 1} ---\n${sheet(await xml(n), shared)}\n`;
    return out;
  }
  if (/^od[tsp]$/.test(ext) && entries.has('content.xml')) return plain(await xml('content.xml'));

  // an ordinary zip: the list of files, then the ones that are text
  const names = [...entries.keys()].filter((n) => !n.endsWith('/'));
  let out = `This zip contains ${names.length} files:\n${names.slice(0, 300).join('\n')}\n`;
  for (const n of names.slice(0, 300)) {
    if (out.length > MAX_TEXT || budget <= 0) break;
    const data = await unpack(n).catch(() => null);
    const text = data && !imageType(data) && data.toString('latin1', 0, 5) !== '%PDF-' ? decodeText(data) : null;
    if (text) out += `\n--- ${n} ---\n${text}\n`;
  }
  return out;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s) =>
  s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e) => {
    if (e[0] !== '#') return ENTITIES[e] ?? all;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
  });

const plain = (x) =>
  unescapeXml(
    x
      .replace(/<(?:w:tab|text:tab)\b[^>]*>/g, '\t')
      .replace(/<(?:w:br|a:br|text:line-break)\b[^>]*>/g, '\n')
      .replace(/<\/(?:w:tc|a:tc|table:table-cell)>/g, '\t')
      .replace(/<\/(?:w:p|a:p|text:p|text:h|w:tr|a:tr|table:table-row)>/g, '\n')
      .replace(/<[^>]*>/g, ''),
  ).replace(/\n{3,}/g, '\n\n');

function sheet(x, shared) {
  const rows = [];
  for (const row of x.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+)\d+"/.exec(c[1])?.[1];
      const value = /<v>([\s\S]*?)<\/v>/.exec(c[2] || '')?.[1] ?? '';
      const v = /\bt="s"/.test(c[1]) ? shared[Number(value)] ?? '' : /\bt="inlineStr"/.test(c[1]) ? plain(c[2] || '').trim() : unescapeXml(value);
      if (v !== '') cells.push(ref ? `${ref}: ${v}` : v);
    }
    if (cells.length) rows.push(`${/\br="(\d+)"/.exec(row[0])?.[1] || ''} | ${cells.join(' | ')}`);
  }
  return rows.join('\n');
}
