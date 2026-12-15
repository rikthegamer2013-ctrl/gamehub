import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { Router } from 'express';
import { db, save, userKey } from './db.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_MS = 30 * 24 * 3600 * 1000;
const COOKIE = 'gh_session';
const secure = process.env.SECURE_COOKIES === '1';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function userFromCookieHeader(header) {
  const token = parseCookies(header)[COOKIE];
  if (!token) return null;
  const s = db.sessions[sha(token)];
  if (!s || s.exp < Date.now()) return null;
  const u = db.users[userKey(s.user)];
  return u ? { name: u.name } : null;
}

async function hashPassword(password, salt = crypto.randomBytes(16)) {
  const hash = await scrypt(password, salt, 64);
  return { salt: salt.toString('hex'), hash: hash.toString('hex') };
}

const DUMMY = await hashPassword('dummy-password-for-timing');

async function checkPassword(password, rec) {
  const { hash } = await hashPassword(password, Buffer.from(rec.salt, 'hex'));
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(rec.hash, 'hex'));
}

function startSession(res, username) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.sessions[sha(token)] = { user: username, exp: Date.now() + SESSION_MS };
  save();
  res.setHeader(
    'Set-Cookie',
    `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${secure ? '; Secure' : ''}`,
  );
}

// Simple in-memory rate limiter
const buckets = new Map();
export function limited(key, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset < now) {
    b = { n: 0, reset: now + windowMs };
    buckets.set(key, b);
  }
  b.n++;
  return b.n > max;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k);
  for (const [k, s] of Object.entries(db.sessions)) if (s.exp < now) delete db.sessions[k];
}, 10 * 60 * 1000).unref();

export function attachUser(req, _res, next) {
  req.user = userFromCookieHeader(req.headers.cookie);
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in first.' });
  next();
}

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;

// Behind a web server on the same machine (TRUST_PROXY=1) the visitor's address is in X-Forwarded-For.
// The last entry is the one our own proxy added, so visitors cannot fake it.
export function clientIp(req) {
  const direct = req.socket.remoteAddress || '';
  if (process.env.TRUST_PROXY === '1' && /^(::1|127\.|::ffff:127\.)/.test(direct)) {
    const last = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
    if (last) return last;
  }
  return direct;
}

export const authRouter = Router();

authRouter.get('/me', (req, res) => res.json({ user: req.user }));

authRouter.post('/register', async (req, res) => {
  const ip = clientIp(req);
  if (limited('reg:' + ip, Number(process.env.REG_PER_IP_HOUR) || 100, 3600_000)) return res.status(429).json({ error: 'Too many sign-ups. Try again later.' });
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || !USERNAME_RE.test(username))
    return res.status(400).json({ error: 'Username must be 3-20 characters: letters, numbers, underscore.' });
  if (typeof password !== 'string' || password.length < 8 || password.length > 200)
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  const key = userKey(username);
  if (Object.hasOwn(db.users, key)) return res.status(409).json({ error: 'That username is taken.' });
  const { salt, hash } = await hashPassword(password);
  if (Object.hasOwn(db.users, key)) return res.status(409).json({ error: 'That username is taken.' });
  db.users[key] = { name: username, salt, hash, created: Date.now() };
  startSession(res, username);
  res.json({ user: { name: username } });
});

authRouter.post('/login', async (req, res) => {
  const ip = clientIp(req);
  // Per-IP limit is loose (many players can share one IP, e.g. a school or LAN); the real brute-force guard is per account.
  if (limited('login:' + ip, Number(process.env.LOGIN_PER_IP) || 400, 600_000)) return res.status(429).json({ error: 'Too many attempts. Wait a few minutes.' });
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || password.length > 200)
    return res.status(400).json({ error: 'Enter a username and password.' });
  if (limited('loginu:' + userKey(username), 10, 600_000)) return res.status(429).json({ error: 'Too many attempts on this account. Wait a few minutes.' });
  const rec = Object.hasOwn(db.users, userKey(username)) ? db.users[userKey(username)] : null;
  const ok = await checkPassword(password, rec || DUMMY);
  if (!rec || !ok) return res.status(401).json({ error: 'Wrong username or password.' });
  startSession(res, rec.name);
  res.json({ user: { name: rec.name } });
});

authRouter.post('/logout', (req, res) => {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) {
    delete db.sessions[sha(token)];
    save();
  }
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
  res.json({ ok: true });
});

authRouter.post('/password', requireAuth, async (req, res) => {
  const { oldPassword, newPassword } = req.body || {};
  const rec = db.users[userKey(req.user.name)];
  if (typeof oldPassword !== 'string' || typeof newPassword !== 'string' || !(await checkPassword(oldPassword, rec)))
    return res.status(401).json({ error: 'Current password is wrong.' });
  if (newPassword.length < 8 || newPassword.length > 200)
    return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  Object.assign(rec, await hashPassword(newPassword));
  // sign out everywhere else
  for (const [k, s] of Object.entries(db.sessions)) if (s.user === rec.name) delete db.sessions[k];
  startSession(res, rec.name);
  res.json({ ok: true });
});
