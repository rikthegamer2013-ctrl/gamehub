// Multiplayer racing: rooms (public or private by code), lobby, race start, state relay, results.
// Each player's car is simulated on their own machine; the server relays car state to the room,
// keeps the room's settings, and times the finish order (so nobody can fake their finish time).
import { WebSocketServer } from 'ws';
import crypto from 'node:crypto';
import { userFromCookieHeader } from './auth.js';
import { TRACKS } from '../src/games/racer/trackdefs.js';

const TRACK_IDS = new Set(TRACKS.map((t) => t.id));
const MAX_PLAYERS = 8;
const ROLL_MS = 6000; // rolling start length (must match the client)
const COLORS = ['#ff3b3b', '#3b8bff', '#ffd23b', '#35e070', '#ff8a2b', '#b86bff', '#2bd9d0', '#ff5fb0'];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const rooms = new Map(); // code -> room
const inRoom = new Map(); // username(lower) -> room code
let nextId = 1;

const send = (ws, obj) => {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
};
const toRoom = (room, obj, exceptId = null) => {
  const s = JSON.stringify(obj);
  for (const p of room.players.values()) if (p.id !== exceptId && p.ws.readyState === 1) p.ws.send(s);
};

function newCode() {
  for (let n = 0; n < 50; n++) {
    let c = '';
    for (let i = 0; i < 5; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
  return null;
}

function snapshot(room) {
  return {
    code: room.code,
    priv: room.priv,
    host: room.host,
    track: room.track,
    laps: room.laps,
    state: room.state,
    max: MAX_PLAYERS,
    players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color })),
  };
}
const pushRoom = (room) => toRoom(room, { t: 'room', room: snapshot(room) });

function pickColor(room) {
  const used = new Set([...room.players.values()].map((p) => p.color));
  return COLORS.find((c) => !used.has(c)) || COLORS[0];
}

function createRoom(priv, track, laps) {
  if (rooms.size >= 300) return null;
  const code = newCode();
  if (!code) return null;
  const room = {
    code,
    priv: !!priv,
    host: null,
    track: TRACK_IDS.has(track) ? track : 'apex',
    laps: Number.isInteger(laps) && laps >= 1 && laps <= 15 ? laps : 3,
    state: 'lobby',
    players: new Map(),
    startedAt: 0,
    finished: [],
    endTimer: null,
    maxTimer: null,
  };
  rooms.set(code, room);
  return room;
}

function joinRoom(room, ws) {
  const p = { id: 'p' + nextId++, name: ws.user, ws, color: pickColor(room), lastSt: null, finMs: null, lastSend: 0 };
  room.players.set(p.id, p);
  if (!room.host) room.host = p.id;
  ws.player = p;
  ws.room = room;
  inRoom.set(ws.user.toLowerCase(), room.code);
  send(ws, { t: 'joined', you: p.id });
  pushRoom(room);
  return p;
}

function endRace(room) {
  if (room.state !== 'racing') return;
  clearTimeout(room.endTimer);
  clearTimeout(room.maxTimer);
  const list = [...room.players.values()].map((p) => ({
    id: p.id,
    name: p.name,
    color: p.color,
    ms: p.finMs,
    prog: p.lastSt?.p ?? 0,
  }));
  list.sort((a, b) => {
    if (a.ms !== null && b.ms !== null) return a.ms - b.ms;
    if (a.ms !== null) return -1;
    if (b.ms !== null) return 1;
    return b.prog - a.prog;
  });
  list.forEach((r, i) => (r.pos = i + 1));
  room.state = 'lobby';
  toRoom(room, { t: 'results', list });
  pushRoom(room);
}

function leave(ws) {
  const room = ws.room;
  const p = ws.player;
  if (!room || !p) return;
  room.players.delete(p.id);
  inRoom.delete(ws.user.toLowerCase());
  ws.room = null;
  ws.player = null;
  if (room.players.size === 0) {
    clearTimeout(room.endTimer);
    clearTimeout(room.maxTimer);
    rooms.delete(room.code);
    return;
  }
  if (room.host === p.id) room.host = room.players.keys().next().value;
  pushRoom(room);
  if (room.state === 'racing' && [...room.players.values()].every((q) => q.finMs !== null)) endRace(room);
}

const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);

