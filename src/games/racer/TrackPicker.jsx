import { useEffect, useRef } from 'react';
import { TRACKS, buildTrack } from './tracks.js';

const BEST_KEY = 'gh_racer_best_v1';
const fmt = (t) => {
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`;
};
const loadBest = () => {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY)) || {};
  } catch {
    return {};
  }
};

export function Thumb({ def, w = 190, h = 112 }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    const T = buildTrack(def);
    ctx.fillStyle = T.theme.ground;
    ctx.fillRect(0, 0, w, h);
    const b = T.bounds;
    const pad = 14;
    const sc = Math.min((w - pad * 2) / (b.maxX - b.minX), (h - pad * 2) / (b.maxY - b.minY));
    const ox = w / 2 - ((b.minX + b.maxX) / 2) * sc;
    const oy = h / 2 - ((b.minY + b.maxY) / 2) * sc;
    const path = () => {
      ctx.beginPath();
      for (let i = 0; i < T.M; i += 3) {
        const x = T.X[i] * sc + ox;
        const y = T.Y[i] * sc + oy;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };
    ctx.lineJoin = 'round';
    path();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = Math.max(5, T.def.width * sc + 4);
    ctx.stroke();
    path();
    ctx.strokeStyle = '#3d4152';
    ctx.lineWidth = Math.max(4, T.def.width * sc);
    ctx.stroke();
    path();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fillRect(T.X[0] * sc + ox - 2, T.Y[0] * sc + oy - 5, 4, 10);
  }, [def, w, h]);
  return <canvas ref={ref} style={{ width: w, height: h, borderRadius: 8, display: 'block' }} />;
};

export default function TrackPicker({ value, onChange }) {
  const best = loadBest();
  return (
    <div className="tp-grid">
      {TRACKS.map((d) => {
        const T = buildTrack(d);
        return (
          <button key={d.id} className={`tp-card${value === d.id ? ' on' : ''}`} onClick={() => onChange(d.id)}>
            <Thumb def={d} />
            <div className="tp-name">{d.name}</div>
            <div className="tp-meta">
              <span className={`badge b-${d.type.toLowerCase()}`}>{d.type}</span>
              <span>~{Math.round(T.L / 520)}s lap</span>
              {T.hilly && <span title="Steep hills">⛰ {Math.round(T.maxSlope * 100)}%</span>}
              {d.banked && <span title="Banked">🏁 banked</span>}
            </div>
            {best[d.id] !== undefined && <div className="tp-best">★ {fmt(best[d.id])}</div>}
          </button>
        );
      })}
    </div>
  );
}
