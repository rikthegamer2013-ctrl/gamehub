// 11-a-side match simulation. Pure JS (no DOM): runs in the browser for single player and on the
// server for online matches. Units: metres and seconds. x = length (-52.5..52.5), y = width (-34..34),
// z = height. team 0 attacks +x in the first half.
import { FORMATION } from './teams.js';

export const PITCH = { hl: 52.5, hw: 34, goalHW: 3.66, goalH: 2.44, boxDepth: 16.5, boxHW: 20.16, spot: 11, circle: 9.15 };
const G = 9.81;
const CONTROL_R = 1.15;

export const DIFFICULTY = {
  easy: { speed: 0.9, error: 1.9, react: 0.45, tackle: 0.5, shoot: 0.75 },
  medium: { speed: 0.97, error: 1.25, react: 0.28, tackle: 0.75, shoot: 0.9 },
  hard: { speed: 1.02, error: 0.85, react: 0.16, tackle: 1.0, shoot: 1.0 },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hyp = Math.hypot;
const dist = (a, b) => hyp(a.x - b.x, a.y - b.y);
const norm = (x, y) => {
  const l = hyp(x, y);
  return l > 1e-6 ? [x / l, y / l] : [0, 0];
};

export class Match {
  /**
   * opts: { teams:[teamA, teamB], halfSeconds, humans:[bool,bool], difficulty, knockout, seed }
   */
  constructor(opts) {
    this.teams = opts.teams;
    this.halfSeconds = opts.halfSeconds || 180;
    this.humans = opts.humans || [true, false];
    this.diff = DIFFICULTY[opts.difficulty] || DIFFICULTY.medium;
    this.knockout = !!opts.knockout;
    this.seed = (opts.seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0;

    this.score = [0, 0];
    this.penScore = [0, 0];
    this.half = 1; // 1, 2 = normal time; 3, 4 = extra time
    this.clock = 0; // real seconds played in this half
    this.time = 0; // total sim time
    this.events = [];
    this.stats = [0, 1].map(() => ({ shots: 0, onTarget: 0, passes: 0, fouls: 0, corners: 0, offsides: 0, possession: 0 }));
    this.scorers = [];
    this.pens = null;
    this.restart = null;
    this.offside = null;
    this.shot = null;
    this.kickoffTeam = 0;

    this.players = [];
    for (let t = 0; t < 2; t++) {
      this.teams[t].players.forEach((p, i) => {
        const f = FORMATION[i];
        const r = p.rating;
        this.players.push({
          id: this.players.length,
          team: t,
          idx: i,
          role: f.role,
          name: p.name,
          num: p.num,
          rating: r,
          pace: 6.3 + (r - 75) * 0.055 + (f.role === 'FW' ? 0.35 : f.role === 'DF' ? -0.1 : 0),
          skill: clamp((r - 65) / 30, 0.2, 1),
          x: 0, y: 0, vx: 0, vy: 0, fx: t ? -1 : 1, fy: 0,
          stamina: 1, stun: 0, slide: 0, kickCd: 0, tackleCd: 0, dive: 0, anim: 0, kickAnim: 0,
          think: this.rand() * 0.3, aim: null, sprint: false,
        });
      });
    }
    this.ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, owner: -1, lastTouch: -1, lastTeam: 0, held: false, free: 0, target: -1 };
    this.ctl = [9, 20]; // controlled player per team
    this.input = [this.blankInput(), this.blankInput()];
    this.switchLock = [0, 0];
    this.setupKickoff(0);
  }

  rand() {
    this.seed = (this.seed + 0x6d2b79f5) >>> 0;
    let t = this.seed;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  blankInput() {
    return { mx: 0, my: 0, sprint: false, actions: [] };
  }

  setInput(team, inp) {
    const cur = this.input[team];
    cur.mx = clamp(+inp.mx || 0, -1, 1);
    cur.my = clamp(+inp.my || 0, -1, 1);
    cur.sprint = !!inp.sprint;
    if (inp.actions) for (const a of inp.actions) if (cur.actions.length < 6) cur.actions.push(a);
  }

  dir(team) {
    const flip = this.half === 2 || this.half === 4;
    return (team === 0) !== flip ? 1 : -1;
  }

  teamPlayers(t) {
    return this.players.slice(t * 11, t * 11 + 11);
  }

  emit(type, extra) {
    if (this.events.length < 60) this.events.push({ type, ...extra });
  }

  get minute() {
    const base = [0, 45, 90, 105][this.half - 1];
    const len = this.half <= 2 ? 45 : 15;
    return base + Math.min(len + 4, (this.clock / this.halfLength()) * len);
  }

  halfLength() {
    return this.half <= 2 ? this.halfSeconds : Math.max(30, this.halfSeconds / 3);
  }

  // ------------------------------------------------------------------ set pieces
  formationSpot(p, ballX, ballY, attacking) {
    const f = FORMATION[p.idx];
    const d = this.dir(p.team);
    const u = ballX * d; // + = ball in the opponent half
    if (p.role === 'GK') {
      const gx = -PITCH.hl + 1.2 + clamp((u + PITCH.hl) * 0.05, 0, 5);
      return [gx * d, clamp(ballY * 0.12, -3, 3)];
    }
    // block of outfield players, anchored to the ball
    let x = -PITCH.hl + f.depth * PITCH.hl * 1.55;
    x += u * (attacking ? 0.62 : 0.55) + (attacking ? 9 : -4);
    const min = -PITCH.hl + (p.role === 'DF' ? 8 : p.role === 'MF' ? 14 : 24);
    const max = PITCH.hl - (p.role === 'DF' ? 38 : p.role === 'MF' ? 18 : 8);
    x = clamp(x, min, max);
    // lateral slots are mirrored with the attacking direction; the shift towards the ball is not
    const y = f.lat * d * PITCH.hw * (attacking ? 0.86 : 0.64) + ballY * (attacking ? 0.18 : 0.38);
    return [x * d, clamp(y, -PITCH.hw + 2, PITCH.hw - 2)];
  }

  setupKickoff(team) {
    this.kickoffTeam = team;
    const b = this.ball;
    Object.assign(b, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, owner: -1, held: false, target: -1 });
    this.offside = null;
    for (const p of this.players) {
      const f = FORMATION[p.idx];
      const d = this.dir(p.team);
      let x = -PITCH.hl + f.depth * PITCH.hl * 1.12;
      x = Math.min(x, -2);
      const y = f.lat * PITCH.hw * 0.72;
      p.x = (p.role === 'GK' ? -PITCH.hl + 1.5 : x) * d;
      p.y = y * d;
      p.vx = p.vy = 0;
      p.fx = d;
      p.fy = 0;
      p.stun = p.slide = p.dive = 0;
      if (p.team !== team && p.role !== 'GK' && hyp(p.x, p.y) < PITCH.circle + 0.5) p.x = -(PITCH.circle + 0.8) * d;
    }
    const taker = this.players[team * 11 + 9];
    const mate = this.players[team * 11 + 6];
    const d = this.dir(team);
    taker.x = -0.5 * d;
    taker.y = 0;
    mate.x = -2.5 * d;
    mate.y = 5 * d;
    this.restart = { type: 'kickoff', team, x: 0, y: 0, taker: taker.id, t: 0 };
    this.phase = 'restart';
    this.ctl[team] = taker.id;
    const other = 1 - team;
    this.ctl[other] = other * 11 + 9;
  }

  stopPlay(type, team, x, y) {
    if (type === 'corner') this.stats[team].corners++;
    const b = this.ball;
    Object.assign(b, { x, y, z: 0, vx: 0, vy: 0, vz: 0, owner: -1, held: false, target: -1 });
    this.offside = null;
    let taker;
    const mine = this.teamPlayers(team).filter((p) => p.role !== 'GK');
    if (type === 'goalkick') taker = this.players[team * 11];
    else if (type === 'penalty') taker = this.players[team * 11 + 9];
    else taker = mine.reduce((a, p) => (hyp(p.x - x, p.y - y) < hyp(a.x - x, a.y - y) ? p : a), mine[0]);
    const d = this.dir(team);
    this.restart = { type, team, x, y, taker: taker.id, t: 0 };
    this.phase = 'restart';
    // place the taker just behind the ball
    let fx = d;
    let fy = 0;
    if (type === 'throwin') { fx = 0; fy = -Math.sign(y); }
    if (type === 'corner') [fx, fy] = norm(d * (PITCH.hl - 8) - x, -y);
    taker.x = x - fx * 0.9;
    taker.y = y - fy * 0.9;
    taker.fx = fx;
    taker.fy = fy;
    taker.vx = taker.vy = 0;
    taker.stun = taker.slide = 0;
    this.arrangeFor(type, team, x, y, taker);
    this.ctl[team] = taker.id;
    this.ctl[1 - team] = this.nearest(1 - team, x, y, true).id;
    this.emit(type, { team });
  }

  arrangeFor(type, team, x, y, taker) {
    const d = this.dir(team);
    for (const p of this.players) {
      if (p === taker) continue;
      p.stun = p.slide = p.dive = 0;
      if (p.role === 'GK') {
        const gd = this.dir(p.team);
        p.x = (-PITCH.hl + (type === 'penalty' && p.team !== team ? 0.2 : 1.5)) * gd;
        p.y = type === 'corner' && p.team !== team ? Math.sign(y) * 1.2 : 0;
        p.vx = p.vy = 0;
        continue;
      }
      let tx;
      let ty;
      if (type === 'corner') {
        // crowd the box
        const attack = p.team === team;
        const goalX = d * PITCH.hl;
        const spots = attack ? [[8, -6], [6, 3], [11, 0], [9, 8], [14, -9], [18, 4], [25, -2], [30, 14], [35, -12], [40, 3]] : [[5, -4], [4.5, 2], [8, 0], [7, 7], [10, -8], [12, 3], [16, -1], [19, 9], [24, -10], [30, 2]];
        const s = spots[(p.idx - 1) % spots.length];
        tx = goalX - d * s[0];
        ty = s[1];
      } else if (type === 'penalty') {
        tx = d * (PITCH.hl - PITCH.boxDepth - 1.5 - (p.idx % 3) * 1.5);
        ty = (p.idx - 5.5) * 3.2 + (p.team ? 1.4 : 0);
      } else {
        [tx, ty] = this.formationSpot(p, x, y, p.team === team);
      }
      p.x = clamp(tx, -PITCH.hl + 1, PITCH.hl - 1);
      p.y = clamp(ty, -PITCH.hw + 1, PITCH.hw - 1);
      p.vx = p.vy = 0;
      // opponents keep their distance from the ball
      if (p.team !== team && type !== 'goalkick') {
        const min = type === 'throwin' ? 3 : PITCH.circle;
        const dd = hyp(p.x - x, p.y - y);
        if (dd < min) {
          const [ux, uy] = norm(p.x - x || -d, p.y - y || 0.1);
          p.x = clamp(x + ux * min, -PITCH.hl, PITCH.hl);
          p.y = clamp(y + uy * min, -PITCH.hw, PITCH.hw);
        }
      }
      if (type === 'goalkick' && p.team !== team && p.x * d < -PITCH.hl + PITCH.boxDepth + 2) p.x = d * (-PITCH.hl + PITCH.boxDepth + 3);
    }
    // somebody offers a short option for throw-ins and free kicks
    if (type === 'throwin' || type === 'freekick') {
      const helper = this.nearest(team, x, y, true, taker.id);
      helper.x = clamp(x + d * 6, -PITCH.hl + 1, PITCH.hl - 1);
      helper.y = clamp(y - (Math.sign(y) || 1) * 7, -PITCH.hw + 1, PITCH.hw - 1);
    }
  }

  nearest(team, x, y, outfield = false, except = -1) {
    let best = null;
    let bd = Infinity;
    for (let i = team * 11; i < team * 11 + 11; i++) {
      const p = this.players[i];
      if (p.id === except || (outfield && p.role === 'GK')) continue;
      const d = hyp(p.x - x, p.y - y) + (p.stun > 0 ? 4 : 0);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ main step
  step(dt) {
    if (this.phase === 'full') return;
    this.time += dt;
    if (this.phase === 'goal' || this.phase === 'half') {
      this.pause -= dt;
      this.moveBall(dt, true);
      for (const p of this.players) this.movePlayer(p, 0, 0, false, dt);
      this.input[0].actions.length = this.input[1].actions.length = 0;
      if (this.pause <= 0) this.afterPause();
      return;
    }
    if (this.phase === 'pens') return this.stepPens(dt);

    for (const p of this.players) {
      p.kickCd = Math.max(0, p.kickCd - dt);
      p.tackleCd = Math.max(0, p.tackleCd - dt);
      p.kickAnim = Math.max(0, p.kickAnim - dt);
    }
    this.switchLock[0] = Math.max(0, this.switchLock[0] - dt);
    this.switchLock[1] = Math.max(0, this.switchLock[1] - dt);

    if (this.phase === 'restart') return this.stepRestart(dt);

    this.clock += dt;
    const owner = this.ball.owner >= 0 ? this.players[this.ball.owner] : null;
    this.stats[owner ? owner.team : this.ball.lastTeam].possession += dt;

    this.updateControl();
    const plan = [this.teamPlan(0), this.teamPlan(1)];
    for (const p of this.players) {
      if (this.humans[p.team] && this.ctl[p.team] === p.id) this.humanPlayer(p, dt);
      else this.aiPlayer(p, plan[p.team], dt);
    }
    if (this.phase !== 'play') return; // a foul was given this tick
    this.separate();
    this.moveBall(dt, false);
    if (this.phase !== 'play') return;
    this.possession(dt);
    this.checkTime();
  }

  stepRestart(dt) {
    const r = this.restart;
    r.t += dt;
    const taker = this.players[r.taker];
    const b = this.ball;
    b.x = r.x;
    b.y = r.y;
    b.z = r.type === 'throwin' ? 2 : 0;
    for (const p of this.players) this.movePlayer(p, 0, 0, false, dt);
    const human = this.humans[r.team];
    const inp = this.input[r.team];
    if (human) {
      // aim with the stick
      if (inp.mx || inp.my) {
        const [ux, uy] = norm(inp.mx, inp.my);
        taker.fx = ux;
        taker.fy = uy;
      }
      let done = false;
      while (inp.actions.length && !done) {
        const a = inp.actions.shift();
        if (r.t > 0.35 && (a.a === 'a' || a.a === 'b' || a.a === 'c' || a.a === 'd')) {
          this.takeRestart(a.a, a.power ?? 0.6);
          done = true;
        }
      }
      if (!done && r.t > 8) this.takeRestart('auto');
    } else if (r.t > 1.3) this.takeRestart('auto');
    this.input[1 - r.team].actions.length = 0;
  }

  takeRestart(btn, power = 0.6) {
    const r = this.restart;
    const taker = this.players[r.taker];
    const b = this.ball;
    this.phase = 'play';
    this.restart = null;
    b.owner = taker.id;
    b.lastTouch = taker.id;
    b.lastTeam = taker.team;
    const noOffside = r.type === 'throwin' || r.type === 'corner' || r.type === 'goalkick';
    const d = this.dir(r.team);
    const human = this.humans[r.team] && btn !== 'auto';
    if (r.type === 'kickoff') {
      const mate = this.players[r.team * 11 + 6];
      this.emit('whistle', {});
      this.kickTo(taker, mate, 'pass', true);
    } else if (r.type === 'penalty') {
      const inp = this.input[r.team];
      const aimY = human ? (Math.abs(inp.my) > 0.2 ? Math.sign(inp.my) : 0) : [-1, 0, 1][Math.floor(this.rand() * 3)];
      this.shoot(taker, human ? power : 0.65, aimY, true);
    } else if (r.type === 'corner') {
      if (btn === 'a' && human) this.passDir(taker, taker.fx, taker.fy, 'pass', noOffside);
      else this.crossToBox(taker);
    } else if (r.type === 'goalkick') {
      if (btn === 'b' || btn === 'd' || btn === 'auto') {
        const fw = this.players[r.team * 11 + (this.rand() < 0.5 ? 9 : 5 + Math.floor(this.rand() * 3))];
        if (btn === 'auto' && this.rand() < 0.6) this.kickTo(taker, this.bestPass(taker, d, 0, true)?.p || fw, 'pass', true);
        else this.kickTo(taker, fw, 'lob', true);
      } else this.passDir(taker, taker.fx, taker.fy, 'pass', true);
    } else {
      // throw-in or free kick
      if (r.type === 'freekick' && (btn === 'b' || (btn === 'auto' && hyp(d * PITCH.hl - r.x, r.y) < 27))) {
        const inp = this.input[r.team];
        this.shoot(taker, human ? power : 0.6, human ? inp.my : 0);
      } else if (btn === 'd' && r.type === 'freekick') this.crossToBox(taker);
      else if (human) this.passDir(taker, taker.fx, taker.fy, 'pass', noOffside);
      else {
        const best = this.bestPass(taker, d, 0, true);
        this.kickTo(taker, best?.p || this.nearest(r.team, r.x, r.y, true, taker.id), 'pass', noOffside);
      }
      if (r.type === 'throwin') {
        const s = Math.min(1, 17 / (hyp(b.vx, b.vy) || 1));
        b.vx *= s;
        b.vy *= s;
        b.z = 2;
        b.vz = 2;
      }
    }
    taker.kickCd = 0.8;
  }

  afterPause() {
    if (this.phase === 'goal') {
      this.setupKickoff(this.concededBy);
      return;
    }
    // half-time style breaks
    this.half++;
    this.clock = 0;
    this.setupKickoff(this.half % 2 === 0 ? 1 : 0);
  }

  checkTime() {
    const len = this.halfLength();
    if (this.clock < len) return;
    // let an attack finish (stoppage time), but not for ever
    const b = this.ball;
    const attacking = Math.abs(b.x) > PITCH.hl - 28;
    if (attacking && this.clock < len + Math.min(12, len * 0.15)) return;
    this.endHalf();
  }

  endHalf() {
    this.emit('whistle', { long: true });
    const level = this.score[0] === this.score[1];
    if (this.half === 1 || this.half === 3) {
      this.phase = 'half';
      this.pause = 3;
      this.emit('halftime', {});
    } else if (this.half === 2 && this.knockout && level) {
      this.phase = 'half';
      this.pause = 3;
      this.emit('extratime', {});
    } else if (this.half === 4 && this.knockout && level) {
      this.startPens();
    } else {
      this.phase = 'full';
      this.emit('fulltime', {});
    }
    this.ball.owner = -1;
    this.ball.held = false;
  }

  // ------------------------------------------------------------------ control selection
  updateControl() {
    const b = this.ball;
    for (let t = 0; t < 2; t++) {
      if (!this.humans[t]) continue;
      const inp = this.input[t];
      if (b.owner >= 0 && this.players[b.owner].team === t) {
        this.ctl[t] = b.owner;
        continue;
      }
      // manual switch: 'a' while not in possession
      const k = inp.actions.findIndex((a) => a.a === 'a');
      if (k >= 0) {
        inp.actions.splice(k, 1);
        const n = this.nearest(t, b.x + b.vx * 0.35, b.y + b.vy * 0.35, true, this.ctl[t]);
        this.ctl[t] = n.id;
        this.switchLock[t] = 1.2;
        continue;
      }
      if (this.switchLock[t] > 0) continue;
      if (b.target >= 0 && this.players[b.target].team === t) {
        this.ctl[t] = b.target;
        continue;
      }
      const cur = this.players[this.ctl[t]];
      const n = this.nearest(t, b.x + b.vx * 0.35, b.y + b.vy * 0.35, true);
      if (dist(cur, b) > dist(n, b) + 9 || cur.role === 'GK') {
        this.ctl[t] = n.id;
        this.switchLock[t] = 0.6;
      }
    }
  }

  // ------------------------------------------------------------------ movement
  movePlayer(p, dx, dy, sprint, dt, speedScale = 1) {
    if (p.stun > 0) {
      p.stun -= dt;
      dx = dy = 0;
    }
    if (p.slide > 0) {
      p.slide -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const k = Math.exp(-2.4 * dt);
      p.vx *= k;
      p.vy *= k;
      if (p.slide <= 0) p.stun = Math.max(p.stun, 0.55);
      this.clampPlayer(p);
      return;
    }
    const mag = Math.min(1, hyp(dx, dy));
    const canSprint = sprint && p.stamina > 0.05 && mag > 0.1;
    p.sprint = canSprint;
    p.stamina = clamp(p.stamina + (canSprint ? -0.11 : mag > 0.5 ? 0.035 : 0.09) * dt, 0, 1);
    let top = p.pace * (canSprint ? 1.22 : 0.92) * speedScale;
    if (this.ball.owner === p.id) top *= canSprint ? 0.9 : 0.88;
    const [ux, uy] = norm(dx, dy);
    const tvx = ux * top * mag;
    const tvy = uy * top * mag;
    const acc = (this.ball.owner === p.id ? 8 : 10.5) * dt;
    p.vx += clamp(tvx - p.vx, -acc * top * 0.5, acc * top * 0.5);
    p.vy += clamp(tvy - p.vy, -acc * top * 0.5, acc * top * 0.5);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const sp = hyp(p.vx, p.vy);
    if (mag > 0.15) {
      // turn towards where we want to go
      const k = 1 - Math.exp(-14 * dt);
      const [nx, ny] = norm(p.fx + (ux - p.fx) * k + 1e-4, p.fy + (uy - p.fy) * k);
      p.fx = nx;
      p.fy = ny;
    }
    p.anim += sp * dt;
    this.clampPlayer(p);
  }

  clampPlayer(p) {
    p.x = clamp(p.x, -PITCH.hl - 2.5, PITCH.hl + 2.5);
    p.y = clamp(p.y, -PITCH.hw - 2, PITCH.hw + 2);
  }

  separate() {
    const ps = this.players;
    for (let i = 0; i < 22; i++) {
      for (let j = i + 1; j < 22; j++) {
        const a = ps[i];
        const b = ps[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.64 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (0.8 - d) / 2;
        const ux = dx / d;
        const uy = dy / d;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
      }
    }
  }

  // ------------------------------------------------------------------ human player
  humanPlayer(p, dt) {
    const inp = this.input[p.team];
    const has = this.ball.owner === p.id;
    const acts = inp.actions;
    while (acts.length) {
      const a = acts.shift();
      const aimX = inp.mx || inp.my ? inp.mx : p.fx;
      const aimY = inp.mx || inp.my ? inp.my : p.fy;
      if (has && this.ball.owner === p.id) {
        if (a.a === 'a') this.passDir(p, aimX, aimY, 'pass');
        else if (a.a === 'c') this.passDir(p, aimX, aimY, 'through');
        else if (a.a === 'd') {
          const d = this.dir(p.team);
          if (p.x * d > 22 && Math.abs(p.y) > 13) this.crossToBox(p);
          else this.passDir(p, aimX, aimY, 'lob');
        } else if (a.a === 'b') this.shoot(p, a.power ?? 0.5, inp.my);
      } else {
        if (a.a === 'bd') this.tackle(p);
        else if (a.a === 'd') this.slideTackle(p);
        else if (a.a === 'b' || a.a === 'c') {
          // first-time shot if the ball is right there
          const b = this.ball;
          if (b.owner < 0 && dist(p, b) < 1.9 && b.z < 2.2 && p.kickCd <= 0) {
            this.takeBall(p);
            if (this.ball.owner === p.id) this.shoot(p, a.power ?? 0.6, inp.my);
          }
        }
      }
    }
    if (p.role === 'GK' && this.ball.held && this.ball.owner === p.id) {
      p.think -= dt;
      if (p.think < -5) this.kickTo(p, this.players[p.team * 11 + 9], 'lob'); // cannot hold it for ever
      return this.movePlayer(p, inp.mx * 0.4, inp.my * 0.4, false, dt);
    }
    let dx = inp.mx;
    let dy = inp.my;
    // if a pass is coming to us and the player gives no input, run to meet it
    if (!dx && !dy && this.ball.target === p.id && this.ball.owner < 0) {
      const [tx, ty] = this.intercept(p);
      if (hyp(tx - p.x, ty - p.y) > 0.3) [dx, dy] = norm(tx - p.x, ty - p.y);
    }
    this.movePlayer(p, dx, dy, inp.sprint, dt, p.sprint ? 1.02 : 1);
  }

  // ------------------------------------------------------------------ team AI
  predict(t) {
    const b = this.ball;
    if (b.owner >= 0) {
      const o = this.players[b.owner];
      return { x: o.x + o.vx * t * 0.7, y: o.y + o.vy * t * 0.7, z: 0 };
    }
    const k = b.z > 0.3 ? 0.12 : 0.55;
    const f = (1 - Math.exp(-k * t)) / k;
    return {
      x: b.x + b.vx * f,
      y: b.y + b.vy * f,
      z: Math.max(0, b.z + b.vz * t - 0.5 * G * t * t),
    };
  }

  intercept(p) {
    for (let t = 0; t <= 3; t += 0.12) {
      const q = this.predict(t);
      if (q.z < 2 && hyp(q.x - p.x, q.y - p.y) <= p.pace * t + 0.8) return [q.x, q.y, t];
    }
    const q = this.predict(3);
    return [q.x, q.y, 3 + hyp(q.x - p.x, q.y - p.y) / p.pace];
  }

  teamPlan(team) {
    const b = this.ball;
    const owner = b.owner >= 0 ? this.players[b.owner] : null;
    const attacking = owner ? owner.team === team : b.lastTeam === team;
    const d = this.dir(team);
    // who goes to the ball
    const times = [];
    for (let i = team * 11 + 1; i < team * 11 + 11; i++) {
      const p = this.players[i];
      if (p.stun > 0 || p.slide > 0) continue;
      if (owner) times.push([p, dist(p, owner) / p.pace]);
      else times.push([p, this.intercept(p)[2]]);
    }
    times.sort((a, b2) => a[1] - b2[1]);
    const chase = new Set();
    if (!owner) {
      if (times[0]) chase.add(times[0][0].id);
      if (b.target >= 0 && this.players[b.target].team === team) chase.add(b.target);
    } else if (owner.team !== team && !b.held) {
      if (times[0]) chase.add(times[0][0].id);
      // second presser only near our own goal
      if (times[1] && owner.x * d < -15) chase.add(times[1][0].id);
    }
    // offside line = second-last opponent
    const opp = this.teamPlayers(1 - team).map((p) => p.x * d).sort((a, c) => c - a);
    const line = Math.max(opp[1] ?? 0, b.x * d, 0);
    return { chase, attacking, line, owner };
  }

  aiPlayer(p, plan, dt) {
    const b = this.ball;
    const d = this.dir(p.team);
    const human = this.humans[p.team];
    // the AI opponent uses the difficulty settings; a human's team-mates are always "medium-good"
    const diff = human ? DIFFICULTY.medium : this.humans[1 - p.team] ? this.diff : DIFFICULTY.medium;
    if (b.owner === p.id) return this.aiOwner(p, diff, dt);
    if (p.role === 'GK') return this.aiKeeper(p, plan, dt);

    let tx;
    let ty;
    let sprint = false;
    if (plan.chase.has(p.id)) {
      if (plan.owner) {
        const o = plan.owner;
        // get goal-side of the carrier, then go for the ball
        const [gx, gy] = norm(-d * PITCH.hl - o.x, -o.y);
        const dd = dist(p, o);
        const lead = dd > 3 ? 1.6 : 0.2;
        tx = o.x + o.vx * 0.2 + gx * lead;
        ty = o.y + o.vy * 0.2 + gy * lead;
        sprint = dd > 3 && p.stamina > 0.3;
        if (dist(p, b) < 1.7 && p.tackleCd <= 0 && o.team !== p.team) {
          const careful = o.x * d < -PITCH.hl + PITCH.boxDepth + 1 ? 0.55 : 1;
          const rate = 1.5 * diff.tackle * careful;
          if (this.rand() < rate * dt) this.tackle(p);
        }
      } else {
        [tx, ty] = this.intercept(p);
        sprint = dist(p, b) > 3;
      }
    } else {
      [tx, ty] = this.formationSpot(p, b.x, b.y, plan.attacking);
      if (plan.attacking) {
        // attackers hold the line and make runs
        if (p.role === 'FW') {
          const run = Math.sin(this.time * 0.7 + p.id * 2.1);
          tx = d * Math.min(plan.line - 0.8 + (run > 0.6 ? 2 : -2), PITCH.hl - 7);
          tx = d * Math.max(tx * d, b.x * d - 4);
        } else if (tx * d > plan.line - 0.5) tx = d * (plan.line - 0.8);
        ty += Math.sin(this.time * 0.9 + p.id) * 2.5;
      } else {
        // mark the most dangerous opponent near our spot
        let mark = null;
        let md = p.role === 'DF' ? 13 : 9;
        for (const o of this.teamPlayers(1 - p.team)) {
          if (o.role === 'GK') continue;
          const dd = hyp(o.x - tx, o.y - ty);
          if (dd < md) {
            md = dd;
            mark = o;
          }
        }
        if (mark) {
          const [gx, gy] = norm(-d * PITCH.hl - mark.x, -mark.y);
          const w = p.role === 'DF' ? 0.85 : 0.6;
          tx = tx * (1 - w) + (mark.x + gx * 1.8) * w;
          ty = ty * (1 - w) + (mark.y + gy * 1.8) * w;
        }
      }
      sprint = hyp(tx - p.x, ty - p.y) > 11 && p.stamina > 0.5;
    }
    const dd = hyp(tx - p.x, ty - p.y);
    const m = dd < 0.4 ? 0 : Math.min(1, dd / 3);
    const [ux, uy] = norm(tx - p.x, ty - p.y);
    this.movePlayer(p, ux * m, uy * m, sprint, dt, diff.speed);
    if (m === 0 || dd < 1.5) {
      // face the ball while waiting
      const [fx, fy] = norm(b.x - p.x, b.y - p.y);
      if (fx || fy) {
        p.fx = fx;
        p.fy = fy;
      }
    }
  }

  aiOwner(p, diff, dt) {
    const d = this.dir(p.team);
    const b = this.ball;
    const goalX = d * PITCH.hl;
    const gd = hyp(goalX - p.x, p.y);
    const opps = this.teamPlayers(1 - p.team);
    let pressure = Infinity;
    for (const o of opps) pressure = Math.min(pressure, dist(p, o));

    if (p.role === 'GK' && b.held) {
      p.think -= dt;
      this.movePlayer(p, 0, 0, false, dt);
      p.fx = d;
      p.fy = 0;
      if (p.think <= 0) {
        const best = this.bestPass(p, d, 0, true);
        if (best && this.rand() < 0.65) this.kickTo(p, best.p, best.d > 28 ? 'lob' : 'pass');
        else this.kickTo(p, this.players[p.team * 11 + 9], 'lob');
      }
      return;
    }

    p.think -= dt;
    if (p.think <= 0) {
      p.think = diff.react * (0.7 + this.rand() * 0.6);
      // shoot?
      const angleOk = Math.abs(p.y) < 14 + (PITCH.hl - Math.abs(p.x)) * 0.8 && p.x * d > 0;
      if (angleOk && gd < 27) {
        let blockers = 0;
        for (const o of opps) {
          if (o.role === 'GK') continue;
          if (this.distToSegment(o, p, { x: goalX, y: 0 }) < 1.2) blockers++;
        }
        const want = (gd < 12 ? 0.95 : gd < 17 ? 0.7 : gd < 22 ? 0.35 : 0.14) * diff.shoot * (blockers > 1 ? 0.35 : blockers ? 0.7 : 1);
        if (this.rand() < want) return this.shoot(p, 0.45 + clamp((gd - 10) / 30, 0, 0.35), (this.rand() < 0.5 ? -1 : 1) * (0.55 + this.rand() * 0.45));
      }
      // cross from wide
      if (p.x * d > 32 && Math.abs(p.y) > 17 && this.rand() < 0.5) return this.crossToBox(p);
      // pass?
      const best = this.bestPass(p, d, 0, false);
      if (best) {
        const urge = pressure < 2.5 ? 0.85 : pressure < 5 ? 0.4 : 0.16;
        if (this.rand() < urge || (best.score > 1.3 && this.rand() < 0.5)) {
          const through = best.p.role === 'FW' && best.p.x * d > p.x * d + 6 && this.rand() < 0.4;
          return this.kickTo(p, best.p, through ? 'through' : best.d > 30 || best.lane < 1 ? 'lob' : 'pass');
        }
      } else if (pressure < 1.8 && p.x * d < -25) {
        return this.kickTo(p, this.players[p.team * 11 + 9], 'lob'); // clear it
      }
    }
    // dribble: towards goal, bending away from opponents
    let [ux, uy] = norm(goalX - d * 6 - p.x, -p.y * 0.6);
    for (const o of opps) {
      const dd = dist(p, o);
      if (dd > 6) continue;
      const [ax, ay] = norm(p.x - o.x, p.y - o.y);
      const w = ((6 - dd) / 6) * 1.3;
      ux += ax * w;
      uy += ay * w;
    }
    if (Math.abs(p.y) > PITCH.hw - 4) uy -= Math.sign(p.y) * 0.8;
    if (Math.abs(p.x) > PITCH.hl - 4) ux -= Math.sign(p.x) * 0.8;
    const [nx, ny] = norm(ux, uy);
    this.movePlayer(p, nx, ny, pressure > 4 && p.stamina > 0.4, dt, diff.speed);
  }

  aiKeeper(p, plan, dt) {
    const b = this.ball;
    const d = this.dir(p.team);
    const goalX = -d * PITCH.hl;
    const incoming = b.owner < 0 && b.vx * -d > 6 && (b.x - goalX) * d < 32;
    let tx = goalX + d * 1.3;
    let ty = clamp(b.y * 0.16, -2.8, 2.8);
    let sprint = false;
    if (incoming) {
      const tt = Math.abs((b.x - (goalX + d * 0.8)) / (b.vx || 1));
      const py = b.y + b.vy * tt;
      if (Math.abs(py) < PITCH.goalHW + 1.6 && tt < 1.4) {
        // dive: a short burst towards where the ball will cross
        const human = this.humans[1 - p.team];
        const reflex = (human ? this.diff.speed : 1) * (1.7 + p.skill * 1.6);
        const dy = py - p.y;
        const move = clamp(dy, -reflex * dt, reflex * dt);
        p.y += move;
        p.vx = 0;
        p.vy = move / dt;
        if (Math.abs(dy) > 0.6 && tt < 0.55) p.dive = 0.5 * Math.sign(dy);
        p.fx = d;
        p.fy = 0;
        p.anim += dt * 3;
        return;
      }
    }
    if (p.dive) p.dive = Math.abs(p.dive) <= dt ? 0 : p.dive - Math.sign(p.dive) * dt;
    const inBox = (b.x - goalX) * d < PITCH.boxDepth - 1 && Math.abs(b.y) < PITCH.boxHW - 2;
    if (b.owner < 0 && inBox && !incoming) {
      const [ix, iy, t] = this.intercept(p);
      const theirs = this.nearest(1 - p.team, b.x, b.y);
      if (t < dist(theirs, b) / theirs.pace + 0.25) {
        tx = ix;
        ty = iy;
        sprint = true;
      }
    } else if (plan.owner && plan.owner.team !== p.team && inBox) {
      // close down a one-on-one
      const o = plan.owner;
      const cover = this.teamPlayers(p.team).some((q) => q.role !== 'GK' && dist(q, o) < 3);
      if (!cover && dist(p, o) < 13) {
        tx = o.x;
        ty = o.y;
        sprint = true;
        if (dist(p, b) < 1.9 && p.tackleCd <= 0) {
          p.tackleCd = 0.8;
          if (this.rand() < 0.45 + p.skill * 0.25) this.takeBall(p, true);
        }
      }
    }
    const dd = hyp(tx - p.x, ty - p.y);
    const m = dd < 0.25 ? 0 : Math.min(1, dd / 2);
    const [ux, uy] = norm(tx - p.x, ty - p.y);
    this.movePlayer(p, ux * m, uy * m, sprint, dt);
    if (!sprint) {
      const [fx, fy] = norm(b.x - p.x, b.y - p.y);
      if (fx || fy) {
        p.fx = fx;
        p.fy = fy;
      }
    }
  }

  distToSegment(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1);
    return hyp(p.x - a.x - dx * t, p.y - a.y - dy * t);
  }

  isOffsidePosition(q, d) {
    const opp = this.teamPlayers(1 - q.team).map((p) => p.x * d).sort((a, c) => c - a);
    return q.x * d > 0 && q.x * d > this.ball.x * d + 0.3 && q.x * d > (opp[1] ?? 0) + 0.3;
  }

  bestPass(p, d, _unused, allowBack) {
    let best = null;
    for (const q of this.teamPlayers(p.team)) {
      if (q === p || q.role === 'GK') continue;
      const dd = dist(p, q);
      if (dd < 4 || dd > 45) continue;
      if (this.isOffsidePosition(q, d) && this.rand() < 0.7) continue;
      let open = 12;
      let lane = 6;
      for (const o of this.teamPlayers(1 - p.team)) {
        open = Math.min(open, dist(q, o));
        const t = this.distToSegment(o, p, q);
        if (dist(o, p) > 1.5) lane = Math.min(lane, t);
      }
      const gain = (q.x - p.x) * d;
      let score = gain / 22 + open / 8 + lane / 4 - Math.abs(dd - 16) / 40 - 0.9;
      if (lane < 1.2) score -= 0.8;
      if (!allowBack && gain < -12) score -= 0.5;
      if (!best || score > best.score) best = { p: q, score, d: dd, lane };
    }
    if (best && !allowBack && best.score < 0) return null;
    return best;
  }

  // ------------------------------------------------------------------ kicking
  markOffside(p) {
    const d = this.dir(p.team);
    const set = new Set();
    for (const q of this.teamPlayers(p.team)) if (q !== p && this.isOffsidePosition(q, d)) set.add(q.id);
    this.offside = set.size ? { team: p.team, set } : null;
  }

  release(p, vx, vy, vz) {
    const b = this.ball;
    b.owner = -1;
    b.held = false;
    b.vx = vx;
    b.vy = vy;
    b.vz = vz;
    b.lastTouch = p.id;
    b.lastTeam = p.team;
    b.free = 0.12;
    p.kickCd = 0.45;
    p.kickAnim = 0.28;
    const [fx, fy] = norm(vx, vy);
    if (fx || fy) {
      p.fx = fx;
      p.fy = fy;
    }
    this.emit('kick', { v: hyp(vx, vy, vz) });
  }

  errorFor(p, base) {
    const human = this.humans[p.team];
    const k = !human && this.humans[1 - p.team] ? this.diff.error : 1;
    return (this.rand() + this.rand() - 1) * base * (1.5 - p.skill) * k;
  }

  kickTo(p, q, kind, noOffside = false) {
    const b = this.ball;
    if (noOffside) this.offside = null;
    else this.markOffside(p);
    const d = this.dir(p.team);
    let tx = q.x;
    let ty = q.y;
    const dd0 = dist(p, q);
    const t = kind === 'lob' ? 0.5 + dd0 / 32 : dd0 / 17;
    tx += q.vx * t * 0.8;
    ty += q.vy * t * 0.8;
    if (kind === 'through') {
      tx += d * 9;
      ty *= 0.85;
    }
    tx = clamp(tx, -PITCH.hl + 1.5, PITCH.hl - 1.5);
    ty = clamp(ty, -PITCH.hw + 1, PITCH.hw - 1);
    const dx = tx - b.x;
    const dy = ty - b.y;
    const dd = hyp(dx, dy) || 1;
    const ang = Math.atan2(dy, dx) + this.errorFor(p, kind === 'lob' ? 0.2 : 0.14);
    let v;
    let vz = 0;
    if (kind === 'lob') {
      const T = clamp(0.65 + dd / 40, 0.8, 1.9);
      vz = (G * T) / 2;
      v = (dd / T) * 1.06;
    } else {
      // rolling ball: distance covered before slowing to a gentle pace
      v = clamp(5.5 + dd * 0.68 + (kind === 'through' ? -0.8 : 0), 8, 27);
    }
    this.stats[p.team].passes++;
    b.target = q.id;
    this.release(p, Math.cos(ang) * v, Math.sin(ang) * v, vz);
  }

  // pass in the direction the player is aiming
  passDir(p, ax, ay, kind, noOffside = false) {
    const [ux, uy] = norm(ax, ay);
    let best = null;
    let bs = Infinity;
    for (const q of this.teamPlayers(p.team)) {
      if (q === p) continue;
      const [vx, vy] = norm(q.x - p.x, q.y - p.y);
      const ang = Math.acos(clamp(vx * ux + vy * uy, -1, 1));
      const dd = dist(p, q);
      if (ang > 0.75) continue;
      const s = ang * 34 + dd * (kind === 'lob' ? 0.12 : 0.45) + (kind === 'lob' && dd < 14 ? 14 : 0) + (q.role === 'GK' ? 12 : 0);
      if (s < bs) {
        bs = s;
        best = q;
      }
    }
    if (best) return this.kickTo(p, best, kind, noOffside);
    // nobody there: play it into space
    if (noOffside) this.offside = null;
    else this.markOffside(p);
    this.ball.target = -1;
    const v = kind === 'lob' ? 17 : 18;
    this.release(p, ux * v, uy * v, kind === 'lob' ? 7 : 0);
  }

  crossToBox(p) {
    const d = this.dir(p.team);
    const inBox = this.teamPlayers(p.team).filter((q) => q !== p && q.x * d > PITCH.hl - 22 && Math.abs(q.y) < 17);
    const q = inBox.length ? inBox[Math.floor(this.rand() * inBox.length)] : { x: d * (PITCH.hl - 10), y: 0, vx: 0, vy: 0, id: -1 };
    this.kickTo(p, q, 'lob', this.restart !== null || Math.abs(this.ball.x) > PITCH.hl - 1.5);
  }

  shoot(p, power, aim = 0, penalty = false) {
    const b = this.ball;
    const d = this.dir(p.team);
    power = clamp(power, 0.05, 1);
    const goalX = d * PITCH.hl;
    const gd = hyp(goalX - b.x, b.y);
    let ty = clamp(aim, -1, 1) * (PITCH.goalHW - 0.65);
    // without a clear aim, pick the far corner
    if (!penalty && Math.abs(aim) < 0.2) ty = (b.y >= 0 ? -1 : 1) * (PITCH.goalHW - 1.1) * (0.4 + this.rand() * 0.6);
    const speed = 20 + power * 17;
    let err = this.errorFor(p, 0.13 + clamp((gd - 12) / 30, 0, 1) * 0.16) * (power > 0.85 ? 1.9 : 1);
    if (penalty) err *= 0.5;
    const ang = Math.atan2(ty - b.y, goalX - b.x) + err;
    const tFlight = gd / speed;
    const wantH = 0.25 + power * power * 2.0 + (power > 0.9 ? 1.1 : 0) + Math.abs(this.errorFor(p, 0.6));
    const vz = clamp((wantH + 0.5 * G * tFlight * tFlight) / Math.max(0.2, tFlight), 0, 10);
    this.offside = null;
    this.stats[p.team].shots++;
    b.target = -1;
    this.release(p, Math.cos(ang) * speed, Math.sin(ang) * speed, vz * 0.9);
    this.shot = { team: p.team, by: p.id, t: this.time };
    this.emit('shot', { team: p.team });
  }

  // ------------------------------------------------------------------ tackling
  tackle(p) {
    if (p.tackleCd > 0 || p.stun > 0 || p.slide > 0) return;
    p.tackleCd = 0.7;
    p.kickAnim = 0.25;
    const b = this.ball;
    if (dist(p, b) > 1.9 || b.z > 1.5) return;
    const o = b.owner >= 0 ? this.players[b.owner] : null;
    if (!o) return this.takeBall(p);
    if (o.team === p.team || b.held) return;
    // from behind it is harder and riskier
    const [ux, uy] = norm(p.x - o.x, p.y - o.y);
    const behind = ux * o.fx + uy * o.fy < -0.45;
    let chance = 0.46 + (p.skill - o.skill) * 0.4 + (o.sprint ? 0.14 : 0) - (behind ? 0.25 : 0);
    if (this.rand() < chance) {
      o.stun = 0.3;
      o.kickCd = 0.6;
      b.owner = -1;
      b.lastTouch = p.id;
      b.lastTeam = p.team;
      b.vx = p.fx * 4 + (this.rand() - 0.5) * 4;
      b.vy = p.fy * 4 + (this.rand() - 0.5) * 4;
      if (this.rand() < 0.6) this.takeBall(p);
      this.emit('tackle', {});
    } else if (behind && this.rand() < 0.18) this.foul(p, o);
    else p.stun = 0.35;
  }

  slideTackle(p) {
    if (p.tackleCd > 0 || p.stun > 0 || p.slide > 0 || p.role === 'GK') return;
    p.tackleCd = 1.6;
    const inp = this.input[p.team];
    let [ux, uy] = [p.fx, p.fy];
    if (this.humans[p.team] && (inp.mx || inp.my)) [ux, uy] = norm(inp.mx, inp.my);
    p.fx = ux;
    p.fy = uy;
    p.vx = ux * (p.pace * 1.75);
    p.vy = uy * (p.pace * 1.75);
    p.slide = 0.55;
    p.slideHit = false;
  }

  foul(off, victim) {
    this.stats[off.team].fouls++;
    victim.stun = 1.0;
    off.stun = Math.max(off.stun, 0.6);
    const team = victim.team;
    const d = this.dir(team);
    const x = clamp(victim.x, -PITCH.hl + 0.5, PITCH.hl - 0.5);
    const y = clamp(victim.y, -PITCH.hw + 0.5, PITCH.hw - 0.5);
    const inBox = x * d > PITCH.hl - PITCH.boxDepth && Math.abs(y) < PITCH.boxHW;
    this.emit('foul', { team: off.team, name: off.name });
    if (inBox) this.stopPlay('penalty', team, d * (PITCH.hl - PITCH.spot), 0);
    else this.stopPlay('freekick', team, x, y);
  }

  // ------------------------------------------------------------------ ball
  takeBall(p, hands = false) {
    const b = this.ball;
    if (this.offside && this.offside.team === p.team && this.offside.set.has(p.id)) {
      this.offside = null;
      this.stats[p.team].offsides++;
      this.emit('offside', { team: p.team, name: p.name });
      this.stopPlay('freekick', 1 - p.team, clamp(p.x, -PITCH.hl + 1, PITCH.hl - 1), clamp(p.y, -PITCH.hw + 1, PITCH.hw - 1));
      return;
    }
    this.offside = null;
    const d = this.dir(p.team);
    const ownBox = p.x * d < -PITCH.hl + PITCH.boxDepth && Math.abs(p.y) < PITCH.boxHW;
    b.owner = p.id;
    b.lastTouch = p.id;
    b.lastTeam = p.team;
    b.target = -1;
    b.vz = 0;
    b.held = p.role === 'GK' && ownBox && (hands || b.z > 0.3 || hyp(b.vx, b.vy) > 8);
    if (b.held) p.think = 1.0 + this.rand() * 0.6;
    else p.think = Math.max(p.think, 0.12);
  }

  possession(dt) {
    const b = this.ball;
    if (b.owner >= 0) {
      const p = this.players[b.owner];
      if (p.stun > 0.2) {
        b.owner = -1;
        b.held = false;
      }
    }
    // slide tackles in progress
    for (const p of this.players) {
      if (p.slide <= 0 || p.slideHit) continue;
      const o = b.owner >= 0 ? this.players[b.owner] : null;
      const reachBall = dist(p, b) < 1.25 && b.z < 0.8;
      if (reachBall && !(o && (o.team === p.team || b.held))) {
        p.slideHit = true;
        if (o) o.stun = 0.5;
        b.owner = -1;
        b.lastTouch = p.id;
        b.lastTeam = p.team;
        b.vx = p.fx * 9 + (this.rand() - 0.5) * 3;
        b.vy = p.fy * 9 + (this.rand() - 0.5) * 3;
        p.kickCd = 0.5;
        this.offside = null;
        this.emit('tackle', {});
        continue;
      }
      if (o && o.team !== p.team && !b.held && dist(p, o) < 0.95) {
        p.slideHit = true;
        this.foul(p, o);
        return;
      }
    }
    if (b.owner >= 0 || b.free > 0) return;
    // loose ball: nearest player who can reach it takes it
    let best = null;
    let bd = Infinity;
    for (const p of this.players) {
      if (p.kickCd > 0 || p.stun > 0 || p.slide > 0) continue;
      const d = this.dir(p.team);
      const gk = p.role === 'GK' && p.x * d < -PITCH.hl + PITCH.boxDepth && Math.abs(p.y) < PITCH.boxHW;
      const reach = gk ? 1.0 + (p.dive ? 0.45 : 0) : CONTROL_R;
      const top = gk ? 2.5 : 1.9;
      const dd = dist(p, b);
      if (dd < reach && b.z < top && dd < bd) {
        bd = dd;
        best = p;
      }
    }
    if (!best) return;
    const speed = hyp(b.vx, b.vy, b.vz);
    const d = this.dir(best.team);
    const isGK = best.role === 'GK' && best.x * d < -PITCH.hl + PITCH.boxDepth;
    if (isGK && this.shot && this.shot.team !== best.team && this.time - this.shot.t < 2.5) {
      this.stats[this.shot.team].onTarget++;
      this.shot = null;
      // hard shots may be parried
      if (speed > 17 && this.rand() < (speed - 17) / 17) {
        const behind = this.rand() < 0.55;
        b.vx = b.vx * (behind ? 0.22 : -0.3);
        b.vy = b.vy * 0.4 + (Math.sign(b.y - 0) || 1) * (behind ? 9 + this.rand() * 5 : 5 + this.rand() * 4);
        b.vz = 2 + this.rand() * 3;
        b.lastTouch = best.id;
        b.lastTeam = best.team;
        b.free = 0.3;
        best.kickCd = 0.5;
        this.emit('save', { team: best.team, name: best.name });
        return;
      }
      this.emit('save', { team: best.team, name: best.name });
      return this.takeBall(best, true);
    }
    // a fast ball can bounce off an outfield player
    if (!isGK && b.target !== best.id && speed > 19 && this.rand() < 0.55) {
      b.vx *= this.rand() < 0.5 ? -0.25 : 0.35;
      b.vy = b.vy * 0.4 + (this.rand() - 0.5) * 14;
      b.vz = this.rand() * 3;
      b.lastTouch = best.id;
      b.lastTeam = best.team;
      best.kickCd = 0.3;
      b.free = 0.1;
      this.offside = null;
      return;
    }
    this.takeBall(best, isGK && speed > 8);
  }

  moveBall(dt, dead) {
    const b = this.ball;
    b.free = Math.max(0, b.free - dt);
    if (b.owner >= 0 && !dead) {
      const p = this.players[b.owner];
      if (b.held) {
        b.x = p.x + p.fx * 0.45;
        b.y = p.y + p.fy * 0.45;
        b.z = 1.15;
      } else {
        const lead = 0.62 + (p.sprint ? 0.45 + 0.25 * Math.sin(p.anim * 2.2) : 0.1 * Math.sin(p.anim * 4));
        const k = 1 - Math.exp(-22 * dt);
        b.x += (p.x + p.fx * lead - b.x) * k;
        b.y += (p.y + p.fy * lead - b.y) * k;
        b.z = Math.max(0, b.z - 8 * dt);
      }
      b.vx = p.vx;
      b.vy = p.vy;
      b.vz = 0;
      // carrying the ball over a line
      if (b.held) {
        // the keeper's hands never take it over his own line
        b.x = clamp(b.x, -PITCH.hl + 0.2, PITCH.hl - 0.2);
      } else if (Math.abs(b.x) > PITCH.hl && Math.abs(b.y) < PITCH.goalHW) this.goal(Math.sign(b.x));
      else if (Math.abs(b.x) > PITCH.hl || Math.abs(b.y) > PITCH.hw) this.ballOut(b.x, b.y);
      return;
    }
    const px = b.x;
    const py = b.y;
    const pz = b.z;
    b.vz -= G * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    const ground = b.z <= 0.02;
    if (b.z < 0) {
      b.z = 0;
      if (b.vz < -1.6) {
        b.vz = -b.vz * 0.55;
        b.vx *= 0.82;
        b.vy *= 0.82;
      } else b.vz = 0;
    }
    const drag = Math.exp(-(ground ? 0.55 : 0.12) * dt);
    b.vx *= drag;
    b.vy *= drag;
    if (ground) {
      const sp = hyp(b.vx, b.vy);
      if (sp > 0) {
        const k = Math.max(0, sp - 1.3 * dt) / sp;
        b.vx *= k;
        b.vy *= k;
      }
    }
    if (dead) {
      // keep the ball in the net / on the field while play is stopped
      const netX = PITCH.hl + 2;
      if (Math.abs(b.x) > netX) { b.x = Math.sign(b.x) * netX; b.vx *= -0.15; }
      if (Math.abs(b.x) > PITCH.hl && Math.abs(b.y) > PITCH.goalHW) { b.y = Math.sign(b.y) * PITCH.goalHW; b.vy *= -0.2; }
      return;
    }
    // goal line
    if (Math.abs(b.x) >= PITCH.hl && Math.abs(px) < PITCH.hl) {
      const s = Math.sign(b.x);
      const f = (PITCH.hl - Math.abs(px)) / (Math.abs(b.x) - Math.abs(px) || 1);
      const cy = py + (b.y - py) * f;
      const cz = pz + (b.z - pz) * f;
      const postHit = Math.abs(Math.abs(cy) - PITCH.goalHW) < 0.17 && cz < PITCH.goalH + 0.1;
      const barHit = Math.abs(cz - PITCH.goalH) < 0.15 && Math.abs(cy) < PITCH.goalHW;
      if (postHit || barHit) {
        b.x = s * (PITCH.hl - 0.15);
        b.vx = -b.vx * 0.45;
        if (barHit) b.vz = -Math.abs(b.vz) * 0.5 - 1;
        else b.vy = b.vy * 0.6 + (cy > 0 === Math.abs(cy) > PITCH.goalHW ? 4 : -4);
        if (this.shot) this.shot = null;
        this.emit('post', {});
        return;
      }
      if (Math.abs(cy) < PITCH.goalHW && cz < PITCH.goalH) return this.goal(s);
    }
    if (Math.abs(b.x) > PITCH.hl + 0.11 || Math.abs(b.y) > PITCH.hw + 0.11) this.ballOut(b.x, b.y);
  }

  ballOut(x, y) {
    const b = this.ball;
    this.shot = null;
    if (Math.abs(y) > PITCH.hw && Math.abs(x) <= PITCH.hl) {
      this.stopPlay('throwin', 1 - b.lastTeam, clamp(x, -PITCH.hl + 0.5, PITCH.hl - 0.5), Math.sign(y) * PITCH.hw);
      return;
    }
    const s = Math.sign(x) || 1;
    const defender = this.dir(0) === s ? 1 : 0; // the team whose goal is at this end
    if (b.lastTeam === defender) this.stopPlay('corner', 1 - defender, s * (PITCH.hl - 0.4), (Math.sign(y) || 1) * (PITCH.hw - 0.4));
    else this.stopPlay('goalkick', defender, s * (PITCH.hl - 5.5), (Math.sign(y) || 1) * 4);
  }

  goal(side) {
    const b = this.ball;
    const scoring = this.dir(0) === side ? 0 : 1;
    this.score[scoring]++;
    const last = this.players[b.lastTouch];
    const own = last && last.team !== scoring;
    const name = last ? last.name : '';
    if (this.shot && this.shot.team === scoring) this.stats[scoring].onTarget++;
    this.shot = null;
    this.scorers.push({ team: scoring, name: own ? `${name} (OG)` : name, minute: Math.ceil(this.minute) });
    this.concededBy = 1 - scoring;
    this.phase = 'goal';
    this.pause = 3.5;
    this.offside = null;
    b.owner = -1;
    this.emit('goal', { team: scoring, name, own });
  }

  // ------------------------------------------------------------------ penalty shoot-out
  startPens() {
    this.phase = 'pens';
    this.penScore = [0, 0];
    this.pens = { turn: 0, taken: [0, 0], state: 'aim', t: 0, aim: 0, dive: 0, history: [[], []] };
    this.emit('pens', {});
    this.setupPen();
  }

  setupPen() {
    const P = this.pens;
    const team = P.turn;
    const gx = PITCH.hl;
    const taker = this.players[team * 11 + [9, 8, 10, 6, 7, 5, 4, 1, 2, 3, 0][P.taken[team] % 11]];
    const keeper = this.players[(1 - team) * 11];
    for (const p of this.players) {
      p.stun = p.slide = p.dive = 0;
      p.vx = p.vy = 0;
      p.x = -2 - (p.idx % 6) * 1.2;
      p.y = (p.team ? 1 : -1) * (3 + p.idx * 1.3);
      p.fx = 1;
      p.fy = 0;
    }
    taker.x = gx - PITCH.spot - 1.6;
    taker.y = -1.1; // stands a little to the side, so the ball can be seen
    keeper.x = gx - 0.2;
    keeper.y = 0;
    keeper.fx = -1;
    Object.assign(this.ball, { x: gx - PITCH.spot, y: 0, z: 0, vx: 0, vy: 0, vz: 0, owner: -1, held: false, target: -1 });
    P.state = 'aim';
    P.t = 0;
    P.taker = taker.id;
    P.keeper = keeper.id;
    P.dive = null;
    this.ctl[team] = taker.id;
    this.ctl[1 - team] = keeper.id;
    this.input[0].actions.length = this.input[1].actions.length = 0;
  }

  stepPens(dt) {
    const P = this.pens;
    P.t += dt;
    const team = P.turn;
    const b = this.ball;
    const taker = this.players[P.taker];
    const keeper = this.players[P.keeper];
    const other = 1 - team;
    if (P.state === 'aim') {
      // keeper's choice (human picks with left/right before the kick)
      if (this.humans[other] && Math.abs(this.input[other].my) > 0.3) P.dive = Math.sign(this.input[other].my);
      this.input[other].actions.length = 0;
      let kick = null;
      if (this.humans[team]) {
        const acts = this.input[team].actions;
        while (acts.length) {
          const a = acts.shift();
          if (a.a === 'b' && P.t > 0.5) kick = { power: a.power ?? 0.6, aim: Math.abs(this.input[team].my) > 0.3 ? Math.sign(this.input[team].my) : 0 };
        }
        if (!kick && P.t > 10) kick = { power: 0.6, aim: 0 };
      } else if (P.t > 1.6) kick = { power: 0.5 + this.rand() * 0.45, aim: [-1, -1, 0, 1, 1][Math.floor(this.rand() * 5)] };
      if (kick) {
        P.taker_aim = kick.aim;
        const ty = kick.aim * (PITCH.goalHW - 0.55);
        const speed = 19 + kick.power * 12;
        const wild = kick.power > 0.9 && this.rand() < 0.45;
        const err = this.errorFor(taker, 0.075) * (kick.power > 0.85 ? 1.8 : 1);
        const ang = Math.atan2(ty, PITCH.spot) + err;
        const tf = PITCH.spot / speed;
        const h = wild ? 3.1 : 0.2 + kick.power * 1.5 + this.rand() * 0.4;
        b.vx = Math.cos(ang) * speed;
        b.vy = Math.sin(ang) * speed;
        b.vz = (h + 0.5 * G * tf * tf) / tf;
        taker.kickAnim = 0.3;
        if (!this.humans[other] || P.dive === null) P.dive = this.humans[other] ? 0 : [-1, -1, 0, 1, 1][Math.floor(this.rand() * 5)];
        keeper.dive = P.dive * 1.2;
        P.state = 'flight';
        P.t = 0;
        this.emit('kick', { v: speed });
      }
    } else if (P.state === 'flight') {
      keeper.y += clamp(P.dive * 2.7 - keeper.y, -7.5 * dt, 7.5 * dt);
      taker.x = Math.min(PITCH.hl - PITCH.spot - 0.5, taker.x + 3 * dt);
      taker.y = Math.min(-0.35, taker.y + 2 * dt);
      const px = b.x;
      b.vz -= G * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z = Math.max(0, b.z + b.vz * dt);
      let result = null;
      if (px < keeper.x - 0.3 && b.x >= keeper.x - 0.3 && Math.abs(b.y - keeper.y) < 1.15 && b.z < 2.3) {
        result = 'saved';
        b.vx = -b.vx * 0.2;
        b.vy += (b.y - keeper.y) * 4;
      } else if (b.x >= PITCH.hl) {
        const inGoal = Math.abs(b.y) < PITCH.goalHW - 0.1 && b.z < PITCH.goalH - 0.08;
        result = inGoal ? 'scored' : 'missed';
        if (inGoal) b.vx *= 0.1;
      } else if (P.t > 2) result = 'missed';
      if (result) {
        P.state = 'done';
        P.t = 0;
        P.taken[team]++;
        P.history[team].push(result === 'scored' ? 1 : 0);
        if (result === 'scored') this.penScore[team]++;
        this.emit('pen', { result, team, name: taker.name });
      }
    } else {
      keeper.y += clamp(P.dive * 2.7 - keeper.y, -7.5 * dt, 7.5 * dt);
      b.x = Math.min(b.x + b.vx * dt, PITCH.hl + 1.8);
      b.y += b.vy * dt;
      b.vx *= 0.92;
      b.vy *= 0.92;
      b.vz -= G * dt;
      b.z = Math.max(0, b.z + b.vz * dt);
      if (P.t > 1.6) {
        if (this.pensDecided()) {
          this.phase = 'full';
          this.emit('fulltime', {});
        } else {
          P.turn = other;
          this.setupPen();
        }
      }
    }
  }

  pensDecided() {
    const [a, b] = this.penScore;
    const [ta, tb] = this.pens.taken;
    const leftA = Math.max(0, 5 - ta);
    const leftB = Math.max(0, 5 - tb);
    if (ta <= 5 && tb <= 5 && (a > b + leftB || b > a + leftA)) return true;
    return ta >= 5 && ta === tb && a !== b;
  }

  winner() {
    if (this.phase !== 'full') return null;
    if (this.score[0] !== this.score[1]) return this.score[0] > this.score[1] ? 0 : 1;
    if (this.pens) return this.penScore[0] > this.penScore[1] ? 0 : 1;
    return -1;
  }
}
