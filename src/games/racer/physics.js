// Arcade car physics: grip, tires, fuel, turbo, damage, collisions, pit stops.
// Pure JS (no DOM) so it can be tested headlessly in Node.
import { locate, pointAt, PIT } from './tracks.js';

const TAU = Math.PI * 2;
export const CFG = {
  VMAX: 640, // px/s top speed (shown as km/h = px/s * 0.5)
  ACC: 900,
  BRAKE: 1700,
  REV_MAX: 140,
  ALAT: 1500, // cornering limit (px/s^2) at full grip
  MAX_TURN: 3.2, // rad/s
  GRIP: 9, // lateral grip rate (1/s)
  SLOPE_G: 1000,
  PACE: 200, // rolling start speed
  ROLL_TIME: 6, // seconds of rolling start
  FUEL_PER_LAP: 27, // % of tank used per lap at a normal pace
  CAR_R: 10,
};
export const CIRCLES = [-14, 0, 14];

export const COMPOUNDS = {
  S: { id: 'S', name: 'Soft', grip: 1.08, acc: 1.03, laps: 2.6, color: '#ff4d4d' },
  M: { id: 'M', name: 'Medium', grip: 1.0, acc: 1.0, laps: 4.0, color: '#ffd23b' },
  H: { id: 'H', name: 'Hard', grip: 0.94, acc: 0.98, laps: 6.0, color: '#eeeeee' },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapAngle = (a) => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};
const smooth = (t) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};

export function createCar(o = {}) {
  return {
    id: o.id ?? 'car',
    name: o.name ?? 'Driver',
    color: o.color ?? '#ff3b3b',
    isBot: !!o.isBot,
    slot: o.slot ?? 0,
    x: 0, y: 0, a: 0, vx: 0, vy: 0, spin: 0, steer: 0,
    inp: { steer: 0, thr: 0, brk: 0, turbo: false },
    fuel: 100,
    tire: 1,
    comp: o.comp ?? 'M',
    boost: 100,
    boostLock: false,
    turboOn: false,
    dmg: 0,
    pull: Math.random() < 0.5 ? -1 : 1,
    state: 'run', // run | wrecked | pit
    wreckT: 0,
    ghost: 0,
    pitReq: null, // null | 'S' | 'M' | 'H' | 'F' (fuel only)
    pit: null,
    i: -1, s: 0, off: 0, lastS: null, prog: 0,
    lapCount: -1, maxLap: 0, lapStartT: 0, lapTimes: [], bestLap: null,
    finished: false, finishT: null, finishPos: null,
    slip: 0, onGrass: false, drafting: 0, speed: 0, stuckT: 0, lastSafe: null,
    ai: o.isBot ? { skill: o.skill ?? 0.9, lane: 0, avoid: 0, turboT: 0 } : null,
    events: [],
  };
}

// Put a car on its grid slot (behind the line, already rolling at pace speed).
export function placeOnGrid(car, T, slot) {
  const row = slot >> 1;
  const col = slot & 1;
  const s = -(CFG.PACE * CFG.ROLL_TIME) - row * 62 - col * 26;
  const off = col ? 34 : -34;
  const p = pointAt(T, s);
  car.slot = slot;
  car.x = p.x + p.nx * off;
  car.y = p.y + p.ny * off;
  car.a = Math.atan2(p.ty, p.tx);
  car.vx = Math.cos(car.a) * CFG.PACE;
  car.vy = Math.sin(car.a) * CFG.PACE;
  car.lastS = null;
  car.prog = 0;
  const loc = locate(T, car.x, car.y, -1);
  car.i = loc.i;
  car.s = loc.s;
  car.off = loc.off;
  car.prog = ((s % T.L) + T.L) % T.L - T.L; // unwrapped: negative until the line is crossed
  car.lastS = loc.s;
  car.lapCount = -1;
  car.maxLap = 0;
  if (car.ai) car.ai.lane = off;
}

export function respawn(car, T, keepSpeed = false) {
  const loc = locate(T, car.x, car.y, -1);
  const p = pointAt(T, loc.s);
  car.x = p.x;
  car.y = p.y;
  car.a = Math.atan2(p.ty, p.tx);
  const v = keepSpeed ? 150 : 0;
  car.vx = Math.cos(car.a) * v;
  car.vy = Math.sin(car.a) * v;
  car.spin = 0;
  car.steer = 0;
  car.state = 'run';
  car.pit = null;
  car.pitReq = null;
  car.dmg = Math.min(car.dmg, 55);
  car.ghost = 2.5;
  car.stuckT = 0;
  car.i = loc.i;
  car.s = loc.s;
  car.lastS = loc.s;
}

