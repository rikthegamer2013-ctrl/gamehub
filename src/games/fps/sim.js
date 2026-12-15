// FPS rules: movement, collision, weapons, damage, pickups, bots, scoring. Pure JS (no DOM):
// used by the browser for single player and by the server for online matches.
import { WEAPONS, MODES, TEAM_NAMES, charById, CHARACTERS } from './data.js';
import { mapById } from './maps.js';

export const R = 0.35; // player half width
export const HEIGHT = 1.8;
export const EYE = 1.6;
const STEP = 0.45;
const GRAVITY = 20;
const JUMP_V = 7.2;
export const RUN = 6.2;
export const BTN = { jump: 1, fire: 2, reload: 4, aim: 8, nade: 16 };
export const RESPAWN = 3;

export const DIFF = {
  easy: { react: 0.6, err: 0.085, turn: 4, burst: 0.5 },
  medium: { react: 0.38, err: 0.05, turn: 6, burst: 0.7 },
  hard: { react: 0.22, err: 0.026, turn: 10, burst: 0.9 },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const BOT_NAMES = ['Rex', 'Nova', 'Zed', 'Kira', 'Bolt', 'Echo', 'Viper', 'Mox'];

// ------------------------------------------------------------------ geometry
const overlaps = (s, x, y, z) => x + R > s.x0 && x - R < s.x1 && z + R > s.z0 && z - R < s.z1 && y + HEIGHT > s.y0 + 1e-4 && y < s.y1 - 1e-4;
export const blocked = (map, x, y, z) => y < -1e-4 || map.solids.some((s) => overlaps(s, x, y, z));

/** distance along the ray to a box, or Infinity */
export function rayBox(ox, oy, oz, dx, dy, dz, x0, x1, y0, y1, z0, z1) {
  let tmin = 0;
  let tmax = Infinity;
  for (const [o, d, lo, hi] of [[ox, dx, x0, x1], [oy, dy, y0, y1], [oz, dz, z0, z1]]) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return Infinity;
      continue;
    }
    let a = (lo - o) / d;
    let b = (hi - o) / d;
    if (a > b) [a, b] = [b, a];
    if (a > tmin) tmin = a;
    if (b < tmax) tmax = b;
    if (tmin > tmax) return Infinity;
  }
  return tmin;
}

export function rayWorld(map, ox, oy, oz, dx, dy, dz, max = 300) {
  let best = max;
  if (dy < -1e-9) best = Math.min(best, oy / -dy);
  for (const s of map.solids) {
    const t = rayBox(ox, oy, oz, dx, dy, dz, s.x0, s.x1, s.y0, s.y1, s.z0, s.z1);
    if (t < best) best = t;
  }
  return best;
}

export const dirFrom = (yaw, pitch) => {
  const c = Math.cos(pitch);
  return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c];
};
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

// ------------------------------------------------------------------ movement (also used for client prediction)
export function movePlayer(map, p, cmd) {
  const dt = cmd.dt;
  const ch = charById(p.char);
  const w = WEAPONS[ch.weapons[p.slot]];
  const aiming = cmd.b & BTN.aim && w.zoom > 1.1;
  const speed = RUN * ch.speed * (aiming ? 0.55 : 1) * (w.melee ? 1.08 : 1);
  let f = clamp(cmd.f || 0, -1, 1);
  let s = clamp(cmd.s || 0, -1, 1);
  const l = Math.hypot(f, s);
  if (l > 1) { f /= l; s /= l; }
  const sin = Math.sin(cmd.yaw);
  const cos = Math.cos(cmd.yaw);
  const wx = (-sin * f + cos * s) * speed;
  const wz = (-cos * f - sin * s) * speed;
  // ground movement is snappy, air control is weaker
  const k = Math.min(1, dt * (p.ground ? 14 : 3));
  p.vx += (wx - p.vx) * k;
  p.vz += (wz - p.vz) * k;

  const jump = !!(cmd.b & BTN.jump);
  if (jump && !p.jumpHeld) {
    if (p.ground) {
      p.vy = JUMP_V;
      p.ground = false;
      p.air = 1;
    } else if (ch.doubleJump && p.air < 2) {
      p.vy = JUMP_V * 0.92;
      p.air = 2;
    }
  }
  p.jumpHeld = jump;
  p.vy -= GRAVITY * dt;

  const tryAxis = (nx, nz) => {
    if (!blocked(map, nx, p.y, nz)) {
      p.x = nx;
      p.z = nz;
      return true;
    }
    // step up onto low ledges and stairs
    if (p.ground) {
      for (let up = 0.1; up <= STEP + 1e-6; up += 0.05) {
        if (!blocked(map, nx, p.y + up, nz)) {
          p.x = nx;
          p.z = nz;
          p.y += up;
          return true;
        }
      }
    }
    return false;
  };
  if (!tryAxis(p.x + p.vx * dt, p.z)) p.vx = 0;
  if (!tryAxis(p.x, p.z + p.vz * dt)) p.vz = 0;

  let ny = p.y + p.vy * dt;
  const wasGround = p.ground;
  p.ground = false;
  if (p.vy <= 0) {
    // land on the highest surface under the feet
    let floor = 0;
    for (const sd of map.solids) {
      if (p.x + R > sd.x0 && p.x - R < sd.x1 && p.z + R > sd.z0 && p.z - R < sd.z1 && sd.y1 <= p.y + 0.05 && sd.y1 > floor) floor = sd.y1;
    }
    if (ny <= floor) {
      ny = floor;
      p.vy = 0;
      p.ground = true;
      p.air = 0;
    } else if (wasGround && p.y - floor <= STEP + 0.01) {
      ny = floor; // stick to stairs going down
      p.vy = 0;
      p.ground = true;
    }
    p.y = ny;
  } else if (blocked(map, p.x, ny, p.z)) p.vy = 0;
  else p.y = ny;
}

