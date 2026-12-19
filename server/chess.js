// Online chess. The server keeps the real game and checks every move with the same rules as the
// browser (src/games/chess/engine.js), so moves can't be faked.
import { WebSocketServer } from 'ws';
import crypto from 'node:crypto';
import { userFromCookieHeader } from './auth.js';
import { fromFen, toFen, makeMove, findMove, status, san } from '../src/games/chess/engine.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 200;
const rooms = new Map();
const inRoom = new Set();

const send = (ws, o) => ws?.readyState === 1 && ws.send(JSON.stringify(o));

function createRoom(priv) {
  if (rooms.size >= MAX_ROOMS) return null;
  let code;
  do {
    code = Array.from({ length: 5 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  const room = { code, priv: !!priv, seats: { w: null, b: null }, st: null, moves: [], last: null, result: null, reason: '', drawOffer: null, rematch: new Set() };
  rooms.set(code, room);
  return room;
}

const players = (room) => [room.seats.w, room.seats.b].filter(Boolean);

function push(room) {
  const s = room.st;
  for (const color of ['w', 'b']) {
    const ws = room.seats[color];
    send(ws, {
      t: 'state',
      code: room.code,
      priv: room.priv,
      you: color,
      names: { w: room.seats.w?.user || null, b: room.seats.b?.user || null },
      fen: s ? toFen(s) : null,
      check: s ? status(s).check : false,
      last: room.last,
      moves: room.moves,
      result: room.result,
      reason: room.reason,
      drawOffer: room.drawOffer,
      rematch: [...room.rematch],
      playing: !!s && !room.result,
    });
  }
}

function start(room) {
  // new game: colors swap on a rematch
  if (room.st) [room.seats.w, room.seats.b] = [room.seats.b, room.seats.w];
  for (const c of ['w', 'b']) if (room.seats[c]) room.seats[c].color = c;
  room.st = fromFen();
  room.moves = [];
  room.last = null;
  room.result = null;
  room.reason = '';
  room.drawOffer = null;
  room.rematch.clear();
}

function finish(room, result, reason) {
  room.result = result;
  room.reason = reason;
  room.drawOffer = null;
}

function join(room, ws) {
  const color = !room.seats.w ? 'w' : 'b';
  room.seats[color] = ws;
  ws.room = room;
  ws.color = color;
  inRoom.add(ws.user.toLowerCase());
  if (room.seats.w && room.seats.b) start(room);
  push(room);
}

function leave(ws) {
  const room = ws.room;
  if (!room) return;
  const color = ws.color;
  room.seats[color] = null;
  inRoom.delete(ws.user.toLowerCase());
  ws.room = null;
  if (room.st && !room.result) finish(room, color === 'w' ? '0-1' : '1-0', 'left');
  room.rematch.clear();
  // the one who stays sees the result and waits in the same room for a new opponent
  if (!players(room).length) rooms.delete(room.code);
  else push(room);
}

export function attachChess(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/ws/chess') return; // other paths are handled elsewhere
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
    let count = 0;
    let since = Date.now();
    ws.on('message', (raw) => {
      if (Date.now() - since > 1000) {
        since = Date.now();
        count = 0;
      }
      if (++count > 20) return;
      let m;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!m || typeof m.t !== 'string') return;
      const room = ws.room;
      const busy = () => {
        if (!room && !inRoom.has(ws.user.toLowerCase())) return false;
        send(ws, { t: 'err', msg: room ? 'You are already in a room.' : 'You are already in a room in another tab.' });
        return true;
      };
      switch (m.t) {
        case 'create': {
          if (busy()) return;
          const r = createRoom(m.priv);
          if (!r) return send(ws, { t: 'err', msg: 'The server is full right now, try again later.' });
          join(r, ws);
          break;
        }
        case 'join': {
          if (busy()) return;
          const r = rooms.get(String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
          if (!r) return send(ws, { t: 'err', msg: 'No room with that code.' });
          if (players(r).length >= 2) return send(ws, { t: 'err', msg: 'That room is full.' });
          join(r, ws);
          break;
        }
        case 'quick': {
          if (busy()) return;
          const r = [...rooms.values()].find((x) => !x.priv && players(x).length === 1) || createRoom(false);
          if (!r) return send(ws, { t: 'err', msg: 'The server is full right now, try again later.' });
          join(r, ws);
          break;
        }
        case 'move': {
          const st = room?.st;
          if (!st || room.result || st.turn !== ws.color) return;
          const from = Number(m.from);
          const to = Number(m.to);
          if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from > 63 || to < 0 || to > 63) return;
          const mv = findMove(st, from, to, typeof m.promo === 'string' ? m.promo : 'q');
          if (!mv) return send(ws, { t: 'err', msg: 'That move is not allowed.' });
          room.moves.push(san(st, mv));
          room.st = makeMove(st, mv);
          room.last = { from, to };
          room.drawOffer = null;
          const s = status(room.st);
          if (s.over) finish(room, s.result, s.reason);
          push(room);
          break;
        }
        case 'resign':
          if (!room?.st || room.result) return;
          finish(room, ws.color === 'w' ? '0-1' : '1-0', 'resign');
          push(room);
          break;
        case 'draw':
          if (!room?.st || room.result) return;
          if (room.drawOffer && room.drawOffer !== ws.color) finish(room, '1/2-1/2', 'agreed');
          else room.drawOffer = ws.color;
          push(room);
          break;
        case 'decline':
          if (!room?.st || !room.drawOffer || room.drawOffer === ws.color) return;
          room.drawOffer = null;
          push(room);
          break;
        case 'rematch':
          if (!room?.result || players(room).length < 2) return;
          room.rematch.add(ws.color);
          if (room.rematch.size === 2) start(room);
          push(room);
          break;
        case 'leave':
          leave(ws);
          send(ws, { t: 'left' });
          break;
        default:
      }
    });
    ws.on('close', () => leave(ws));
    ws.on('error', () => {});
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
