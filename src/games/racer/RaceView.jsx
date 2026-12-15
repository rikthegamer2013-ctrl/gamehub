import { useEffect, useRef, useState } from 'react';
import { buildTrack, trackById, pointAt } from './tracks.js';
import { createCar, cyclePit, CFG, COMPOUNDS, placeOnGrid } from './physics.js';
import { World } from './world.js';
import { Renderer3D } from './render3d.js';
import { drawHud, fmtTime } from './hud.js';
import { Controls } from './input.js';
import { Sound } from './sound.js';

const STEP = 1 / 120;
const BOT_NAMES = ['Vettori', 'Hamel', 'Sanchez', 'Kowal', 'Nakamura', 'Duval', 'Okafor', 'Brandt'];
const BOT_COLORS = ['#3b8bff', '#ffd23b', '#35e070', '#ff8a2b', '#b86bff', '#2bd9d0', '#ff5fb0', '#9aa3b2'];
const DIFF = { easy: [0.78, 0.07], medium: [0.86, 0.09], hard: [0.95, 0.08] };
const BEST_KEY = 'gh_racer_best_v1';

const loadBest = () => {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY)) || {};
  } catch {
    return {};
  }
};
export const pointsFor = (pos, total, difficulty, mp) => {
  const table = [100, 80, 65, 52, 42, 34, 28, 22];
  const base = table[Math.min(pos, table.length) - 1] || 15;
  const f = mp ? 1.2 : difficulty === 'hard' ? 1.4 : difficulty === 'easy' ? 0.6 : 1;
  return Math.round(base * f * (0.6 + 0.4 * Math.min(1, total / 6)));
};