export function steerToward(car, tx, ty, gain = 2.6) {
  return clamp(wrapAngle(Math.atan2(ty - car.y, tx - car.x) - car.a) * gain, -1, 1);
}

export function speedControl(vf, target) {
  const err = target - vf;
  return { thr: clamp(err / 25, 0, 1), brk: clamp(-err / 40, 0, 1) };
}

export function cyclePit(car) {
  const order = [null, 'S', 'M', 'H', 'F'];
  car.pitReq = order[(order.indexOf(car.pitReq) + 1) % order.length];
  return car.pitReq;
}

// ---------------------------------------------------------------- pit autopilot
function pitAuto(car, T, dt) {
  const P = car.pit;
  const L = T.L;
  let rel = (((car.s - T.sEng) % L) + L) % L;
  if (rel > L / 2) rel -= L;
  const box = T.boxes[car.slot % T.boxes.length];
  const offAt = (r) => {
    if (r <= PIT.rampIn) return P.o0 + (T.pitOff - P.o0) * smooth(r / PIT.rampIn);
    if (r <= PIT.holdEnd) return T.pitOff;
    return T.pitOff * (1 - smooth((r - PIT.holdEnd) / (PIT.total - PIT.holdEnd)));
  };
  const pathPt = (r) => {
    const p = pointAt(T, T.sEng + r);
    const o = offAt(Math.max(0, r));
    return { x: p.x + p.nx * o, y: p.y + p.ny * o, p };
  };
  const speed = Math.hypot(car.vx, car.vy);
  const vf = car.vx * Math.cos(car.a) + car.vy * Math.sin(car.a);
  const tgt = pathPt(rel + 70 + speed * 0.22);
  const steer = steerToward(car, tgt.x, tgt.y, 3);
  P.t += dt;

  if (P.phase === 'in') {
    const dBox = box.rel - rel;
    const vStop = Math.sqrt(2 * 1300 * Math.max(0, dBox - 3));
    const vt = Math.min(PIT.limit, vStop);
    if ((dBox < 4 && speed < 30) || P.t > 14) {
      const bp = pathPt(box.rel);
      car.x = bp.x;
      car.y = bp.y;
      car.a = Math.atan2(bp.p.ty, bp.p.tx);
      car.vx = car.vy = 0;
      P.phase = 'serv';
      P.t = 0;
      const wantTire = car.pitReq && car.pitReq !== 'F' ? car.pitReq : null;
      P.tireT = wantTire ? 2.0 : 0;
      P.fuelT = (100 - car.fuel) / 35;
      P.repT = car.dmg * 0.035;
      P.total = 0.5 + Math.max(P.tireT, P.fuelT, P.repT);
      P.fuel0 = car.fuel;
      P.dmg0 = car.dmg;
      P.newComp = wantTire;
      P.tireDone = false;
      car.events.push({ t: 'pitstop', total: P.total });
      return { steer: 0, thr: 0, brk: 1, turbo: false };
    }
    return { steer, ...speedControl(vf, vt), turbo: false };
  }
  if (P.phase === 'serv') {
    car.vx = car.vy = 0;
    if (P.fuelT > 0) car.fuel = Math.min(100, P.fuel0 + (100 - P.fuel0) * Math.min(1, P.t / P.fuelT));
    if (P.repT > 0) car.dmg = P.dmg0 * (1 - Math.min(1, P.t / P.repT));
    if (P.newComp && !P.tireDone && P.t >= P.tireT) {
      car.comp = P.newComp;
      car.tire = 1;
      P.tireDone = true;
    }
    if (P.t >= P.total) {
      car.fuel = Math.max(car.fuel, P.fuelT > 0 ? 100 : car.fuel);
      car.dmg = P.repT > 0 ? 0 : car.dmg;
      if (P.newComp) {
        car.comp = P.newComp;
        car.tire = 1;
      }
      P.phase = 'out';
      car.events.push({ t: 'pitout' });
    }
    return { steer: 0, thr: 0, brk: 1, turbo: false };
  }
  // out
  const vt = rel < PIT.holdEnd ? PIT.limit : 520;
  if (rel >= PIT.total - 5) {
    car.state = 'run';
    car.pit = null;
    car.pitReq = null;
    car.ghost = 0.8;
  }
  return { steer, ...speedControl(vf, vt), turbo: false };
}

