// Online 1v1 football. The server runs the match itself (same sim as single player) and only takes
// button input from players, so scores cannot be faked.
import { WebSocketServer } from 'ws';
import crypto from 'node:crypto';
import { userFromCookieHeader } from './auth.js';
import { Match } from '../src/games/football/sim.js';
import { TEAMS, teamById } from '../src/games/football/teams.js';
import { encode } from '../src/games/football/snapshot.js';

const TEAM_IDS = new Set(TEAMS.map((t) => t.id));
const LENGTHS = new Set([90, 180, 300]);
const ACTIONS = new Set(['a', 'b', 'bd', 'c', 'd']);
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 100;
const STEP = 1 / 60;

const rooms = new Map();
const inRoom = new Set(); // usernames (lower) currently in a room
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
      code: room.code,
      priv: room.priv,
      host: room.players[0]?.id,
      halfSeconds: room.halfSeconds,
      state: room.match ? 'playing' : 'lobby',
      players: room.players.map((p) => ({ id: p.id, name: p.name, team: p.team })),
    },
  });

function createRoom(priv) {
  if (rooms.size >= MAX_ROOMS) return null;
  let code;
  do {
    code = Array.from({ length: 5 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  const room = { code, priv: !!priv, halfSeconds: 180, players: [], match: null, timer: null };
  rooms.set(code, room);
  return room;
}

function join(room, ws) {
  const taken = room.players[0]?.team;
  const p = { id: 'f' + nextId++, name: ws.user, ws, team: taken === 'mancsky' ? 'madroyal' : 'mancsky' };
  room.players.push(p);
  ws.room = room;
  ws.player = p;
  inRoom.add(ws.user.toLowerCase());
  send(ws, { t: 'joined', you: p.id });
  pushRoom(room);
}

function stopMatch(room) {
  clearInterval(room.timer);
  room.timer = null;
  room.match = null;
}

function finish(room, extra) {
  const m = room.match;
  if (!m) return;
  toRoom(room, {
    t: 'end',
    winner: extra?.winner ?? m.winner(),
    score: m.score,
    pens: m.pens ? m.penScore : null,
    scorers: m.scorers,
    stats: m.stats,
    forfeit: !!extra?.forfeit,
  });
  stopMatch(room);
}

function startMatch(room) {
  const m = new Match({ teams: room.players.map((p) => teamById(p.team)), halfSeconds: room.halfSeconds, humans: [true, true], seed: crypto.randomInt(2 ** 31) });
  room.match = m;
  toRoom(room, { t: 'start', halfSeconds: room.halfSeconds, players: room.players.map((p) => ({ id: p.id, name: p.name, team: p.team })) });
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
      while (acc >= STEP) {
        acc -= STEP;
        m.step(STEP);
      }
      if (sinceSend >= 1 / 30 - 0.004 || m.phase === 'full') {
        sinceSend = 0;
        toRoom(room, { t: 's', d: encode(m), ev: m.events });
        m.events.length = 0;
      }
      if (m.phase === 'full') {
        finish(room);
        pushRoom(room);
      }
    } catch (e) {
      console.error('football match error:', e);
      finish(room, { winner: -1 });
      pushRoom(room);
    }
  }, 1000 / 60);
}

function leave(ws) {
  const room = ws.room;
  const p = ws.player;
  if (!room || !p) return;
  const side = room.players.indexOf(p);
  if (room.match && room.players.length === 2) {
    // leaving mid-match forfeits it
    room.players.splice(side, 1);
    finish(room, { winner: 1 - side, forfeit: true });
  } else room.players.splice(side, 1);
  inRoom.delete(ws.user.toLowerCase());
  ws.room = null;
  ws.player = null;
  if (!room.players.length) {
    stopMatch(room);
    rooms.delete(room.code);
  } else pushRoom(room);
}

export function attachFootball(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/ws/football') return; // other paths are handled elsewhere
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
      switch (m.t) {
        case 'list':
          send(ws, {
            t: 'list',
            rooms: [...rooms.values()].filter((r) => !r.priv && !r.match && r.players.length === 1).slice(0, 30).map((r) => ({ code: r.code, host: r.players[0].name })),
          });
          break;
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
          if (r.match || r.players.length >= 2) return send(ws, { t: 'err', msg: 'That room is full.' });
          join(r, ws);
          break;
        }
        case 'quick': {
          if (busy()) return;
          const r = [...rooms.values()].find((x) => !x.priv && !x.match && x.players.length === 1) || createRoom(false);
          if (!r) return send(ws, { t: 'err', msg: 'The server is full right now, try again later.' });
          join(r, ws);
          break;
        }
        case 'pick':
          if (!room || room.match || !TEAM_IDS.has(m.team)) return;
          me.team = m.team;
          pushRoom(room);
          break;
        case 'cfg':
          if (!room || room.match || room.players[0] !== me || !LENGTHS.has(m.halfSeconds)) return;
          room.halfSeconds = m.halfSeconds;
          pushRoom(room);
          break;
        case 'start':
          if (!room || room.match || room.players[0] !== me || room.players.length !== 2) return;
          startMatch(room);
          pushRoom(room);
          break;
        case 'in': {
          if (!room?.match) return;
          const side = room.players.indexOf(me);
          const actions = Array.isArray(m.actions)
            ? m.actions.slice(0, 4).filter((a) => a && ACTIONS.has(a.a)).map((a) => ({ a: a.a, power: Math.max(0, Math.min(1, Number(a.power) || 0)) }))
            : [];
          room.match.setInput(side, { mx: m.mx, my: m.my, sprint: m.sprint, actions });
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
