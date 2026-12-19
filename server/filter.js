// 18+ filter for the proxy browser.
//  1. Addresses are looked up with Cloudflare's family DNS (1.1.1.3), which answers 0.0.0.0 for adult
//     and malware sites. It keeps its own list, so there is nothing to maintain here.
//  2. A few obvious names are refused as well.
//  3. Search engines are forced into safe mode.
// It is a filter, not a guarantee: adult content on an otherwise normal site can still get through.
import dns from 'node:dns';

const resolver = new dns.Resolver({ timeout: 4000, tries: 2 });
resolver.setServers(['1.1.1.3', '1.0.0.3']);

export const BLOCKED_MSG = '18+ sites are blocked.';

const BAD_NAME = /porn|xxx|hentai|xvideos|xnxx|xhamster|redtube|onlyfans|chaturbate|stripchat|rule34|nhentai/i;
export const badName = (host) => BAD_NAME.test(host);

/** IPv4 addresses for a host, or an error if the family DNS blocks it. */
export function familyResolve(host, cb) {
  if (badName(host)) return cb(new Error(BLOCKED_MSG));
  resolver.resolve4(host, (err, addrs) => {
    if (err) return cb(err);
    if (addrs.includes('0.0.0.0')) return cb(new Error(BLOCKED_MSG));
    cb(null, addrs);
  });
}

// For the Scramjet browser (server/wisp.js) the server only sees host names, not pages, so safe search
// is forced the way schools do it: these names are looked up as the search engine's "safe" address.
const SAFE_HOSTS = [
  [/^(www\.)?google\.[a-z.]+$/, 'forcesafesearch.google.com'],
  [/^(www\.|m\.)?youtube\.com$|^youtube(i)?\.googleapis\.com$|^(www\.)?youtube-nocookie\.com$/, 'restrictmoderate.youtube.com'],
  [/^(www\.)?bing\.com$/, 'strict.bing.com'],
  [/^(www\.|html\.|lite\.|links\.)?duckduckgo\.com$/, 'safe.duckduckgo.com'],
];

/** One IPv4 address for a host, through the family DNS and safe search; throws for 18+ sites. */
export function wispResolve(hostname) {
  const host = String(hostname).toLowerCase().replace(/\.$/, '');
  const safe = SAFE_HOSTS.find(([re]) => re.test(host));
  return new Promise((resolve, reject) => {
    familyResolve(safe ? safe[1] : host, (err, addrs) => {
      if (err) return reject(err);
      if (!addrs?.length) return reject(new Error('address not resolved'));
      resolve(addrs[0]);
    });
  });
}

/** true if the family DNS or the name list blocks this host */
export function isBlockedHost(hostname) {
  return new Promise((resolve) =>
    familyResolve(String(hostname).toLowerCase(), (err) => resolve(!!err && err.message === BLOCKED_MSG)),
  );
}

const SAFE = [
  [/(^|\.)google\.[a-z.]+$/, '/search', 'safe', 'active'],
  [/(^|\.)bing\.com$/, '/', 'adlt', 'strict'],
  [/(^|\.)duckduckgo\.com$/, '/', 'kp', '1'],
  [/(^|\.)search\.yahoo\.com$/, '/', 'vm', 'r'],
];

export function forceSafeSearch(url) {
  for (const [host, path, key, value] of SAFE) {
    if (host.test(url.hostname) && url.pathname.startsWith(path)) url.searchParams.set(key, value);
  }
}
