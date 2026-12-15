import { pointAt } from './tracks.js';
import { CFG, steerToward, speedControl } from './physics.js';

// Drives a bot: follows the racing line with a lane offset, brakes for corners,
// avoids cars in front, and uses turbo on long straights.
export function aiControl(car, T, env, dt) {
  const ai = car.ai;
  const c = Math.cos(car.a);
  const s = Math.sin(car.a);
  const vf = car.vx * c + car.vy * s;
  const skill = ai.skill;

  // ---- other cars
  let avoidT = 0;
  let avoidAlong = 1e9;
  let vCap = Infinity;
  for (const o of env.others) {
    if (o === car || o.state !== 'run') continue;
    const dx = o.x - car.x;
    const dy = o.y - car.y;
    const along = dx * c + dy * s;
    if (along < 8 || along > 190) continue;
    const lat = -dx * s + dy * c;
    const alat = Math.abs(lat);
    if (alat < 48) {
      if (along < avoidAlong) {
        avoidAlong = along;
        avoidT = (lat >= 0 ? -1 : 1) * (56 - alat);
      }
      if (along < 100 && alat < 32) vCap = Math.min(vCap, Math.max(0, (o.vx * c + o.vy * s) * 0.97));
    }
  }
  ai.avoid += (avoidT - ai.avoid) * Math.min(1, dt * 5);

  // ---- lane choice
  if (env.phase === 'race') {
    ai.laneT = (ai.laneT ?? 0) - dt;
    if (ai.laneT <= 0) {
      ai.lane = (Math.random() - 0.5) * T.halfW * 0.9;
      ai.laneT = 3 + Math.random() * 5;
    }
  }
  const lim = T.halfW - 28;
  const lane = Math.max(-lim, Math.min(lim, ai.lane + ai.avoid));

  // ---- steering
  const look = 70 + Math.max(0, vf) * 0.28;
  const p = pointAt(T, car.s + look);
  const steer = steerToward(car, p.x + p.nx * lane, p.y + p.ny * lane, 2.6);

  // ---- target speed from the corners ahead
  const maxLat = 1250 * skill * T.bank;
  const decel = 850;
  let vt = CFG.VMAX * skill * 0.97;
  const horizon = Math.min(1000, 160 + (vf * vf) / (2 * decel));
  let straight = true;
  for (let d = 0; d <= horizon; d += 40) {
    const idx = Math.floor((((car.s + d) / T.ds) % T.M + T.M) % T.M);
    let k = 0;
    for (let q = -2; q <= 2; q++) k = Math.max(k, Math.abs(T.K[(idx + q + T.M) % T.M]));
    if (d < 500 && k > 1 / 1500) straight = false;
    const vc = Math.sqrt(maxLat / Math.max(k, 1e-5));
    vt = Math.min(vt, Math.sqrt(vc * vc + 2 * decel * d));
  }
  if (env.phase === 'roll') vt = Math.min(vt, CFG.PACE);
  vt = Math.min(vt, vCap);
  const ctl = speedControl(vf, vt);

  const turbo = env.phase === 'race' && skill > 0.9 && straight && car.boost > 55 && vf > CFG.VMAX * 0.8;
  return { steer, thr: ctl.thr, brk: ctl.brk, turbo };
}