function cruiseAuto(car, T) {
  // after the finish: follow the centre line slowly so nobody blocks the track
  const speed = Math.hypot(car.vx, car.vy);
  const p = pointAt(T, car.s + 90 + speed * 0.25);
  const vf = car.vx * Math.cos(car.a) + car.vy * Math.sin(car.a);
  return { steer: steerToward(car, p.x + p.nx * 0, p.y + p.ny * 0), ...speedControl(vf, 330), turbo: false };
}

// ---------------------------------------------------------------- one physics step
// env: { phase: 'roll'|'race', t, laps, others: [cars to draft behind] }
export function stepCar(car, T, dt, env) {
  const L = T.L;
  car.speed = Math.hypot(car.vx, car.vy);

  if (car.state === 'wrecked') {
    car.wreckT -= dt;
    const k = Math.exp(-3 * dt);
    car.vx *= k;
    car.vy *= k;
    car.spin *= Math.exp(-1.5 * dt);
    car.a += car.spin * dt;
    car.x += car.vx * dt;
    car.y += car.vy * dt;
    if (car.wreckT <= 0) {
      respawn(car, T);
      car.events.push({ t: 'respawn' });
    }
    return;
  }
  if (car.ghost > 0) car.ghost = Math.max(0, car.ghost - dt);

  // ---- where are we?
  let loc = locate(T, car.x, car.y, car.i);
  car.i = loc.i;
  car.s = loc.s;
  car.off = loc.off;

  // ---- race progress (unwrapped distance along the track)
  if (car.lastS === null) car.lastS = loc.s;
  let d = loc.s - car.lastS;
  if (d < -L / 2) d += L;
  else if (d > L / 2) d -= L;
  car.prog += d;
  car.lastS = loc.s;
  const lapsDone = Math.floor(car.prog / L);
  if (env.phase === 'race' && lapsDone > car.maxLap) {
    car.maxLap = lapsDone;
    const lt = env.t - car.lapStartT;
    car.lapStartT = env.t;
    car.lapTimes.push(lt);
    if (car.bestLap === null || lt < car.bestLap) car.bestLap = lt;
    car.events.push({ t: 'lap', n: lapsDone, time: lt });
  }
  if (!car.finished && env.phase === 'race' && car.prog >= env.laps * L) {
    car.finished = true;
    car.finishT = env.t;
    car.events.push({ t: 'finish' });
  }

  // ---- pit entry
  if (car.pitReq && car.state === 'run' && env.phase === 'race' && !car.finished && !car.isBot) {
    const rel = (((car.s - T.sEng) % L) + L) % L;
    if (rel < 120) {
      car.state = 'pit';
      car.pit = { phase: 'in', o0: clamp(car.off, -T.halfW, T.halfW + 20), t: 0 };
    }
  }

  // ---- inputs
  let inp = car.inp;
  if (car.state === 'pit') inp = pitAuto(car, T, dt);
  else if (car.finished) inp = cruiseAuto(car, T);

  const inPit = car.state === 'pit';
  car.onGrass = !inPit && Math.abs(loc.off) > T.halfW + 4;
  const comp = COMPOUNDS[car.comp] || COMPOUNDS.M;
  const tireGrip = car.isBot ? 1 : comp.grip * (0.65 + 0.35 * car.tire) * (car.tire < 0.12 ? 0.9 : 1);
  const gripMult = tireGrip * T.bank * (car.onGrass ? 0.6 : 1);

  // ---- turbo
  const wantTurbo = !!inp.turbo && env.phase === 'race' && !inPit && !car.finished;
  if (car.boostLock && car.boost >= 25) car.boostLock = false;
  car.turboOn = wantTurbo && car.boost > 0 && !car.boostLock;
  if (car.turboOn) {
    car.boost = Math.max(0, car.boost - 32 * dt);
    if (car.boost <= 0) car.boostLock = true;
  } else car.boost = Math.min(100, car.boost + 9 * dt);

  // ---- slipstream
  let draft = 0;
  if (env.others && !inPit) {
    const fx = Math.cos(car.a);
    const fy = Math.sin(car.a);
    for (const o of env.others) {
      if (o === car || o.state !== 'run') continue;
      const dx = o.x - car.x;
      const dy = o.y - car.y;
      const along = dx * fx + dy * fy;
      if (along < 25 || along > 260) continue;
      const lat = -dx * fy + dy * fx;
      if (Math.abs(lat) > 26) continue;
      draft = Math.max(draft, 1 - along / 260);
    }
  }
  car.drafting = draft;

  // ---- engine
  const limp = car.fuel <= 0 && !car.isBot;
  const dmgK = car.dmg / 100;
  const vmaxEff = CFG.VMAX * (car.turboOn ? 1.2 : 1) * (1 - 0.3 * dmgK) * (car.onGrass ? 0.6 : 1) * (limp ? 0.35 : 1) * (1 + 0.05 * draft) * (car.isBot ? 1 : 1);
  const accEff = CFG.ACC * (car.turboOn ? 1.45 : 1) * (1 - 0.25 * dmgK) * comp.acc * (1 + 0.12 * draft) / (1 + 0.0012 * car.fuel) * (limp ? 0.3 : 1);

  const c0 = Math.cos(car.a);
  const s0 = Math.sin(car.a);
  const vf0 = car.vx * c0 + car.vy * s0;

  // ---- steering
  car.steer += clamp(inp.steer - car.steer, -9 * dt, 9 * dt);
  let wmax = Math.min(CFG.MAX_TURN, (CFG.ALAT * gripMult) / Math.max(Math.abs(vf0), 80));
  wmax *= Math.min(1, Math.abs(vf0) / 70);
  let w = car.steer * wmax * (vf0 >= 0 ? 1 : -1);
  if (car.dmg > 40) w += car.pull * ((car.dmg - 40) / 60) * 0.35 * Math.min(1, Math.abs(vf0) / 200);
  w += car.spin;
  car.spin *= Math.exp(-3.3 * dt);
  car.a += w * dt;

  // ---- velocity in the car's new frame (this is what makes it slide)
  const c = Math.cos(car.a);
  const s = Math.sin(car.a);
  let vf = car.vx * c + car.vy * s;
  let vl = -car.vx * s + car.vy * c;

  let af = 0;
  const thr = inp.thr;
  if (thr > 0) {
    if (vf > vmaxEff) af -= (vf - vmaxEff) * 3;
    else af += accEff * thr * Math.max(0, 1 - vf / vmaxEff);
  }
  if (inp.brk > 0) {
    if (vf > 5) af -= CFG.BRAKE * inp.brk;
    else if (vf > -CFG.REV_MAX) af -= CFG.ACC * 0.35 * inp.brk;
  }
  af -= vf * 0.12;
  if (thr < 0.05 && inp.brk < 0.05 && Math.abs(vf) > 5) af -= 120 * Math.sign(vf);
  if (vf < -20 && inp.brk < 0.05) af += 600; // spun round: slow down
  af -= CFG.SLOPE_G * T.slope[loc.i] * (inPit ? 0 : 1);
  if (car.onGrass) af -= vf * 1.1;
  // arcade handbrake-ish: brakes stop dead quickly without flipping direction
  const vfNew = vf + af * dt;
  if (inp.brk > 0 && vf > 0 && vfNew < 0 && vf > 5) vf = 0;
  else vf = vfNew;
  if (env.phase === 'roll' && vf > CFG.PACE) vf = CFG.PACE + (vf - CFG.PACE) * Math.max(0, 1 - dt * 12);

  const slip = Math.abs(vl);
  const g = CFG.GRIP * gripMult * (slip > 200 ? 0.6 : 1);
  vl *= Math.exp(-g * dt);
  car.slip = slip;

  car.vx = c * vf - s * vl;
  car.vy = s * vf + c * vl;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // ---- resources
  if (env.phase === 'race' && !car.isBot && !inPit) {
    const dist = Math.abs(vf) * dt;
    car.fuel = Math.max(0, car.fuel - (CFG.FUEL_PER_LAP / L) * dist * (0.55 + 0.45 * thr) * (car.turboOn ? 2 : 1));
    const sv = Math.abs(vf) / CFG.VMAX;
    const wear = (dist / (comp.laps * L)) * (0.7 + 0.6 * Math.abs(car.steer) * sv + 0.8 * Math.min(1, slip / 150)) * (car.onGrass ? 2.5 : 1) * (car.turboOn ? 1.4 : 1);
    car.tire = Math.max(0, car.tire - wear);
  }

  // ---- walls
  if (!inPit) {
    const l2 = locate(T, car.x, car.y, loc.i);
    const R = CFG.CAR_R;
    let nOutX = 0;
    let nOutY = 0;
    let pen = 0;
    if (l2.off > T.wallR[l2.i] - R) {
      pen = l2.off - (T.wallR[l2.i] - R);
      nOutX = T.NX[l2.i];
      nOutY = T.NY[l2.i];
    } else if (l2.off < -(T.wallL[l2.i] - R)) {
      pen = -l2.off - (T.wallL[l2.i] - R);
      nOutX = -T.NX[l2.i];
      nOutY = -T.NY[l2.i];
    }
    if (pen > 0) {
      car.x -= nOutX * pen;
      car.y -= nOutY * pen;
      const vn = car.vx * nOutX + car.vy * nOutY;
      if (vn > 0) {
        car.vx -= 1.35 * vn * nOutX;
        car.vy -= 1.35 * vn * nOutY;
        // scrub the sliding part
        const tx = -nOutY;
        const ty = nOutX;
        const vt = car.vx * tx + car.vy * ty;
        car.vx -= vt * 0.1 * tx;
        car.vy -= vt * 0.1 * ty;
        if (vn > 60 && car.ghost <= 0) {
          car.dmg += (vn - 60) * 0.08;
          car.events.push({ t: 'wall', v: vn });
        }
      }
    }
  }

  // ---- wreck / lost / stuck
  if (car.dmg >= 100 && car.state === 'run') {
    car.dmg = 100;
    car.state = 'wrecked';
    car.wreckT = 2.6;
    car.pitReq = null;
    car.events.push({ t: 'wreck' });
  } else if (car.state === 'run' && Math.hypot(car.vx, car.vy) < 25 && env.phase === 'race' && !car.finished && car.isBot) {
    car.stuckT += dt;
    if (car.stuckT > 3) {
      respawn(car, T, true);
    }
  } else car.stuckT = 0;
}

