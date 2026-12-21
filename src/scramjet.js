// Starts the Scramjet browser engine once per page load: a service worker catches the browser
// frame's requests, the controller rewrites pages, and the epoxy transport sends the traffic,
// encrypted, through this site's /wisp/ tunnel. Returns null where it can't run (old browser,
// private mode, plain http), so the Browser page can fall back to the simple proxy.

const PREFIX = '/~/sj/';
let started = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-sj="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.dataset.sj = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('could not load ' + src));
    document.head.appendChild(s);
  });
}

const timeout = (p, ms) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), ms))]);

export function scramjetSupported() {
  return window.isSecureContext && 'serviceWorker' in navigator && typeof MessageChannel === 'function';
}

async function start() {
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const sw = reg.active || reg.waiting || reg.installing;
  if (!sw) throw new Error('no service worker');
  if (sw.state !== 'activated') {
    await new Promise((resolve) => {
      const check = () => sw.state === 'activated' && resolve();
      sw.addEventListener('statechange', check);
      check();
    });
  }

  await loadScript('/scramjet/scramjet.js');
  await loadScript('/controller/controller.api.js');
  await loadScript('/epoxy/index.js');
  const Epoxy = window.EpoxyTransport?.default || window.EpoxyTransport;
  if (typeof Epoxy !== 'function') throw new Error('epoxy transport missing');

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const transport = new Epoxy({ wisp: `${proto}//${location.host}/wisp/` });
  const controller = new window.$scramjetController.Controller({
    serviceworker: sw,
    transport,
    config: { prefix: PREFIX },
    // source maps keep a second copy of every script; on big sites (YouTube) that runs out of memory.
    // The debug options are off too: they add work to every script, which phones feel most.
    scramjetConfig: { flags: { sourcemaps: false, captureErrors: false, debugTrampolines: false, debugSourceURL: false, rewriterLogs: false } },
  });
  await controller.wait();
  warmUp(transport);
  sw.postMessage({ type: 'gh-adblock', on: adblockOn() }); // the worker may have been reset
  return controller;
}

// Starting the encryption engine takes almost a second on a phone. Start it now, while the visitor
// is still typing, instead of on the first page. init() is wrapped so it can only run once.
function warmUp(transport) {
  if (typeof transport.init !== 'function') return;
  const realInit = transport.init.bind(transport);
  let starting = null;
  transport.init = () =>
    (starting ??= realInit().catch((e) => {
      starting = null; // let the next page try again
      throw e;
    }));
  transport.init().catch(() => {});
}

/** The Scramjet controller, or null if this browser can't run it. */
export function getScramjet() {
  if (!scramjetSupported()) return Promise.resolve(null);
  started ??= timeout(start(), 20000).catch((e) => {
    console.warn('Scramjet browser unavailable, using the simple one:', e);
    return null;
  });
  return started;
}

/** Real address of the page shown in a Scramjet frame, or '' */
export function frameUrl(frame) {
  try {
    const href = frame.element.contentWindow.location.href;
    const base = location.origin + frame.prefix;
    if (!href.startsWith(base)) return '';
    // Scramjet's own bookkeeping ($rfp, $io, ...) is not part of the real address. It is not always
    // added cleanly ("page&$io=...", "&ra=m?$io=..."), so it is cut out of the text.
    const clean = decodeURIComponent(href.slice(base.length))
      .replace(/([?&])\$[a-z]+=[^&#]*/gi, (_m, sep) => (sep === '?' ? '?' : ''))
      .replace(/\?&/, '?')
      .replace(/\?(?=#|$)/, '');
    return new URL(clean).href;
  } catch {
    return '';
  }
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Desktop YouTube's video player freezes the whole tab inside Scramjet; the mobile site works,
// so YouTube is always asked for its mobile site.
const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

// ------------------------------------------------------------------ settings
// Light mode: ask every site for its mobile version, which has far less code to rewrite and run.
// Phones already get mobile sites; this matters for tablets, which Chrome presents as desktops.
// On by default on touch screens, off on computers.
const LITE_KEY = 'gh_browser_lite';
const ADBLOCK_KEY = 'gh_browser_adblock';
const touchScreen = () => window.matchMedia?.('(pointer: coarse)').matches === true;
const readFlag = (key, fallback) => {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
};
const writeFlag = (key, on) => {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {}
};

export const liteMode = () => readFlag(LITE_KEY, touchScreen());
export const setLiteMode = (on) => writeFlag(LITE_KEY, on);

export const adblockOn = () => readFlag(ADBLOCK_KEY, true);
/** Turns ad and tracker blocking on or off (the blocking happens in the service worker). */
export function setAdblock(on) {
  writeFlag(ADBLOCK_KEY, on);
  navigator.serviceWorker?.ready.then((r) => r.active?.postMessage({ type: 'gh-adblock', on })).catch(() => {});
}

const phoneAgent = () => /Mobile|iPhone|iPod/i.test(navigator.userAgent);

/** Adds GameHub's tweaks to a Scramjet frame: friendly error pages and mobile sites. */
export function setupFrame(frame) {
  window.$scramjet.Tap.tap(frame.hooks.fetch.request, (_ctx, props) => {
    const youtube = /(^|\.)youtube\.com$/i.test(props.url?.hostname || '');
    // phones already ask for mobile sites with their own User-Agent (only YouTube is forced always)
    if (!youtube && (phoneAgent() || !liteMode())) return;
    const headers = (props.init.headers || []).filter(([k]) => !/^(user-agent|sec-ch-ua.*)$/i.test(k));
    headers.push(['User-Agent', MOBILE_UA], ['Sec-CH-UA-Mobile', '?1']);
    props.init.headers = headers;
  });
  addErrorPage(frame);
}

/** Shows a friendly page in the frame when a page can't be opened (blocked, offline, broken). */
function addErrorPage(frame) {
  window.$scramjet.Tap.tap(frame.hooks.error.request, async (ctx, props) => {
    const dest = ctx.rawrequest?.destination;
    if (dest !== 'document' && dest !== 'iframe') return;
    let host = '';
    try {
      const raw = new URL(ctx.rawrequest.rawUrl).pathname;
      if (raw.startsWith(frame.prefix)) host = new URL(decodeURIComponent(raw.slice(frame.prefix.length))).hostname;
    } catch {}
    let blocked = false;
    if (host) {
      try {
        const r = await fetch('/api/proxy/blocked?host=' + encodeURIComponent(host));
        blocked = (await r.json()).blocked === true;
      } catch {}
    }
    const title = blocked ? '18+ sites are blocked.' : "Couldn't open that page";
    const msg = blocked
      ? 'This site is not allowed on GameHub.'
      : 'The site may be down, or it may not work in this browser. Go back and try another link.';
    props.suppressError = true;
    props.setResponse = {
      status: blocked ? 403 : 502,
      statusText: blocked ? 'Forbidden' : 'Bad Gateway',
      headers: [['Content-Type', 'text/html; charset=utf-8']],
      body: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;background:#0f1020;color:#e8e8ff;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center;max-width:420px;padding:16px"><h2>${esc(title)}</h2><p style="opacity:.8">${esc(msg)}</p>${host ? `<p style="opacity:.5">${esc(host)}</p>` : ''}</div>`,
    };
  });
}
