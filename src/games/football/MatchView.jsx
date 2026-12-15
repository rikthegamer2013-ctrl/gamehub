import { useEffect, useRef, useState } from 'react';
import { Match, PITCH } from './sim.js';
import { RemoteMatch } from './snapshot.js';
import { FootballRenderer, kitsFor } from './render3d.js';
import { FootballControls } from './controls.js';
import { MatchSound } from './sound.js';

const STEP = 1 / 60;
const PHASE_LABEL = { 1: '1ST', 2: '2ND', 3: 'ET1', 4: 'ET2' };
const RESTART_LABEL = { kickoff: 'Kick-off', throwin: 'Throw-in', corner: 'Corner', goalkick: 'Goal kick', freekick: 'Free kick', penalty: 'Penalty' };

function Stick({ controls }) {
  const base = useRef(null);
  const knob = useRef(null);
  const move = (e) => {
    const r = base.current.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    knob.current.style.transform = `translate(${x * 34}px, ${y * 34}px)`;
    controls.current?.setStick(l < 0.18 ? 0 : x, l < 0.18 ? 0 : y);
  };
  const end = () => {
    if (knob.current) knob.current.style.transform = '';
    controls.current?.setStick(0, 0);
  };
  return (
    <div
      className="fb-stick"
      ref={base}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && move(e)}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <div className="knob" ref={knob} />
    </div>
  );
}

/**
 * match: { mode: 'local' | 'online', teams, halfSeconds, difficulty, knockout, side }
 * net: RaceNet connected to /ws/football (online only)
 */
