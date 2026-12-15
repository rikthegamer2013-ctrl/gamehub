// Online state: server encodes, the client mirrors it and predicts its own movement. Pure JS.
import { movePlayer } from './sim.js';
import { mapById } from './maps.js';
import { MODES } from './data.js';

const r2 = (v) => Math.round(v * 100) / 100;

export function encode(g) {
  return {
    p: [...g.players.values()].map((p) => [
      p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), r2(p.vx), r2(p.vy), r2(p.vz), p.hp,
      (p.dead ? 1 : 0) | (p.ground ? 2 : 0) | (p.jumpHeld ? 4 : 0) | (p.protect > 0 ? 8 : 0),
      p.slot, p.air, p.ammo, p.reserve, p.nades, p.kills, p.deaths, r2(Math.max(0, p.respawnT)), p.char, p.team, p.name, r2(Math.max(0, p.reloadT)),
    ]),
    j: g.projectiles.map((q) => [q.id, q.kind === 'rocket' ? 1 : 0, r2(q.x), r2(q.y), r2(q.z), r2(q.vx), r2(q.vy), r2(q.vz)]),
    k: g.pickups.map((k) => (k.t > 0 ? 0 : 1)),
    ts: g.teamScore,
    t: r2(g.time),
    o: g.over,
  };
}

export class RemoteGame {
  constructor({ map, mode, minutes, limit }, you) {
    this.map = mapById(map);
    this.mode = mode;
    this.limit = limit || MODES[mode].limit;
    this.duration = minutes * 60;
    this.you = you;
    this.players = new Map();
    this.projectiles = [];
    this.pickups = this.map.pickups.map(([type, x, z]) => ({ type, x, z, y: 0, t: 0 }));
    for (const k of this.pickups) for (const s of this.map.solids) if (k.x > s.x0 && k.x < s.x1 && k.z > s.z0 && k.z < s.z1 && s.y1 < 2.9) k.y = Math.max(k.y, s.y1);
    this.teamScore = [0, 0];
    this.events = [];
    this.time = 0;
    this.over = null;
    this.pending = []; // our inputs the server has not confirmed yet
    this.seq = 0;
  }

  // run our own input immediately; returns the command to send
  predict(cmd) {
    cmd.seq = ++this.seq;
    const me = this.players.get(this.you);
    if (me && !me.dead && !this.over) {
      me.yaw = cmd.yaw;
      me.pitch = cmd.pitch;
      me.slot = cmd.w;
      movePlayer(this.map, me, cmd);
      this.pending.push(cmd);
      if (this.pending.length > 120) this.pending.shift();
    }
    return cmd;
  }

  apply(d, events, ack) {
    const seen = new Set();
    for (const a of d.p) {
      const [id, x, y, z, yaw, pitch, vx, vy, vz, hp, f, slot, air, ammo, reserve, nades, kills, deaths, respawnT, char, team, name, reloadT] = a;
      seen.add(id);
      let p = this.players.get(id);
      const fresh = !p;
      if (!p) this.players.set(id, (p = { id, ox: 0, oy: 0, oz: 0 }));
      const wasDead = p.dead;
      Object.assign(p, { hp, dead: !!(f & 1), protect: f & 8 ? 1 : 0, ammo, reserve, nades, kills, deaths, respawnT, char, team, name, reloadT });
      if (id === this.you) {
        const before = fresh ? null : { x: p.x, y: p.y, z: p.z };
        const keep = { yaw: p.yaw, pitch: p.pitch, slot: p.slot };
        Object.assign(p, { x, y, z, vx, vy, vz, ground: !!(f & 2), jumpHeld: !!(f & 4), air, slot });
        this.pending = this.pending.filter((c) => c.seq > ack);
        if (!p.dead) {
          for (const c of this.pending) {
            p.yaw = c.yaw;
            p.pitch = c.pitch;
            p.slot = c.w;
            movePlayer(this.map, p, c);
          }
        } else this.pending = [];
        if (fresh || (wasDead && !p.dead)) {
          p.yaw = yaw;
          p.pitch = pitch;
          p.slot = slot;
          p.respawned = true;
        } else {
          Object.assign(p, keep);
          // hide small corrections by easing them out over a few frames
          const ex = before.x - p.x;
          const ey = before.y - p.y;
          const ez = before.z - p.z;
          if (Math.hypot(ex, ey, ez) < 1.5) { p.ox += ex; p.oy += ey; p.oz += ez; }
        }
      } else {
        p.vx = vx;
        p.vz = vz;
        p.slot = slot;
        Object.assign(p, { tx: x, ty: y, tz: z, tyaw: yaw, tpitch: pitch });
        if (fresh || wasDead !== p.dead || Math.hypot(x - p.x, z - p.z) > 4) Object.assign(p, { x, y, z, yaw, pitch });
      }
    }
    for (const id of [...this.players.keys()]) if (!seen.has(id)) this.players.delete(id);
    this.projectiles = d.j.map(([id, rocket, x, y, z, vx, vy, vz]) => ({ id, kind: rocket ? 'rocket' : 'nade', x, y, z, vx, vy, vz }));
    d.k.forEach((v, i) => (this.pickups[i].t = v ? 0 : 1));
    this.teamScore = d.ts;
    this.time = d.t;
    this.over = d.o;
    for (const e of events || []) this.events.push(e);
  }

  step(dt) {
    const k = 1 - Math.exp(-16 * dt);
    const fade = Math.exp(-12 * dt);
    for (const p of this.players.values()) {
      if (p.id === this.you) {
        p.ox *= fade;
        p.oy *= fade;
        p.oz *= fade;
        continue;
      }
      p.x += (p.tx - p.x) * k;
      p.y += (p.ty - p.y) * k;
      p.z += (p.tz - p.z) * k;
      p.yaw += Math.atan2(Math.sin(p.tyaw - p.yaw), Math.cos(p.tyaw - p.yaw)) * k;
      p.pitch += (p.tpitch - p.pitch) * k;
    }
    for (const q of this.projectiles) {
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.z += q.vz * dt;
    }
  }

  ranking() {
    return [...this.players.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  }
}
