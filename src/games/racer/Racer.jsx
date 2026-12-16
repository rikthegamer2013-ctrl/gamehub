import { useEffect, useRef, useState } from 'react';
import { TRACKS, trackById } from './tracks.js';
import { COMPOUNDS } from './physics.js';
import { RaceNet } from './net.js';
import TrackPicker, { Thumb } from './TrackPicker.jsx';
import RaceView from './RaceView.jsx';
import { enterNative } from '../../immersive.js';

const LAP_CHOICES = [2, 3, 5, 8, 10];

function CompoundPicker({ value, onChange }) {
  return (
    <div className="seg">
      {Object.values(COMPOUNDS).map((c) => (
        <button key={c.id} className={value === c.id ? 'on' : ''} onClick={() => onChange(c.id)} title={`${c.name}: grip ${Math.round(c.grip * 100)}%, lasts ~${c.laps} laps`}>
          <span className="cdot" style={{ background: c.color }} /> {c.name}
        </button>
      ))}
    </div>
  );
}

function Controls() {
  return (
    <div className="card howto">
      <h3>How to play</h3>
      <div className="howgrid">
        <div>
          <b>Keyboard</b>
          <ul>
            <li><kbd>←</kbd> <kbd>→</kbd> or <kbd>A</kbd> <kbd>D</kbd> steer</li>
            <li><kbd>↑</kbd> / <kbd>W</kbd> gas · <kbd>↓</kbd> / <kbd>S</kbd> brake (hold at a stop to reverse)</li>
            <li><kbd>Space</kbd> turbo boost</li>
            <li><kbd>P</kbd> pit next lap, press again to cycle <b>S</b>oft / <b>M</b>edium / <b>H</b>ard / Fuel only / Off</li>
            <li><kbd>Esc</kbd> pause · <kbd>M</kbd> mute</li>
          </ul>
        </div>
        <div>
          <b>Phone / tablet</b>
          <ul>
            <li>On-screen buttons appear automatically. Rotate to landscape and tap ⛶ for fullscreen.</li>
            <li>Tick <b>Auto-gas</b> to only worry about steering and braking.</li>
            <li>Gamepads work too (A = turbo, Y = pit).</li>
          </ul>
        </div>
        <div>
          <b>Racing</b>
          <ul>
            <li><b>Rolling start:</b> stay in your slot at pace speed. Green flag when the leader crosses the line.</li>
            <li><b>Tires wear</b> and <b>fuel burns</b>. Press P, and the car auto-drives into the pit lane at the next start/finish straight and stops in your box.</li>
            <li><b>Contact breaks cars.</b> The car that gets shoved takes the most damage. Wings fall off, power drops, and at 100% you are wrecked and respawn.</li>
            <li>Steep tracks: orange arrows = uphill, blue = downhill. Brake early going down!</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

export default function Racer({ onScore, user }) {
  const [screen, setScreen] = useState('menu'); // menu | sp | mp | lobby | race
  const [sp, setSp] = useState({ trackId: 'apex', mode: 'race', bots: 5, difficulty: 'medium', laps: 3, comp: 'M' });
  const [raceKey, setRaceKey] = useState(0);
  const [cfg, setCfg] = useState(null);
  const [mpInfo, setMpInfo] = useState(null);
  const [room, setRoom] = useState(null);
  const [you, setYou] = useState(null);
  const [list, setList] = useState([]);
  const [code, setCode] = useState('');
  const [priv, setPriv] = useState(true);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [mpComp, setMpComp] = useState('M');
  const netRef = useRef(null);
  const roomRef = useRef(null);
  roomRef.current = room;

  useEffect(() => () => netRef.current?.close(), []);

  // ---------------------------------------------------------------- multiplayer plumbing
  const connect = async () => {
    if (netRef.current?.open) return netRef.current;
    setBusy(true);
    setMsg('');
    try {
      netRef.current?.close();
      const net = new RaceNet();
      net.on((m) => {
        if (m.t === 'joined') setYou(m.you);
        else if (m.t === 'room') {
          setRoom(m.room);
          setScreen((s) => (s === 'mp' ? 'lobby' : s));
        } else if (m.t === 'list') setList(m.rooms);
        else if (m.t === 'err') setMsg(m.msg);
        else if (m.t === 'left') {
          setRoom(null);
          setScreen('mp');
        } else if (m.t === 'start') {
          setMpInfo({ grid: m.grid, you: null });
          setCfg({ mode: 'mp', trackId: m.track, laps: m.laps });
          setScreen('starting');
        } else if (m.t === 'closed') {
          setMsg('Connection to the server was lost.');
          setRoom(null);
          setScreen((s) => (s === 'race' ? s : 'mp'));
        }
      });
      await net.connect();
      netRef.current = net;
      net.send({ t: 'list' });
      return net;
    } catch (e) {
      setMsg(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  // when the server says "start", we need our id: it is in `you`
  useEffect(() => {
    if (screen === 'starting' && mpInfo && you) {
      setMpInfo({ grid: mpInfo.grid, you });
      setCfg((c) => ({ ...c, comp: mpComp }));
      setRaceKey((k) => k + 1);
      setScreen('race');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, you]);

  const openMp = async () => {
    setScreen('mp');
    const net = await connect();
    if (net) net.send({ t: 'list' });
  };
  const mpSend = async (obj) => {
    const net = await connect();
    net?.send(obj);
  };
  const leaveRoom = () => {
    netRef.current?.send({ t: 'leave' });
    setRoom(null);
    setScreen('mp');
    netRef.current?.send({ t: 'list' });
  };

  // ---------------------------------------------------------------- screens
  if (screen === 'race' && cfg) {
    return (
      <RaceView
        key={raceKey}
        cfg={cfg}
        user={user}
        net={netRef.current}
        mpInfo={mpInfo}
        onScore={onScore}
        onExit={(to) => {
          if (to === 'restart') {
            setRaceKey((k) => k + 1);
          } else if (to === 'lobby') setScreen('lobby');
          else if (to === 'setup') setScreen('sp');
          else {
            if (cfg.mode === 'mp') leaveRoom();
            setScreen(cfg.mode === 'mp' ? 'mp' : 'menu');
          }
        }}
      />
    );
  }

  if (screen === 'starting') return <div className="card center pad">Starting race…</div>;

  if (screen === 'sp') {
    const def = trackById(sp.trackId);
    const set = (k, v) => setSp((s) => ({ ...s, [k]: v }));
    return (
      <div className="racer-setup">
        <div className="rs-head">
          <button className="btn small" onClick={() => setScreen('menu')}>← Back</button>
          <h2>Single player</h2>
        </div>
        <div className="card rs-opts">
          <div>
            <label>Mode</label>
            <div className="seg">
              <button className={sp.mode === 'race' ? 'on' : ''} onClick={() => set('mode', 'race')}>🏁 Race vs bots</button>
              <button className={sp.mode === 'tt' ? 'on' : ''} onClick={() => set('mode', 'tt')}>⏱ Time trial</button>
            </div>
          </div>
          {sp.mode === 'race' && (
            <>
              <div>
                <label>Rivals: {sp.bots}</label>
                <input type="range" min="1" max="7" value={sp.bots} onChange={(e) => set('bots', +e.target.value)} />
              </div>
              <div>
                <label>Difficulty</label>
                <div className="seg">
                  {['easy', 'medium', 'hard'].map((d) => (
                    <button key={d} className={sp.difficulty === d ? 'on' : ''} onClick={() => set('difficulty', d)}>{d[0].toUpperCase() + d.slice(1)}</button>
                  ))}
                </div>
              </div>
            </>
          )}
          <div>
            <label>Laps</label>
            <div className="seg">
              {LAP_CHOICES.map((n) => (
                <button key={n} className={sp.laps === n ? 'on' : ''} onClick={() => set('laps', n)}>{n}</button>
              ))}
            </div>
          </div>
          <div>
            <label>Starting tires</label>
            <CompoundPicker value={sp.comp} onChange={(v) => set('comp', v)} />
          </div>
        </div>
        <h3>Track: {def.name}</h3>
        <p className="muted small">{def.desc}</p>
        <TrackPicker value={sp.trackId} onChange={(id) => set('trackId', id)} />
        <div className="sticky-start">
          <button
            className="btn primary big"
            onClick={() => {
              enterNative();
              setCfg({ mode: sp.mode, trackId: sp.trackId, laps: sp.laps, bots: sp.bots, difficulty: sp.difficulty, comp: sp.comp });
              setMpInfo(null);
              setRaceKey((k) => k + 1);
              setScreen('race');
            }}
          >
            ▶ Start race — {def.name}
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'mp') {
    return (
      <div className="racer-setup">
        <div className="rs-head">
          <button className="btn small" onClick={() => { netRef.current?.close(); netRef.current = null; setScreen('menu'); }}>← Back</button>
          <h2>Multiplayer</h2>
        </div>
        {!user ? (
          <div className="card center pad">
            <p>You need an account to race online.</p>
            <a className="btn primary" href="#/account">Log in / create account</a>
          </div>
        ) : (
          <>
            {msg && <p className="error">{msg}</p>}
            <div className="mp-cards">
              <div className="card">
                <h3>⚡ Quick match</h3>
                <p className="muted small">Jump into any open public room (or start one).</p>
                <button className="btn primary" disabled={busy} onClick={() => mpSend({ t: 'quick' })}>Quick match</button>
              </div>
              <div className="card">
                <h3>➕ Create a room</h3>
                <label className="check"><input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} /> Private (join by code only)</label>
                <button className="btn primary" disabled={busy} onClick={() => mpSend({ t: 'create', priv, track: 'apex', laps: 3 })}>Create room</button>
              </div>
              <div className="card">
                <h3>🔑 Join with a code</h3>
                <input className="code-in" value={code} maxLength={5} placeholder="ABCDE" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
                <button className="btn primary" disabled={busy || code.length < 5} onClick={() => mpSend({ t: 'join', code })}>Join</button>
              </div>
            </div>
            <div className="card">
              <div className="row between">
                <h3>Public rooms</h3>
                <button className="btn small" onClick={() => mpSend({ t: 'list' })}>↻ Refresh</button>
              </div>
              {list.length === 0 ? (
                <p className="muted small">No public rooms right now. Create one, or share a private code with friends.</p>
              ) : (
                <ul className="room-list">
                  {list.map((r) => (
                    <li key={r.code}>
                      <span><b>{r.host}</b>'s room · {trackById(r.track).name} · {r.laps} laps</span>
                      <span className="muted">{r.players}/8</span>
                      <button className="btn small primary" onClick={() => mpSend({ t: 'join', code: r.code })}>Join</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  if (screen === 'lobby' && room) {
    const isHost = room.host === you;
    const def = trackById(room.track);
    return (
      <div className="racer-setup">
        <div className="rs-head">
          <button className="btn small" onClick={leaveRoom}>← Leave room</button>
          <h2>Room <span className="roomcode">{room.code}</span></h2>
          <span className={`badge ${room.priv ? 'b-street' : 'b-oval'}`}>{room.priv ? 'Private' : 'Public'}</span>
          <button className="btn small" onClick={() => navigator.clipboard?.writeText(room.code)}>Copy code</button>
        </div>
        {msg && <p className="error">{msg}</p>}
        <div className="lobby-cols">
          <div className="card">
            <h3>Players ({room.players.length}/{room.max})</h3>
            <ul className="plist">
              {room.players.map((p) => (
                <li key={p.id}>
                  <span className="dot" style={{ background: p.color }} /> {p.name} {p.id === room.host && '👑'} {p.id === you && <span className="muted">(you)</span>}
                </li>
              ))}
            </ul>
            <label>Your starting tires</label>
            <CompoundPicker value={mpComp} onChange={setMpComp} />
          </div>
          <div className="card">
            <h3>{def.name}</h3>
            <Thumb def={def} w={260} h={150} />
            <p className="muted small">{def.desc}</p>
            {isHost ? (
              <>
                <label>Laps</label>
                <div className="seg">
                  {LAP_CHOICES.map((n) => (
                    <button key={n} className={room.laps === n ? 'on' : ''} onClick={() => netRef.current?.send({ t: 'cfg', track: room.track, laps: n })}>{n}</button>
                  ))}
                </div>
                <button className="btn primary big" onClick={() => netRef.current?.send({ t: 'start' })}>▶ Start race</button>
              </>
            ) : (
              <p>{room.laps} laps · waiting for the host to start…</p>
            )}
          </div>
        </div>
        {isHost && (
          <>
            <h3>Choose the track</h3>
            <TrackPicker value={room.track} onChange={(id) => netRef.current?.send({ t: 'cfg', track: id, laps: room.laps })} />
          </>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- main menu
  return (
    <div className="racer-menu">
      <div className="rm-hero">
        <h2>🏎 Turbo GP</h2>
        <p className="muted">Arcade F1-style racing. 20 tracks, tire wear, fuel, pit stops, turbo, and cars that really break when you bump them.</p>
      </div>
      <div className="mp-cards">
        <button className="card menu-card" onClick={() => setScreen('sp')}>
          <div className="mc-icon">🏁</div>
          <h3>Single player</h3>
          <p className="muted">Race against bots or chase lap records in time trial.</p>
        </button>
        <button className="card menu-card" onClick={openMp}>
          <div className="mc-icon">🌍</div>
          <h3>Multiplayer</h3>
          <p className="muted">Quick match, public rooms, or private rooms with a code. Up to 8 players.</p>
          {!user && <span className="tag">🔒 Log in required</span>}
        </button>
      </div>
      <Controls />
      <p className="muted small center">{TRACKS.length} tracks: ovals, circuits, street, technical and steep hill tracks.</p>
    </div>
  );
}
