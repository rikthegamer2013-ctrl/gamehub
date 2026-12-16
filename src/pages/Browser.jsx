import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

const enc = (s) =>
  btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function normalize(input) {
  // phone keyboards like to add spaces and a final dot
  const t = input.trim().replace(/\.$/, '');
  if (!t) return '';
  if (/^https?:\/\//i.test(t)) return t;
  if (!/\s/.test(t) && /^[^\s/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(t)) return 'https://' + t;
  return 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(t);
}

export default function Browser() {
  const [token, setToken] = useState(null);
  const [error, setError] = useState('');
  const [input, setInput] = useState('');
  const [src, setSrc] = useState('');
  const [visit, setVisit] = useState(0); // lets the same address be opened again
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState('');
  const frame = useRef(null);
  const history = useRef([]);

  useEffect(() => {
    let cancelled = false;
    const get = () =>
      api
        .proxyToken()
        .then((r) => !cancelled && setToken(r.token))
        .catch((e) => !cancelled && setError(e.message));
    get();
    const id = setInterval(get, 60 * 60 * 1000); // refresh hourly (tokens last 2h)
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    const onMsg = (e) => {
      if (e.source !== frame.current?.contentWindow || !e.data?.ghProxy) return;
      const url = String(e.data.url);
      setInput(url);
      setTitle(String(e.data.title || ''));
      const h = history.current;
      if (h[h.length - 1] !== url) h.push(url);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const open = (url) => {
    if (!url || !token) return;
    setSrc(`/p/${token}/${enc(url)}`);
    setVisit((v) => v + 1);
    setLoading(true);
  };
  const go = (e) => {
    e.preventDefault();
    const url = normalize(input);
    if (!url) return;
    e.currentTarget.querySelector('input')?.blur(); // close the on-screen keyboard
    setInput(url);
    history.current = [];
    open(url);
  };
  const back = () => {
    const h = history.current;
    if (h.length > 1) {
      h.pop();
      open(h.pop());
    }
  };
  const reload = () => {
    const h = history.current;
    if (h.length) open(h[h.length - 1]);
  };

  return (
    <div className="browser">
      <form className="card addr" onSubmit={go}>
        <button type="button" className="btn" onClick={back} title="Back">◀</button>
        <button type="button" className="btn" onClick={reload} title="Reload">⟳</button>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Search or enter a website address"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          inputMode="search"
          enterKeyHint="go"
        />
        <button className="btn primary" disabled={!token}>Go</button>
      </form>
      {error && <p className="error">{error}</p>}
      {loading && <p className="muted small">Loading…</p>}
      <div className="card viewport">
        {src ? (
          <iframe
            ref={frame}
            key={visit}
            src={src}
            onLoad={() => setLoading(false)}
            title={title || 'Proxy browser'}
            // No iframe "sandbox" attribute on purpose: the server sends the same sandbox as a
            // Content-Security-Policy header on every proxied page (see server/proxy.js), which
            // keeps proxied scripts away from this site's cookies and API.
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="muted center pad">
            <h3>🌐 Private browser</h3>
            <p>Type a search or a website address above. Pages load through this server, so sites see the server's address instead of yours.</p>
            <div className="quick">
              {['wikipedia.org', 'news.ycombinator.com', 'example.com'].map((s) => (
                <button key={s} className="btn small" disabled={!token} onClick={() => { setInput(s); history.current = []; open(normalize(s)); }}>
                  {s}
                </button>
              ))}
            </div>
            <p className="small">Works best on simple sites. Heavy apps, video streaming and sites that require login may not work.</p>
          </div>
        )}
      </div>
    </div>
  );
}
