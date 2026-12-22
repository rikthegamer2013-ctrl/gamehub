// Service worker for the Scramjet browser: hands the browser frame's requests to the page's
// Scramjet controller. Requests for GameHub itself are not touched.
//
// It also keeps a cache of the sites' scripts, styles, fonts and images, for as long as each site
// allows (its Cache-Control max-age), like a normal browser does. Without it every page would
// download and rewrite the same files again, which is slow on phones and uses the server's upload.
importScripts('/controller/controller.sw.js');

const CACHE = 'gh-sites-v1';
const KINDS = new Set(['script', 'style', 'font', 'image']);
const MAX_AGE = 7 * 24 * 3600; // never keep anything longer than a week
const MAX_ENTRIES = 600;
const MAX_BYTES = 6 * 1024 * 1024; // skip very big files
const TOKEN = '/~/sj/@gh@/@gh@/'; // stands for this tab's own address inside saved text files

// "/~/sj/<controller>/<frame>/<site address>": the first two parts change with every tab
function split(url) {
  const u = new URL(url);
  const m = /^\/~\/sj\/([^/]+)\/([^/]+)\/(.+)$/.exec(u.pathname);
  if (!m) return null;
  let host = '';
  try {
    host = new URL(decodeURIComponent(m[3])).hostname.toLowerCase();
  } catch {
    /* Scramjet's own files (scramjet.wasm.js, ...) are not site addresses */
  }
  return { base: `/~/sj/${m[1]}/${m[2]}/`, ids: [m[1], m[2]], rest: m[3] + u.search, host };
}

// ------------------------------------------------------------------ ad and tracker blocking
// The list comes from the server (/adblock.txt, see server/adblock.js). Requests to those sites get an
// empty answer straight away: nothing is downloaded, rewritten or run. The Browser page can turn it off.
const SETTINGS = 'gh-settings';
const SETTING_KEY = '/__gh-setting/adblock';
let blockOn = null; // null = not read yet
let blockList = new Set();
let listLoading = null;
let listTriedAt = 0;

async function blockingEnabled() {
  if (blockOn === null) {
    try {
      const saved = await (await caches.open(SETTINGS)).match(SETTING_KEY);
      blockOn = saved ? (await saved.text()) !== '0' : true;
    } catch {
      blockOn = true;
    }
  }
  return blockOn;
}

function loadList() {
  if (blockList.size || Date.now() - listTriedAt < 60_000) return listLoading || Promise.resolve();
  listTriedAt = Date.now();
  listLoading = fetch('/adblock.txt')
    .then((r) => (r.ok ? r.text() : ''))
    .then((text) => {
      blockList = new Set(text.split('\n').map((s) => s.trim()).filter(Boolean));
    })
    .catch(() => {})
    .finally(() => (listLoading = null));
  return listLoading;
}

// "ads.example.com" is blocked if "ads.example.com" or "example.com" is on the list
function isAd(host) {
  if (!host || !blockList.size) return false;
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i++) if (blockList.has(labels.slice(i).join('.'))) return true;
  return false;
}

const GIF = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0));
function emptyFor(destination) {
  const h = (type) => ({ headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } });
  switch (destination) {
    case 'document':
    case 'iframe':
    case 'frame':
      return new Response('<!doctype html><meta charset="utf-8"><title></title><body style="margin:0"></body>', h('text/html; charset=utf-8'));
    case 'script':
    case 'worker':
    case 'sharedworker':
      return new Response('', h('text/javascript'));
    case 'style':
      return new Response('', h('text/css'));
    case 'image':
      return new Response(GIF, h('image/gif'));
    default:
      return new Response(null, { status: 204 });
  }
}

// tell the Browser page how many requests were blocked (at most once a second)
let unreported = 0;
let reportTimer = null;
function countBlocked() {
  unreported++;
  if (reportTimer) return;
  reportTimer = setTimeout(async () => {
    const add = unreported;
    unreported = 0;
    reportTimer = null;
    for (const c of await self.clients.matchAll({ type: 'window' })) {
      if (!new URL(c.url).pathname.startsWith('/~/')) c.postMessage({ type: 'gh-blocked', add });
    }
  }, 1000);
}

