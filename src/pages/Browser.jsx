import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { getScramjet, frameUrl, setupFrame, liteMode, setLiteMode, adblockOn, setAdblock } from '../scramjet.js';
import { enterNative } from '../immersive.js';

const MAX_TABS = 6;
const SHORTCUTS = [
  { name: 'Wikipedia', url: 'https://www.wikipedia.org', icon: 'W' },
  { name: 'YouTube', url: 'https://m.youtube.com', icon: '▶' },
  { name: 'DuckDuckGo', url: 'https://duckduckgo.com', icon: '🦆' },
  { name: 'Poki', url: 'https://poki.com', icon: '🎮' },
  { name: 'CrazyGames', url: 'https://www.crazygames.com', icon: '🕹️' },
  { name: 'Coolmath Games', url: 'https://www.coolmathgames.com', icon: '➗' },
  { name: 'Minecraft', url: 'https://www.minecraft.net', icon: '⛏️' },
  { name: 'Scratch', url: 'https://scratch.mit.edu', icon: '🐱' },
];

const enc = (s) =>
  btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// full: the Scramjet browser, which can run a search engine's own page; simple: the old proxy
function normalize(input, full) {
  // phone keyboards like to add spaces and a final dot
  const t = input.trim().replace(/\.$/, '');
  if (!t) return '';
  if (/^https?:\/\//i.test(t)) return t;
  if (!/\s/.test(t) && /^[^\s/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(t)) return 'https://' + t;
  return (full ? 'https://duckduckgo.com/?q=' : 'https://html.duckduckgo.com/html/?q=') + encodeURIComponent(t);
}

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

const SIMPLE_KEY = 'gh_browser_simple';
function simpleChosen() {
  try {
    return localStorage.getItem(SIMPLE_KEY) === '1';
  } catch {
    return false;
  }
}
function switchEngine(simple) {
  try {
    if (simple) localStorage.setItem(SIMPLE_KEY, '1');
    else localStorage.removeItem(SIMPLE_KEY);
  } catch {}
  location.reload();
}

let nextTab = 1;
const newTab = () => ({ id: nextTab++, url: '', title: '', icon: '', loading: false, started: false, home: true, src: '', visit: 0 });

export default function Browser() {
  const [token, setToken] = useState(null);
  const [engine, setEngine] = useState('loading'); // loading | full | simple
  const [error, setError] = useState('');
  const [tabs, setTabs] = useState(() => [newTab()]);
  const [active, setActive] = useState(() => tabs[0].id);
  const [draft, setDraft] = useState(null); // text in the address bar while typing
  const [homeQuery, setHomeQuery] = useState('');
  const [bfull, setBfull] = useState(false);
  const [blockAds, setBlockAds] = useState(adblockOn);
  const [lite, setLite] = useState(liteMode);
  const [blocked, setBlocked] = useState(0);
  const ctrl = useRef(null); // Scramjet controller
  const engineRef = useRef('loading');
  const store = useRef(new Map()); // tab id -> { el, frame, pending, hist, ref }

  const full = engine === 'full';
  const ready = !!token && engine !== 'loading';
  const tab = tabs.find((t) => t.id === active) || tabs[0];

  const data = (id) => {
    let d = store.current.get(id);
    if (!d) {
      d = { el: null, frame: null, pending: null, hist: [], ref: null };
      store.current.set(id, d);
    }
    return d;
  };
  const patch = (id, p) => setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, ...(typeof p === 'function' ? p(t) : p) } : t)));

  useEffect(() => {
    let cancelled = false;
    const get = () =>
      api
        .proxyToken()
        .then((r) => !cancelled && setToken(r.token))
        .catch((e) => !cancelled && setError(e.message));
    get();
    const id = setInterval(get, 60 * 60 * 1000); // refresh hourly (tokens last 2h)
    (simpleChosen() ? Promise.resolve(null) : getScramjet()).then((c) => {
      if (cancelled) return;
      ctrl.current = c;
      engineRef.current = c ? 'full' : 'simple';
      setEngine(engineRef.current);
    });
    return () => {
      cancelled = true;
      clearInterval(id);
      // forget this page's frames, so the engine doesn't keep them alive
      if (ctrl.current) ctrl.current.frames = ctrl.current.frames.filter((f) => ![...store.current.values()].some((d) => d.frame === f));
    };
  }, []);

  // one stable ref callback per tab: hooks the engine onto the tab's frame when it appears
  const attach = (id) => {
    const d = data(id);
    d.ref ??= (el) => {
      if (!el) return void (d.el = null);
      d.el = el;
      if (engineRef.current === 'full' && !d.frame) {
        d.frame = ctrl.current.createFrame(el);
        setupFrame(d.frame);
      }
      if (d.frame && d.pending) {
        const u = d.pending;
        d.pending = null;
        d.frame.go(u);
      }
    };
    return d.ref;
  };

  // full browser: sites change page without reloading, so read each tab's address, title and icon
  useEffect(() => {
    if (!full) return;
    const id = setInterval(() => {
      for (const t of tabs) {
        const d = store.current.get(t.id);
        if (!d?.frame || !t.started) continue;
        const url = frameUrl(d.frame);
        let title = '';
        let icon = '';
        try {
          const doc = d.el.contentDocument;
          title = doc?.title || '';
          icon = doc?.querySelector('link[rel~="icon"]')?.href || '';
        } catch {}
        if ((url && url !== t.url) || title !== t.title || icon !== t.icon) patch(t.id, { url: url || t.url, title, icon });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [full, tabs]);

  // the service worker reports blocked ads and trackers
  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;
    const onMsg = (e) => {
      if (e.data?.type === 'gh-blocked' && Number.isFinite(e.data.add)) setBlocked((n) => n + e.data.add);
    };
    sw.addEventListener('message', onMsg);
    return () => sw.removeEventListener('message', onMsg);
  }, []);

  const toggleAds = () => {
    setAdblock(!blockAds);
    setBlockAds(!blockAds);
  };
  const toggleLite = () => {
    setLiteMode(!lite);
    setLite(!lite);
  };

  // simple browser: the proxied page reports where it is
  useEffect(() => {
    const onMsg = (e) => {
      if (engine !== 'simple' || !e.data?.ghProxy) return;
      const entry = [...store.current.entries()].find(([, d]) => d.el && d.el.contentWindow === e.source);
      if (!entry) return;
      const [id, d] = entry;
      const url = String(e.data.url);
      if (d.hist[d.hist.length - 1] !== url) d.hist.push(url);
      patch(id, { url, title: String(e.data.title || ''), loading: false });
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [engine]);

  const open = (url, id = tab.id) => {
    if (!url || !ready) return;
    const d = data(id);
    if (full) {
      if (d.frame) d.frame.go(url);
      else d.pending = url;
      patch(id, { url, started: true, home: false, loading: true });
    } else {
      patch(id, (t) => ({ url, started: true, home: false, loading: true, src: `/p/${token}/${enc(url)}`, visit: t.visit + 1 }));
    }
  };

  const submit = (e, text) => {
    e.preventDefault();
    const url = normalize(text, full);
    if (!url) return;
    e.currentTarget.querySelector('input')?.blur(); // close the on-screen keyboard
    setDraft(null);
    setHomeQuery('');
    data(tab.id).hist = [];
    open(url);
  };

  const back = () => {
    if (tab.home && tab.started) return patch(tab.id, { home: false });
    if (!tab.started) return;
    const d = data(tab.id);
    if (full) return d.frame?.back();
    if (d.hist.length > 1) {
      d.hist.pop();
      open(d.hist.pop());
    }
  };
  const forward = () => full && tab.started && data(tab.id).frame?.forward();
  const reload = () => {
    if (!tab.started) return;
    const d = data(tab.id);
    if (tab.loading) {
      try {
        d.el?.contentWindow?.stop();
      } catch {}
      return patch(tab.id, { loading: false });
    }
    patch(tab.id, { loading: true, home: false });
    if (full) d.frame?.reload();
    else if (d.hist.length) open(d.hist[d.hist.length - 1]);
    else open(tab.url);
  };
  const home = () => patch(tab.id, { home: true });

  const addTab = () => {
    if (tabs.length >= MAX_TABS) return;
    const t = newTab();
    setTabs((ts) => [...ts, t]);
    setActive(t.id);
    setDraft(null);
  };
  const closeTab = (id) => {
    const d = store.current.get(id);
    if (d?.frame && ctrl.current) ctrl.current.frames = ctrl.current.frames.filter((f) => f !== d.frame);
    store.current.delete(id);
    const left = tabs.filter((t) => t.id !== id);
    if (!left.length) {
      const t = newTab();
      setTabs([t]);
      setActive(t.id);
    } else {
      setTabs(left);
      if (id === active) setActive(left[Math.max(0, tabs.findIndex((t) => t.id === id) - 1)].id);
    }
    setDraft(null);
  };

  const toggleFull = () => {
    setBfull((f) => {
      if (!f) enterNative();
      else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      return !f;
    });
  };
  useEffect(() => {
    document.body.classList.toggle('immersive', bfull);
    return () => document.body.classList.remove('immersive');
  }, [bfull]);

  const shown = draft ?? (tab.home ? '' : tab.url);
  const secure = /^https:/i.test(tab.url);

  return (
    <div className={`browser${bfull ? ' bfull' : ''}`}>
      <div className="b-tabs" role="tablist">
        {tabs.map((t) => (
          <div key={t.id} role="tab" aria-selected={t.id === active} className={`b-tab${t.id === active ? ' on' : ''}`} onClick={() => { setActive(t.id); setDraft(null); }}>
            {t.icon && full ? <img src={t.icon} alt="" onError={(e) => (e.currentTarget.style.display = 'none')} /> : <span className="fav">{t.loading ? '⏳' : '🌐'}</span>}
            <span className="t">{t.home || !t.started ? 'New tab' : t.title || hostOf(t.url) || 'Loading…'}</span>
            <button className="x" title="Close tab" onClick={(e) => { e.stopPropagation(); closeTab(t.id); }}>✕</button>
          </div>
        ))}
        <button className="b-new" onClick={addTab} disabled={tabs.length >= MAX_TABS} title="New tab">＋</button>
      </div>

      <form className="b-bar" onSubmit={(e) => submit(e, shown)}>
        <button type="button" className="b-ico" onClick={back} disabled={!tab.started} title="Back">←</button>
        {full && <button type="button" className="b-ico b-fwd" onClick={forward} disabled={!tab.started} title="Forward">→</button>}
        <button type="button" className="b-ico" onClick={reload} disabled={!tab.started} title={tab.loading ? 'Stop' : 'Reload'}>{tab.loading ? '✕' : '⟳'}</button>
        <button type="button" className="b-ico b-homebtn" onClick={home} title="Home">⌂</button>
        <label className="b-omni">
          <span className="b-lock" aria-hidden="true">{draft !== null || tab.home || !tab.url ? '🔍' : secure ? '🔒' : '⚠️'}</span>
          <input
            value={shown}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => { setDraft(shown); const el = e.currentTarget; setTimeout(() => el.select(), 0); }}
            onBlur={() => setDraft(null)}
            placeholder="Search or enter a website address"
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            inputMode="search"
            enterKeyHint="go"
            disabled={!ready}
          />
        </label>
        {full && blockAds && blocked > 0 && (
          <span className="b-shield" title="Ads and trackers blocked">🛡️ {blocked > 999 ? '999+' : blocked}</span>
        )}
        <button type="button" className="b-ico" onClick={toggleFull} title={bfull ? 'Exit fullscreen' : 'Fullscreen'}>{bfull ? '✕' : '⛶'}</button>
        {tab.loading && !tab.home && <span className="b-progress" />}
      </form>

      {error && <p className="error b-err">{error}</p>}

      <div className="b-view">
        {tabs.map((t) =>
          !t.started ? null : full ? (
            <iframe
              key={t.id}
              ref={attach(t.id)}
              hidden={t.id !== active || t.home}
              onLoad={() => patch(t.id, { loading: false })}
              title={t.title || 'Browser'}
              // websites run on GameHub's own address: never let them use the camera permission given for AI photos
              allow="fullscreen; autoplay; clipboard-write; gamepad; camera 'none'; microphone 'none'; geolocation 'none'"
              allowFullScreen
            />
          ) : (
            <iframe
              key={`${t.id}-${t.visit}`}
              ref={attach(t.id)}
              src={t.src}
              hidden={t.id !== active || t.home}
              onLoad={() => patch(t.id, { loading: false })}
              title={t.title || 'Proxy browser'}
              // No iframe "sandbox" attribute on purpose: the server sends the same sandbox as a
              // Content-Security-Policy header on every proxied page (see server/proxy.js), which
              // keeps proxied scripts away from this site's cookies and API.
              referrerPolicy="no-referrer"
            />
          ),
        )}

        {(tab.home || !tab.started) && (
          <div className="b-home">
            <h2>🌐 <span className="grad">GameHub</span> Browser</h2>
            <form className="b-search" onSubmit={(e) => submit(e, homeQuery)}>
              <span aria-hidden="true">🔍</span>
              <input
                value={homeQuery}
                onChange={(e) => setHomeQuery(e.target.value)}
                placeholder="Search or enter a website address"
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                inputMode="search"
                enterKeyHint="search"
                disabled={!ready}
              />
            </form>
            <div className="b-tiles">
              {SHORTCUTS.map((s) => (
                <button key={s.name} className="b-tile" disabled={!ready} onClick={() => { data(tab.id).hist = []; open(s.url); }}>
                  <span className="ic">{s.icon}</span>
                  <span>{s.name}</span>
                </button>
              ))}
            </div>
            <p className="muted small center">
              {engine === 'loading'
                ? 'Starting the browser…'
                : full
                  ? 'Pages load through this server, so sites see its address instead of yours. Logins, video and heavy sites may still not work everywhere. 18+ sites are blocked.'
                  : 'Simple mode: works best on simple sites. 18+ sites are blocked.'}
            </p>
            {engine === 'full' && (
              <div className="b-opts">
                <label className="b-switch">
                  <input type="checkbox" checked={blockAds} onChange={toggleAds} />
                  <span>
                    <b>🛡️ Block ads and trackers</b>
                    <small className="muted">Pages load faster. Turn off if a site won't work.</small>
                  </span>
                </label>
                <label className="b-switch">
                  <input type="checkbox" checked={lite} onChange={toggleLite} />
                  <span>
                    <b>⚡ Light mode</b>
                    <small className="muted">Asks sites for their mobile version, which is much faster on tablets. Applies to pages you open next.</small>
                  </span>
                </label>
              </div>
            )}
            {engine === 'full' && (
              <button className="btn small" onClick={() => switchEngine(true)}>Pages not working? Use simple mode</button>
            )}
            {engine === 'simple' && simpleChosen() && (
              <button className="btn small" onClick={() => switchEngine(false)}>Use full mode</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
