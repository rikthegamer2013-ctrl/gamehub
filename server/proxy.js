// Server-side web proxy ("browser"). Pages are fetched by this server, so target
// sites see the server's IP, not the visitor's. Safeguards:
//  - only logged-in users get a token
//  - private / internal IP addresses are blocked (SSRF protection), re-checked
//    at connect time so DNS tricks don't work
//  - proxied pages are served with a CSP sandbox, so their scripts can never
//    touch this site's cookies or API
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import express, { Router } from 'express';
import { requireAuth, limited } from './auth.js';
import { familyResolve, badName, forceSafeSearch, BLOCKED_MSG } from './filter.js';

const MAX_REWRITE = 8 * 1024 * 1024;
const MAX_STREAM = 50 * 1024 * 1024;
const TOKEN_MS = 2 * 3600 * 1000;
const tokens = new Map(); // token -> { user, exp }

export function isPrivateIp(ip) {
  if (ip.includes(':')) {
    const l = ip.toLowerCase();
    if (l === '::' || l === '::1') return true;
    const dotted = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (dotted) return isPrivateIp(dotted[1]);
    const hex = l.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const a = parseInt(hex[1], 16);
      const b = parseInt(hex[2], 16);
      return isPrivateIp(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`);
    }
    return /^(f[cd]|fe[89ab]|ff|64:ff9b|2002:|0:)/.test(l);
  }
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function guardedLookup(hostname, options, cb) {
  if (typeof options === 'function') {
    cb = options;
    options = {};
  }
  familyResolve(hostname, (err, list) => {
    if (err) return cb(err);
    const ok = list.filter((ip) => !isPrivateIp(ip)).map((address) => ({ address, family: 4 }));
    if (!ok.length) return cb(new Error('blocked address'));
    if (options.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
}
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
const unb64 = (s) => Buffer.from(s, 'base64url').toString('utf8');

function checkTarget(u) {
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http and https addresses are supported.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) throw new Error('That address is not allowed.');
  if (badName(host)) throw new Error(BLOCKED_MSG);
  if (u.username || u.password) throw new Error('Addresses with logins are not supported.');
}

function upstream(url, { method, headers, body }) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(
      url,
      { method, headers, lookup: guardedLookup, timeout: 15_000 },
      resolve,
    );
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', reject);
    if (body?.length) req.write(body);
    req.end();
  });
}

async function fetchFollow(startUrl, method, body, reqHeaders) {
  let url = startUrl;
  for (let i = 0; i < 6; i++) {
    checkTarget(url);
    forceSafeSearch(url);
    const headers = {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      accept: reqHeaders.accept || '*/*',
      'accept-language': reqHeaders['accept-language'] || 'en-US,en;q=0.9',
      'accept-encoding': 'identity',
    };
    if (body?.length) {
      headers['content-type'] = reqHeaders['content-type'] || 'application/x-www-form-urlencoded';
      headers['content-length'] = body.length;
    }
    const res = await upstream(url, { method, headers, body });
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
      res.resume();
      url = new URL(res.headers.location, url);
      if (res.statusCode !== 307 && res.statusCode !== 308) {
        method = 'GET';
        body = undefined;
      }
      continue;
    }
    return { res, url };
  }
  throw new Error('Too many redirects.');
}

function rewriteUrl(raw, base, token) {
  const t = raw.trim();
  if (!t || t.startsWith('#') || /^(javascript:|data:|mailto:|tel:|blob:|about:)/i.test(t)) return raw;
  try {
    const abs = new URL(t, base);
    if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return raw;
    const hash = abs.hash;
    abs.hash = '';
    return `/p/${token}/${b64(abs.href)}${hash}`;
  } catch {
    return raw;
  }
}

function rewriteCss(css, base, token) {
  return css
    .replace(/url\(\s*(["']?)([^)"']+)\1\s*\)/gi, (_m, q, u) => `url(${q}${rewriteUrl(u, base, token)}${q})`)
    .replace(/@import\s+(["'])([^"']+)\1/gi, (_m, q, u) => `@import ${q}${rewriteUrl(u, base, token)}${q}`);
}

function injected(token, base) {
  // Runs inside the proxied page: routes fetch/XHR/window.open through the proxy
  // and tells the address bar which page we are on.
  return `<script>(function(){var T=${JSON.stringify(token)},B=${JSON.stringify(base)};
function enc(u){try{var a=new URL(u,B);if(a.protocol!=='http:'&&a.protocol!=='https:')return u;var h=a.hash;a.hash='';
return '/p/'+T+'/'+btoa(unescape(encodeURIComponent(a.href))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'')+h}catch(e){return u}}
function ok(u){return typeof u==='string'&&u.indexOf('/p/'+T+'/')!==0&&!/^(data:|blob:|javascript:)/i.test(u)}
var f=window.fetch;if(f)window.fetch=function(i,o){try{if(typeof i==='string'&&ok(i))i=enc(i);else if(i&&i.url&&ok(i.url))i=new Request(enc(i.url),i)}catch(e){}return f.call(this,i,o)};
var x=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){var a=[].slice.call(arguments);if(ok(String(u)))a[1]=enc(String(u));return x.apply(this,a)};
var w=window.open;window.open=function(u){var a=[].slice.call(arguments);if(u&&ok(String(u)))a[0]=enc(String(u));return w.apply(this,a)};
try{parent.postMessage({ghProxy:true,url:B,title:document.title},'*');addEventListener('load',function(){parent.postMessage({ghProxy:true,url:B,title:document.title},'*')})}catch(e){}
})();</script>`;
}

function rewriteHtml(html, base, token) {
  let out = html
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy[^>]*>/gi, '')
    .replace(/\s(?:integrity|crossorigin|nonce)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(\s(?:href|src|action|poster|data-src|formaction)\s*=\s*)("([^"]*)"|'([^']*)')/gi, (_m, pre, quoted, d, s) => {
      const q = quoted[0];
      return `${pre}${q}${rewriteUrl(d ?? s, base, token)}${q}`;
    })
    .replace(/(\s(?:href|src|action|poster|data-src|formaction)\s*=\s*)([^\s"'>][^\s>]*)/gi, (_m, pre, v) => `${pre}"${rewriteUrl(v, base, token)}"`)
    .replace(/(\s(?:srcset|data-srcset)\s*=\s*)("([^"]*)"|'([^']*)')/gi, (_m, pre, quoted, d, s) => {
      const q = quoted[0];
      const val = (d ?? s)
        .split(',')
        .map((part) => {
          const [u, ...rest] = part.trim().split(/\s+/);
          return [rewriteUrl(u, base, token), ...rest].join(' ');
        })
        .join(', ');
      return `${pre}${q}${val}${q}`;
    })
    .replace(/(content\s*=\s*["']\s*\d+\s*;\s*url=)([^"']+)/gi, (_m, pre, u) => pre + rewriteUrl(u, base, token))
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_m, a, css, c) => a + rewriteCss(css, base, token) + c)
    .replace(/(\sstyle\s*=\s*)("([^"]*)"|'([^']*)')/gi, (_m, pre, quoted, d, s) => {
      const q = quoted[0];
      return `${pre}${q}${rewriteCss(d ?? s, base, token)}${q}`;
    });
  const tag = injected(token, base);
  if (/<head[^>]*>/i.test(out)) out = out.replace(/<head[^>]*>/i, (m) => m + tag);
  else out = tag + out;
  return out;
}

function decodeBody(res) {
  const enc = (res.headers['content-encoding'] || '').toLowerCase();
  if (enc === 'gzip') return res.pipe(zlib.createGunzip());
  if (enc === 'br') return res.pipe(zlib.createBrotliDecompress());
  if (enc === 'deflate') return res.pipe(zlib.createInflate());
  return res;
}

async function readLimited(stream, max) {
  const chunks = [];
  let n = 0;
  for await (const c of stream) {
    n += c.length;
    if (n > max) throw new Error('Page is too large.');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function charsetOf(ct) {
  const m = /charset\s*=\s*["']?([\w-]+)/i.exec(ct || '');
  return m ? m[1] : 'utf-8';
}

function errorPage(msg) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
  const esc = String(msg).replace(/[&<>]/g, (c) => map[c]);
  return `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;background:#0f1020;color:#e8e8ff;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center;max-width:420px"><h2>Couldn't open that page</h2><p style="opacity:.8">${esc}</p></div>`;
}

export const proxyTokenRouter = Router();

proxyTokenRouter.post('/token', requireAuth, (req, res) => {
  const now = Date.now();
  for (const [t, v] of tokens) if (v.exp < now) tokens.delete(t);
  const token = crypto.randomBytes(18).toString('base64url');
  tokens.set(token, { user: req.user.name, exp: now + TOKEN_MS });
  res.json({ token, expiresIn: TOKEN_MS / 1000 });
});

export const proxyRouter = Router();

proxyRouter.all('/:token/:target', express.raw({ type: () => true, limit: '1mb' }), async (req, res) => {
  const t = tokens.get(req.params.token);
  res.set({
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox; frame-ancestors 'self'",
    'Cache-Control': 'private, max-age=300',
  });
  const fail = (code, msg) => res.set('Cache-Control', 'no-store').status(code).type('html').send(errorPage(msg));

  if (!t || t.exp < Date.now()) return fail(401, 'Your browsing session expired. Reload the Browser tab.');
  if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'HEAD') return fail(405, 'Unsupported request.');
  if (limited('proxy:' + t.user, 600, 60_000)) return fail(429, 'Too many requests. Slow down.');

  let target;
  try {
    target = new URL(unb64(req.params.target));
    // GET forms append their fields to our URL; carry them over to the real one
    const qi = req.originalUrl.indexOf('?');
    if (qi >= 0) target.search = req.originalUrl.slice(qi);
    checkTarget(target);
  } catch (e) {
    return fail(400, e.message || 'Bad address.');
  }

  try {
    const body = Buffer.isBuffer(req.body) && req.body.length ? req.body : undefined;
    const { res: up, url: finalUrl } = await fetchFollow(target, req.method, body, req.headers);
    const ct = up.headers['content-type'] || 'application/octet-stream';
    const isHtml = /text\/html|application\/xhtml/i.test(ct);
    const isCss = /text\/css/i.test(ct);

    if (isHtml || isCss) {
      const raw = await readLimited(decodeBody(up), MAX_REWRITE);
      let text;
      try {
        text = new TextDecoder(charsetOf(ct)).decode(raw);
      } catch {
        text = raw.toString('utf8');
      }
      const out = isHtml ? rewriteHtml(text, finalUrl.href, req.params.token) : rewriteCss(text, finalUrl.href, req.params.token);
      res.status(up.statusCode || 200).type(isHtml ? 'text/html; charset=utf-8' : 'text/css; charset=utf-8').send(out);
      return;
    }

    res.status(up.statusCode || 200);
    res.set('Content-Type', ct);
    for (const h of ['content-length', 'content-encoding', 'content-disposition', 'accept-ranges', 'content-range']) {
      if (up.headers[h]) res.set(h, up.headers[h]);
    }
    let n = 0;
    up.on('data', (c) => {
      n += c.length;
      if (n > MAX_STREAM) up.destroy();
    });
    up.on('error', () => res.destroy());
    up.pipe(res);
  } catch (e) {
    const msg = /blocked address|not allowed/.test(e.message)
      ? 'That address is not allowed.'
      : e.code === 'ENOTFOUND'
        ? 'Could not find that website.'
        : e.message || 'Request failed.';
    if (!res.headersSent) fail(502, msg);
    else res.destroy();
  }
});
