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
