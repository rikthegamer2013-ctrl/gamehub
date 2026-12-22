import { useEffect, useRef, useState } from 'react';
import GifPicker from '../components/GifPicker.jsx';
import { cleanGif, emojiChar, gifUrl } from '../gifs.js';

const fmt = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const EMPTY = { friends: [], incoming: [], outgoing: [], blocked: [], unread: {} };

function Gif({ gif }) {
  const [failed, setFailed] = useState(false);
  const g = cleanGif(gif);
  if (!g) return null;
  // where the picture can't load (blocked network), an emoji still says the same thing
  if (failed) return g.p === 'e' ? <span className="gif-fallback">{emojiChar(g.id)}</span> : <span className="muted small">[GIF]</span>;
  const style = g.p === 'g' ? { aspectRatio: `${g.w} / ${g.h}` } : undefined; // keeps the space while it loads
  return <img className={`gif ${g.p}`} style={style} src={gifUrl(g)} alt="GIF" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

export default function Chat({ user }) {
  const [messages, setMessages] = useState([]);
  const [online, setOnline] = useState([]);
  const [social, setSocial] = useState(EMPTY);
  const [peer, setPeer] = useState(null); // null = lobby, otherwise a friend's name
  const [dms, setDms] = useState([]);
  const [status, setStatus] = useState('connecting');
  const [text, setText] = useState('');
  const [add, setAdd] = useState('');
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState(false);
  const ws = useRef(null);
  const list = useRef(null);
  const peerRef = useRef(null);
  peerRef.current = peer;

  const send = (o) => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(o));
  const friend = (action, name) => send({ type: 'friend', action, user: name });

  useEffect(() => {
    let closed = false;
    let retry = 0;
    let timer;
    let noteTimer;
    const connect = () => {
      setStatus('connecting');
      const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      ws.current = s;
      s.onopen = () => {
        retry = 0;
        setStatus('online');
        if (peerRef.current) s.send(JSON.stringify({ type: 'dmopen', with: peerRef.current }));
      };
      s.onmessage = (e) => {
        const d = JSON.parse(e.data);
        if (d.type === 'history') setMessages(d.messages);
        else if (d.type === 'msg') setMessages((m) => [...m.slice(-199), d.message]);
        else if (d.type === 'online') setOnline(d.users);
        else if (d.type === 'social') {
          setSocial(d);
          // no longer friends (removed or blocked): leave the conversation
          if (peerRef.current && !d.friends.includes(peerRef.current)) setPeer(null);
        } else if (d.type === 'dmhistory') {
          if (d.with === peerRef.current) setDms(d.messages);
        } else if (d.type === 'dm') {
          if (d.with === peerRef.current) {
            setDms((m) => [...m.slice(-199), d.message]);
            if (d.message.user !== user.name) s.send(JSON.stringify({ type: 'dmopen', with: d.with }));
          }
        } else if (d.type === 'error' || d.type === 'note') {
          setNote(d.error || d.text);
          clearTimeout(noteTimer);
          noteTimer = setTimeout(() => setNote(''), 3000);
        }
      };
      s.onclose = () => {
        if (closed) return;
        setStatus('offline');
        timer = setTimeout(connect, Math.min(10000, 1000 * 2 ** retry++));
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      clearTimeout(noteTimer);
      ws.current?.close();
    };
  }, [user.name]);

  const shown = peer ? dms : messages.filter((m) => !social.blocked.includes(m.user));

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shown.length, peer]);

  const openDm = (name) => {
    setDms([]);
    setPeer(name);
    peerRef.current = name;
    send({ type: 'dmopen', with: name });
  };

  const submit = (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || ws.current?.readyState !== 1) return;
    send(peer ? { type: 'dm', to: peer, text: t } : { type: 'msg', text: t });
    setText('');
  };

  const sendGif = (gif) => {
    send(peer ? { type: 'dm', to: peer, gif } : { type: 'msg', gif });
    setPicking(false);
  };

  const others = online.filter((u) => u !== user.name);

  return (
    <div className="chat">
      <div className="card chat-main">
        <div className="chat-head">
          {peer ? (
            <span>
              <button className="mini" onClick={() => setPeer(null)} title="Back to lobby chat">←</button> <b className="uname">@ {peer}</b>
            </span>
          ) : (
            <b># lobby</b>
          )}
          {peer ? (
            <span>
              <button className="mini" onClick={() => friend('remove', peer)}>Remove friend</button>{' '}
              <button className="mini" onClick={() => friend('block', peer)}>Block</button>
            </span>
          ) : (
            <span className={`dot ${status}`}>{status}</span>
          )}
        </div>
        {peer && <p className="muted small">Only you and your friend see these in the site. The site owner can access stored messages.</p>}
        <div className="chat-list" ref={list}>
          {shown.length === 0 && <p className="muted center">{peer ? 'Say hi to your friend 👋' : 'No messages yet. Say hi 👋'}</p>}
          {shown.map((m) => (
            <div key={m.id} className={`msg${m.user === user.name ? ' mine' : ''}`}>
              <span className="who">{m.user}</span> <span className="time">{fmt(m.ts)}</span>
              <div className="body">{m.gif ? <Gif gif={m.gif} /> : m.text}</div>
            </div>
          ))}
        </div>
        {note && <p className="error small">{note}</p>}
        {picking && <GifPicker onPick={sendGif} onClose={() => setPicking(false)} />}
        <form className="chat-input" onSubmit={submit}>
          <button type="button" className="btn tool" onClick={() => setPicking(!picking)} title="Send a GIF" aria-expanded={picking} data-noi18n>GIF</button>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Type a message…" />
          <button className="btn primary" disabled={status !== 'online'}>Send</button>
        </form>
      </div>

      <aside className="card chat-side">
        {social.incoming.length > 0 && (
          <>
            <b>Friend requests</b>
            <ul>
              {social.incoming.map((u) => (
                <li key={u}>
                  <span className="uname">{u}</span>
                  <button className="mini" onClick={() => friend('accept', u)}>Accept</button>
                  <button className="mini" onClick={() => friend('decline', u)}>Decline</button>
                  <button className="mini" onClick={() => friend('block', u)}>Block</button>
                </li>
              ))}
            </ul>
          </>
        )}

        <b>Friends</b>
        <ul>
          {social.friends.map((u) => (
            <li key={u}>
              <span>{online.includes(u) ? '🟢' : '⚪'}</span>
              <button className="mini open" onClick={() => openDm(u)}>
                <span className="uname">{u}</span> {social.unread[u] > 0 && u !== peer && <span className="unread">{social.unread[u]}</span>}
              </button>
            </li>
          ))}
        </ul>
        {social.friends.length === 0 && <p className="muted small">No friends yet. Add someone by name, or press + next to a player.</p>}
        <form
          className="add-friend"
          onSubmit={(e) => {
            e.preventDefault();
            if (add.trim()) friend('request', add.trim());
            setAdd('');
          }}
        >
          <input value={add} maxLength={20} onChange={(e) => setAdd(e.target.value)} placeholder="Add a friend by username" />
          <button className="mini">Add friend</button>
        </form>

        <h4>Online ({online.length})</h4>
        <ul>
          {others.map((u) => (
            <li key={u}>
              <span>🟢</span>
              <span className="uname">{u}</span>
              {social.outgoing.includes(u) ? (
                <span className="muted small">pending</span>
              ) : (
                !social.friends.includes(u) &&
                !social.blocked.includes(u) && (
                  <>
                    <button className="mini" onClick={() => friend('request', u)} title="Add friend">+</button>
                    <button className="mini" onClick={() => friend('block', u)} title="Block">⛔</button>
                  </>
                )
              )}
            </li>
          ))}
        </ul>

        {social.blocked.length > 0 && (
          <>
            <h4>Blocked</h4>
            <ul>
              {social.blocked.map((u) => (
                <li key={u}>
                  <span className="uname">{u}</span>
                  <button className="mini" onClick={() => friend('unblock', u)}>Unblock</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
    </div>
  );
}
