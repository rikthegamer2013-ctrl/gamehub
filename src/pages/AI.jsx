import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { lang } from '../i18n/index.js';
import Rich from '../components/Rich.jsx';
import Camera from '../components/Camera.jsx';

const MAX_FILES = 5;
const MAX_SIZE = 14 * 1024 * 1024;
const MAX_SIDE = 1800; // pixels; enough to read a page of a book

/** Makes photos smaller before sending (phones take 5-10 MB ones), and turns GIF, BMP… into JPEG. */
async function shrink(file) {
  if (!file.type.startsWith('image/')) return file;
  if (/^image\/(png|jpeg|webp)$/.test(file.type) && file.size < 700_000) return file;
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const w = img.naturalWidth || 800;
      const h = img.naturalHeight || 800;
      const k = Math.min(1, MAX_SIDE / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; // JPEG has no transparency
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      return (await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.86))) || file;
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return file; // e.g. iPhone HEIC photos on a PC: the AI can read those itself
  }
}

let nextId = 1;

function Attachment({ f, onRemove }) {
  return (
    <span className={`attach${f.state === 'error' ? ' bad' : ''}`}>
      {f.preview ? <img src={f.preview} alt="" /> : <span className="ic" aria-hidden="true">📄</span>}
      <span className="n">
        <span className="uname">{f.name}</span>
        {f.state === 'sending' && <small className="muted">Uploading…</small>}
        {f.state === 'error' && <small>{f.error}</small>}
        {f.kind === 'other' && <small>The AI can't read this type of file.</small>}
      </span>
      {onRemove && <button type="button" className="mini" onClick={onRemove} title="Remove">✕</button>}
    </span>
  );
}

export default function AI({ user }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]); // attached to the message being written
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [camera, setCamera] = useState(false);
  const list = useRef(null);
  const picker = useRef(null);
  const queue = useRef(Promise.resolve());
  const previews = useRef([]);
  const count = useRef(0);
  count.current = files.length;

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy]);
  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const patch = (id, p) => setFiles((fs) => fs.map((f) => (f.id === id ? { ...f, ...p } : f)));

  const addFiles = (chosen) => {
    setError('');
    const room = MAX_FILES - count.current;
    if (chosen.length > room) setError('Up to 5 files per message.');
    for (const file of [...chosen].slice(0, Math.max(0, room))) {
      count.current++;
      const id = nextId++;
      let preview = '';
      if (/^image\/(png|jpe?g|webp|gif|bmp|avif|svg\+xml)$/.test(file.type)) {
        preview = URL.createObjectURL(file);
        previews.current.push(preview);
      }
      setFiles((fs) => [...fs, { id, name: file.name || 'image', preview, state: 'sending' }]);
      // one after the other: gentler on slow connections
      queue.current = queue.current.then(async () => {
        try {
          const small = await shrink(file);
          if (small.size > MAX_SIZE) throw new Error('That file is too big (14 MB at most).');
          const r = await api.aiFile(small, file.name || 'image');
          patch(id, { state: 'ready', server: r.id, kind: r.kind });
        } catch (e) {
          patch(id, { state: 'error', error: e.message });
        }
      });
    }
  };

  const sending = files.some((f) => f.state === 'sending');
  const good = files.filter((f) => f.state === 'ready');

  const send = async (e) => {
    e.preventDefault();
    const t = text.trim();
    if ((!t && !good.length) || busy || sending) return;
    const mine = { role: 'user', content: t, files: good };
    const next = [...messages, mine];
    setMessages(next);
    setText('');
    setFiles([]);
    setError('');
    setBusy(true);
    try {
      const { reply } = await api.ai(next.slice(-20).map((m) => ({ role: m.role, content: m.content, files: m.files?.map((f) => f.server) })), lang);
      setMessages([...next, { role: 'assistant', content: reply }]);
    } catch (err) {
      // give the question back, so it can be sent again
      setMessages(messages);
      setText(t);
      setFiles(good);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="card ai"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
      }}
    >
      <div className="chat-list" ref={list}>
        {messages.length === 0 && (
          <div className="muted center">
            <p>Ask me anything: game tips, strategies, what to play next…</p>
            <p className="small">You can attach a file with 📎 or take a photo with 📷. They are sent to the AI company, so don't send private things.</p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`bubble ${m.role}`}>
            {m.files?.length > 0 && <div className="attach-row">{m.files.map((f) => <Attachment key={f.id} f={f} />)}</div>}
            {m.role === 'assistant' ? <Rich text={m.content} /> : m.content}
          </div>
        ))}
        {busy && <div className="bubble assistant muted">Thinking…</div>}
      </div>
      {!user && <p className="muted small">Guest mode: a few free questions per day. <a href="#/account">Log in</a> for more.</p>}
      {error && <p className="error small">{error}</p>}
      {files.length > 0 && (
        <div className="attach-row">
          {files.map((f) => <Attachment key={f.id} f={f} onRemove={() => setFiles((fs) => fs.filter((x) => x.id !== f.id))} />)}
        </div>
      )}
      <form className="chat-input" onSubmit={send}>
        <button type="button" className="btn tool" onClick={() => picker.current.click()} title="Attach a file">📎</button>
        <button type="button" className="btn tool" onClick={() => setCamera(true)} title="Take a photo">📷</button>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              addFiles(e.clipboardData.files);
            }
          }}
          maxLength={4000}
          placeholder="Ask the AI…"
        />
        <button className="btn primary" disabled={busy || sending}>Send</button>
        {messages.length > 0 && (
          <button type="button" className="btn" disabled={busy} onClick={() => setMessages([])}>Clear</button>
        )}
      </form>
      {camera && (
        <Camera
          onClose={() => setCamera(false)}
          onPhoto={(f) => {
            setCamera(false);
            addFiles([f]);
          }}
        />
      )}
    </div>
  );
}