export default function RaceView({ cfg, user, net, mpInfo, onExit, onScore }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const hudRef = useRef(null);
  const [viewName, setViewName] = useState('Chase');
  const g = useRef({});
  const [overlay, setOverlay] = useState(null); // null | 'pause' | { results }
  const [touch, setTouch] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
  const [muted, setMuted] = useState(false);
  const [autoGas, setAutoGas] = useState(false);
  const [isFs, setIsFs] = useState(false);
  const [pitLabel, setPitLabel] = useState('PIT');
  const [error, setError] = useState('');
  const touchRef = useRef(touch);
  const autoRef = useRef(autoGas);
  touchRef.current = touch;
  autoRef.current = autoGas;

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const hudCanvas = hudRef.current;
    const ctx = hudCanvas.getContext('2d');
    const def = trackById(cfg.trackId);
    const T = buildTrack(def);
    const mp = cfg.mode === 'mp';
    const world = new World(T, { laps: cfg.laps });
    const controls = new Controls();
    const sound = new Sound();
    const R3 = new Renderer3D(canvas, T);
    const best = loadBest();
    const bestStored = best[def.id] ?? null;

    // ------------------------------------------------ cars
    let me;
    if (mp) {
      const mine = mpInfo.grid.find((p) => p.id === mpInfo.you);
      me = createCar({ id: mine.id, name: mine.name, color: mine.color, comp: cfg.comp });
      world.addCar(me, mine.slot);
      for (const p of mpInfo.grid) {
        if (p.id === mpInfo.you) continue;
        const r = createCar({ id: p.id, name: p.name, color: p.color });
        r.remote = true;
        placeOnGrid(r, T, p.slot);
        r.tx = r.x; r.ty = r.y; r.ta = r.a; r.tUpd = performance.now();
        world.remotes.push(r);
      }
    } else {
      me = createCar({ id: 'me', name: user?.name || 'You', color: '#ff3b3b', comp: cfg.comp });
      const nBots = cfg.mode === 'tt' ? 0 : cfg.bots;
      const mySlot = Math.min(nBots, 4);
      const [lo, spread] = DIFF[cfg.difficulty] || DIFF.medium;
      let slot = 0;
      for (let k = 0; k < nBots + 1; k++) {
        if (k === mySlot) {
          world.addCar(me, slot++);
          continue;
        }
        const bi = k < mySlot ? k : k - 1;
        world.addCar(
          createCar({ id: 'bot' + bi, name: BOT_NAMES[bi % BOT_NAMES.length], color: BOT_COLORS[bi % BOT_COLORS.length], isBot: true, skill: lo + Math.random() * spread }),
          slot++,
        );
      }
    }

    // ------------------------------------------------ effects
    const fx = { skids: [], smoke: [], sparks: [], debris: [] };
    const addSpark = (x, y, n, spd = 260) => {
      for (let i = 0; i < n && fx.sparks.length < 260; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = Math.random() * spd;
        fx.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35 + Math.random() * 0.4, max: 0.75, size: 2 + Math.random() * 3, color: Math.random() < 0.5 ? '#ffd23b' : '#ff8a2b' });
      }
    };
    const addSmoke = (x, y, dark, size = 14, alpha = 0.5, life = 0.8) => {
      if (fx.smoke.length > 260) return;
      fx.smoke.push({ x, y, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, life, max: life, size, alpha, color: dark ? '#222' : '#e8e8ee' });
    };
    const addDebris = (car, n) => {
      for (let i = 0; i < n && fx.debris.length < 90; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = 80 + Math.random() * 260;
        fx.debris.push({ x: car.x, y: car.y, vx: Math.cos(a) * v + car.vx * 0.5, vy: Math.sin(a) * v + car.vy * 0.5, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14, life: 4 + Math.random() * 3, w: 6 + Math.random() * 10, h: 3 + Math.random() * 5, color: Math.random() < 0.6 ? car.color : '#1b1c24' });
      }
    };

    // ------------------------------------------------ state shared with handlers
    const st = {
      T, world, me, controls, sound, fx, bestStored,
      R3,
      shake: 0,
      time: 0,
      banner: null,
      bannerT: 0,
      paused: false,
      doneT: null,
      scored: false,
      lights: 4,
      lastSend: 0,
      finSent: false,
      sizeW: 0,
      sizeH: 0,
      raf: 0,
      last: performance.now(),
      acc: 0,
      closed: false,
    };
    g.current = st;
    const banner = (text, color, size = 28, t = 2) => {
      st.banner = { text, color, size };
      st.bannerT = t;
    };

    controls.onPit = () => {
      if (me.state !== 'run' || me.finished || world.phase !== 'race') return;
      const v = cyclePit(me);
      setPitLabel(v === null ? 'PIT' : v === 'F' ? 'FUEL' : v);
    };
    controls.onPause = () => {
      if (mp) return;
      st.paused = !st.paused;
      setOverlay(st.paused ? 'pause' : null);
    };
    controls.onMute = () => {
      sound.setMuted(!sound.muted);
      setMuted(sound.muted);
    };
    st.togglePause = controls.onPause;
    st.cyclePit = controls.onPit;
    const onKeyView = (e) => {
      if (e.key === 'c' || e.key === 'C') setViewName(R3.cycleView());
    };
    window.addEventListener('keydown', onKeyView);
    st.cycleView = () => setViewName(R3.cycleView());
    controls.attach();
    sound.start();

    // ------------------------------------------------ multiplayer wiring
    let offNet = null;
    if (mp) {
      offNet = net.on((m) => {
        if (m.t === 'st') {
          const r = world.remotes.find((q) => q.id === m.id);
          if (!r) return;
          r.tx = m.x; r.ty = m.y; r.ta = m.a; r.vx = m.vx; r.vy = m.vy; r.dmg = m.d;
          const was = r.state;
          r.state = m.s === 1 ? 'pit' : m.s === 2 ? 'wrecked' : 'run';
          r.ghost = m.g ? 1 : 0;
          r.prog = m.p;
          if (m.f) r.finished = true;
          r.comp = m.c;
          r.turboOn = !!m.tr;
          r.tUpd = performance.now();
          if (was !== 'wrecked' && r.state === 'wrecked') {
            addDebris(r, 10);
            addSpark(r.x, r.y, 24);
            sound.crash(0.8);
          }
        } else if (m.t === 'fin') {
          const r = world.remotes.find((q) => q.id === m.id);
          if (r) {
            r.finished = true;
            r.finishT = m.ms / 1000;
            r.finishPos = m.pos;
          }
          if (m.id === mpInfo.you) {
            me.finishT = m.ms / 1000;
            me.finishPos = m.pos;
          }
        } else if (m.t === 'room') {
          const ids = new Set(m.room.players.map((p) => p.id));
          world.remotes = world.remotes.filter((r) => ids.has(r.id) || r.finished);
        } else if (m.t === 'results') {
          setOverlay({ results: m.list.map((r) => ({ pos: r.pos, name: r.name, color: r.color, text: r.ms !== null ? fmtTime(r.ms / 1000) : 'DNF', me: r.id === mpInfo.you })) , mpDone: true });
          const mine = m.list.find((r) => r.id === mpInfo.you);
          if (mine && !st.scored) {
            st.scored = true;
            onScore?.(pointsFor(mine.pos, m.list.length, 'medium', true));
          }
        } else if (m.t === 'closed') {
          setError('Connection to the server was lost.');
        }
      });
    }

    // ------------------------------------------------ resize
    const resize = () => {
      const r = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(320, Math.floor(r.width));
      const h = Math.max(240, Math.floor(r.height));
      R3.resize(w, h, dpr);
      hudCanvas.width = w * dpr;
      hudCanvas.height = h * dpr;
      hudCanvas.style.width = w + 'px';
      hudCanvas.style.height = h + 'px';
      st.sizeW = w;
      st.sizeH = h;
      st.dpr = dpr;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    const onFs = () => setIsFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    const onVis = () => {
      if (document.hidden && !mp && !st.paused && world.phase === 'race') controls.onPause();
    };
    document.addEventListener('visibilitychange', onVis);

    // ------------------------------------------------ events from the simulation
    const handleEvents = () => {
      for (const ev of world.events) {
        const c = ev.car;
        if (ev.t === 'green') {
          sound.beep(980, 0.35, 0.14);
          banner('GO!', '#35e070', 44, 1.2);
        } else if (ev.t === 'hit' || ev.t === 'wall') {
          addSpark(ev.x ?? c.x, ev.y ?? c.y, Math.min(24, 6 + (ev.v || 100) / 25));
          if (c === me) {
            st.shake = Math.min(14, st.shake + (ev.v || 100) / 40);
            sound.crash(Math.min(1, (ev.v || 100) / 400));
          }
          // pieces fly off as damage crosses thresholds
          for (const th of [25, 50, 78]) {
            if (c.dmg >= th && (c._stage || 0) < th) {
              c._stage = th;
              addDebris(c, 5);
            }
          }
        } else if (ev.t === 'wreck') {
          addDebris(c, 14);
          addSpark(c.x, c.y, 34, 420);
          for (let i = 0; i < 12; i++) addSmoke(c.x, c.y, true, 22, 0.7, 1.6);
          if (c === me) {
            st.shake = 16;
            sound.crash(1);
          }
        } else if (ev.t === 'respawn') {
          c._stage = 0;
        } else if (ev.t === 'lap' && c === me) {
          const isBest = best[def.id] === undefined || ev.time < best[def.id];
          if (!me.finished) {
            banner(`LAP ${ev.n}  ${fmtTime(ev.time)}${isBest ? '  ★ BEST' : ''}`, isBest ? '#b86bff' : '#fff', 22, 2.4);
            sound.beep(isBest ? 880 : 660, 0.15, 0.1);
          }
          if (isBest) {
            best[def.id] = ev.time;
            try {
              localStorage.setItem(BEST_KEY, JSON.stringify(best));
            } catch {}
          }
        } else if (ev.t === 'finish' && c === me) {
          sound.beep(1200, 0.4, 0.14);
          st.doneT = st.time;
          if (mp && !st.finSent) {
            st.finSent = true;
            net.send({ t: 'fin' });
          }
        } else if (ev.t === 'pitstop' && c === me) {
          sound.beep(520, 0.1, 0.08);
        }
      }
      world.events.length = 0;
    };

    const showResults = () => {
      if (mp) return;
      const rank = world.ranking();
      const pos = rank.indexOf(me) + 1;
      const pts = pointsFor(pos, rank.length, cfg.difficulty, false);
      if (!st.scored) {
        st.scored = true;
        if (cfg.mode !== 'tt') onScore?.(pts);
        else onScore?.(Math.max(10, Math.round(2000 / Math.max(5, me.bestLap || 60))));
      }
      setOverlay({
        results: rank.map((c, i) => ({ pos: i + 1, name: c.name, color: c.color, me: c === me, text: c.finished ? fmtTime(c.finishT) : 'racing', best: c.bestLap })),
        pts: cfg.mode === 'tt' ? null : pts,
        bestLap: me.bestLap,
        laps: me.lapTimes,
        tt: cfg.mode === 'tt',
      });
    };

    // ------------------------------------------------ main loop
    const tick = (now) => {
      st.raf = requestAnimationFrame(tick);
      let dt = (now - st.last) / 1000;
      st.last = now;
      if (dt > 0.1) dt = 0.1;
      if (!st.paused) {
        st.acc += dt;
        let guard = 0;
        while (st.acc >= STEP && guard++ < 30) {
          st.acc -= STEP;
          const inp = controls.read();
          if ((autoRef.current || world.phase === 'roll') && !inp.brk) inp.thr = 1; // pace speed is held automatically on the rolling lap
          me.inp = inp;
          // remotes: extrapolate toward the latest snapshot
          for (const r of world.remotes) {
            const age = Math.min(0.3, (performance.now() - r.tUpd) / 1000);
            const px = r.tx + r.vx * age;
            const py = r.ty + r.vy * age;
            const k = Math.min(1, STEP * 16);
            r.x += (px - r.x) * k;
            r.y += (py - r.y) * k;
            let da = r.ta - r.a;
            da = Math.atan2(Math.sin(da), Math.cos(da));
            r.a += da * k;
          }
          world.step(STEP);
          st.time += STEP;
        }
        handleEvents();
        updateEffects(dt);
        // rolling-start lights beeps
        if (world.phase === 'roll') {
          const lit = Math.ceil(-world.t);
          if (lit <= 3 && lit < st.lights) {
            st.lights = lit;
            sound.beep(520, 0.12, 0.1);
          }
        }
      }
      if (st.bannerT > 0) {
        st.bannerT -= dt;
        if (st.bannerT <= 0) st.banner = null;
      }
      st.shake *= Math.exp(-dt * 7);

      // finished -> show results a moment later
      if (me.finished && st.doneT !== null && !mp && !st.shownResults && st.time - st.doneT > 2.4) {
        st.shownResults = true;
        showResults();
      }
      if (me.finished && !st.banner) {
        const rank = world.ranking();
        banner(mp ? 'FINISHED — waiting for the others…' : `FINISHED  P${rank.indexOf(me) + 1}`, '#ffd23b', 30, 99);
      }

      // sound
      const speed = Math.hypot(me.vx, me.vy);
      if (!st.paused && me.state !== 'wrecked') sound.setEngine(Math.min(1, speed / 700), me.inp.thr, me.turboOn);
      else sound.stopEngine();

      // multiplayer: send our state 20x per second
      if (mp && net.open && world.phase !== undefined && now - st.lastSend > 50) {
        st.lastSend = now;
        net.send({
          t: 'st',
          x: +me.x.toFixed(1), y: +me.y.toFixed(1), a: +me.a.toFixed(3),
          vx: +me.vx.toFixed(1), vy: +me.vy.toFixed(1),
          d: +me.dmg.toFixed(1), s: me.state === 'pit' ? 1 : me.state === 'wrecked' ? 2 : 0,
          g: me.ghost > 0 ? 1 : 0, p: +me.prog.toFixed(1), f: me.finished ? 1 : 0, c: me.comp, tr: me.turboOn ? 1 : 0,
        });
      }

      render(dt);
    };

    const updateEffects = (dt) => {
      const rate = (n) => Math.random() < n * dt;
      const all = world.all();
      for (const c of all) {
        if (c.state === 'wrecked') {
          if (rate(30)) addSmoke(c.x, c.y, true, 18, 0.6, 1.4);
          if (rate(14)) addSpark(c.x, c.y, 2, 90);
          continue;
        }
        if (c.state !== 'run') continue;
        const sp = Math.hypot(c.vx, c.vy);
        const cs = Math.cos(c.a);
        const sn = Math.sin(c.a);
        if (!c.remote && c.slip > 140 && sp > 120) {
          if (rate(40)) {
            for (const side of [-8, 8]) fx.skids.push({ x: c.x - cs * 16 - sn * side, y: c.y - sn * 16 + cs * side, a: c.a, life: 10 });
            if (fx.skids.length > 700) fx.skids.splice(0, fx.skids.length - 700);
          }
          if (rate(30)) addSmoke(c.x - cs * 16, c.y - sn * 16, false, 12, 0.35, 0.6);
        }
        if (c.dmg > 40 && rate(((c.dmg - 40) / 60) * 26 + 3)) addSmoke(c.x + cs * 12, c.y + sn * 12, true, 10 + c.dmg / 10, 0.55, 1.0);
        if (c.dmg > 85 && rate(24)) addSpark(c.x + cs * 10, c.y + sn * 10, 1, 60);
        if (c.turboOn && rate(30)) addSpark(c.x - cs * 24, c.y - sn * 24, 1, 120);
        if (c.onGrass && sp > 100 && rate(30)) addSmoke(c.x - cs * 14, c.y - sn * 14, false, 14, 0.3, 0.7);
      }
      const step = (arr, fn) => {
        for (let i = arr.length - 1; i >= 0; i--) {
          const p = arr[i];
          p.life -= dt;
          if (p.life <= 0) arr.splice(i, 1);
          else fn(p);
        }
      };
      step(fx.skids, () => {});
      step(fx.smoke, (p) => { p.x += p.vx * dt; p.y += p.vy * dt; });
      step(fx.sparks, (p) => { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96; });
      step(fx.debris, (p) => { p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.vx *= 0.97; p.vy *= 0.97; });
    };

    const render = (dt) => {
      const w = st.sizeW;
      const h = st.sizeH;
      if (!w) return;
      const speed = Math.hypot(me.vx, me.vy);
      ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const rank = world.ranking();
      const scene = {
        cars: all(),
        me,
        time: performance.now() / 1000,
        showMarker: world.phase === 'roll',
        shake: st.shake,
        ...fx,
      };
      R3.render(scene, dt, speed / 700);
      const p = pointAt(T, me.s);
      const wrongWay = speed > 120 && me.vx * p.tx + me.vy * p.ty < -speed * 0.3;
      drawHud(ctx, w, h, { me, world, T, ranking: rank, laps: cfg.laps, bestStored, banner: st.banner, mobile: touchRef.current, time: scene.time, wrongWay });
    };
    const all = () => world.all();

    st.raf = requestAnimationFrame(tick);

    return () => {
      st.closed = true;
      cancelAnimationFrame(st.raf);
      controls.detach();
      sound.close();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyView);
      R3.dispose();
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('visibilitychange', onVis);
      offNet?.();
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------ UI
  const hold = (name) => ({
    onPointerDown: (e) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      g.current.controls?.setTouch(name, true);
      g.current.sound?.start();
    },
    onPointerUp: () => g.current.controls?.setTouch(name, false),
    onPointerCancel: () => g.current.controls?.setTouch(name, false),
    onLostPointerCapture: () => g.current.controls?.setTouch(name, false),
    onContextMenu: (e) => e.preventDefault(),
  });

  const toggleFs = () => {
    const el = wrapRef.current?.parentElement;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen();
    else el.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  };

  return (
    <div className="race-shell">
      <div className="race-wrap" ref={wrapRef}>
        <canvas ref={canvasRef} className="gl" />
        <canvas ref={hudRef} className="hudc" />
        <div className="race-top">
          {cfg.mode !== 'mp' && <button className="rbtn" onClick={() => g.current.togglePause?.()} title="Pause (Esc)">⏸</button>}
          {cfg.mode === 'mp' && <button className="rbtn" onClick={() => onExit('menu')} title="Leave the race">🚪</button>}
          <button className="rbtn" onClick={() => { g.current.sound?.setMuted(!muted); setMuted(!muted); }} title="Sound (M)">{muted ? '🔇' : '🔊'}</button>
          <button className="rbtn" onClick={toggleFs} title="Fullscreen">{isFs ? '🗗' : '⛶'}</button>
          <button className="rbtn" onClick={() => g.current.cycleView?.()} title="Camera (C)">🎥 {viewName}</button>
          <button className={`rbtn ${touch ? 'on' : ''}`} onClick={() => setTouch(!touch)} title="Touch controls">👆</button>
          {touch && <button className="rbtn pitbtn" onPointerDown={(e) => { e.preventDefault(); g.current.cyclePit?.(); }}>{pitLabel}</button>}
        </div>

        {touch && (
          <div className="touch">
            <div className="t-left">
              <button className="tbtn" {...hold('left')}>◀</button>
              <button className="tbtn" {...hold('right')}>▶</button>
            </div>
            <div className="t-right">
              <button className="tbtn turbo" {...hold('turbo')}>🔥<span>TURBO</span></button>
              <button className="tbtn brake" {...hold('brake')}>■<span>BRAKE</span></button>
              <button className="tbtn gas" {...hold('gas')}>▲<span>GAS</span></button>
            </div>
            <label className="auto"><input type="checkbox" checked={autoGas} onChange={(e) => setAutoGas(e.target.checked)} /> Auto-gas</label>
          </div>
        )}

        {overlay === 'pause' && (
          <div className="race-overlay">
            <h2>Paused</h2>
            <button className="btn primary" onClick={() => g.current.togglePause()}>Resume</button>
            <button className="btn" onClick={() => onExit('restart')}>Restart race</button>
            <button className="btn" onClick={() => onExit('menu')}>Quit to menu</button>
          </div>
        )}
        {overlay && overlay !== 'pause' && (
          <div className="race-overlay">
            <h2>{overlay.tt ? 'Time trial finished' : 'Race results'}</h2>
            <table className="results">
              <tbody>
                {overlay.results.map((r) => (
                  <tr key={r.pos + r.name} className={r.me ? 'me' : ''}>
                    <td>{r.pos}</td>
                    <td><span className="dot" style={{ background: r.color }} /> {r.name}</td>
                    <td>{r.text}</td>
                    {r.best !== undefined && r.best !== null && <td className="muted">best {fmtTime(r.best)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {overlay.pts !== undefined && overlay.pts !== null && <p>You earned <b>{overlay.pts}</b> points.</p>}
            {overlay.laps && overlay.laps.length > 0 && <p className="muted small">Laps: {overlay.laps.map((l) => fmtTime(l)).join(' · ')}</p>}
            <div className="row">
              {cfg.mode === 'mp' ? (
                <button className="btn primary" onClick={() => onExit('lobby')}>Back to lobby</button>
              ) : (
                <>
                  <button className="btn primary" onClick={() => onExit('restart')}>Race again</button>
                  <button className="btn" onClick={() => onExit('setup')}>Change track</button>
                  <button className="btn" onClick={() => onExit('menu')}>Menu</button>
                </>
              )}
            </div>
          </div>
        )}
        {error && (
          <div className="race-overlay">
            <h2>Disconnected</h2>
            <p>{error}</p>
            <button className="btn primary" onClick={() => onExit('menu')}>Back to menu</button>
          </div>
        )}
      </div>
      <div className="race-help muted small">
        ← → steer · ↑ gas · ↓ brake/reverse · <b>Space</b> turbo · <b>P</b> pit next lap (cycles tires: S/M/H/Fuel only) · <b>C</b> camera · <b>M</b> mute{cfg.mode !== 'mp' ? ' · Esc pause' : ''}
      </div>
    </div>
  );
}
