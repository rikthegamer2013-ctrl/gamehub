// Serves Scramjet's main file with one bug fixed, so the fix survives "npm install".
//
// The bug: pictures can list several sizes ("srcset": "a.jpg 1x, b.jpg 2x"). Scramjet splits that list at
// the wrong commas, so addresses that contain commas themselves (Poki's pictures do:
// ".../image/q=78,scq=50,width=204,.../logo.png") come out broken. Computers usually use the first
// size, which survives; phones and tablets have sharper screens, pick the "2x" one and get nothing.
// The fixed version reads the list the way browsers do: an address is everything up to a space.
//
// If a Scramjet update changes that code, the file is sent unchanged and a warning is logged.
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const BROKEN =
  'function x(e,t,r){return e.split(/ .*,/).map(e=>e.trim()).map(e=>{let[i,...n]=e.split(/\\s+/),o=(0,a.Oy)(i.trim(),t,r);return n.length>0?`${o} ${n.join(" ")}`:o}).join(", ")}';

// same name, same arguments, same helper (a.Oy = rewrite one address) as the original
const FIXED =
  'function x(e,t,r){e=String(e);let s=[],i=0,l=e.length,w=c=>c===" "||c==="\\t"||c==="\\n"||c==="\\r"||c==="\\f";' +
  'for(;i<l;){for(;i<l&&(w(e[i])||e[i]===",");)i++;if(i>=l)break;let b=i;for(;i<l&&!w(e[i]);)i++;let u=e.slice(b,i),d="";' +
  'if(u.endsWith(","))u=u.replace(/,+$/,"");else{let q=i,p=0;for(;i<l;i++){let c=e[i];if(c==="(")p++;else if(c===")"){if(p)p--}else if(c===","&&!p)break}' +
  'd=e.slice(q,i).trim().replace(/\\s+/g," ");i++}if(!u)continue;let o=(0,a.Oy)(u,t,r);s.push(d?o+" "+d:o)}return s.join(", ")}';

export { BROKEN, FIXED };

/** Express handler for /scramjet/scramjet.js. */
export function fixedScramjet(file) {
  let built = null;
  const build = () => {
    const original = fs.readFileSync(file, 'utf8');
    const at = original.indexOf(BROKEN);
    let text = original;
    if (at >= 0 && original.indexOf(BROKEN, at + 1) < 0) text = original.slice(0, at) + FIXED + original.slice(at + BROKEN.length);
    else console.warn('[scramjet-fix] Scramjet changed: the picture fix was not applied (Poki pictures may break on phones)');
    const raw = Buffer.from(text, 'utf8');
    return {
      raw,
      br: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }),
      gzip: zlib.gzipSync(raw, { level: 9 }),
      etag: `"${crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 16)}"`,
    };
  };
  return (req, res, next) => {
    try {
      built ??= build();
    } catch (e) {
      console.warn('[scramjet-fix]', e.message);
      return next(); // fall back to the normal file
    }
    const accept = String(req.headers['accept-encoding'] || '').toLowerCase();
    const enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
    const etag = enc ? `W/${built.etag.slice(0, -1)}-${enc}"` : built.etag;
    res.set({ 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding', ETag: etag });
    if (String(req.headers['if-none-match'] || '').split(',').some((t) => t.trim() === etag)) return res.status(304).end();
    const body = enc ? built[enc] : built.raw;
    if (enc) res.set('Content-Encoding', enc);
    res.set('Content-Length', String(body.length));
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}
