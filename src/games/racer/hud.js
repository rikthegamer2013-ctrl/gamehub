import { tr } from '../../i18n/index.js';
// Canvas HUD (screen space)
import { COMPOUNDS, CFG } from './physics.js';
import { PIT } from './tracks.js';

const TAU = Math.PI * 2;

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function panel(ctx, x, y, w, h, r = 10) {
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = 'rgba(10,12,28,0.66)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 1;
  ctx.stroke();
}
function text(ctx, str, x, y, size, color = '#fff', align = 'left', weight = 'bold') {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function bar(ctx, x, y, w, h, frac, color, label, value, u) {
  frac = Math.max(0, Math.min(1, frac));
  text(ctx, label, x, y - 4 * u, 11 * u, 'rgba(255,255,255,0.7)');
  text(ctx, value, x + w, y - 4 * u, 11 * u, '#fff', 'right');
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fill();
  if (frac > 0.01) {
    rr(ctx, x, y, Math.max(h, w * frac), h, h / 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
}
const mmss = (t) => {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.-';
  const neg = t < 0;
  t = Math.abs(t);
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return (neg ? '-' : '') + m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
};
export const fmtTime = mmss;
const ord = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10 < 4 ? n % 10 : 0] || 'th');

function tireColor(f) {
  return f > 0.5 ? '#4fe08a' : f > 0.22 ? '#ffd23b' : '#ff5560';
}

// s: { me, world, T, ranking, laps, bestStored, banner, mobile, mp }
export function drawHud(ctx, w, h, s) {
  // translate every label written on the canvas
  if (!ctx._tr) {
    const fill = ctx.fillText.bind(ctx);
    ctx.fillText = (t, ...a) => fill(tr(String(t)), ...a);
    ctx._tr = true;
  }
  const { me, world, T } = s;
  const u = Math.max(0.7, Math.min(1.5, Math.min(w, h) / 680));
  const pad = 12 * u;
  const rank = s.ranking;
  const myPos = rank.indexOf(me) + 1;
  const total = rank.length;
  const phase = world.phase;

  // ---------------- top-left: position, lap, times
  {
    const pw = 168 * u;
    const ph = 116 * u;
    panel(ctx, pad, pad, pw, ph);
    text(ctx, ord(myPos), pad + 12 * u, pad + 40 * u, 38 * u, '#fff');
    text(ctx, `/ ${total}`, pad + 12 * u + ctx.measureText(ord(myPos)).width + 6 * u, pad + 40 * u, 18 * u, 'rgba(255,255,255,0.6)');
    const lap = Math.min(s.laps, Math.max(1, me.maxLap + 1));
    text(ctx, phase === 'roll' ? 'ROLLING START' : me.finished ? 'FINISHED' : `LAP ${lap} / ${s.laps}`, pad + 12 * u, pad + 62 * u, 13 * u, '#ffd23b');
    text(ctx, 'TIME', pad + 12 * u, pad + 82 * u, 10 * u, 'rgba(255,255,255,0.6)');
    text(ctx, phase === 'roll' ? '0:00.0' : mmss(me.finished ? me.finishT : world.t), pad + 12 * u, pad + 100 * u, 17 * u);
    text(ctx, 'BEST', pad + 92 * u, pad + 82 * u, 10 * u, 'rgba(255,255,255,0.6)');
    const best = me.bestLap !== null ? me.bestLap : null;
    text(ctx, mmss(best), pad + 92 * u, pad + 100 * u, 17 * u, best !== null && s.bestStored && best <= s.bestStored ? '#b86bff' : '#fff');
  }

  // ---------------- standings
  {
    const rows = Math.min(rank.length, s.mobile ? 4 : 8);
    const rh = 19 * u;
    const px = pad;
    const py = pad + 124 * u;
    panel(ctx, px, py, 168 * u, rows * rh + 10 * u, 8);
    const leader = rank[0];
    for (let i = 0; i < rows; i++) {
      const c = rank[i];
      const y = py + 5 * u + (i + 1) * rh - 5 * u;
      if (c === me) {
        rr(ctx, px + 3, y - rh + 5 * u, 168 * u - 6, rh - 1, 5);
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fill();
      }
      ctx.fillStyle = c.color;
      ctx.fillRect(px + 8 * u, y - 11 * u, 4 * u, 12 * u);
      text(ctx, String(i + 1), px + 18 * u, y, 11 * u, 'rgba(255,255,255,0.7)');
      let name = c.name;
      if (name.length > 10) name = name.slice(0, 9) + '…';
      text(ctx, name, px + 32 * u, y, 11.5 * u, c === me ? '#fff' : 'rgba(255,255,255,0.88)');
      let gap = '';
      if (c.finished) gap = 'FIN';
      else if (i > 0) {
        const lapsBehind = Math.floor((leader.prog - c.prog) / T.L);
        const g = (leader.prog - c.prog) / Math.max(260, Math.hypot(leader.vx || 0, leader.vy || 0));
        gap = lapsBehind >= 1 && !leader.finished ? `+${lapsBehind}L` : `+${g.toFixed(1)}`;
      }
      text(ctx, gap, px + 160 * u, y, 10.5 * u, 'rgba(255,255,255,0.65)', 'right');
      if (c.state === 'pit') text(ctx, 'PIT', px + 112 * u, y, 9 * u, '#ffd23b');
      else if (c.state === 'wrecked') text(ctx, '✖', px + 120 * u, y, 10 * u, '#ff5560');
    }
  }

  // ---------------- minimap
  {
    const mw = 170 * u;
    const mh = 120 * u;
    const mx = w - mw - pad;
    const my = pad;
    panel(ctx, mx, my, mw, mh);
    const b = T.bounds;
    const bw = b.maxX - b.minX;
    const bh = b.maxY - b.minY;
    const sc = Math.min((mw - 20 * u) / bw, (mh - 20 * u) / bh);
    const ox = mx + mw / 2 - ((b.minX + b.maxX) / 2) * sc;
    const oy = my + mh / 2 - ((b.minY + b.maxY) / 2) * sc;
    ctx.beginPath();
    for (let i = 0; i < T.M; i += 4) {
      const x = T.X[i] * sc + ox;
      const y = T.Y[i] * sc + oy;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 3 * u;
    ctx.lineJoin = 'round';
    ctx.stroke();
    // start line
    ctx.fillStyle = '#fff';
    ctx.fillRect(T.X[0] * sc + ox - 2 * u, T.Y[0] * sc + oy - 5 * u, 4 * u, 10 * u);
    for (const c of rank) {
      const x = c.x * sc + ox;
      const y = c.y * sc + oy;
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(x, y, (c === me ? 5 : 3.4) * u, 0, TAU);
      ctx.fill();
      if (c === me) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.6 * u;
        ctx.stroke();
      }
    }
  }

  // ---------------- elevation profile (only on hilly tracks)
  if (T.hilly) {
    const ew = Math.min(300 * u, w * 0.34);
    const eh = 40 * u;
    const ex = w / 2 - ew / 2;
    const ey = pad;
    panel(ctx, ex, ey, ew, eh, 8);
    let emax = 1;
    for (let i = 0; i < T.M; i++) emax = Math.max(emax, Math.abs(T.elev[i]));
    ctx.beginPath();
    const N = 100;
    for (let k = 0; k <= N; k++) {
      const i = Math.min(T.M - 1, Math.floor((k / N) * T.M));
      const x = ex + 8 * u + (k / N) * (ew - 16 * u);
      const y = ey + eh / 2 - (T.elev[i] / emax) * (eh / 2 - 7 * u);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#ff9f43';
    ctx.lineWidth = 2 * u;
    ctx.stroke();
    const f = me.s / T.L;
    const mi = Math.min(T.M - 1, Math.floor(f * T.M));
    const mx = ex + 8 * u + f * (ew - 16 * u);
    const my = ey + eh / 2 - (T.elev[mi] / emax) * (eh / 2 - 7 * u);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(mx, my, 4 * u, 0, TAU);
    ctx.fill();
    const sl = T.slope[mi];
    if (Math.abs(sl) > 0.04) text(ctx, `${sl > 0 ? '▲' : '▼'} ${Math.round(Math.abs(sl) * 100)}%`, ex + ew - 8 * u, ey + eh - 5 * u, 10 * u, sl > 0 ? '#ff9f43' : '#5cc8ff', 'right');
  }

  // ---------------- bottom-left: car status
  {
    const bw = 200 * u;
    const bh = 142 * u;
    // on touch screens the bottom corners belong to the buttons, so the status panel sits under the minimap
    const bx = s.mobile ? w - bw - pad : pad;
    const by = s.mobile ? pad + 128 * u : h - bh - pad;
    panel(ctx, bx, by, bw, bh);
    const comp = COMPOUNDS[me.comp] || COMPOUNDS.M;
    // tire compound badge
    ctx.fillStyle = comp.color;
    ctx.beginPath();
    ctx.arc(bx + 22 * u, by + 26 * u, 12 * u, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(bx + 22 * u, by + 26 * u, 6 * u, 0, TAU);
    ctx.fill();
    text(ctx, comp.name.toUpperCase(), bx + 42 * u, by + 31 * u, 12 * u, '#fff');
    const bx2 = bx + 12 * u;
    const bw2 = bw - 24 * u;
    bar(ctx, bx2, by + 56 * u, bw2, 8 * u, me.tire, tireColor(me.tire), 'TIRES', Math.round(me.tire * 100) + '%', u);
    bar(ctx, bx2, by + 82 * u, bw2, 8 * u, me.fuel / 100, me.fuel < 15 ? '#ff5560' : '#6ad1ff', 'FUEL', Math.round(me.fuel) + '%', u);
    bar(ctx, bx2, by + 108 * u, bw2 * 0.48, 8 * u, me.boost / 100, me.boostLock ? '#777' : '#ff9f43', 'TURBO', Math.round(me.boost) + '%', u);
    bar(ctx, bx2 + bw2 * 0.52, by + 108 * u, bw2 * 0.48, 8 * u, 1 - me.dmg / 100, me.dmg > 60 ? '#ff5560' : me.dmg > 30 ? '#ffd23b' : '#4fe08a', 'CAR', Math.round(100 - me.dmg) + '%', u);
  }

  // ---------------- speed
  {
    const kmh = Math.round(Math.hypot(me.vx, me.vy) * 0.5);
    const sw = 132 * u;
    const sh = 62 * u;
    const sx = w / 2 - sw / 2;
    const sy = h - sh - pad;
    panel(ctx, sx, sy, sw, sh);
    text(ctx, String(kmh), sx + sw / 2, sy + 42 * u, 38 * u, me.turboOn ? '#ff9f43' : '#fff', 'center');
    text(ctx, 'km/h', sx + sw / 2, sy + 56 * u, 11 * u, 'rgba(255,255,255,0.6)', 'center');
    if (me.drafting > 0.15) text(ctx, 'SLIPSTREAM', sx + sw / 2, sy - 8 * u, 12 * u, '#8be0ff', 'center');
  }

  // ---------------- pit info
  {
    const cx = w / 2;
    let y = pad + (T.hilly ? 62 * u : 14 * u);
    if (me.state === 'pit' && me.pit) {
      const P = me.pit;
      const pw = 280 * u;
      const ph = P.phase === 'serv' ? 112 * u : 44 * u;
      panel(ctx, cx - pw / 2, y, pw, ph);
      if (P.phase === 'in') text(ctx, 'PIT LANE — SPEED LIMITER ON', cx, y + 27 * u, 13 * u, '#ffd23b', 'center');
      else if (P.phase === 'out') text(ctx, 'GO GO GO!', cx, y + 27 * u, 15 * u, '#4fe08a', 'center');
      else {
        text(ctx, 'PIT STOP', cx, y + 22 * u, 14 * u, '#ffd23b', 'center');
        const ix = cx - pw / 2 + 14 * u;
        const iw = pw - 28 * u;
        bar(ctx, ix, y + 44 * u, iw, 7 * u, P.tireT > 0 ? Math.min(1, P.t / P.tireT) : 1, '#ffd23b', P.newComp ? `NEW TIRES (${COMPOUNDS[P.newComp].name})` : 'TIRES KEPT', P.tireT > 0 && P.t < P.tireT ? '…' : 'OK', u);
        bar(ctx, ix, y + 70 * u, iw, 7 * u, P.fuelT > 0 ? Math.min(1, P.t / P.fuelT) : 1, '#6ad1ff', 'REFUEL', Math.round(me.fuel) + '%', u);
        bar(ctx, ix, y + 96 * u, iw, 7 * u, P.repT > 0 ? Math.min(1, P.t / P.repT) : 1, '#4fe08a', 'REPAIRS', Math.round(100 - me.dmg) + '%', u);
      }
    } else if (me.pitReq) {
      const label = me.pitReq === 'F' ? 'FUEL ONLY' : COMPOUNDS[me.pitReq].name.toUpperCase() + ' TIRES';
      const pw = 270 * u;
      panel(ctx, cx - pw / 2, y, pw, 36 * u);
      const blink = Math.sin(s.time * 8) > -0.3;
      text(ctx, `BOX THIS LAP · ${label}`, cx, y + 23 * u, 13 * u, blink ? '#ffd23b' : '#fff', 'center');
    }
  }

  // ---------------- warnings
  {
    const msgs = [];
    if (me.state === 'run' && phase === 'race' && !me.finished) {
      if (me.fuel <= 0) msgs.push(['OUT OF FUEL — BOX!', '#ff5560']);
      else if (me.fuel < 15) msgs.push(['LOW FUEL', '#ffd23b']);
      if (me.tire < 0.12) msgs.push(['TIRES GONE', '#ff5560']);
      else if (me.tire < 0.25) msgs.push(['TIRES WORN', '#ffd23b']);
      if (me.dmg > 70) msgs.push(['CAR CRITICAL', '#ff5560']);
      if (s.wrongWay) msgs.push(['WRONG WAY', '#ff5560']);
    }
    msgs.forEach(([m, col], i) => {
      if (Math.sin(s.time * 7 + i) > -0.5) text(ctx, m, w / 2, h - 90 * u - i * 22 * u, 15 * u, col, 'center');
    });
  }

  // ---------------- start lights / banners
  {
    const cx = w / 2;
    const cy = h * 0.3;
    if (phase === 'roll') {
      const tg = -world.t;
      const lit = tg < 1 ? 3 : tg < 2 ? 2 : tg < 3 ? 1 : 0;
      panel(ctx, cx - 100 * u, cy - 34 * u, 200 * u, 68 * u);
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < lit ? '#ff3030' : '#3a1414';
        ctx.beginPath();
        ctx.arc(cx - 50 * u + i * 50 * u, cy - 4 * u, 15 * u, 0, TAU);
        ctx.fill();
      }
      text(ctx, 'Hold position — green flag at the line', cx, cy + 26 * u, 11 * u, 'rgba(255,255,255,0.75)', 'center', 'normal');
    } else if (world.t < 1.6) {
      panel(ctx, cx - 100 * u, cy - 34 * u, 200 * u, 68 * u);
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = '#35e070';
        ctx.beginPath();
        ctx.arc(cx - 50 * u + i * 50 * u, cy - 4 * u, 15 * u, 0, TAU);
        ctx.fill();
      }
      text(ctx, 'GO! GO! GO!', cx, cy + 26 * u, 15 * u, '#35e070', 'center');
    }
    if (s.banner) text(ctx, s.banner.text, cx, h * 0.42, (s.banner.size || 26) * u, s.banner.color || '#fff', 'center');
    if (me.state === 'wrecked') {
      text(ctx, 'WRECKED!', cx, h * 0.42, 40 * u, '#ff5560', 'center');
      text(ctx, 'Respawning on track…', cx, h * 0.42 + 26 * u, 14 * u, 'rgba(255,255,255,0.8)', 'center', 'normal');
    }
  }
  void CFG;
  void PIT;
}
