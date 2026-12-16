import { useEffect, useRef, useState } from 'react';
import { CHARACTERS, WEAPONS, MODES, MAX_PLAYERS } from './data.js';
import { MAPS, mapById } from './maps.js';
import { RaceNet } from '../racer/net.js';
import FpsView from './FpsView.jsx';
import { enterNative } from '../../immersive.js';

const MINUTES = [3, 5, 10];

function CharacterPicker({ value, onChange }) {
  return (
    <div className="fps-chars">
      {CHARACTERS.map((c) => (
        <button key={c.id} className={value === c.id ? 'on' : ''} style={{ borderTopColor: c.color }} onClick={() => onChange(c.id)}>
          <b style={{ color: c.color }}>{c.name}</b>
          <span className="role">{c.role}</span>
          <span>{c.weapons.map((w) => WEAPONS[w].name).join(' + ')}</span>
          <span>❤ {c.hp} · 💣 {c.grenades} · speed {Math.round(c.speed * 100)}%</span>
          <small>{c.desc}</small>
        </button>
      ))}
    </div>
  );
}

// top-down drawing of a map
function MapThumb({ map }) {
  const s = 3;
  return (
    <svg viewBox={`${-map.hw - 1} ${-map.hd - 1} ${map.hw * 2 + 2} ${map.hd * 2 + 2}`} width={map.hw * 2 * s} style={{ maxWidth: '100%', background: map.floor, borderRadius: 6 }}>
      {map.solids.filter((b) => b.y0 === 0).map((b, i) => (
        <rect key={i} x={b.x0} y={b.z0} width={b.x1 - b.x0} height={b.z1 - b.z0} fill={map.colors[b.c]} stroke="rgba(0,0,0,.35)" strokeWidth="0.2" />
      ))}
    </svg>
  );
}

function Options({ label, options, value, onChange }) {
  return (
    <div>
      <label>{label}</label>
      <div className="seg">
        {options.map(([v, t]) => (
          <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{t}</button>
        ))}
      </div>
    </div>
  );
}

const MapPicker = ({ value, onChange }) => (
  <div className="fps-maps">
    {MAPS.map((m) => (
      <button key={m.id} className={value === m.id ? 'on' : ''} onClick={() => onChange(m.id)}>
        <MapThumb map={m} />
        <b>{m.name}</b>
        <small>{m.desc}</small>
      </button>
    ))}
  </div>
);