export default function MatchView({ match, net, onExit, onResult }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const radar = useRef(null);
  const clockEl = useRef(null);
  const powerEl = useRef(null);
  const staminaEl = useRef(null);
  const ctlEl = useRef(null);
  const controls = useRef(null);
  const api = useRef({});
  const [score, setScore] = useState([0, 0]);
  const [pens, setPens] = useState(null);
  const [banner, setBanner] = useState(null);
  const [hint, setHint] = useState('');
  const [paused, setPaused] = useState(false);
  const [end, setEnd] = useState(null);
  const [error, setError] = useState('');
  const [viewName, setViewName] = useState('TV');
  const [muted, setMuted] = useState(false);
  const [touch, setTouch] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);

  const online = match.mode === 'online';
  const me = online ? match.side : 0;
  const teams = match.teams;

  useEffect(() => {
    const humans = online ? [true, true] : [true, false];
    const m = online
      ? new RemoteMatch(teams)
      : new Match({ teams, halfSeconds: match.halfSeconds, difficulty: match.difficulty, knockout: match.knockout, humans });
    const R = new FootballRenderer(canvas.current, teams);
    const C = new FootballControls();
    const S = new MatchSound();
    const kits = kitsFor(teams);
    controls.current = C;
    const st = { paused: false, last: performance.now(), acc: 0, raf: 0, lastSend: 0, sent: '', score: '', pens: '', hint: '', bannerT: 0, ended: false, w: 0, h: 0, dpr: 1 };

    const say = (text, sub = '', t = 2.2, cls = '') => {
      setBanner({ text, sub, cls });
      st.bannerT = t;
    };
    const pause = () => {
      if (online || st.ended) return;
      st.paused = !st.paused;
      C.releaseAll();
      setPaused(st.paused);
    };
    C.onPause = pause;
    C.onCamera = () => setViewName(R.cycleView());
    C.onMute = () => { S.setMuted(!S.muted); setMuted(S.muted); };
    api.current = { pause, camera: C.onCamera, mute: C.onMute };
    C.attach();
    S.start();
    const wake = () => S.start();
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);

    const finish = (info) => {
      if (st.ended) return;
      st.ended = true;
      const winner = info.winner;
      const result = {
        winner,
        score: [...info.score],
        pens: info.pens,
        scorers: info.scorers,
        stats: info.stats,
        forfeit: info.forfeit,
      };
      setEnd(result);
      onResult?.(result);
    };

    const offNet = online
      ? net.on((msg) => {
          if (msg.t === 's') m.apply(msg.d, msg.ev);
          else if (msg.t === 'end') finish(msg);
          else if (msg.t === 'closed') setError('Connection to the server was lost.');
        })
      : null;

    const onVis = () => { if (document.hidden && !online && !st.paused) pause(); };
    document.addEventListener('visibilitychange', onVis);

    const resize = () => {
      const r = wrap.current.getBoundingClientRect();
      st.w = Math.max(320, Math.floor(r.width));
      st.h = Math.max(220, Math.floor(r.height));
      st.dpr = Math.min(2, window.devicePixelRatio || 1);
      R.resize(st.w, st.h, st.dpr);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap.current);
    resize();

    const handleEvents = () => {
      for (const e of m.events) {
        S.event(e);
        const t = e.team !== undefined ? teams[e.team] : null;
        if (e.type === 'goal') say('GOAL!', `${e.name}${e.own ? ' (own goal)' : ''} — ${t.name}`, 3.2, 'goal');
        else if (e.type === 'offside') say('Offside', e.name);
        else if (e.type === 'foul') say('Foul', e.name, 1.6);
        else if (e.type === 'corner') say('Corner', t.name, 1.4);
        else if (e.type === 'penalty') say('PENALTY!', t.name, 2.2);
        else if (e.type === 'save') say('Save!', e.name, 1.1);
        else if (e.type === 'halftime') say('Half time', '', 2.8);
        else if (e.type === 'extratime') say('Extra time', '', 2.8);
        else if (e.type === 'pens') say('Penalty shoot-out', 'Best of five', 3);
        else if (e.type === 'pen') say(e.result === 'scored' ? 'Scored!' : e.result === 'saved' ? 'Saved!' : 'Missed!', e.name, 1.5, e.result === 'scored' ? 'goal' : '');
      }
      m.events.length = 0;
    };

    const drawRadar = () => {
      const c = radar.current;
      if (!c) return;
      const x = c.getContext('2d');
      const W = c.width;
      const H = c.height;
      x.clearRect(0, 0, W, H);
      x.fillStyle = 'rgba(8,20,12,0.62)';
      x.fillRect(0, 0, W, H);
      x.strokeStyle = 'rgba(255,255,255,0.5)';
      x.lineWidth = 2;
      x.strokeRect(4, 4, W - 8, H - 8);
      x.beginPath();
      x.moveTo(W / 2, 4);
      x.lineTo(W / 2, H - 4);
      x.stroke();
      const px = (v) => 4 + ((v + PITCH.hl) / (PITCH.hl * 2)) * (W - 8);
      const py = (v) => 4 + ((v + PITCH.hw) / (PITCH.hw * 2)) * (H - 8);
      for (const p of m.players) {
        x.fillStyle = (p.role === 'GK' ? kits.gk : kits.out)[p.team].shirt;
        x.beginPath();
        x.arc(px(p.x), py(p.y), m.ctl[me] === p.id ? 7 : 5, 0, Math.PI * 2);
        x.fill();
        x.strokeStyle = m.ctl[me] === p.id ? '#ffe23b' : 'rgba(0,0,0,0.6)';
        x.stroke();
      }
      x.fillStyle = '#fff';
      x.beginPath();
      x.arc(px(m.ball.x), py(m.ball.y), 4, 0, Math.PI * 2);
      x.fill();
    };

    const tick = (now) => {
      st.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - st.last) / 1000);
      st.last = now;
      const penView = m.phase === 'pens' || m.restart?.type === 'penalty';
      if (!st.paused) {
        const inp = C.read();
        // behind-the-taker camera: screen left/right is pitch width
        if (penView && inp.mx) {
          const end = Math.sign(m.ball.x) || 1;
          inp.my = inp.mx * end;
          inp.mx = 0;
        }
        if (online) {
          const key = `${inp.mx.toFixed(2)},${inp.my.toFixed(2)},${inp.sprint}`;
          if (inp.actions.length || key !== st.sent || now - st.lastSend > 250) {
            net.send({ t: 'in', ...inp });
            st.sent = key;
            st.lastSend = now;
          }
          m.step(dt);
        } else {
          m.setInput(0, inp);
          st.acc += dt;
          let n = 0;
          while (st.acc >= STEP && n++ < 8) {
            st.acc -= STEP;
            m.step(STEP);
          }
        }
        handleEvents();
        if (st.bannerT > 0 && (st.bannerT -= dt) <= 0) setBanner(null);
      }

      // HUD
      const sk = `${m.score[0]}-${m.score[1]}`;
      if (sk !== st.score) { st.score = sk; setScore([...m.score]); }
      const pk = m.pens ? JSON.stringify(m.pens.history) : '';
      if (pk !== st.pens) { st.pens = pk; setPens(m.pens ? { history: m.pens.history.map((h) => [...h]), score: [...m.penScore] } : null); }
      const min = Math.floor(m.minute);
      clockEl.current.textContent = m.phase === 'pens' ? 'PENS' : `${PHASE_LABEL[m.half]} ${String(min).padStart(2, '0')}'`;
      powerEl.current.style.width = `${C.power * 100}%`;
      powerEl.current.parentElement.style.opacity = C.power > 0 ? 1 : 0;
      const p = m.players[m.ctl[me]];
      staminaEl.current.style.width = `${p.stamina * 100}%`;
      ctlEl.current.textContent = `${p.num}  ${p.name}`;
      let h = '';
      const onTouch = !!wrap.current?.querySelector('.fb-stick');
      if (m.restart) h = m.restart.team === me ? `${RESTART_LABEL[m.restart.type]}: ${onTouch ? 'tap A (pass) or B (shoot)' : 'press Pass (J) or Shoot (K)'} to take it` : `${RESTART_LABEL[m.restart.type]}: ${teams[m.restart.team].name}`;
      if (m.phase === 'pens' && m.pens) h = m.pens.turn === me ? `Your penalty: ${onTouch ? 'push the stick left or right to aim, hold B' : 'hold ← or → to aim, hold K'} for power` : `You are the keeper: ${onTouch ? 'push the stick' : 'hold ← or →'} to choose your dive`;
      if (h !== st.hint) { st.hint = h; setHint(h); }
      drawRadar();
      radar.current.style.display = penView ? 'none' : '';
      R.render(m, humans, me, dt, now / 1000);

      if (!online && m.phase === 'full' && !st.ended) {
        finish({ winner: m.winner(), score: m.score, pens: m.pens ? m.penScore : null, scorers: m.scorers, stats: m.stats });
      }
    };
    st.raf = requestAnimationFrame(tick);
    say(`${teams[0].code}  v  ${teams[1].code}`, 'Kick-off', 1.8);
    if (import.meta.env.DEV) window.__match = m;

    return () => {
      cancelAnimationFrame(st.raf);
      C.detach();
      S.close();
      ro.disconnect();
      offNet?.();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      R.dispose();
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const btn = (name) => ({
    onPointerDown: (e) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      if (name === 'sprint') controls.current.held.sprint = 1;
      else controls.current.press(name);
    },
    onPointerUp: () => (name === 'sprint' ? delete controls.current.held.sprint : controls.current.release(name)),
    onPointerCancel: () => (name === 'sprint' ? delete controls.current.held.sprint : controls.current.release(name)),
    onContextMenu: (e) => e.preventDefault(),
  });

  const fullscreen = () => {
    const el = wrap.current.parentElement;
    if (document.fullscreenElement) document.exitFullscreen();
    else el.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  };

  return (
    <div className="race-shell">
      <div className="race-wrap" ref={wrap}>
        <canvas ref={canvas} className="gl" />
        <div className="fb-score">
          <span className="chip" style={{ background: teams[0].shirt }} />
          <b>{teams[0].code}</b>
          <span className="num">{score[0]} - {score[1]}</span>
          <b>{teams[1].code}</b>
          <span className="chip" style={{ background: teams[1].shirt }} />
          <span className="clock" ref={clockEl} />
        </div>
        {pens && (
          <div className="fb-pens">
            {[0, 1].map((t) => (
              <div key={t}>
                {teams[t].code} {pens.history[t].map((r, i) => <i key={i} className={r ? 'ok' : 'no'} />)} <b>{pens.score[t]}</b>
              </div>
            ))}
          </div>
        )}
        <div className="fb-top">
          {!online && <button className="rbtn" onClick={() => api.current.pause()} title="Pause (Esc)">⏸</button>}
          {online && <button className="rbtn" onClick={() => onExit('menu')} title="Leave the match (forfeit)">🚪</button>}
          <button className="rbtn" onClick={() => api.current.camera()} title="Camera (C)">🎥 {viewName}</button>
          <button className="rbtn" onClick={() => api.current.mute()} title="Sound (M)">{muted ? '🔇' : '🔊'}</button>
          <button className="rbtn" onClick={fullscreen} title="Fullscreen">⛶</button>
          <button className={`rbtn ${touch ? 'on' : ''}`} onClick={() => setTouch(!touch)} title="Touch controls">👆</button>
        </div>
        {banner && (
          <div className={`fb-banner ${banner.cls}`}>
            <strong>{banner.text}</strong>
            {banner.sub && <span>{banner.sub}</span>}
          </div>
        )}
        {hint && <div className="fb-hint">{hint}</div>}
        <div className={`fb-me ${touch ? 'touching' : ''}`}>
          <div ref={ctlEl} />
          <div className="bar"><i ref={staminaEl} /></div>
          <div className="bar power"><i ref={powerEl} /></div>
        </div>
        <canvas ref={radar} width="260" height="168" className={`fb-radar ${touch ? 'touching' : ''}`} />

        {touch && (
          <div className="touch">
            <Stick controls={controls} />
            <div className="fb-buttons">
              <button className="tbtn t-d" {...btn('d')}>D<span>LOB / SLIDE</span></button>
              <button className="tbtn t-c" {...btn('c')}>C<span>THROUGH</span></button>
              <button className="tbtn t-b" {...btn('b')}>B<span>SHOOT / TACKLE</span></button>
              <button className="tbtn t-a" {...btn('a')}>A<span>PASS / SWITCH</span></button>
              <button className="tbtn t-s" {...btn('sprint')}>»<span>SPRINT</span></button>
            </div>
          </div>
        )}

        {paused && !end && (
          <div className="race-overlay">
            <h2>Paused</h2>
            <button className="btn primary" onClick={() => api.current.pause()}>Resume</button>
            <button className="btn" onClick={() => onExit('menu')}>Quit match</button>
          </div>
        )}
        {end && (
          <div className="race-overlay">
            <h2>{end.winner === -1 ? 'Draw' : end.winner === me ? 'You win! 🏆' : 'You lost'}</h2>
            {end.forfeit && <p>Your opponent left the match.</p>}
            <div className="fb-final">
              <span>{teams[0].name}</span>
              <b>{end.score[0]} - {end.score[1]}</b>
              <span>{teams[1].name}</span>
            </div>
            {end.pens && <p>Penalties: {end.pens[0]} - {end.pens[1]}</p>}
            {end.scorers?.length > 0 && (
              <p className="muted small">{end.scorers.map((s) => `${s.minute}' ${s.name} (${teams[s.team].code})`).join(' · ')}</p>
            )}
            {end.stats && (
              <table className="results">
                <tbody>
                  {[['Shots', 'shots'], ['On target', 'onTarget'], ['Passes', 'passes'], ['Corners', 'corners'], ['Fouls', 'fouls'], ['Offsides', 'offsides']].map(([label, k]) => (
                    <tr key={k}><td>{end.stats[0][k]}</td><td>{label}</td><td>{end.stats[1][k]}</td></tr>
                  ))}
                  <tr>
                    <td>{Math.round((100 * end.stats[0].possession) / (end.stats[0].possession + end.stats[1].possession || 1))}%</td>
                    <td>Possession</td>
                    <td>{Math.round((100 * end.stats[1].possession) / (end.stats[0].possession + end.stats[1].possession || 1))}%</td>
                  </tr>
                </tbody>
              </table>
            )}
            <button className="btn primary" onClick={() => onExit('done')}>Continue</button>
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
        Move: WASD / arrows · <b>Shift</b> sprint · <b>J</b> pass / switch player · <b>K</b> shoot (hold for power) / tackle · <b>L</b> through ball · <b>I</b> lob or cross / slide tackle · <b>C</b> camera{online ? '' : ' · Esc pause'}
      </div>
    </div>
  );
}
