import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { lang } from '../i18n/index.js';
import { EMOJI, emojiChar } from '../gifs.js';

let keyRequest = null;
const getKey = () => (keyRequest ??= api.gifKey().then((r) => r.key).catch(() => ((keyRequest = null), '')));

/** The panel above the chat box. onPick gets { p, id, w, h } (see gifs.js). */
export default function GifPicker({ onPick, onClose }) {
  const [q, setQ] = useState('');
  const [key, setKey] = useState('');
  const [found, setFound] = useState([]);
  const [state, setState] = useState('');

  useEffect(() => {
    let gone = false;
    getKey().then((k) => !gone && setKey(k));
    return () => {
      gone = true;
    };
  }, []);

  // search GIPHY a moment after the last key press; with nothing typed, show what is popular
  useEffect(() => {
    if (!key) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      setState('Loading…');
      const text = q.trim().slice(0, 50);
      const params = new URLSearchParams({ api_key: key, limit: '24', rating: 'g' }); // g = for everyone
      if (text) {
        params.set('q', text);
        params.set('lang', lang);
      }
      try {
        const r = await fetch(`https://api.giphy.com/v1/gifs/${text ? 'search' : 'trending'}?${params}`, { signal: stop.signal, referrerPolicy: 'no-referrer' });
        if (!r.ok) throw new Error(String(r.status));
        const list = (await r.json()).data
          .map((g) => ({ id: g.id, title: g.title, small: g.images?.fixed_height_small?.webp || g.images?.fixed_height_small?.url, w: Number(g.images?.fixed_height?.width), h: Number(g.images?.fixed_height?.height) }))
          .filter((g) => /^https:\/\/[\w.-]+\.giphy\.com\//.test(g.small || ''));
        setFound(list);
        setState(list.length ? '' : 'No GIFs found.');
      } catch (e) {
        if (e.name === 'AbortError') return;
        setFound([]);
        setState("Couldn't load GIFs right now.");
      }
    }, q ? 450 : 0);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [q, key]);

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const emoji = Object.keys(EMOJI).filter((id) => words.every((w) => EMOJI[id].includes(w)));

  return (
    <div className="gif-panel">
      <div className="gif-top">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search GIFs…" maxLength={50} autoComplete="off" />
        <button type="button" className="mini" onClick={onClose} title="Close">✕</button>
      </div>
      <div className="gif-scroll">
        {emoji.length > 0 && (
          <div className={`gif-emoji${key ? ' row' : ''}`} data-noi18n>
            {emoji.map((id) => (
              <button type="button" key={id} onClick={() => onPick({ p: 'e', id })}>{emojiChar(id)}</button>
            ))}
          </div>
        )}
        {!key && emoji.length === 0 && <p className="muted small center">No GIFs found.</p>}
        {key && state && <p className="muted small center">{state}</p>}
        {found.length > 0 && (
          <div className="gif-grid">
            {found.map((g) => (
              <button type="button" key={g.id} onClick={() => onPick({ p: 'g', id: g.id, w: g.w, h: g.h })}>
                <img src={g.small} alt={g.title || 'GIF'} loading="lazy" referrerPolicy="no-referrer" />
              </button>
            ))}
          </div>
        )}
      </div>
      {key && <p className="muted small gif-by" data-noi18n>Powered by GIPHY</p>}
    </div>
  );
}
