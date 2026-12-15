// Online FPS. The server runs the whole match (same rules as single player); clients only send inputs.
import { WebSocketServer } from 'ws';
import crypto from 'node:crypto';
import { userFromCookieHeader } from './auth.js';
import { Game } from '../src/games/fps/sim.js';
import { encode } from '../src/games/fps/snapshot.js';
import { CHARACTERS, MODES, MAX_PLAYERS } from '../src/games/fps/data.js';
import { MAPS } from '../src/games/fps/maps.js';

const CHAR_IDS = new Set(CHARACTERS.map((c) => c.id));
const MAP_IDS = new Set(MAPS.map((m) => m.id));
const MINUTES = new Set([3, 5, 10]);
const BOTS = new Set([0, 1, 3, 5, 7]);
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 40;
const TICK = 1 / 60;

const rooms = new Map();
const inRoom = new Set();
let nextId = 1;

const send = (ws, o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
const toRoom = (room, o) => {
  const s = JSON.stringify(o);
  for (const p of room.players) if (p.ws.readyState === 1) p.ws.send(s);
};
const pushRoom = (room) =>
  toRoom(room, {
    t: 'room',
    room: {
      code: room.code, priv: room.priv, host: room.players[0]?.id, map: room.map, mode: room.mode,
      minutes: room.minutes, bots: room.bots, playing: !!room.game,
      players: room.players.map((p) => ({ id: p.id, name: p.name, char: p.char })),
    },
  });

function createRoom(priv) {
  if (rooms.size >= MAX_ROOMS) return null;
  let code;
  do {
    code = Array.from({ length: 5 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  const room = { code, priv: !!priv, map: 'warehouse', mode: 'ffa', minutes: 5, bots: 3, players: [], game: null, timer: null };
  rooms.set(code, room);
  return room;
}

// put a connected person into the running match
function enter(room, p) {
  const g = room.game;
  // a bot makes room for a human
  if (g.players.size >= MAX_PLAYERS) {
    const bot = [...g.players.values()].find((q) => q.bot);
    if (bot) g.removePlayer(bot.id);
  }
  p.pid = g.addPlayer({ name: p.name, char: p.char }).id;
  p.queue = [];
  p.credit = 0.1;
  p.ack = 0;
  send(p.ws, { t: 'start', you: p.pid, map: room.map, mode: room.mode, minutes: room.minutes, char: p.char });
}

function join(room, ws) {
  const p = { id: 'x' + nextId++, name: ws.user, ws, char: 'vanguard', pid: 0, queue: [], credit: 0, ack: 0 };
  room.players.push(p);
  ws.room = room;
  ws.player = p;
  inRoom.add(ws.user.toLowerCase());
  send(ws, { t: 'joined', you: p.id });
  pushRoom(room);
  if (room.game) enter(room, p); // join a match that is already running
}

function stopMatch(room) {
  clearInterval(room.timer);
  room.timer = null;
  room.game = null;
  for (const p of room.players) p.pid = 0;
}

function startMatch(room) {
  const game = new Game({ map: room.map, mode: room.mode, minutes: room.minutes, seed: crypto.randomInt(2 ** 31) });
  room.game = game;
  for (const p of room.players) enter(room, p);
  game.addBots(Math.min(room.bots, MAX_PLAYERS - room.players.length));
  let last = process.hrtime.bigint();
  let acc = 0;
  let sinceSend = 0;
  room.timer = setInterval(() => {
    try {
      const now = process.hrtime.bigint();
      const dt = Math.min(0.25, Number(now - last) / 1e9);
      last = now;
      acc += dt;
      sinceSend += dt;
      for (const p of room.players) {
        // inputs may not add up to more time than has really passed (no speed hacks)
        p.credit = Math.min(0.3, p.credit + dt);
        while (p.queue.length && p.credit >= p.queue[0].dt) {
          const c = p.queue.shift();
          p.credit -= c.dt;
          p.ack = c.seq;
          game.command(p.pid, c);
        }
      }
      while (acc >= TICK) {
        acc -= TICK;
        game.step(TICK);
      }
      if (sinceSend >= 1 / 30 - 0.004 || game.over) {
        sinceSend = 0;
        const d = encode(game);
        for (const p of room.players) send(p.ws, { t: 's', d, ev: game.events, ack: p.ack });
        game.events.length = 0;
      }
      if (game.over) {
        stopMatch(room);
        pushRoom(room);
      }
    } catch (e) {
      console.error('fps match error:', e);
      stopMatch(room);
      pushRoom(room);
    }
  }, 1000 / 60);
}

function leave(ws) {
  const room = ws.room;
  const p = ws.player;
  if (!room || !p) return;
  room.players.splice(room.players.indexOf(p), 1);
  if (room.game && p.pid) room.game.removePlayer(p.pid);
  inRoom.delete(ws.user.toLowerCase());
  ws.room = null;
  ws.player = null;
  if (!room.players.length) {
    stopMatch(room);
    rooms.delete(room.code);
  } else pushRoom(room);
}

const num = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);

export function attachFps(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/ws/fps') return; // other paths are handled elsewhere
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
      if (++count > 120) return;
      let m;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!m || typeof m.t !== 'string') return;
      const room = ws.room;
      const me = ws.player;
      const busy = () => {
        if (!room && !inRoom.has(ws.user.toLowerCase())) return false;
        send(ws, { t: 'err', msg: room ? 'You are already in a room.' : 'You are already in a room in another tab.' });
        return true;
      };
      const full = 'The server is full right now, try again later.';
      switch (m.t) {
        case 'cmd': {
          if (!room?.game || !Array.isArray(m.c)) return;
          for (const c of m.c.slice(0, 10)) {
            if (!c || !(c.dt > 0) || me.queue.length >= 30) continue;
            me.queue.push({
              seq: num(c.seq, 0, 1e12), dt: num(c.dt, 0, 0.05), f: num(c.f, -1, 1), s: num(c.s, -1, 1),
              yaw: num(c.yaw, -1e4, 1e4), pitch: num(c.pitch, -1.55, 1.55), b: num(c.b, 0, 31) | 0, w: c.w === 1 ? 1 : 0, lag: num(c.lag, 0, 0.25),
            });
          }
          break;
        }
        case 'ping':
          send(ws, { t: 'pong' });
          break;
        case 'list':
          send(ws, {
            t: 'list',
            rooms: [...rooms.values()].filter((r) => !r.priv && r.players.length < MAX_PLAYERS).slice(0, 30)
              .map((r) => ({ code: r.code, host: r.players[0]?.name, map: r.map, mode: r.mode, players: r.players.length, playing: !!r.game })),
          });
          break;
        case 'create': {
          if (busy()) return;
          const r = createRoom(m.priv);
          if (!r) return send(ws, { t: 'err', msg: full });
          join(r, ws);
          break;
        }
        case 'join': {
          if (busy()) return;
          const r = rooms.get(String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
          if (!r) return send(ws, { t: 'err', msg: 'No room with that code.' });
          if (r.players.length >= MAX_PLAYERS) return send(ws, { t: 'err', msg: 'That room is full.' });
          join(r, ws);
          break;
        }
        case 'quick': {
          if (busy()) return;
          const r = [...rooms.values()].find((x) => !x.priv && x.players.length < MAX_PLAYERS) || createRoom(false);
          if (!r) return send(ws, { t: 'err', msg: full });
          join(r, ws);
          break;
        }
        case 'class':
          if (!room || !CHAR_IDS.has(m.char)) return;
          me.char = m.char;
          if (room.game && me.pid) {
            const p = room.game.players.get(me.pid);
            if (p) p.nextChar = m.char;
          }
          pushRoom(room);
          break;
        case 'cfg':
          if (!room || room.game || room.players[0] !== me) return;
          if (MAP_IDS.has(m.map)) room.map = m.map;
          if (Object.hasOwn(MODES, m.mode)) room.mode = m.mode;
          if (MINUTES.has(m.minutes)) room.minutes = m.minutes;
          if (BOTS.has(m.bots)) room.bots = m.bots;
          pushRoom(room);
          break;
        case 'start':
          if (!room || room.game || room.players[0] !== me) return;
          startMatch(room);
          pushRoom(room);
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
