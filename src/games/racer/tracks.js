// Track engine: turns a compact description into a dense centre-line with
// tangents, curvature, elevation, walls and a pit lane. Pure JS (no DOM) so it
// can be unit-tested in Node.

const TAU = Math.PI * 2;
export const DS = 10; // distance between centre-line samples (px)

export const THEMES = {
  grass: { ground: '#1f6b3a', ground2: '#1b5f34', deco: '#145a2e', deco2: '#2a7a42', run: '#8d9170', tag: 'Green' },
  desert: { ground: '#c99c5c', ground2: '#bd9050', deco: '#8c6d34', deco2: '#7c9a4a', run: '#e0c391', tag: 'Desert' },
  snow: { ground: '#e1e9f1', ground2: '#d3deea', deco: '#2e5a46', deco2: '#1f4033', run: '#b9c7d6', tag: 'Snow' },
  night: { ground: '#0f2a22', ground2: '#0c231c', deco: '#0a3b2a', deco2: '#14513a', run: '#3e4a52', tag: 'Night' },
  autumn: { ground: '#7d5d2c', ground2: '#715227', deco: '#b5541c', deco2: '#c98a2b', run: '#a69267', tag: 'Autumn' },
};

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const wrapAngle = (a) => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};
const smooth = (t) => {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- shapes
function stadiumPoints(sh) {
  // two straights joined by two half circles
  const { len, rad, bow = 0 } = sh;
  const pts = [];
  const step = 90;
  const nS = Math.max(2, Math.round(len / step));
  for (let i = 0; i < nS; i++) {
    const t = i / nS;
    const x = -len / 2 + t * len;
    pts.push([x, -rad - bow * Math.sin(Math.PI * t) ** 2]); // squared: zero slope at both ends, no kink
  }
  const nA = Math.max(8, Math.round((Math.PI * rad) / step));
  for (let i = 0; i < nA; i++) {
    const a = -Math.PI / 2 + (i / nA) * Math.PI;
    pts.push([len / 2 + Math.cos(a) * rad, Math.sin(a) * rad]);
  }
  for (let i = 0; i < nS; i++) {
    const t = i / nS;
    pts.push([len / 2 - t * len, rad]);
  }
  for (let i = 0; i < nA; i++) {
    const a = Math.PI / 2 + (i / nA) * Math.PI;
    pts.push([-len / 2 + Math.cos(a) * rad, Math.sin(a) * rad]);
  }
  return pts;
}

function harmPoints(sh) {
  const N = 220;
  const pts = [];
  for (let j = 0; j < N; j++) {
    const th = (j / N) * TAU;
    let r = 1;
    for (const [k, a, ph] of sh.h || []) r += a * Math.cos(k * th + ph);
    const c = Math.cos(th);
    const s = Math.sin(th);
    if (sh.box) {
      const n = sh.box;
      r *= Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(s), n), -1 / n);
    }
    pts.push([sh.R * r * c * (sh.sx || 1), sh.R * r * s * (sh.sy || 1)]);
  }
  return pts;
}

