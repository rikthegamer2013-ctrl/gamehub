// Compact match state for online play, plus the client-side mirror the renderer reads.
// Shared by the server (encode) and the browser (RemoteMatch). Pure JS.
const r2 = (v) => Math.round(v * 100) / 100;

export function encode(m) {
  return {
    p: m.players.map((p) => [r2(p.x), r2(p.y), r2(p.vx), r2(p.vy), r2(p.fx), r2(p.fy), p.slide > 0 ? 1 : 0, p.stun > 0.4 ? 1 : 0, r2(p.dive), p.kickAnim > 0 ? 1 : 0, r2(p.stamina)]),
    b: [r2(m.ball.x), r2(m.ball.y), r2(m.ball.z), r2(m.ball.vx), r2(m.ball.vy), m.ball.owner],
    c: m.ctl,
    s: m.score,
    ps: m.penScore,
    h: m.half,
    ph: m.phase,
    mi: r2(m.minute),
    r: m.restart ? [m.restart.type, m.restart.team] : null,
    pe: m.pens ? { turn: m.pens.turn, state: m.pens.state, history: m.pens.history } : null,
    st: m.phase === 'full' || m.phase === 'half' ? m.stats : null,
  };
}

export class RemoteMatch {
  constructor(teams) {
    this.teams = teams;
    this.players = [];
    for (let t = 0; t < 2; t++) {
      teams[t].players.forEach((p, i) => {
        this.players.push({
          id: this.players.length, team: t, idx: i, role: i === 0 ? 'GK' : i < 5 ? 'DF' : i < 8 ? 'MF' : 'FW', name: p.name, num: p.num,
          x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0, fx: t ? -1 : 1, fy: 0, slide: 0, stun: 0, dive: 0, kickAnim: 0, stamina: 1, anim: 0,
        });
      });
    }
    this.ball = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, vx: 0, vy: 0, owner: -1 };
    this.ctl = [9, 20];
    this.score = [0, 0];
    this.penScore = [0, 0];
    this.half = 1;
    this.phase = 'restart';
    this.minute = 0;
    this.restart = null;
    this.pens = null;
    this.stats = null;
    this.scorers = [];
    this.events = [];
    this.got = false;
    this.age = 0;
  }

  apply(d, events) {
    d.p.forEach((a, i) => {
      const p = this.players[i];
      [p.tx, p.ty, p.vx, p.vy, p.fx, p.fy, p.slide, p.stun, p.dive] = a;
      p.kickAnim = a[9] ? Math.max(p.kickAnim, 0.2) : p.kickAnim;
      p.stamina = a[10];
      // big jumps (kick-offs, set pieces) snap instead of gliding
      if (!this.got || Math.hypot(p.tx - p.x, p.ty - p.y) > 6) { p.x = p.tx; p.y = p.ty; }
    });
    const b = this.ball;
    [b.tx, b.ty, b.tz, b.vx, b.vy, b.owner] = d.b;
    if (!this.got || Math.hypot(b.tx - b.x, b.ty - b.y) > 8) { b.x = b.tx; b.y = b.ty; b.z = b.tz; }
    this.ctl = d.c;
    this.score = d.s;
    this.penScore = d.ps;
    this.half = d.h;
    this.phase = d.ph;
    this.minute = d.mi;
    this.restart = d.r ? { type: d.r[0], team: d.r[1] } : null;
    this.pens = d.pe;
    if (d.st) this.stats = d.st;
    for (const e of events || []) {
      this.events.push(e);
      if (e.type === 'goal') this.scorers.push({ team: e.team, name: e.own ? `${e.name} (OG)` : e.name, minute: Math.ceil(this.minute) });
    }
    this.age = 0;
    this.got = true;
  }

  // smooth motion between snapshots
  step(dt) {
    this.age = Math.min(0.15, this.age + dt);
    const k = 1 - Math.exp(-18 * dt);
    for (const p of this.players) {
      p.x += (p.tx + p.vx * this.age - p.x) * k;
      p.y += (p.ty + p.vy * this.age - p.y) * k;
      p.anim += Math.hypot(p.vx, p.vy) * dt;
      p.kickAnim = Math.max(0, p.kickAnim - dt);
    }
    const b = this.ball;
    b.x += (b.tx + b.vx * this.age - b.x) * k;
    b.y += (b.ty + b.vy * this.age - b.y) * k;
    b.z += (b.tz - b.z) * k;
  }
}
