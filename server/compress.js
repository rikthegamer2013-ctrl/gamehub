// Sends the site's files compressed (Brotli or gzip) so a visit needs about a quarter of the data.
// Each file is compressed once and kept in memory, so the laptop's CPU isn't used again for it.
// Files whose name contains a build hash (dist/assets) never change, so browsers may keep them.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
const TYPES = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};
const MIN_SIZE = 1024;
const cache = new Map(); // "file|encoding" -> { key, data, etag } ; key = mtime + size
const pending = new Map();

function pickEncoding(header = '') {
  const h = String(header).toLowerCase();
  if (/\bbr\b/.test(h)) return 'br';
  if (/\bgzip\b/.test(h)) return 'gzip';
  return null;
}

async function compressed(file, stat, enc) {
  const id = `${file}|${enc}`;
  const key = `${stat.mtimeMs}-${stat.size}`;
  const hit = cache.get(id);
  if (hit && hit.key === key) return hit;
  // many visitors asking at once share one compression job
  if (pending.has(id)) return pending.get(id);
  const job = (async () => {
    const raw = await fs.promises.readFile(file);
    const data =
      enc === 'br'
        ? await brotli(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
        : await gzip(raw, { level: 9 });
    const entry = { key, data, etag: `W/"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}-${enc}"` };
    cache.set(id, entry);
    return entry;
  })().finally(() => pending.delete(id));
  pending.set(id, job);
  return job;
}

/**
 * Middleware that serves compressible files from `root` compressed. Anything else (images,
 * missing files, old browsers) falls through to the next handler, e.g. express.static.
 * cacheControl(relativePath) returns the Cache-Control header for a file.
 */
export function compressedStatic(root, cacheControl) {
  const base = path.resolve(root);
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const enc = pickEncoding(req.headers['accept-encoding']);
    if (!enc) return next();
    let rel;
    try {
      rel = decodeURIComponent(req.path);
    } catch {
      return next();
    }
    const type = TYPES[path.extname(rel).toLowerCase()];
    if (!type) return next();
    const file = path.join(base, rel);
    if (!file.startsWith(base + path.sep)) return next(); // never outside the folder
    let stat;
    try {
      stat = await fs.promises.stat(file);
    } catch {
      return next();
    }
    if (!stat.isFile() || stat.size < MIN_SIZE) return next();
    let entry;
    try {
      entry = await compressed(file, stat, enc);
    } catch {
      return next(); // fall back to sending it uncompressed
    }
    res.set({
      'Content-Type': type,
      'Content-Encoding': enc,
      Vary: 'Accept-Encoding',
      ETag: entry.etag,
      'Cache-Control': cacheControl(rel),
    });
    const tags = String(req.headers['if-none-match'] || '');
    if (tags.split(',').some((t) => t.trim() === entry.etag)) return res.status(304).end();
    res.set('Content-Length', String(entry.data.length));
    if (req.method === 'HEAD') return res.end();
    res.end(entry.data);
  };
}

export const IMMUTABLE = 'public, max-age=31536000, immutable';