export function attachRace(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/ws') return; // chat handles it
    if (url.pathname === '/ws/football' || url.pathname === '/ws/fps' || url.pathname === '/ws/chess' || url.pathname === '/wisp/') return; // handled by their own modules
    if (url.pathname !== '/ws/race') return socket.destroy();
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
    ws.room = null;
    ws.player = null;
    let burst = [];

    ws.on('message', (raw) => {
      const now = Date.now();
      burst = burst.filter((t) => now - t < 1000);
      if (burst.length > 80) return;
      burst.push(now);
      let m;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!m || typeof m.t !== 'string') return;
      const room = ws.room;
      const me = ws.player;

      switch (m.t) {
        case 'list': {
          const out = [];
          for (const r of rooms.values()) {
            if (r.priv || r.state !== 'lobby' || r.players.size >= MAX_PLAYERS) continue;
            out.push({ code: r.code, host: r.players.get(r.host)?.name, track: r.track, laps: r.laps, players: r.players.size });
          }
          send(ws, { t: 'list', rooms: out.slice(0, 30) });
          break;
        }
        case 'create': {
          if (room) return send(ws, { t: 'err', msg: 'You are already in a room.' });
          if (inRoom.has(ws.user.toLowerCase())) return send(ws, { t: 'err', msg: 'You are already in a room in another tab.' });
          const r = createRoom(m.priv, m.track, m.laps);
          if (!r) return send(ws, { t: 'err', msg: 'The server is full right now, try again later.' });
          joinRoom(r, ws);
          break;
        }
        case 'join': {
          if (room) return send(ws, { t: 'err', msg: 'You are already in a room.' });
          if (inRoom.has(ws.user.toLowerCase())) return send(ws, { t: 'err', msg: 'You are already in a room in another tab.' });
          const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
          const r = rooms.get(code);
          if (!r) return send(ws, { t: 'err', msg: 'No room with that code.' });
          if (r.state !== 'lobby') return send(ws, { t: 'err', msg: 'That race has already started.' });
          if (r.players.size >= MAX_PLAYERS) return send(ws, { t: 'err', msg: 'That room is full.' });
          joinRoom(r, ws);
          break;
        }
        case 'quick': {
          if (room) return send(ws, { t: 'err', msg: 'You are already in a room.' });
          if (inRoom.has(ws.user.toLowerCase())) return send(ws, { t: 'err', msg: 'You are already in a room in another tab.' });
          let r = null;
          for (const c of rooms.values()) if (!c.priv && c.state === 'lobby' && c.players.size < MAX_PLAYERS) { r = c; break; }
          if (!r) r = createRoom(false, 'apex', 3);
          if (!r) return send(ws, { t: 'err', msg: 'The server is full right now, try again later.' });
          joinRoom(r, ws);
          break;
        }
        case 'cfg': {
          if (!room || room.host !== me.id || room.state !== 'lobby') return;
          if (TRACK_IDS.has(m.track)) room.track = m.track;
          if (Number.isInteger(m.laps) && m.laps >= 1 && m.laps <= 15) room.laps = m.laps;
          pushRoom(room);
          break;
        }
        case 'start': {
          if (!room || room.host !== me.id || room.state !== 'lobby') return;
          room.state = 'racing';
          room.startedAt = Date.now();
          room.finished = [];
          const order = [...room.players.values()];
          for (let i = order.length - 1; i > 0; i--) {
            const j = crypto.randomInt(i + 1);
            [order[i], order[j]] = [order[j], order[i]];
          }
          order.forEach((p, i) => {
            p.slot = i;
            p.finMs = null;
            p.lastSt = null;
          });
          toRoom(room, {
            t: 'start',
            track: room.track,
            laps: room.laps,
            grid: order.map((p) => ({ id: p.id, name: p.name, color: p.color, slot: p.slot })),
          });
          pushRoom(room);
          room.maxTimer = setTimeout(() => endRace(room), 20 * 60 * 1000);
          break;
        }
        case 'st': {
          if (!room || room.state !== 'racing' || !me) return;
          if (now - me.lastSend < 25) return;
          me.lastSend = now;
          const st = {
            x: num(m.x, -1e5, 1e5),
            y: num(m.y, -1e5, 1e5),
            a: num(m.a, -1e3, 1e3),
            vx: num(m.vx, -3000, 3000),
            vy: num(m.vy, -3000, 3000),
            d: num(m.d, 0, 100),
            s: m.s === 1 || m.s === 2 ? m.s : 0,
            g: m.g ? 1 : 0,
            p: num(m.p, -1e6, 1e7),
            f: m.f ? 1 : 0,
            c: m.c === 'S' || m.c === 'H' ? m.c : 'M',
            tr: m.tr ? 1 : 0,
          };
          me.lastSt = st;
          toRoom(room, { t: 'st', id: me.id, ...st }, me.id);
          break;
        }
        case 'fin': {
          if (!room || room.state !== 'racing' || !me || me.finMs !== null) return;
          me.finMs = Math.max(0, Date.now() - room.startedAt - ROLL_MS);
          room.finished.push(me.id);
          toRoom(room, { t: 'fin', id: me.id, pos: room.finished.length, ms: me.finMs });
          if ([...room.players.values()].every((q) => q.finMs !== null)) endRace(room);
          else if (room.finished.length === 1) room.endTimer = setTimeout(() => endRace(room), 45_000);
          break;
        }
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