// "Turtle" designer: a layout is a list of commands.
//   ['S', len]            straight
//   ['F', len]            straight whose length is adjusted so the loop closes (use exactly two,
//                         on legs that are not parallel)
//   ['T', deg, radius]    corner; + = right (clockwise), - = left. deg may be 'auto' (once) so the
//                         turns add up to a full 360 degree lap
function turtlePoints(sh, warn) {
  const cmds = sh.cmds;
  let sum = 0;
  for (const c of cmds) if (c[0] === 'T' && c[1] !== 'auto') sum += c[1];
  const autoDeg = 360 - sum;
  const step = 60;
  const ss = sh.ss ?? 1.8; // straights are stretched by this factor; corners keep their radius

  const run = (ea, eb) => {
    let x = 0;
    let y = 0;
    let h = 0;
    const pts = [];
    const free = [];
    for (const c of cmds) {
      if (c[0] === 'S' || c[0] === 'F') {
        let len = c[1] * ss;
        if (c[0] === 'F') {
          free.push({ dx: Math.cos(h), dy: Math.sin(h), base: len });
          len += free.length === 1 ? ea : eb;
        }
        const n = Math.max(1, Math.ceil(len / step));
        for (let i = 0; i < n; i++) {
          pts.push([x, y]);
          x += (Math.cos(h) * len) / n;
          y += (Math.sin(h) * len) / n;
        }
      } else {
        const deg = c[1] === 'auto' ? autoDeg : c[1];
        const r = c[2];
        const total = (deg * Math.PI) / 180;
        const arc = Math.abs(total) * r;
        const n = Math.max(2, Math.ceil(arc / step));
        const dh = total / n;
        const ds = arc / n;
        for (let i = 0; i < n; i++) {
          pts.push([x, y]);
          x += ds * Math.cos(h + dh / 2);
          y += ds * Math.sin(h + dh / 2);
          h += dh;
        }
      }
    }
    return { pts, x, y, free };
  };

  const a0 = run(0, 0);
  const [f1, f2] = a0.free;
  const det = f1.dx * f2.dy - f1.dy * f2.dx;
  let ea = 0;
  let eb = 0;
  if (Math.abs(det) < 0.2) warn.push('free straights almost parallel');
  else {
    ea = (-a0.x * f2.dy + a0.y * f2.dx) / det;
    eb = (-f1.dx * a0.y + f1.dy * a0.x) / det;
  }
  if (f1.base + ea < 150 || f2.base + eb < 150) warn.push(`free straights too short (${(f1.base + ea).toFixed(0)}, ${(f2.base + eb).toFixed(0)})`);
  const res = run(ea, eb);
  if (Math.hypot(res.x, res.y) > 2) warn.push('loop does not close');
  return res.pts;
}

function rawPoints(def, warn = []) {
  const sh = def.shape;
  if (sh.kind === 'turtle') return turtlePoints(sh, warn);
  if (sh.kind === 'stadium') return stadiumPoints(sh);
  if (sh.kind === 'harm') return harmPoints(sh);
  return sh.pts.map((p) => [p[0] * (sh.scale || 1), p[1] * (sh.scale || 1)]);
}

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

// ---------------------------------------------------------------- pit layout
// All pit distances are measured along the track from the "engage" point.
export const PIT = {
  engage: 520, // pit autopilot engages this far before the start line
  rampIn: 290, // entry path length (blends from wherever the car is into the lane)
  holdEnd: 750, // end of the straight pit lane section
  total: 900, // end of the exit ramp: player gets control back here
  boxStart: 330,
  boxGap: 52,
  boxes: 8,
  laneWidth: 56,
  limit: 230, // pit lane speed limit (px/s)
};

export function pitEnvelope(rel) {
  // 0 on track, 1 fully in the pit zone; used to move the right-hand wall outwards
  if (rel < 0 || rel > PIT.total) return 0;
  if (rel < 200) return smooth(rel / 200);
  if (rel > 700) return smooth((PIT.total - rel) / 200);
  return 1;
}

// ---------------------------------------------------------------- build
const cache = new Map();