// ---------------------------------------------------------------- car vs car
// Two-body impulse. With onlyA=true only `a` is changed (the other car is a remote
// player simulated on another machine, which applies its own half).
export function collideCars(a, b, onlyA = false) {
  if (a.ghost > 0 || b.ghost > 0 || a.state !== 'run' || b.state !== 'run') return null;
  const ddx = b.x - a.x;
  const ddy = b.y - a.y;
  if (ddx * ddx + ddy * ddy > 70 * 70) return null;
  const ca = Math.cos(a.a);
  const sa = Math.sin(a.a);
  const cb = Math.cos(b.a);
  const sb = Math.sin(b.a);
  const R2 = CFG.CAR_R * 2;
  let best = null;
  for (const i of CIRCLES) {
    const pax = a.x + ca * i;
    const pay = a.y + sa * i;
    for (const j of CIRCLES) {
      const pbx = b.x + cb * j;
      const pby = b.y + sb * j;
      const dx = pbx - pax;
      const dy = pby - pay;
      const dist = Math.hypot(dx, dy);
      if (dist < R2) {
        const pen = R2 - dist;
        if (!best || pen > best.pen) {
          const nx = dist > 1e-6 ? dx / dist : 1;
          const ny = dist > 1e-6 ? dy / dist : 0;
          best = { pen, nx, ny, px: (pax + pbx) / 2, py: (pay + pby) / 2 };
        }
      }
    }
  }
  if (!best) return null;
  const { nx, ny, pen } = best;
  if (onlyA) {
    a.x -= nx * pen * 0.6;
    a.y -= ny * pen * 0.6;
  } else {
    a.x -= nx * pen * 0.5;
    a.y -= ny * pen * 0.5;
    b.x += nx * pen * 0.5;
    b.y += ny * pen * 0.5;
  }
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel >= 0) return null; // already separating
  const closing = -rel;
  const PUSH = 1.15;
  const E = 0.5;
  const dv = ((1 + E) * closing * 0.5) * PUSH;
  const aApproach = Math.max(0, a.vx * nx + a.vy * ny);
  const bApproach = Math.max(0, -(b.vx * nx + b.vy * ny));
  const shareA = aApproach / (aApproach + bApproach + 1e-6);

  // a is pushed away from b (-n); b is pushed along +n
  a.vx -= dv * nx;
  a.vy -= dv * ny;
  const rax = best.px - a.x;
  const ray = best.py - a.y;
  a.spin = clamp(a.spin + (rax * -dv * ny - ray * -dv * nx) * 0.0011, -5, 5);
  const base = closing > 35 ? (closing - 35) * 0.09 : 0;
  a.dmg += base * (1.4 - 0.8 * shareA);
  if (!onlyA) {
    b.vx += dv * nx;
    b.vy += dv * ny;
    const rbx = best.px - b.x;
    const rby = best.py - b.y;
    b.spin = clamp(b.spin + (rbx * dv * ny - rby * dv * nx) * 0.0011, -5, 5);
    b.dmg += base * (1.4 - 0.8 * (1 - shareA));
  }
  if (base > 0) {
    a.events.push({ t: 'hit', v: closing, x: best.px, y: best.py });
    if (!onlyA) b.events.push({ t: 'hit', v: closing, x: best.px, y: best.py });
  }
  return { closing, x: best.px, y: best.py };
}
