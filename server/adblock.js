// Ad and tracker list for the Scramjet browser. The blocking itself happens on the visitor's device,
// in the service worker (server/static/sw.js), which answers requests to these sites with an empty
// reply: nothing is downloaded, rewritten or run, which makes pages faster on phones and saves the
// server's upload.
//
// The list is Peter Lowe's ad and tracking server list (https://pgl.yoyo.org/adservers/), downloaded
// at most once a day and kept in data/adblock.txt, plus a few big ad networks written below so
// blocking still works if the download fails. Set ADBLOCK_LIST=off in .env to use only the built-in list.
import fs from 'node:fs';
import path from 'node:path';

const LIST_URL = 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=nohtml&showintro=0&mimetype=plaintext';
const FILE = path.resolve('data', 'adblock.txt');
const DAY = 24 * 3600 * 1000;

const BUILT_IN = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'google-analytics.com',
  'googletagservices.com', 'adservice.google.com', 'pagead2.googlesyndication.com', 'imasdk.googleapis.com',
  'amazon-adsystem.com', 'adnxs.com', 'adsrvr.org', 'criteo.com', 'criteo.net', 'taboola.com', 'outbrain.com',
  'scorecardresearch.com', 'quantserve.com', 'quantcount.com', 'moatads.com', 'rubiconproject.com',
  'pubmatic.com', 'openx.net', 'casalemedia.com', 'smartadserver.com', 'teads.tv', 'yieldmo.com',
  'adform.net', 'bidswitch.net', 'sharethrough.com', 'media.net', 'hotjar.com', 'mixpanel.com',
  'branch.io', 'app-measurement.com', 'adcolony.com', 'applovin.com', 'unityads.unity3d.com',
  'popads.net', 'popcash.net', 'propellerads.com', 'exoclick.com', 'adsterra.com', 'mgid.com', 'revcontent.com',
];

// Never blocked, even if a list contains them: sites (and their file servers) that must keep working.
const NEVER = [
  'youtube.com', 'googlevideo.com', 'ytimg.com', 'ggpht.com', 'youtube-nocookie.com', 'google.com', 'gstatic.com',
  'googleapis.com', 'googleusercontent.com', 'wikipedia.org', 'wikimedia.org', 'duckduckgo.com', 'bing.com',
  'poki.com', 'poki.io', 'poki-gdn.com', 'crazygames.com', 'coolmathgames.com', 'minecraft.net', 'scratch.mit.edu',
  'github.com', 'githubusercontent.com', 'cloudflare.com', 'jsdelivr.net', 'unpkg.com', 'microsoft.com', 'apple.com',
];

const HOST = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;
const covered = (host, list) => list.some((d) => host === d || host.endsWith('.' + d));

let current = '';

function build(downloaded) {
  const set = new Set(BUILT_IN);
  for (const line of downloaded.split(/\r?\n/)) {
    const h = line.trim().toLowerCase();
    if (HOST.test(h)) set.add(h);
  }
  // a listed address may be needed by a site that must work (e.g. imasdk.googleapis.com is an ad
  // server but sits under googleapis.com): only the exact names in BUILT_IN are kept in that case
  const keep = [...set].filter((h) => BUILT_IN.includes(h) || !covered(h, NEVER));
  current = keep.sort().join('\n') + '\n';
}

async function refresh() {
  let text = '';
  let fresh = false;
  try {
    const st = fs.statSync(FILE);
    text = fs.readFileSync(FILE, 'utf8');
    fresh = Date.now() - st.mtimeMs < DAY;
  } catch {}
  if (!fresh && process.env.ADBLOCK_LIST !== 'off') {
    try {
      const r = await fetch(LIST_URL, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'GameHub-adblock/1.0' } });
      const body = r.ok ? await r.text() : '';
      // accept it only if it really is the list (thousands of host names)
      if (body.split('\n').filter((l) => HOST.test(l.trim())).length > 500) {
        text = body;
        fs.mkdirSync(path.dirname(FILE), { recursive: true });
        fs.writeFileSync(FILE, body);
      }
    } catch {
      /* offline or the list site is down: keep the saved copy */
    }
  }
  build(text);
}

/** Starts loading the list now and refreshes it once a day. */
export function startAdblock() {
  build('');
  refresh().catch(() => {});
  setInterval(() => refresh().catch(() => {}), DAY).unref();
}

/** Express handler for GET /adblock.txt: one host name per line. */
export function adblockList(_req, res) {
  res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(current);
}
