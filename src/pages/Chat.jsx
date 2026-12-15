import { useEffect, useRef, useState } from 'react';

const fmt = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default function Chat({ user }) {
  const [messages, setMessages] = useState([]);
  const [online, setOnline] = useState([]);
  const [status, setStatus] = useState('connecting');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const ws = useRef(null);
  const list = useRef(null);

  useEffect(() => {
    let closed = false;
    let retry = 0;
    let timer;
    const connect = () => {
      setStatus('connecting');
      const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      ws.current = s;
      s.onopen = () => {
        retry = 0;
        setStatus('online');
      };
      s.onmessage = (e) => {
        const d = JSON.parse(e.data);
        if (d.type === 'history') setMessages(d.messages);
        else if (d.type === 'msg') setMessages((m) => [...m.slice(-199), d.message]);
        else if (d.type === 'online') setOnline(d.users);
        else if (d.type === 'error') {
          setNote(d.error);
          setTimeout(() => setNote(''), 3000);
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
      ws.current?.close();
    };
  }, []);

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || ws.current?.readyState !== 1) return;
    ws.current.send(JSON.stringify({ type: 'msg', text: t }));
    setText('');
  };

  return (
    <div className="chat">
      <div className="card chat-main">
        <div className="chat-head">
          <b># lobby</b>
          <span className={`dot ${status}`}>{status}</span>
        </div>
        <div className="chat-list" ref={list}>
          {messages.length === 0 && <p className="muted center">No messages yet. Say hi 👋</p>}
          {messages.map((m) => (
            <div key={m.id} className={`msg${m.user === user.name ? ' mine' : ''}`}>
              <span className="who">{m.user}</span> <span className="time">{fmt(m.ts)}</span>
              <div className="body">{m.text}</div>
            </div>
          ))}
        </div>
        {note && <p className="error small">{note}</p>}
        <form className="chat-input" onSubmit={send}>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Type a message…" />
          <button className="btn primary" disabled={status !== 'online'}>Send</button>
        </form>
      </div>
      <aside className="card chat-side">
        <b>Online ({online.length})</b>
        <ul>
          {online.map((u) => (
            <li key={u}>🟢 {u}</li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
