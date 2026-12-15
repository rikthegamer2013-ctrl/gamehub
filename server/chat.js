import { WebSocketServer } from 'ws';
import crypto from 'node:crypto';
import { db, save } from './db.js';
import { userFromCookieHeader } from './auth.js';

export function attachChat(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const online = new Map(); // name -> connection count

  const broadcast = (obj) => {
    const s = JSON.stringify(obj);
    for (const c of wss.clients) if (c.readyState === 1) c.send(s);
  };
  const presence = () => broadcast({ type: 'online', users: [...online.keys()].sort() });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/ws') return; // other sockets (e.g. /ws/race) are handled elsewhere
    const origin = req.headers.origin;
    if (origin) {
      let ok = false;
      try {
        ok = new URL(origin).host === req.headers.host;
      } catch {}
      if (!ok) return socket.destroy();
    }
    const user = userFromCookieHeader(req.headers.cookie);
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.user = user.name;
      wss.emit('connection', ws);
    });
  });

  wss.on('connection', (ws) => {
    ws.alive = true;
    ws.on('pong', () => (ws.alive = true));
    online.set(ws.user, (online.get(ws.user) || 0) + 1);
    ws.send(JSON.stringify({ type: 'history', messages: db.messages.slice(-100) }));
    presence();

    let recent = [];
    ws.on('message', (raw) => {
      let m;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (m?.type !== 'msg' || typeof m.text !== 'string') return;
      const now = Date.now();
      recent = recent.filter((t) => now - t < 5000);
      if (recent.length >= 5) return ws.send(JSON.stringify({ type: 'error', error: 'You are sending too fast.' }));
      const text = m.text.replace(/\s+/g, ' ').trim().slice(0, 300);
      if (!text) return;
      recent.push(now);
      const msg = { id: crypto.randomUUID(), user: ws.user, text, ts: now };
      db.messages.push(msg);
      if (db.messages.length > 500) db.messages.splice(0, db.messages.length - 500);
      save();
      broadcast({ type: 'msg', message: msg });
    });

    ws.on('close', () => {
      const n = (online.get(ws.user) || 1) - 1;
      if (n <= 0) online.delete(ws.user);
      else online.set(ws.user, n);
      presence();
    });
  });

  setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) {
        ws.terminate();
        continue;
      }
      ws.alive = false;
      ws.ping();
    }
  }, 30_000).unref();
}

