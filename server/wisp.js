// Tunnel for the Scramjet browser (Wisp protocol over a WebSocket at /wisp/).
// The visitor's browser does the page loading and the encryption; this server only opens the
// connections it asks for. Safeguards:
//  - only logged-in users, and only from this site's own pages
//  - every host name is looked up through the 18+ filter (family DNS + safe search), and
//    connecting to a bare IP address is refused, so the filter cannot be skipped
//  - no private / home-network addresses, no UDP, web ports only
import { server as wisp, logging } from '@mercuryworkshop/wisp-js/server';
import { userFromCookieHeader, limited } from './auth.js';
import { wispResolve } from './filter.js';

Object.assign(wisp.options, {
  dns_method: wispResolve,
  allow_direct_ip: false,
  allow_private_ips: false,
  allow_loopback_ips: false,
  allow_udp_streams: false,
  port_whitelist: [80, 443, 8080, 8443],
  stream_limit_total: 200,
  stream_limit_per_host: 60,
  parse_real_ip: false,
  dns_ttl: 300,
});
// don't fill the server window with every site visited (WISP_DEBUG=1 in .env shows refused connections)
logging.set_level(process.env.WISP_DEBUG === '1' ? logging.WARN : logging.ERROR);

export function attachWisp(server) {
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/wisp/') return;
    const origin = req.headers.origin;
    let ok = false;
    try {
      ok = !!origin && new URL(origin).host === req.headers.host;
    } catch {}
    const user = ok && userFromCookieHeader(req.headers.cookie);
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return socket.destroy();
    }
    // one browser tab opens one or two of these; this only stops runaway scripts
    if (limited('wisp:' + user.name.toLowerCase(), 120, 10 * 60 * 1000)) {
      socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
      return socket.destroy();
    }
    wisp.routeRequest(req, socket, head);
  });
}
