import { useEffect, useRef, useState } from 'react';
import { Game, BTN } from './sim.js';
import { RemoteGame } from './snapshot.js';
import { FpsRenderer } from './render.js';
import { FpsSound } from './sound.js';
import { CHARACTERS, WEAPONS, MODES, TEAM_NAMES, TEAM_COLORS, charById } from './data.js';

const SENS_KEY = 'gh_fps_sens';
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** cfg: {online, map, mode, minutes, bots, difficulty, char, name}; net: socket for online play */
export default function FpsView({ cfg, net, you, onExit, onResult }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const ui = useRef({});
  const api = useRef({});
  const [feed, setFeed] = useState([]);
  const [board, setBoard] = useState(null);
  const [menu, setMenu] = useState(true);
  const [death, setDeath] = useState(null);
  const [end, setEnd] = useState(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState(cfg.char);
  const [sens, setSens] = useState(() => Number(localStorage.getItem(SENS_KEY)) || 1);
  const [muted, setMuted] = useState(false);
  const [touch] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
  const sensRef = useRef(sens);
  sensRef.current = sens;
  const ref = (name) => (el) => (ui.current[name] = el);

  useEffect(() => {
    const online = cfg.online;
    let game;
    let meId;
    if (online) {
      game = new RemoteGame(cfg, you);
      meId = you;
    } else {
      game = new Game(cfg);
      meId = game.addPlayer({ name: cfg.name || 'You', char: cfg.char }).id;
      game.addBots(cfg.bots);
    }
    const view = new FpsRenderer(canvas.current, game);
    const sound = new FpsSound();
    const st = {
      yaw: 0, pitch: 0, keys: {}, fire: false, aim: false, nade: false, reload: false, jump: false, slot: 0,
      stick: { x: 0, y: 0 }, locked: false, everLocked: false, drag: null, paused: !online, menu: true, tab: false,
      last: performance.now(), raf: 0, send: [], lastSend: 0, rtt: 100, pingAt: 0, hud: 0, hit: 0, hurt: 0, hurtAngle: 0, respawned: true, over: false,
    };

    const setMenuOpen = (open) => {
      st.menu = open;
      st.paused = open && !online;
      setMenu(open);
      if (open) {
        st.keys = {};
        st.fire = st.aim = st.jump = st.nade = false;
        st.stick = { x: 0, y: 0 };
      }
    };
    const lock = () => {
      sound.start();
      setMenuOpen(false);
      if (touch) return;
      try {
        canvas.current.requestPointerLock()?.catch?.(() => {});
      } catch {}
    };
    api.current = {
      resume: lock,
      pickClass: (id) => {
        setPicked(id);
        if (online) net.send({ t: 'class', char: id });
        else {
          const p = game.players.get(meId);
          if (p) p.nextChar = id;
        }
      },
      mute: () => { sound.setMuted(!sound.muted); setMuted(sound.muted); },
      st,
    };

    const onLock = () => {
      st.locked = document.pointerLockElement === canvas.current;
      if (st.locked) st.everLocked = true;
      else if (st.everLocked && !st.over) setMenuOpen(true);
    };
    const look = (dx, dy, scale) => {
      const me = game.players.get(meId);
      const w = me ? WEAPONS[charById(me.char).weapons[me.slot]] : null;
      const zoom = st.aim && w ? w.zoom : 1;
      const k = (0.0023 * sensRef.current * scale) / zoom;
      st.yaw -= dx * k;
      st.pitch = Math.max(-1.55, Math.min(1.55, st.pitch - dy * k));
    };
    const onMouseMove = (e) => {
      if (st.menu) return;
      if (st.locked) look(e.movementX, e.movementY, 1);
      else if (st.drag) {
        // fallback when the browser will not lock the mouse: drag to look
        look(e.clientX - st.drag[0], e.clientY - st.drag[1], 2);
        st.drag = [e.clientX, e.clientY];
      }
    };
    const onMouseDown = (e) => {
      if (st.menu || touch) return;
      e.preventDefault();
      if (!st.locked) {
        st.drag = [e.clientX, e.clientY];
        try { canvas.current.requestPointerLock()?.catch?.(() => {}); } catch {}
      }
      if (e.button === 0) st.fire = true;
      if (e.button === 2) st.aim = true;
    };
    const onMouseUp = (e) => {
      if (e.button === 0) st.fire = false;
      if (e.button === 2) st.aim = false;
      st.drag = null;
    };
    const onWheel = (e) => {
      if (st.menu) return;
      e.preventDefault();
      st.slot = e.deltaY > 0 ? 1 : 0;
    };
    const onKey = (e) => {
      const down = e.type === 'keydown';
      const k = e.code;
      if (k === 'Tab') {
        e.preventDefault();
        st.tab = down;
        return;
      }
      if (k === 'Escape' && down && !st.locked && !st.over) return setMenuOpen(!st.menu);
      if (st.menu) return;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft'].includes(k)) e.preventDefault();
      st.keys[k] = down;
      if (!down) return;
      if (k === 'Digit1') st.slot = 0;
      if (k === 'Digit2') st.slot = 1;
      if (k === 'KeyQ' && !e.repeat) st.slot = 1 - st.slot;
      if (k === 'KeyM' && !e.repeat) api.current.mute();
      // taps shorter than a frame must still count
      if (k === 'Space') st.jump = true;
      if (k === 'KeyG') st.nade = true;
      if (k === 'KeyR') st.reload = true;
    };
    const onContext = (e) => e.preventDefault();
    const blur = () => { st.keys = {}; st.fire = st.aim = false; };

    document.addEventListener('pointerlockchange', onLock);
    window.addEventListener('mousemove', onMouseMove);
    canvas.current.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    canvas.current.addEventListener('wheel', onWheel, { passive: false });
    wrap.current.addEventListener('contextmenu', onContext);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('blur', blur);

    const resize = () => {
      const r = wrap.current.getBoundingClientRect();
      view.resize(Math.max(320, Math.floor(r.width)), Math.max(220, Math.floor(r.height)), Math.min(2, window.devicePixelRatio || 1));
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap.current);
    resize();

    const finish = () => {
      if (st.over) return;
      st.over = true;
      const me = game.players.get(meId);
      const rank = game.ranking();
      const won = !!me && (game.mode === 'tdm' ? game.over?.team === me.team : game.over?.id === meId);
      document.exitPointerLock?.();
      setEnd({ text: game.over?.text || 'Match over', won, rank: rank.map((p) => ({ ...p })), me: meId, teams: [...game.teamScore] });
      onResult?.({ won, kills: me?.kills || 0 });
    };

    const offNet = online
      ? net.on((m) => {
          if (m.t === 's') game.apply(m.d, m.ev, m.ack);
          else if (m.t === 'pong') st.rtt = performance.now() - st.pingAt;
          else if (m.t === 'closed') setError('Connection to the server was lost.');
        })
      : null;

    const handle = (e) => {
      view.event(e, meId);
      const me = game.players.get(meId);
      const distTo = (id) => {
        const p = game.players.get(id);
        return p && me ? Math.hypot(p.x - me.x, p.z - me.z) : 20;
      };
      if (e.type === 'shot') sound.shot(e.w, e.id === meId ? 0 : distTo(e.id));
      else if (e.type === 'explode') sound.blast(260, 0.7, 0.5 / (1 + (me ? Math.hypot(e.x - me.x, e.z - me.z) : 20) * 0.05));
      else if (e.type === 'hit') {
        if (e.by === meId && e.on !== meId) {
          st.hit = e.head ? 0.3 : 0.18;
          st.headHit = e.head;
          sound.beep(e.head ? 1500 : 950, 0.05, 0.1);
        }
        if (e.on === meId) {
          st.hurt = 1;
          if (me && e.x !== undefined && e.by !== meId) st.hurtAngle = Math.atan2(-(e.x - me.x), -(e.z - me.z)) - st.yaw;
          sound.beep(160, 0.12, 0.14, 'sawtooth');
        }
      } else if (e.type === 'kill') {
        const by = game.players.get(e.by);
        const on = game.players.get(e.on);
        const color = (p) => (game.mode === 'tdm' && p ? TEAM_COLORS[p.team] : p?.id === meId ? '#ffd23b' : '#fff');
        const item = { id: Math.random(), by: e.by === e.on || !e.by ? '' : e.byName, on: e.onName, w: e.w === 'grenade' ? 'Grenade' : WEAPONS[e.w]?.name || '', head: e.head, byColor: color(by), onColor: color(on) };
        setFeed((f) => [...f.slice(-4), item]);
        setTimeout(() => setFeed((f) => f.filter((x) => x.id !== item.id)), 5000);
        if (e.by === meId && e.on !== meId) sound.beep(660, 0.18, 0.16);
      } else if (e.type === 'pickup' && e.id === meId) sound.beep(880, 0.15, 0.12, 'sine');
      else if (e.type === 'reload' && e.id === meId) sound.beep(300, 0.08, 0.07);
      else if (e.type === 'spawn' && e.id === meId) st.respawned = true;
    };

    const command = (dt) => {
      const k = st.keys;
      let f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
      let s = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
      if (st.stick.x || st.stick.y) { f = -st.stick.y; s = st.stick.x; }
      if (k.ShiftLeft) { f *= 0.5; s *= 0.5; }
      const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
      let pad = 0;
      if (gp) {
        const ax = (i) => (Math.abs(gp.axes[i] || 0) > 0.18 ? gp.axes[i] : 0);
        if (ax(0) || ax(1)) { s = ax(0); f = -ax(1); }
        look(ax(2) * 900 * dt, ax(3) * 700 * dt, 1);
        const down = (i) => !!gp.buttons[i]?.pressed;
        pad = (down(0) ? BTN.jump : 0) | (down(7) ? BTN.fire : 0) | (down(6) ? BTN.aim : 0) | (down(2) ? BTN.reload : 0) | (down(5) ? BTN.nade : 0);
        if (down(3) && !st.padY) st.slot = 1 - st.slot;
        st.padY = down(3);
      }
      const b = pad | (k.Space || st.jump ? BTN.jump : 0) | (st.fire ? BTN.fire : 0) | (st.aim ? BTN.aim : 0) | (k.KeyG || st.nade ? BTN.nade : 0) | (k.KeyR || st.reload ? BTN.reload : 0);
      st.jump = st.nade = st.reload = false;
      return { dt, f, s, yaw: st.yaw, pitch: st.pitch, b, w: st.slot, lag: online ? 0.1 + st.rtt / 2000 : 0 };
    };

    const tick = (now) => {
      st.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - st.last) / 1000);
      st.last = now;
      let me = game.players.get(meId);
      let moving = false;
      // take over the view direction after (re)spawning
      if (me && (online ? me.respawned : st.respawned)) {
        st.yaw = me.yaw;
        st.pitch = me.pitch;
        st.slot = 0;
        st.fire = false;
        me.respawned = false;
        st.respawned = false;
      }
      if (!st.paused && dt > 0) {
        const cmd = command(st.menu ? 0.000001 : dt);
        if (st.menu) Object.assign(cmd, { dt, f: 0, s: 0, b: 0 });
        if (online) {
          game.predict(cmd);
          st.send.push(cmd);
          if (now - st.lastSend > 30) {
            net.send({ t: 'cmd', c: st.send.splice(0).slice(-10) });
            st.lastSend = now;
          }
          if (now - st.pingAt > 2000) { st.pingAt = now; net.send({ t: 'ping' }); }
          game.step(dt);
        } else {
          game.command(meId, cmd);
          game.step(dt);
        }
        for (const e of game.events) handle(e);
        game.events.length = 0;
      }
      me = game.players.get(meId);
      const w = me ? WEAPONS[charById(me.char).weapons[me.slot]] : null;
      const zoom = me && !me.dead && st.aim && w ? w.zoom : 1;
      if (me) moving = Math.hypot(me.vx || 0, me.vz || 0) > 1 && !me.dead;
      view.render(dt, now / 1000, me, { yaw: st.yaw, pitch: st.pitch }, zoom, moving && !st.paused);

      // HUD
      const u = ui.current;
      st.hit = Math.max(0, st.hit - dt);
      st.hurt = Math.max(0, st.hurt - dt * 1.4);
      if (u.hit) { u.hit.style.opacity = st.hit > 0 ? 1 : 0; u.hit.style.color = st.headHit ? '#ff4040' : '#fff'; }
      if (u.hurt) u.hurt.style.opacity = st.hurt * 0.8;
      if (u.arrow) { u.arrow.style.opacity = st.hurt; u.arrow.style.transform = `rotate(${-st.hurtAngle}rad)`; }
      if (u.scope) u.scope.style.display = zoom > 2 ? 'block' : 'none';
      if (u.cross) u.cross.style.display = zoom > 2 || !me || me.dead ? 'none' : 'block';
      if ((st.hud -= dt) <= 0) {
        st.hud = 0.1;
        if (me) {
          const ch = charById(me.char);
          u.hp.textContent = Math.max(0, me.hp);
          u.hpbar.style.width = `${Math.max(0, (me.hp / ch.hp) * 100)}%`;
          u.weapon.textContent = w.name;
          u.ammo.textContent = w.melee ? '∞' : me.reloadT > 0 ? 'reloading…' : `${me.ammo[me.slot]} / ${me.reserve[me.slot]}`;
          u.nades.textContent = `💣 ${me.nades}`;
          setDeath(me.dead ? Math.ceil(me.respawnT) : null);
        }
        u.time.textContent = fmt(Math.max(0, game.duration - game.time));
        const rank = game.ranking();
        if (game.mode === 'tdm') u.score.textContent = `${TEAM_NAMES[0]} ${game.teamScore[0]} – ${game.teamScore[1]} ${TEAM_NAMES[1]}  (to ${game.limit})`;
        else {
          const place = rank.findIndex((p) => p.id === meId) + 1;
          u.score.textContent = `#${place || '-'} of ${rank.length} · ${me?.kills ?? 0} kills · leader ${rank[0]?.kills ?? 0}/${game.limit}`;
        }
        setBoard(st.tab ? rank.map((p) => ({ ...p, you: p.id === meId })) : null);
      }
      if (game.over) finish();
    };
    st.raf = requestAnimationFrame(tick);
    if (import.meta.env.DEV) window.__fps = game;

    return () => {
      cancelAnimationFrame(st.raf);
      offNet?.();
      document.removeEventListener('pointerlockchange', onLock);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', blur);
      document.exitPointerLock?.();
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      ro.disconnect();
      sound.close();
      view.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hold = (key) => ({
    onPointerDown: (e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); api.current.st[key] = true; },
    onPointerUp: () => (key === 'fire' || key === 'aim') && (api.current.st[key] = false),
    onPointerCancel: () => (key === 'fire' || key === 'aim') && (api.current.st[key] = false),
  });
  const stickMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    api.current.st.stick = l < 0.18 ? { x: 0, y: 0 } : { x, y };
    e.currentTarget.firstChild.style.transform = `translate(${x * 34}px, ${y * 34}px)`;
  };
  const stickEnd = (e) => {
    api.current.st.stick = { x: 0, y: 0 };
    e.currentTarget.firstChild.style.transform = '';
  };
  const lastLook = useRef(null);

  const fullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else wrap.current.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  };

  const classPicker = (
    <div className="fps-classes">
      {CHARACTERS.map((c) => (
        <button key={c.id} className={picked === c.id ? 'on' : ''} style={{ borderTopColor: c.color }} onClick={() => api.current.pickClass(c.id)}>
          <b>{c.name}</b>
          <small>{c.weapons.map((w) => WEAPONS[w].name).join(' + ')}</small>
        </button>
      ))}
    </div>
  );

  return (
    <div className="race-shell">
      <div className="race-wrap fps-wrap" ref={wrap}>
        <canvas ref={canvas} className="gl" />
        <div className="fps-hurt" ref={ref('hurt')} />
        <div className="fps-arrow" ref={ref('arrow')}><i /></div>
        <div className="fps-scope" ref={ref('scope')} />
        <div className="fps-cross" ref={ref('cross')} />
        <div className="fps-hit" ref={ref('hit')}>✕</div>

        <div className="fps-top">
          <b ref={ref('time')} />
          <span ref={ref('score')} />
        </div>
        <div className="fps-feed">
          {feed.map((k) => (
            <div key={k.id}>
              <span style={{ color: k.byColor }}>{k.by}</span> <em>{k.by ? k.w : 'fell to their own blast'}{k.head ? ' 🎯' : ''}</em> <span style={{ color: k.onColor }}>{k.on}</span>
            </div>
          ))}
        </div>
        <div className="fps-health">
          <div>❤ <b ref={ref('hp')} /></div>
          <div className="bar"><i ref={ref('hpbar')} /></div>
        </div>
        <div className="fps-ammo">
          <small ref={ref('weapon')} />
          <b ref={ref('ammo')} />
          <span ref={ref('nades')} />
        </div>

        {board && !end && (
          <div className="fps-board">
            <table className="results">
              <tbody>
                <tr><td>Player</td><td>Class</td><td>Kills</td><td>Deaths</td></tr>
                {board.map((p) => (
                  <tr key={p.id} className={p.you ? 'me' : ''}>
                    <td style={{ color: cfg.mode === 'tdm' ? TEAM_COLORS[p.team] : undefined }}>{p.name}</td>
                    <td>{charById(p.char).name}</td>
                    <td>{p.kills}</td>
                    <td>{p.deaths}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {death !== null && !menu && !end && (
          <div className="fps-death">
            <h3>You were eliminated · respawn in {death}</h3>
            <p className="muted small">Change class for your next life:</p>
            {classPicker}
          </div>
        )}

        {touch && !menu && !end && (
          <div className="touch">
            <div
              className="fps-look"
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); lastLook.current = [e.clientX, e.clientY]; }}
              onPointerMove={(e) => {
                if (!lastLook.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
                const st = api.current.st;
                st.yaw -= (e.clientX - lastLook.current[0]) * 0.006 * sens;
                st.pitch = Math.max(-1.5, Math.min(1.5, st.pitch - (e.clientY - lastLook.current[1]) * 0.006 * sens));
                lastLook.current = [e.clientX, e.clientY];
              }}
              onPointerUp={() => (lastLook.current = null)}
            />
            <div
              className="fb-stick"
              onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); stickMove(e); }}
              onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && stickMove(e)}
              onPointerUp={stickEnd}
              onPointerCancel={stickEnd}
            >
              <div className="knob" />
            </div>
            <div className="fps-buttons">
              <button className="tbtn fire" {...hold('fire')}>◉<span>FIRE</span></button>
              <button className="tbtn jump" {...hold('jump')}>⤒<span>JUMP</span></button>
              <button className="tbtn aim" {...hold('aim')}>⌖<span>AIM</span></button>
              <button className="tbtn nade" {...hold('nade')}>💣</button>
              <button className="tbtn rel" {...hold('reload')}>↻<span>RELOAD</span></button>
              <button className="tbtn swap" onPointerDown={(e) => { e.preventDefault(); const st = api.current.st; st.slot = 1 - st.slot; }}>⇄<span>SWAP</span></button>
            </div>
            <button className="rbtn fps-menu-btn" onClick={() => { api.current.st.menu = true; api.current.st.paused = !cfg.online; setMenu(true); }}>☰</button>
          </div>
        )}

        {menu && !end && (
          <div className="race-overlay">
            <h2>{MODES[cfg.mode].name}{cfg.online ? '' : ' · paused'}</h2>
            <button className="btn primary big" onClick={() => api.current.resume()}>▶ Play</button>
            <p className="muted small">WASD move · mouse aim · click shoot · right-click zoom · Space jump · R reload · 1/2 or Q swap · G grenade · Shift walk · Tab scores · Esc menu</p>
            {classPicker}
            <p className="muted small">A new class applies the next time you respawn.</p>
            <label className="fps-sens">Mouse speed
              <input type="range" min="0.3" max="3" step="0.1" value={sens} onChange={(e) => { setSens(+e.target.value); localStorage.setItem(SENS_KEY, e.target.value); }} />
            </label>
            <div className="row">
              <button className="btn" onClick={() => api.current.mute()}>{muted ? '🔇 Sound off' : '🔊 Sound on'}</button>
              <button className="btn" onClick={fullscreen}>⛶ Fullscreen</button>
              <button className="btn" onClick={() => onExit('menu')}>{cfg.online ? 'Leave match' : 'Quit'}</button>
            </div>
          </div>
        )}
        {end && (
          <div className="race-overlay">
            <h2>{end.won ? '🏆 Victory!' : end.text}</h2>
            {cfg.mode === 'tdm' && <p>{TEAM_NAMES[0]} {end.teams[0]} – {end.teams[1]} {TEAM_NAMES[1]}</p>}
            <table className="results">
              <tbody>
                <tr><td>#</td><td>Player</td><td>Class</td><td>Kills</td><td>Deaths</td></tr>
                {end.rank.map((p, i) => (
                  <tr key={p.id} className={p.id === end.me ? 'me' : ''}>
                    <td>{i + 1}</td><td>{p.name}</td><td>{charById(p.char).name}</td><td>{p.kills}</td><td>{p.deaths}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
    </div>
  );
}