// ------------------------------------------------------------------ navigation for bots
export function buildNav(map) {
  if (map._nav) return map._nav;
  const nodes = [];
  const cells = new Map();
  const W = Math.floor(map.hw * 2);
  const D = Math.floor(map.hd * 2);
  for (let i = 0; i < W; i++) {
    for (let j = 0; j < D; j++) {
      const x = -map.hw + 0.5 + i;
      const z = -map.hd + 0.5 + j;
      const hs = new Set([0]);
      for (const s of map.solids) if (x > s.x0 - R && x < s.x1 + R && z > s.z0 - R && z < s.z1 + R && s.y1 < 4) hs.add(+s.y1.toFixed(3));
      const list = [];
      for (const y of hs) {
        const supported = y === 0 || map.solids.some((s) => Math.abs(s.y1 - y) < 0.01 && x + R > s.x0 && x - R < s.x1 && z + R > s.z0 && z - R < s.z1);
        if (!supported || blocked(map, x, y + 0.01, z)) continue;
        const n = { id: nodes.length, x, y, z, i, j, out: [] };
        nodes.push(n);
        list.push(n);
      }
      cells.set(i * 1000 + j, list);
    }
  }
  for (const n of nodes) {
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      for (const m of cells.get((n.i + di) * 1000 + n.j + dj) || []) {
        const dy = m.y - n.y;
        if (dy > 0.85 || dy < -4) continue;
        // no cutting corners diagonally
        if (di && dj && (blocked(map, n.x + di, Math.max(n.y, m.y) + 0.01, n.z) || blocked(map, n.x, Math.max(n.y, m.y) + 0.01, n.z + dj))) continue;
        n.out.push({ to: m.id, cost: Math.hypot(di, dj) + Math.abs(dy) });
      }
    }
  }
  return (map._nav = { nodes, cells, W, D });
}

export function nodeAt(map, x, y, z) {
  const nav = buildNav(map);
  const ci = Math.floor(x + map.hw);
  const cj = Math.floor(z + map.hd);
  let best = null;
  let bd = Infinity;
  // always look one cell around, so a spot beside a crate is not mapped onto its top
  for (let r = 1; r <= 2 && !best; r++) {
    for (let di = -r; di <= r; di++) {
      for (let dj = -r; dj <= r; dj++) {
        for (const n of nav.cells.get((ci + di) * 1000 + cj + dj) || []) {
          const d = (n.x - x) ** 2 + (n.z - z) ** 2 + ((n.y - y) * 2) ** 2;
          if (d < bd) { bd = d; best = n; }
        }
      }
    }
  }
  return best;
}