export default function Fps({ onScore, user }) {
  const [screen, setScreen] = useState('menu'); // menu | solo | mp | lobby | match
  const [s, setS] = useState({ char: 'vanguard', map: 'warehouse', mode: 'ffa', minutes: 5, bots: 5, difficulty: 'medium' });
  const [cfg, setCfg] = useState(null);
  const [key, setKey] = useState(0);
  const [room, setRoom] = useState(null);
  const [you, setYou] = useState(null);
  const [list, setList] = useState([]);
  const [code, setCode] = useState('');
  const [priv, setPriv] = useState(true);
  const [msg, setMsg] = useState('');
  const netRef = useRef(null);
  const set = (k, v) => setS((o) => ({ ...o, [k]: v }));

  useEffect(() => () => netRef.current?.close(), []);

  const connect = async () => {
    if (netRef.current?.open) return netRef.current;
    netRef.current?.close();
    const net = new RaceNet('/ws/fps');
    net.on((m) => {
      if (m.t === 'joined') setYou(m.you);
      else if (m.t === 'room') {
        setRoom(m.room);
        setScreen((x) => (x === 'mp' ? 'lobby' : x));
      } else if (m.t === 'list') setList(m.rooms);
      else if (m.t === 'err') setMsg(m.msg);
      else if (m.t === 'left') setRoom(null);
      else if (m.t === 'start') {
        setYou(m.you);
        setCfg({ online: true, map: m.map, mode: m.mode, minutes: m.minutes, char: m.char });
        setKey((k) => k + 1);
        setScreen('match');
      } else if (m.t === 'closed') {
        setMsg('Connection to the server was lost.');
        setRoom(null);
        setScreen((x) => (x === 'lobby' ? 'mp' : x));
      }
    });
    try {
      await net.connect();
    } catch (e) {
      setMsg(e.message);
      return null;
    }
    netRef.current = net;
    return net;
  };
  const send = async (o) => {
    setMsg('');
    (await connect())?.send(o);
  };
  const leaveRoom = () => {
    netRef.current?.send({ t: 'leave' });
    setRoom(null);
    setScreen('mp');
    netRef.current?.send({ t: 'list' });
  };

  if (screen === 'match' && cfg) {
    return (
      <FpsView
        key={key}
        cfg={cfg}
        net={netRef.current}
        you={you}
        onResult={({ won, kills }) => onScore?.(Math.max(0, kills) * 10 + (won ? 100 : 0))}
        onExit={(to) => {
          if (!cfg.online) setScreen(to === 'done' ? 'solo' : 'menu');
          else if (to === 'done') setScreen('lobby');
          else leaveRoom();
        }}
      />
    );
  }

  const head = (title, back) => (
    <div className="rs-head">
      <button className="btn small" onClick={back}>← Back</button>
      <h2>{title}</h2>
    </div>
  );

  if (screen === 'solo') {
    return (
      <div className="racer-setup">
        {head('Single player', () => setScreen('menu'))}
        <CharacterPicker value={s.char} onChange={(v) => set('char', v)} />
        <div className="card rs-opts">
          <Options label="Mode" value={s.mode} onChange={(v) => set('mode', v)} options={Object.entries(MODES).map(([k, m]) => [k, m.name])} />
          <Options label="Bots" value={s.bots} onChange={(v) => set('bots', v)} options={[[1, '1'], [3, '3'], [5, '5'], [7, '7']]} />
          <Options label="Difficulty" value={s.difficulty} onChange={(v) => set('difficulty', v)} options={[['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']]} />
          <Options label="Time limit" value={s.minutes} onChange={(v) => set('minutes', v)} options={MINUTES.map((m) => [m, `${m} min`])} />
        </div>
        <MapPicker value={s.map} onChange={(v) => set('map', v)} />
        <div className="sticky-start">
          <button
            className="btn primary big"
            onClick={() => {
              enterNative();
              setCfg({ ...s, online: false, name: user?.name || 'You' });
              setKey((k) => k + 1);
              setScreen('match');
            }}
          >
            ▶ Start on {mapById(s.map).name}
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'mp') {
    return (
      <div className="racer-setup">
        {head('Multiplayer', () => { netRef.current?.close(); netRef.current = null; setScreen('menu'); })}
        {!user ? (
          <div className="card center pad">
            <p>You need an account to play online.</p>
            <a className="btn primary" href="#/account">Log in / create account</a>
          </div>
        ) : (
          <>
            {msg && <p className="error">{msg}</p>}
            <div className="mp-cards">
              <div className="card">
                <h3>⚡ Quick match</h3>
                <p className="muted small">Join an open public game, or start one.</p>
                <button className="btn primary" onClick={() => send({ t: 'quick' })}>Quick match</button>
              </div>
              <div className="card">
                <h3>➕ Create a room</h3>
                <label className="check"><input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} /> Private (code only)</label>
                <button className="btn primary" onClick={() => send({ t: 'create', priv })}>Create room</button>
              </div>
              <div className="card">
                <h3>🔑 Join with a code</h3>
                <input className="code-in" value={code} maxLength={5} placeholder="ABCDE" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
                <button className="btn primary" disabled={code.length < 5} onClick={() => send({ t: 'join', code })}>Join</button>
              </div>
            </div>
            <div className="card">
              <div className="row between">
                <h3>Public rooms</h3>
                <button className="btn small" onClick={() => send({ t: 'list' })}>↻ Refresh</button>
              </div>
              {list.length === 0 ? (
                <p className="muted small">No public rooms right now.</p>
              ) : (
                <ul className="room-list">
                  {list.map((r) => (
                    <li key={r.code}>
                      <span><b>{r.host}</b> · {MODES[r.mode].name} · {mapById(r.map).name}{r.playing ? ' · in progress' : ''}</span>
                      <span className="muted">{r.players}/{MAX_PLAYERS}</span>
                      <button className="btn small primary" onClick={() => send({ t: 'join', code: r.code })}>Join</button>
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
    const mine = room.players.find((p) => p.id === you);
    const cfgSend = (patch) => netRef.current?.send({ t: 'cfg', ...patch });
    return (
      <div className="racer-setup">
        <div className="rs-head">
          <button className="btn small" onClick={leaveRoom}>← Leave room</button>
          <h2>Room <span className="roomcode">{room.code}</span></h2>
          <button className="btn small" onClick={() => navigator.clipboard?.writeText(room.code)}>Copy code</button>
        </div>
        {msg && <p className="error">{msg}</p>}
        <div className="card">
          <h3>Players ({room.players.length}/{MAX_PLAYERS})</h3>
          <ul className="plist">
            {room.players.map((p) => (
              <li key={p.id}>
                <b>{p.name}</b> — {CHARACTERS.find((c) => c.id === p.char)?.name} {p.id === room.host && '👑'} {p.id === you && <span className="muted">(you)</span>}
              </li>
            ))}
          </ul>
          <p>{MODES[room.mode].name} · {mapById(room.map).name} · {room.minutes} min · {room.bots} bot(s)</p>
          {isHost ? (
            <button className="btn primary big" onClick={() => netRef.current?.send({ t: 'start' })}>▶ Start match</button>
          ) : room.playing ? (
            <p className="muted">Match in progress…</p>
          ) : (
            <p className="muted">Waiting for the host to start…</p>
          )}
        </div>
        <h3>Your character</h3>
        {mine && <CharacterPicker value={mine.char} onChange={(v) => netRef.current?.send({ t: 'class', char: v })} />}
        {isHost && (
          <>
            <div className="card rs-opts">
              <Options label="Mode" value={room.mode} onChange={(v) => cfgSend({ mode: v })} options={Object.entries(MODES).map(([k, m]) => [k, m.name])} />
              <Options label="Bots" value={room.bots} onChange={(v) => cfgSend({ bots: v })} options={[[0, '0'], [1, '1'], [3, '3'], [5, '5'], [7, '7']]} />
              <Options label="Time limit" value={room.minutes} onChange={(v) => cfgSend({ minutes: v })} options={MINUTES.map((m) => [m, `${m} min`])} />
            </div>
            <MapPicker value={room.map} onChange={(v) => cfgSend({ map: v })} />
          </>
        )}
      </div>
    );
  }

  return (
    <div className="racer-menu">
      <div className="rm-hero">
        <h2>🎯 Arena Five</h2>
        <p className="muted">First-person shooter: five characters with their own loadouts, four maps, free-for-all and team deathmatch.</p>
      </div>
      <div className="mp-cards">
        <button className="card menu-card" onClick={() => setScreen('solo')}>
          <div className="mc-icon">🤖</div>
          <h3>Single player</h3>
          <p className="muted">Fight bots, three difficulty levels.</p>
        </button>
        <button className="card menu-card" onClick={() => { setScreen('mp'); if (user) send({ t: 'list' }); }}>
          <div className="mc-icon">🌍</div>
          <h3>Multiplayer</h3>
          <p className="muted">Up to 8 players, public or private rooms, optional bots.</p>
          {!user && <span className="tag">🔒 Log in required</span>}
        </button>
      </div>
      <CharacterPicker value={s.char} onChange={(v) => set('char', v)} />
    </div>
  );
}