export function buildTrack(def) {
  if (cache.has(def.id)) return cache.get(def.id);

  const warnings = [];
  let cp = rawPoints(def, warnings);
  if (def.reverse) cp = cp.slice().reverse();
  const n = cp.length;
  const SUB = 12;
  const dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = cp[(i - 1 + n) % n];
    const p1 = cp[i];
    const p2 = cp[(i + 1) % n];
    const p3 = cp[(i + 2) % n];
    for (let j = 0; j < SUB; j++) dense.push(catmull(p0, p1, p2, p3, j / SUB));
  }
  // cumulative length of the dense loop
  const cum = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[cum.length - 1];
  const M = Math.round(total / DS);
  const ds = total / M;
  const X0 = new Float64Array(M);
  const Y0 = new Float64Array(M);
  let seg = 0;
  for (let k = 0; k < M; k++) {
    const target = k * ds;
    while (cum[seg + 1] < target) seg++;
    const a = dense[seg];
    const b = dense[(seg + 1) % dense.length];
    const f = (target - cum[seg]) / (cum[seg + 1] - cum[seg] || 1);
    X0[k] = a[0] + (b[0] - a[0]) * f;
    Y0[k] = a[1] + (b[1] - a[1]) * f;
  }

  // heading + curvature on the raw loop
  const head0 = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    const a = (i - 1 + M) % M;
    const b = (i + 1) % M;
    head0[i] = Math.atan2(Y0[b] - Y0[a], X0[b] - X0[a]);
  }
  const k0 = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    const a = (i - 3 + M) % M;
    const b = (i + 3) % M;
    k0[i] = wrapAngle(head0[b] - head0[a]) / (6 * ds);
  }

  // pick the start/finish line: the straightest stretch, so the pit lane fits
  const back = Math.round(PIT.engage / ds) + 4;
  const fwd = Math.round((PIT.total - PIT.engage) / ds) + 4;
  let i0 = 0;
  let bestScore = Infinity;
  const stride = 3;
  for (let i = 0; i < M; i += stride) {
    let worst = 0;
    for (let j = -back; j <= fwd; j += 2) worst = Math.max(worst, Math.abs(k0[(i + j + M * 4) % M]));
    if (worst < bestScore) {
      bestScore = worst;
      i0 = i;
    }
  }

  const X = new Float64Array(M);
  const Y = new Float64Array(M);
  const TX = new Float64Array(M);
  const TY = new Float64Array(M);
  const NX = new Float64Array(M);
  const NY = new Float64Array(M);
  const K = new Float64Array(M);
  for (let j = 0; j < M; j++) {
    const i = (i0 + j) % M;
    X[j] = X0[i];
    Y[j] = Y0[i];
    K[j] = k0[i];
  }
  for (let j = 0; j < M; j++) {
    const a = (j - 1 + M) % M;
    const b = (j + 1) % M;
    const dx = X[b] - X[a];
    const dy = Y[b] - Y[a];
    const l = Math.hypot(dx, dy) || 1;
    TX[j] = dx / l;
    TY[j] = dy / l;
    NX[j] = -TY[j]; // right-hand side when driving along +tangent (screen y points down)
    NY[j] = TX[j];
  }

  const L = M * ds;
  const halfW = def.width / 2;
  const runoff = def.runoff ?? 70;

  // elevation
  const elev = new Float64Array(M);
  const slope = new Float64Array(M);
  for (let j = 0; j < M; j++) {
    let e = 0;
    let sl = 0;
    for (const [k, amp, ph] of def.hills || []) {
      const ang = (TAU * k * j) / M + ph;
      e += amp * Math.sin(ang);
      sl += amp * ((TAU * k) / L) * Math.cos(ang);
    }
    elev[j] = e;
    slope[j] = sl;
  }

  let maxSlope = 0;
  for (let j = 0; j < M; j++) maxSlope = Math.max(maxSlope, Math.abs(slope[j]));

  // walls (distance from the centre-line) + pit lane geometry
  const pitOff = halfW + 55; // pit lane centre offset (right-hand side)
  const sEng = (L - PIT.engage) % L;
  const wallL = new Float64Array(M);
  const wallR = new Float64Array(M);
  for (let j = 0; j < M; j++) {
    const rel = (((j * ds - sEng) % L) + L) % L;
    wallL[j] = halfW + runoff;
    const wantR = pitOff + PIT.laneWidth / 2 + 14;
    const base = halfW + runoff;
    wallR[j] = base + pitEnvelope(rel) * Math.max(0, wantR - base);
  }

  const T = {
    def,
    id: def.id,
    M,
    ds,
    L,
    halfW,
    runoff,
    X,
    Y,
    TX,
    TY,
    NX,
    NY,
    K,
    elev,
    slope,
    wallL,
    wallR,
    theme: THEMES[def.theme || 'grass'],
    warnings,
    hilly: maxSlope > 0.04,
    maxSlope,
    pitOff,
    sEng,
    bank: def.banked ? 1.14 : 1,
  };

  // bounds
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let j = 0; j < M; j++) {
    minX = Math.min(minX, X[j]);
    maxX = Math.max(maxX, X[j]);
    minY = Math.min(minY, Y[j]);
    maxY = Math.max(maxY, Y[j]);
  }
  T.bounds = { minX, minY, maxX, maxY };

  // pit lane ribbon + boxes
  const lane = [];
  for (let rel = 150; rel <= PIT.total; rel += DS) {
    let off;
    if (rel < PIT.rampIn) off = halfW - 24 + (pitOff - (halfW - 24)) * smooth((rel - 150) / (PIT.rampIn - 150));
    else if (rel <= PIT.holdEnd) off = pitOff;
    else off = pitOff + (halfW - 24 - pitOff) * smooth((rel - PIT.holdEnd) / (PIT.total - PIT.holdEnd));
    const p = pointAt(T, sEng + rel);
    lane.push({ x: p.x + p.nx * off, y: p.y + p.ny * off, rel });
  }
  T.pitLane = lane;
  T.boxes = [];
  for (let k = 0; k < PIT.boxes; k++) {
    const rel = PIT.boxStart + k * PIT.boxGap;
    const p = pointAt(T, sEng + rel);
    T.boxes.push({ rel, x: p.x + p.nx * pitOff, y: p.y + p.ny * pitOff, bx: p.x + p.nx * (pitOff + 44), by: p.y + p.ny * (pitOff + 44), tx: p.tx, ty: p.ty, nx: p.nx, ny: p.ny });
  }

  // decorations (trees, rocks)
  const rnd = mulberry32(hash(def.id));
  const deco = [];
  const coarse = [];
  for (let j = 0; j < M; j += 6) coarse.push(j);
  const tries = 900;
  for (let t = 0; t < tries && deco.length < 520; t++) {
    const j = Math.floor(rnd() * M);
    const side = rnd() < 0.5 ? -1 : 1;
    const wall = side > 0 ? wallR[j] : wallL[j];
    const off = side * (wall + 50 + rnd() * 700);
    const x = X[j] + NX[j] * off;
    const y = Y[j] + NY[j] * off;
    let ok = true;
    for (const c of coarse) {
      if ((X[c] - x) ** 2 + (Y[c] - y) ** 2 < (halfW + runoff + 55) ** 2) {
        ok = false;
        break;
      }
    }
    if (ok) deco.push({ x, y, r: 14 + rnd() * 26, k: rnd() < 0.7 ? 0 : 1 });
  }
  T.deco = deco;

  cache.set(def.id, T);
  return T;
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ---------------------------------------------------------------- queries
export function pointAt(T, s) {
  const M = T.M;
  let f = s / T.ds;
  f = ((f % M) + M) % M;
  const i = Math.floor(f);
  const t = f - i;
  const j = (i + 1) % M;
  const tx = T.TX[i] + (T.TX[j] - T.TX[i]) * t;
  const ty = T.TY[i] + (T.TY[j] - T.TY[i]) * t;
  const l = Math.hypot(tx, ty) || 1;
  return {
    x: T.X[i] + (T.X[j] - T.X[i]) * t,
    y: T.Y[i] + (T.Y[j] - T.Y[i]) * t,
    tx: tx / l,
    ty: ty / l,
    nx: -ty / l,
    ny: tx / l,
    k: T.K[i] + (T.K[j] - T.K[i]) * t,
    slope: T.slope[i] + (T.slope[j] - T.slope[i]) * t,
    i,
  };
}

// Where is (x, y) relative to the track? hint = previous index (fast path).
export function locate(T, x, y, hint = -1) {
  const M = T.M;
  let best = -1;
  let bd = Infinity;
  const scan = (from, count) => {
    for (let k = 0; k < count; k++) {
      const i = (((from + k) % M) + M) % M;
      const dx = x - T.X[i];
      const dy = y - T.Y[i];
      const d2 = dx * dx + dy * dy;
      if (d2 < bd) {
        bd = d2;
        best = i;
      }
    }
  };
  if (hint >= 0) scan(hint - 50, 101);
  if (best < 0 || bd > 400 * 400) scan(0, M);
  const dx = x - T.X[best];
  const dy = y - T.Y[best];
  let s = best * T.ds + dx * T.TX[best] + dy * T.TY[best];
  s = ((s % T.L) + T.L) % T.L;
  const off = dx * T.NX[best] + dy * T.NY[best];
  return { i: best, s, off };
}

export function wrapS(T, s) {
  return ((s % T.L) + T.L) % T.L;
}

export { TRACKS } from './trackdefs.js';
import { TRACKS as _T } from './trackdefs.js';
export const trackById = (id) => _T.find((t) => t.id === id) || _T[0];