self.addEventListener('message', (event) => {
  const d = event.data;
  if (!d || d.type !== 'gh-adblock') return;
  blockOn = !!d.on;
  event.waitUntil(caches.open(SETTINGS).then((c) => c.put(SETTING_KEY, new Response(blockOn ? '1' : '0'))).catch(() => {}));
});

const keyFor = (kind, rest) => `${self.location.origin}/__gh-cache/${kind}/${rest}`;

function maxAge(res) {
  const cc = (res.headers.get('cache-control') || '').toLowerCase();
  if (/no-store|no-cache|private/.test(cc)) return 0;
  const vary = (res.headers.get('vary') || '').toLowerCase();
  if (vary.includes('*') || vary.includes('cookie')) return 0;
  const m = /(?:^|[,\s])max-age=(\d+)/.exec(cc);
  return m ? Math.min(Number(m[1]), MAX_AGE) : 0;
}

const isText = (res) => /css|javascript|ecmascript|json|svg|text\//i.test(res.headers.get('content-type') || '');

async function save(key, part, res) {
  const age = maxAge(res);
  if (res.status !== 200 || age <= 0) return;
  const headers = new Headers(res.headers);
  headers.delete('content-length'); // the body may change length below
  headers.set('x-gh-expires', String(Date.now() + age * 1000));
  let body;
  if (isText(res)) {
    const text = await res.text();
    if (text.length > MAX_BYTES) return;
    body = text.split(part.base).join(TOKEN);
    // if this tab's address is still in there in another form, don't risk saving it
    if (part.ids.some((id) => body.includes(id))) return;
    headers.set('x-gh-text', '1');
  } else {
    body = await res.blob();
    if (body.size > MAX_BYTES) return;
  }
  const cache = await caches.open(CACHE);
  await cache.put(key, new Response(body, { status: 200, statusText: res.statusText, headers }));
  // keep the cache small: drop the oldest entries
  if (Math.random() < 0.1) {
    const keys = await cache.keys();
    if (keys.length > MAX_ENTRIES) await Promise.all(keys.slice(0, keys.length - MAX_ENTRIES + 50).map((k) => cache.delete(k)));
  }
}

async function load(key, part) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(key);
  if (!hit) return null;
  if (Number(hit.headers.get('x-gh-expires')) < Date.now()) {
    cache.delete(key);
    return null;
  }
  const headers = new Headers(hit.headers);
  const text = headers.get('x-gh-text') === '1';
  headers.delete('x-gh-expires');
  headers.delete('x-gh-text');
  const body = text ? (await hit.text()).split(TOKEN).join(part.base) : await hit.blob();
  return new Response(body, { status: hit.status, statusText: hit.statusText, headers });
}

async function cachedRoute(event, part) {
  const key = keyFor(event.request.destination, part.rest);
  try {
    const hit = await load(key, part);
    if (hit) return hit;
  } catch {}
  const res = await $scramjetController.route(event);
  try {
    if (res && res.status === 200 && maxAge(res) > 0) event.waitUntil(save(key, part, res.clone()).catch(() => {}));
  } catch {}
  return res;
}

async function handle(event) {
  const req = event.request;
  const part = split(req.url);
  if (part?.host && (await blockingEnabled())) {
    await loadList();
    if (isAd(part.host)) {
      countBlocked();
      return emptyFor(req.destination);
    }
  }
  if (part && req.method === 'GET' && KINDS.has(req.destination) && !req.headers.has('range')) return cachedRoute(event, part);
  const res = await $scramjetController.route(event);
  // a website opened outside the Browser's frame must not get the camera permission given to GameHub for AI photos
  if (req.destination === 'document' && res.status === 200 && res.body) {
    const headers = new Headers(res.headers);
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    return new Response(res.body, { status: 200, headers });
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  if (!$scramjetController.shouldRoute(event)) return;
  event.respondWith(handle(event));
});

// remove caches from older versions of this file
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith('gh-sites-') && n !== CACHE).map((n) => caches.delete(n)))));
});
