import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

export default function AI({ user }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = useRef(null);

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy]);

  const send = async (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    const next = [...messages, { role: 'user', content: t }];
    setMessages(next);
    setText('');
    setError('');
    setBusy(true);
    try {
      const { reply } = await api.ai(next);
      setMessages([...next, { role: 'assistant', content: reply }]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card ai">
      <div className="chat-list" ref={list}>
        {messages.length === 0 && (
          <div className="muted center">
            <p>Ask me anything: game tips, strategies, what to play next…</p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`bubble ${m.role}`}>
            {m.content}
          </div>
        ))}
        {busy && <div className="bubble assistant muted">Thinking…</div>}
      </div>
      {!user && <p className="muted small">Guest mode: a few free questions per day. <a href="#/account">Log in</a> for more.</p>}
      {error && <p className="error small">{error}</p>}
      <form className="chat-input" onSubmit={send}>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} placeholder="Ask the AI…" />
        <button className="btn primary" disabled={busy}>Send</button>
        {messages.length > 0 && (
          <button type="button" className="btn" onClick={() => setMessages([])}>Clear</button>
        )}
      </form>
    </div>
  );
}
