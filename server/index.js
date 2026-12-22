import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { db, save, flushSync } from './db.js';

try {
  process.loadEnvFile('.env');
} catch {
  /* no .env file: use real environment variables */
}

const { attachUser, authRouter, requireAuth } = await import('./auth.js');
const { aiRouter } = await import('./ai.js');
const { attachChat } = await import('./chat.js');
const { attachRace } = await import('./race.js');
const { attachFootball } = await import('./football.js');
const { attachFps } = await import('./fps.js');
const { i18nRouter } = await import('./i18n.js');
const { proxyRouter, proxyTokenRouter, framedErrorPage } = await import('./proxy.js');
const { attachWisp } = await import('./wisp.js');
const { attachChess } = await import('./chess.js');
const { isBlockedHost } = await import('./filter.js');
const { compressedStatic, IMMUTABLE } = await import('./compress.js');
const { fixedScramjet } = await import('./scramjet-fix.js');
const { startAdblock, adblockList } = await import('./adblock.js');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', false);

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  // The site itself may not be framed by others. Proxied pages (/p/) use a CSP
  // frame-ancestors rule instead, because they are shown in our own sandboxed iframe.
  if (!req.path.startsWith('/p/')) {
    res.set('X-Frame-Options', 'SAMEORIGIN');
    // the browser's frame may only show proxied pages, so a page cannot slip past the proxy and its filter
    res.set('Content-Security-Policy', "frame-src 'self'");
    // a proxied page that jumps to a bare path would load GameHub inside the frame: explain instead
    if (req.headers['sec-fetch-dest'] === 'iframe' && !req.path.startsWith('/api')) return res.status(404).type('html').send(framedErrorPage());
  }
  next();
});

// Proxied pages (token in URL, no cookies needed)
const proxyOff = process.env.PROXY_BROWSER === 'off';
if (!proxyOff) app.use('/p', proxyRouter);

// Scramjet browser files (the tunnel itself is server/wisp.js)
if (!proxyOff) {
  const root = path.resolve(import.meta.dirname, '..');
  const mod = (p) => path.join(root, 'node_modules', '@mercuryworkshop', p);
  const files = { setHeaders: (res) => res.set('Cache-Control', 'no-cache') };
  const noCache = () => 'no-cache'; // browsers re-check these, and get "not changed" if they are the same
  app.get('/scramjet/scramjet.js', fixedScramjet(path.join(mod('scramjet/dist'), 'scramjet.js'))); // see scramjet-fix.js
  for (const [url, dir] of [['/scramjet', 'scramjet/dist'], ['/controller', 'scramjet-controller/dist'], ['/epoxy', 'epoxy-transport/dist']]) {
    app.use(url, compressedStatic(mod(dir), noCache), express.static(mod(dir), files));
  }
  app.get('/sw.js', (_req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(import.meta.dirname, 'static', 'sw.js'));
  });
  startAdblock();
  app.get('/adblock.txt', adblockList);
}

// API
const api = express.Router();
api.use('/ai', express.json({ limit: '1mb' })); // a whole conversation with long answers
api.use(express.json({ limit: '20kb' }));
api.use((req, res, next) => {
  // CSRF guard: state-changing requests must come from this site
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.origin;
    if (origin) {
      let ok = false;
      try {
        ok = new URL(origin).host === req.headers.host;
      } catch {}
      if (!ok) return res.status(403).json({ error: 'Bad origin.' });
    }
  }
  res.set('Cache-Control', 'no-store');
  next();
});
api.use(attachUser);
api.use(authRouter);
api.use('/ai', aiRouter);
api.use('/i18n', i18nRouter);
if (proxyOff) api.use('/proxy', (_req, res) => res.status(403).json({ error: 'The browser is switched off on this site.' }));
else api.use('/proxy', proxyTokenRouter);
// lets the browser say "18+ sites are blocked" instead of a plain error
api.get('/proxy/blocked', requireAuth, async (req, res) => {
  const host = String(req.query.host || '').slice(0, 253);
  res.json({ blocked: !!host && (await isBlockedHost(host)) });
});

// GIPHY wants searches to come from the visitor's own browser, so its key (made for that) goes to logged-in users
api.get('/gifs', requireAuth, (_req, res) => res.json({ key: process.env.GIPHY_API_KEY || '' }));

const GAME_RE = /^[a-z0-9-]{1,30}$/;
api.get('/scores/:game', (req, res) => {
  const { game } = req.params;
  if (!GAME_RE.test(game)) return res.status(400).json({ error: 'Bad game.' });
  const table = db.scores['g_' + game] || {};
  const top = Object.values(table)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
  res.json({ scores: top });
});
api.post('/scores/:game', requireAuth, (req, res) => {
  const { game } = req.params;
  const score = Number(req.body?.score);
  if (!GAME_RE.test(game) || !Number.isFinite(score) || score < 0 || score > 1e9)
    return res.status(400).json({ error: 'Bad score.' });
  const table = (db.scores['g_' + game] ??= {});
  const key = 'u_' + req.user.name.toLowerCase();
  if (!table[key] || table[key].score < score) {
    table[key] = { user: req.user.name, score: Math.floor(score) };
    save();
  }
  res.json({ ok: true });
});
api.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
api.use((err, _req, res, _next) => {
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error('api error:', err);
  res.status(status).json({ error: status === 413 ? 'That is too big to send.' : 'Something went wrong.' });
});
app.use('/api', api);

// Built frontend (after `npm run build`)
const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  // files in dist/assets have a hash in their name, so a changed file gets a new name: browsers can keep them
  const distCache = (rel) => (rel.replace(/\\/g, '/').startsWith('/assets/') ? IMMUTABLE : 'no-cache');
  app.use(compressedStatic(dist, distCache));
  app.use(express.static(dist, { setHeaders: (res, file) => res.set('Cache-Control', distCache('/' + path.relative(dist, file))) }));
  app.get(/^\/(?!api|p\/|ws|wisp|~\/|scramjet\/|controller\/|epoxy\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const server = http.createServer(app);
attachChat(server);
attachRace(server);
attachFootball(server);
attachFps(server);
attachChess(server);
if (!proxyOff) attachWisp(server);

const port = Number(process.env.PORT) || 3001;
server.listen(port, () => {
  console.log(`GameHub server on http://localhost:${port}`);
  if (!process.env.AI_API_KEY && !process.env.ANTHROPIC_API_KEY) console.log('  (AI disabled: set AI_API_KEY in .env)');
  else console.log(`  AI: ${process.env.AI_PROVIDER || 'anthropic'} / ${process.env.AI_MODEL || 'claude-haiku-5-5'}`);
});

// Never let one bad request take the whole site down
process.on('uncaughtException', (e) => console.error('uncaught:', e));
process.on('unhandledRejection', (e) => console.error('unhandled:', e));

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    flushSync();
    process.exit(0);
  });
}