export function findPath(map, a, b) {
  const { nodes } = buildNav(map);
  if (!a || !b) return null;
  const g = new Map([[a.id, 0]]);
  const from = new Map();
  const open = [[0, a.id]];
  const done = new Set();
  const push = (e) => {
    open.push(e);
    let i = open.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (open[p][0] <= open[i][0]) break;
      [open[p], open[i]] = [open[i], open[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = open[0];
    const last = open.pop();
    if (open.length) {
      open[0] = last;
      let i = 0;
      for (;;) {
        let s = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < open.length && open[c][0] < open[s][0]) s = c;
        if (s === i) break;
        [open[s], open[i]] = [open[i], open[s]];
        i = s;
      }
    }
    return top;
  };
  while (open.length) {
    const [, id] = pop();
    if (id === b.id) {
      const path = [nodes[id]];
      for (let c = id; from.has(c); ) path.unshift(nodes[(c = from.get(c))]);
      return path;
    }
    if (done.has(id)) continue;
    done.add(id);
    for (const e of nodes[id].out) {
      const cost = g.get(id) + e.cost;
      if (cost < (g.get(e.to) ?? Infinity)) {
        g.set(e.to, cost);
        from.set(e.to, id);
        const n = nodes[e.to];
        push([cost + Math.hypot(n.x - b.x, n.z - b.z), e.to]);
      }
    }
  }
  return null;
}

// ------------------------------------------------------------------ the match
export class Game {
  constructor({ map = 'warehouse', mode = 'ffa', minutes = 5, limit, difficulty = 'medium', seed } = {}) {
    this.map = mapById(map);
    this.mode = MODES[mode] ? mode : 'ffa';
    this.limit = limit || MODES[this.mode].limit;
    this.duration = minutes * 60;
    this.time = 0;
    this.difficulty = DIFF[difficulty] || DIFF.medium;
    this.players = new Map();
    this.projectiles = [];
    this.pickups = this.map.pickups.map(([type, x, z]) => ({ type, x, z, y: this.floorAt(x, z), t: 0 }));
    this.teamScore = [0, 0];
    this.events = [];
    this.over = null;
    this.history = [];
    this.nextId = 1;
    this.seed = (seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0;
    buildNav(this.map);
  }

  rand() {
    this.seed = (this.seed + 0x6d2b79f5) >>> 0;
    let t = this.seed;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  floorAt(x, z) {
    let y = 0;
    for (const s of this.map.solids) if (x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1 && s.y1 < 2.9) y = Math.max(y, s.y1);
    return y;
  }

  emit(type, data) {
    if (this.events.length < 300) this.events.push({ type, ...data });
  }

  addPlayer({ name, char = 'vanguard', bot = false, team }) {
    const id = this.nextId++;
    if (MODES[this.mode].teams && team === undefined) {
      const n = [0, 0];
      for (const p of this.players.values()) n[p.team]++;
      team = n[0] <= n[1] ? 0 : 1;
    }
    const p = {
      id, name, bot, char: charById(char).id, nextChar: null, team: MODES[this.mode].teams ? team : -1,
      kills: 0, deaths: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0,
      ai: bot ? { target: 0, seen: 0, path: null, pi: 0, repath: 0, strafe: 1, strafeT: 0, stuck: 0, lx: 0, lz: 0 } : null,
    };
    this.players.set(id, p);
    this.spawn(p);
    return p;
  }

  addBots(n) {
    for (let i = 0; i < n; i++) {
      const used = [...this.players.values()].filter((p) => p.bot).length;
      this.addPlayer({ name: `${BOT_NAMES[used % BOT_NAMES.length]} (bot)`, char: CHARACTERS[(used + 2) % CHARACTERS.length].id, bot: true });
    }
  }

  removePlayer(id) {
    this.players.delete(id);
    this.projectiles = this.projectiles.filter((q) => q.owner !== id);
  }

  enemies(a, b) {
    return a.id !== b.id && (!MODES[this.mode].teams || a.team !== b.team);
  }

  spawn(p) {
    if (p.nextChar) { p.char = p.nextChar; p.nextChar = null; }
    const ch = charById(p.char);
    const list = MODES[this.mode].teams ? this.map.teamSpawns[p.team] : this.map.spawns;
    // pick the spawn farthest from enemies, with some randomness
    let best = null;
    let bs = -1;
    for (const [x, z] of list) {
      let near = 60;
      for (const o of this.players.values()) {
        if (o.id === p.id || o.dead) continue;
        const d = Math.hypot(o.x - x, o.z - z);
        near = Math.min(near, this.enemies(p, o) ? d : d < 1 ? 0.5 : 60);
      }
      const s = near * (0.7 + this.rand() * 0.6);
      if (s > bs) { bs = s; best = [x, z]; }
    }
    Object.assign(p, {
      x: best[0], z: best[1], y: this.floorAt(best[0], best[1]), vx: 0, vy: 0, vz: 0, ground: true, air: 0, jumpHeld: false,
      hp: ch.hp, dead: false, respawnT: 0, protect: 1.5, slot: 0, cool: 0, reloadT: 0, fireHeld: false, nadeHeld: false,
      nades: ch.grenades,
      ammo: ch.weapons.map((w) => WEAPONS[w].mag),
      reserve: ch.weapons.map((w) => WEAPONS[w].reserve),
    });
    p.yaw = yawTo(-p.x, -p.z);
    p.pitch = 0;
    if (p.ai) Object.assign(p.ai, { target: 0, path: null, seen: 0 });
    this.emit('spawn', { id: p.id });
  }

  // one input frame from a player: movement, weapon handling
  command(id, cmd) {
    const p = this.players.get(id);
    if (!p || p.dead || this.over) return;
    const ch = charById(p.char);
    p.yaw = wrap(cmd.yaw || 0);
    p.pitch = clamp(cmd.pitch || 0, -1.55, 1.55);
    const slot = cmd.w === 1 ? 1 : 0;
    if (slot !== p.slot) {
      p.slot = slot;
      p.reloadT = 0;
      p.cool = Math.max(p.cool, 0.35);
    }
    movePlayer(this.map, p, cmd);
    const dt = cmd.dt;
    const w = WEAPONS[ch.weapons[p.slot]];
    p.cool = Math.max(-dt, p.cool - dt);
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) {
        const take = Math.min(w.mag - p.ammo[p.slot], p.reserve[p.slot]);
        p.ammo[p.slot] += take;
        p.reserve[p.slot] -= take;
        p.reloadT = 0;
      }
    }
    const reload = () => {
      if (!w.melee && p.reloadT <= 0 && p.ammo[p.slot] < w.mag && p.reserve[p.slot] > 0) {
        p.reloadT = w.reload;
        this.emit('reload', { id: p.id });
      }
    };
    if (cmd.b & BTN.reload) reload();

    const fire = !!(cmd.b & BTN.fire);
    if (fire && (w.auto || !p.fireHeld) && p.cool <= 0 && p.reloadT <= 0) {
      if (p.ammo[p.slot] > 0) {
        p.cool += 60 / w.rpm;
        if (!w.melee) p.ammo[p.slot]--;
        p.protect = 0;
        this.fire(p, w, ch.weapons[p.slot], !!(cmd.b & BTN.aim), cmd.lag || 0);
        if (!w.melee && p.ammo[p.slot] === 0) reload();
      } else {
        reload();
        p.cool = 0.25;
      }
    }
    p.fireHeld = fire;

    const nade = !!(cmd.b & BTN.nade);
    if (nade && !p.nadeHeld && p.nades > 0) {
      p.nades--;
      p.protect = 0;
      const [dx, dy, dz] = dirFrom(p.yaw, p.pitch);
      this.projectiles.push({ id: this.nextId++, kind: 'nade', owner: p.id, team: p.team, x: p.x + dx * 0.5, y: p.y + EYE + dy * 0.5, z: p.z + dz * 0.5, vx: dx * 17 + p.vx * 0.4, vy: dy * 17 + 3, vz: dz * 17 + p.vz * 0.4, life: 1.9 });
      this.emit('throw', { id: p.id });
    }
    p.nadeHeld = nade;
  }

  // where a target was `lag` seconds ago (so that online players hit what they saw)
  posAt(q, lag) {
    if (lag > 0.005) {
      const when = this.time - Math.min(0.25, lag);
      for (let i = this.history.length - 1; i >= 0; i--) {
        if (this.history[i].t <= when) return this.history[i].pos.get(q.id) || q;
      }
    }
    return q;
  }

  fire(p, w, key, aim, lag) {
    const ox = p.x;
    const oy = p.y + EYE;
    const oz = p.z;
    if (w.projectile) {
      const [dx, dy, dz] = dirFrom(p.yaw, p.pitch);
      const near = rayWorld(this.map, ox, oy, oz, dx, dy, dz, 0.6);
      const d = Math.max(0, Math.min(0.5, near - 0.05));
      this.projectiles.push({ id: this.nextId++, kind: 'rocket', owner: p.id, team: p.team, x: ox + dx * d, y: oy + dy * d, z: oz + dz * d, vx: dx * w.projectile, vy: dy * w.projectile, vz: dz * w.projectile, life: 5 });
      this.emit('shot', { id: p.id, w: key, ends: [] });
      return;
    }
    const moving = Math.hypot(p.vx, p.vz) > 2 ? 1.5 : 1;
    let spread = aim ? (w.zoomSpread ?? w.spread * 0.45) : w.spread * moving * (p.ground ? 1 : 1.8);
    const ends = [];
    const hits = new Map();
    for (let n = 0; n < (w.pellets || 1); n++) {
      const [dx, dy, dz] = dirFrom(p.yaw + (this.rand() - this.rand()) * spread, p.pitch + (this.rand() - this.rand()) * spread);
      let t = rayWorld(this.map, ox, oy, oz, dx, dy, dz, w.range);
      let victim = null;
      let head = false;
      for (const q of this.players.values()) {
        if (q.dead || !this.enemies(p, q)) continue;
        const at = this.posAt(q, lag);
        const rad = w.melee ? 0.7 : 0.4;
        const th = rayBox(ox, oy, oz, dx, dy, dz, at.x - 0.24, at.x + 0.24, at.y + 1.44, at.y + 1.9, at.z - 0.24, at.z + 0.24);
        const tb = rayBox(ox, oy, oz, dx, dy, dz, at.x - rad, at.x + rad, at.y, at.y + 1.46, at.z - rad, at.z + rad);
        const tq = Math.min(th, tb);
        if (tq < t) {
          t = tq;
          victim = q;
          head = th <= tb;
        }
      }
      ends.push([ox + dx * t, oy + dy * t, oz + dz * t, victim ? 1 : 0]);
      if (victim) {
        let dmg = w.dmg * (head ? w.head : 1);
        if (w.falloff) dmg *= clamp(1 - (t - w.falloff) / 30, 0.25, 1);
        const h = hits.get(victim) || { dmg: 0, head: false };
        h.dmg += dmg;
        h.head = h.head || (head && w.head > 1);
        hits.set(victim, h);
      }
    }
    this.emit('shot', { id: p.id, w: key, ends: w.melee ? [] : ends });
    for (const [q, h] of hits) this.damage(q, p, h.dmg, key, h.head);
  }

  damage(q, by, dmg, weapon, head = false) {
    if (q.dead || q.protect > 0 || this.over) return;
    dmg = Math.round(dmg);
    if (dmg <= 0) return;
    q.hp -= dmg;
    this.emit('hit', { by: by?.id ?? 0, on: q.id, dmg, head, x: by?.x, z: by?.z });
    if (q.ai && by && by.id !== q.id && !q.ai.target) {
      q.ai.target = by.id;
      q.ai.seen = 0;
    }
    if (q.hp > 0) return;
    q.hp = 0;
    q.dead = true;
    q.deaths++;
    q.respawnT = RESPAWN;
    const suicide = !by || by.id === q.id;
    if (suicide) q.kills--;
    else by.kills++;
    if (MODES[this.mode].teams) {
      if (suicide) this.teamScore[q.team] = Math.max(0, this.teamScore[q.team] - 1);
      else this.teamScore[by.team]++;
    }
    this.emit('kill', { by: by?.id ?? 0, on: q.id, byName: by?.name ?? '', onName: q.name, w: weapon, head });
    this.checkEnd();
  }

  explode(q, x, y, z) {
    const owner = this.players.get(q.owner);
    const radius = q.kind === 'rocket' ? WEAPONS.rocket.splash : 5;
    const dmg = q.kind === 'rocket' ? WEAPONS.rocket.dmg : 110;
    this.emit('explode', { x, y, z, r: radius });
    for (const p of this.players.values()) {
      if (p.dead) continue;
      const self = p.id === q.owner;
      if (!self && MODES[this.mode].teams && p.team === q.team) continue;
      const cy = p.y + 0.9;
      const d = Math.hypot(p.x - x, cy - y, p.z - z);
      if (d > radius) continue;
      // walls give cover
      if (d > 0.6) {
        const t = rayWorld(this.map, x, y, z, (p.x - x) / d, (cy - y) / d, (p.z - z) / d, d);
        if (t < d - 0.35) continue;
      }
      const k = 1 - Math.max(0, d - 0.5) / radius;
      // knock back
      p.vx += ((p.x - x) / (d || 1)) * 7 * k;
      p.vz += ((p.z - z) / (d || 1)) * 7 * k;
      p.vy += 4 * k;
      p.ground = false;
      if (owner) this.damage(p, owner, dmg * k * (self ? 0.45 : 1), q.kind === 'rocket' ? 'rocket' : 'grenade');
    }
  }

  moveProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const q = this.projectiles[i];
      q.life -= dt;
      if (q.kind === 'nade') q.vy -= GRAVITY * 0.8 * dt;
      const sp = Math.hypot(q.vx, q.vy, q.vz) || 1e-6;
      const len = sp * dt;
      const dx = q.vx / sp;
      const dy = q.vy / sp;
      const dz = q.vz / sp;
      const wall = rayWorld(this.map, q.x, q.y, q.z, dx, dy, dz, len + 0.05);
      let boom = q.life <= 0;
      let at = null;
      if (q.kind === 'rocket') {
        let t = wall;
        for (const p of this.players.values()) {
          if (p.dead || p.id === q.owner || (MODES[this.mode].teams && p.team === q.team)) continue;
          const tp = rayBox(q.x, q.y, q.z, dx, dy, dz, p.x - 0.55, p.x + 0.55, p.y, p.y + 1.9, p.z - 0.55, p.z + 0.55);
          if (tp < t) t = tp;
        }
        if (t <= len) {
          at = [q.x + dx * (t - 0.08), q.y + dy * (t - 0.08), q.z + dz * (t - 0.08)];
          boom = true;
        }
      } else if (wall <= len) {
        // bounce: find which axis is blocked
        const hit = (x, y, z) => y < 0 || this.map.solids.some((s) => x > s.x0 && x < s.x1 && y > s.y0 && y < s.y1 && z > s.z0 && z < s.z1);
        if (hit(q.x + q.vx * dt, q.y, q.z)) q.vx *= -0.45;
        if (hit(q.x, q.y, q.z + q.vz * dt)) q.vz *= -0.45;
        if (hit(q.x, q.y + q.vy * dt - 0.05, q.z)) {
          q.vy *= -0.4;
          q.vx *= 0.75;
          q.vz *= 0.75;
        }
        if (wall > 0.06) {
          q.x += dx * (wall - 0.06);
          q.y += dy * (wall - 0.06);
          q.z += dz * (wall - 0.06);
        }
        if (boom) this.explode(q, q.x, q.y + 0.1, q.z);
        if (boom) this.projectiles.splice(i, 1);
        continue;
      }
      if (!at) {
        q.x += q.vx * dt;
        q.y = Math.max(0.05, q.y + q.vy * dt);
        q.z += q.vz * dt;
        at = [q.x, q.y, q.z];
      }
      if (boom) {
        this.projectiles.splice(i, 1);
        this.explode(q, ...at);
      }
    }
  }

  checkEnd() {
    if (this.over) return;
    const teams = MODES[this.mode].teams;
    const list = this.ranking();
    const top = teams ? Math.max(...this.teamScore) : list[0]?.kills ?? 0;
    if (top < this.limit && this.time < this.duration) return;
    if (teams) {
      const [a, b] = this.teamScore;
      this.over = { team: a === b ? -1 : a > b ? 0 : 1, text: a === b ? 'Draw' : `${TEAM_NAMES[a > b ? 0 : 1]} team wins` };
    } else {
      const tie = list.length > 1 && list[0].kills === list[1].kills;
      this.over = { id: tie ? 0 : list[0]?.id, text: tie ? 'Draw' : `${list[0]?.name} wins` };
    }
    this.emit('end', {});
  }

  ranking() {
    return [...this.players.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  }

  // world update (bots, projectiles, respawns, pickups, clock)
  step(dt) {
    if (this.over) return;
    this.time += dt;
    for (const p of this.players.values()) {
      if (p.dead) {
        p.respawnT -= dt;
        if (p.respawnT <= 0) this.spawn(p);
        continue;
      }
      p.protect = Math.max(0, p.protect - dt);
      if (p.bot) this.command(p.id, this.botCommand(p, dt));
      if (p.y < -5) this.damage(p, null, 999, 'fall');
    }
    this.moveProjectiles(dt);
    for (const k of this.pickups) {
      if (k.t > 0) {
        k.t -= dt;
        continue;
      }
      for (const p of this.players.values()) {
        if (p.dead || Math.hypot(p.x - k.x, p.z - k.z) > 0.9 || Math.abs(p.y - k.y) > 1.2) continue;
        const ch = charById(p.char);
        if (k.type === 'health') {
          if (p.hp >= ch.hp) continue;
          p.hp = Math.min(ch.hp, p.hp + 50);
        } else {
          const full = ch.weapons.every((w, i) => p.reserve[i] >= WEAPONS[w].reserve) && p.nades >= ch.grenades;
          if (full) continue;
          p.reserve = ch.weapons.map((w) => WEAPONS[w].reserve);
          p.nades = ch.grenades;
        }
        k.t = 15;
        this.emit('pickup', { id: p.id, kind: k.type });
        break;
      }
    }
    this.history.push({ t: this.time, pos: new Map([...this.players.values()].map((p) => [p.id, { x: p.x, y: p.y, z: p.z }])) });
    while (this.history.length && this.history[0].t < this.time - 0.6) this.history.shift();
    this.checkEnd();
  }

  canSee(a, b) {
    const ex = a.x;
    const ey = a.y + EYE;
    const ez = a.z;
    for (const h of [1.5, 0.9]) {
      const dx = b.x - ex;
      const dy = b.y + h - ey;
      const dz = b.z - ez;
      const d = Math.hypot(dx, dy, dz) || 1;
      if (rayWorld(this.map, ex, ey, ez, dx / d, dy / d, dz / d, d) >= d - 0.05) return true;
    }
    return false;
  }

  botCommand(p, dt) {
    const ai = p.ai;
    const diff = this.difficulty;
    const ch = charById(p.char);
    const cmd = { dt, f: 0, s: 0, yaw: p.yaw, pitch: p.pitch, b: 0, w: 0 };
    // acquire / keep a target
    let target = this.players.get(ai.target);
    if (target && (target.dead || !this.enemies(p, target))) target = null;
    ai.look = (ai.look || 0) - dt;
    if (ai.look <= 0) {
      ai.look = 0.2;
      let best = null;
      let bd = 70;
      for (const q of this.players.values()) {
        if (q.dead || !this.enemies(p, q)) continue;
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        const inView = Math.abs(wrap(yawTo(q.x - p.x, q.z - p.z) - p.yaw)) < 1.9 || d < 8;
        if (d < bd && inView && this.canSee(p, q)) { bd = d; best = q; }
      }
      if (best && (!target || best === target || !this.canSee(p, target) || bd < Math.hypot(target.x - p.x, target.z - p.z) * 0.7)) {
        if (best !== target) ai.seen = 0;
        target = best;
      }
      ai.visible = !!target && this.canSee(p, target);
    }
    ai.target = target?.id || 0;
    if (!target) ai.visible = false;

    // weapon choice
    const dist = target ? Math.hypot(target.x - p.x, target.z - p.z) : 99;
    let slot = 0;
    if (ch.weapons[1] === 'knife') slot = dist < 2.8 ? 1 : 0;
    else if (p.ammo[0] === 0 && (p.reserve[0] === 0 || dist < 25)) slot = 1;
    if (ch.weapons[0] === 'shotgun' && dist > 18) slot = 1;
    if (ch.weapons[0] === 'rocket' && dist < 5) slot = 1;
    cmd.w = slot;
    const w = WEAPONS[ch.weapons[slot]];

    // movement goal
    let goal = target;
    const needHealth = p.hp < ch.hp * 0.4;
    if (needHealth) {
      const h = this.pickups.filter((k) => k.type === 'health' && k.t <= 0).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      if (h) goal = h;
    }
    ai.repath -= dt;
    if (ai.repath <= 0 || !ai.path || ai.pi >= ai.path.length) {
      ai.repath = 1 + this.rand() * 0.6;
      let to = goal ? nodeAt(this.map, goal.x, goal.y, goal.z) : null;
      if (!to) {
        const nodes = buildNav(this.map).nodes;
        if (!ai.roam || ai.pi >= (ai.path?.length || 0)) ai.roam = nodes[Math.floor(this.rand() * nodes.length)];
        to = ai.roam;
      }
      ai.path = findPath(this.map, nodeAt(this.map, p.x, p.y, p.z), to);
      ai.pi = 1;
      if (!ai.path) ai.roam = null;
    }

    let moveX = 0;
    let moveZ = 0;
    const fighting = ai.visible && !needHealth && dist < (w.melee ? 2 : ch.weapons[0] === 'shotgun' ? 9 : ch.weapons[0] === 'sniper' ? 45 : 18);
    if (fighting) {
      ai.strafeT -= dt;
      if (ai.strafeT <= 0) {
        ai.strafeT = 0.5 + this.rand();
        ai.strafe = this.rand() < 0.5 ? -1 : 1;
        if (this.rand() < 0.15) cmd.b |= BTN.jump;
      }
      const ux = (target.x - p.x) / (dist || 1);
      const uz = (target.z - p.z) / (dist || 1);
      const push = ch.weapons[0] === 'rocket' && dist < 7 ? -1 : ch.weapons[0] === 'sniper' ? 0 : dist > 12 ? 0.6 : dist < 4 ? -0.5 : 0;
      moveX = -uz * ai.strafe * 0.8 + ux * push;
      moveZ = ux * ai.strafe * 0.8 + uz * push;
    } else if (ai.path && ai.pi < ai.path.length) {
      let n = ai.path[ai.pi];
      if (Math.hypot(n.x - p.x, n.z - p.z) < 0.45 && Math.abs(n.y - p.y) < 0.7) n = ai.path[++ai.pi];
      if (n) {
        moveX = n.x - p.x;
        moveZ = n.z - p.z;
        if (n.y - p.y > STEP && p.ground && Math.hypot(moveX, moveZ) < 1.5) cmd.b |= BTN.jump;
      }
    }
    // unstick
    ai.stuckT = (ai.stuckT || 0) + dt;
    if (ai.stuckT > 0.8) {
      const moved = Math.hypot(p.x - ai.lx, p.z - ai.lz);
      if (moved < 0.4 && !(fighting && ch.weapons[0] === 'sniper')) {
        cmd.b |= BTN.jump;
        ai.path = null;
        ai.roam = null;
        ai.strafe = -ai.strafe;
        ai.side = 0.5;
      }
      ai.lx = p.x;
      ai.lz = p.z;
      ai.stuckT = 0;
    }

    // aim
    let wantYaw = moveX || moveZ ? yawTo(moveX, moveZ) : p.yaw;
    let wantPitch = 0;
    if (target && ai.visible) {
      ai.seen += dt;
      const lead = w.projectile ? dist / w.projectile : 0;
      const tx = target.x + target.vx * lead - p.x;
      const tz = target.z + target.vz * lead - p.z;
      const ty = target.y + (w.projectile ? (target.ground ? 0.3 : 0.9) : 1.15) - (p.y + EYE);
      wantYaw = yawTo(tx, tz) + Math.sin(this.time * 3.1 + p.id * 7) * diff.err;
      wantPitch = Math.atan2(ty, Math.hypot(tx, tz)) + Math.sin(this.time * 2.3 + p.id * 3) * diff.err * 0.6;
    } else ai.seen = 0;
    const k = Math.min(1, diff.turn * dt);
    cmd.yaw = p.yaw + wrap(wantYaw - p.yaw) * k;
    cmd.pitch = p.pitch + (wantPitch - p.pitch) * k;

    // shoot
    if (target && ai.visible && ai.seen > diff.react && dist < w.range && Math.abs(wrap(wantYaw - cmd.yaw)) < 0.18) {
      const selfDanger = w.projectile && rayWorld(this.map, p.x, p.y + EYE, p.z, ...dirFrom(cmd.yaw, cmd.pitch), 4) < 3.5;
      if (!selfDanger && (w.auto || !p.fireHeld) && this.rand() < (w.auto ? Math.min(1, diff.burst + 0.2) : diff.burst)) cmd.b |= BTN.fire;
      if (ch.weapons[slot] === 'sniper') cmd.b |= BTN.aim;
      if (p.nades > 0 && dist > 9 && dist < 18 && this.rand() < dt * 0.12) cmd.b |= BTN.nade;
    } else if (!target && p.ammo[slot] < w.mag * 0.5) cmd.b |= BTN.reload;

    // convert the world direction into forward / strafe for the current view
    const sin = Math.sin(cmd.yaw);
    const cos = Math.cos(cmd.yaw);
    const ml = Math.hypot(moveX, moveZ);
    if (ml > 0.01) {
      moveX /= ml;
      moveZ /= ml;
      cmd.f = -sin * moveX - cos * moveZ;
      cmd.s = cos * moveX - sin * moveZ;
    }
    return cmd;
  }
}
