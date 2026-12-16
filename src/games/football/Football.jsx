import { useEffect, useRef, useState } from 'react';
import { TEAMS, teamById } from './teams.js';
import { createCup, playRound, myGame, roundName } from './tournament.js';
import { RaceNet } from '../racer/net.js';
import MatchView from './MatchView.jsx';
import { enterNative } from '../../immersive.js';

const CUP_KEY = 'gh_football_cup_v1';
const LENGTHS = [[90, '3 min'], [180, '6 min'], [300, '10 min']];
const loadCup = () => {
  try {
    const c = JSON.parse(localStorage.getItem(CUP_KEY));
    return c && Array.isArray(c.rounds) ? c : null;
  } catch {
    return null;
  }
};

const Badge = ({ t }) => (
  <span className="fb-badge" style={{ background: `linear-gradient(135deg, ${t.shirt} 0 55%, ${t.shorts} 55% 100%)` }} />
);

function TeamPicker({ value, onChange, label }) {
  const t = teamById(value);
  return (
    <div className="card">
      <label>{label}</label>
      <div className="fb-teams">
        {TEAMS.map((x) => (
          <button key={x.id} className={value === x.id ? 'on' : ''} onClick={() => onChange(x.id)}>
            <Badge t={x} />
            <span>{x.name}</span>
            <small>{x.rating}</small>
          </button>
        ))}
      </div>
      <details>
        <summary>{t.name} squad</summary>
        <ul className="fb-squad">
          {t.players.map((p) => (
            <li key={p.num}><span>{p.num}</span> {p.name} <small>{p.rating}</small></li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Seg({ label, options, value, onChange }) {
  return (
    <div>
      <label>{label}</label>
      <div className="seg">
        {options.map(([v, text]) => (
          <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{text}</button>
        ))}
      </div>
    </div>
  );
}

export default function Football({ onScore, user }) {
  const [screen, setScreen] = useState('menu'); // menu | kickoff | cup | mp | lobby | match
  const [setup, setSetup] = useState({ home: 'mancsky', away: 'madroyal', difficulty: 'medium', half: 180 });
  const [cup, setCupState] = useState(loadCup);
  const [cupSize, setCupSize] = useState(8);
  const [match, setMatch] = useState(null);
  const [matchKey, setMatchKey] = useState(0);
  const [room, setRoom] = useState(null);
  const [you, setYou] = useState(null);
  const [list, setList] = useState([]);
  const [code, setCode] = useState('');
  const [priv, setPriv] = useState(true);
  const [msg, setMsg] = useState('');
  const netRef = useRef(null);
  const youRef = useRef(null);
  const set = (k, v) => setSetup((s) => ({ ...s, [k]: v }));

  useEffect(() => () => netRef.current?.close(), []);

  const setCup = (c) => {
    setCupState(c);
    try {
      if (c) localStorage.setItem(CUP_KEY, JSON.stringify(c));
      else localStorage.removeItem(CUP_KEY);
    } catch {}
  };

  const play = (m) => {
    enterNative();
    setMatch(m);
    setMatchKey((k) => k + 1);
    setScreen('match');
  };

  // ------------------------------------------------------------ online
  const connect = async () => {
    if (netRef.current?.open) return netRef.current;
    netRef.current?.close();
    const net = new RaceNet('/ws/football');
    net.on((m) => {
      if (m.t === 'joined') { youRef.current = m.you; setYou(m.you); }
      else if (m.t === 'room') {
        setRoom(m.room);
        setScreen((s) => (s === 'mp' ? 'lobby' : s));
      } else if (m.t === 'list') setList(m.rooms);
      else if (m.t === 'err') setMsg(m.msg);
      else if (m.t === 'left') setRoom(null);
      else if (m.t === 'start') {
        const side = m.players.findIndex((p) => p.id === youRef.current);
        play({ mode: 'online', side, teams: m.players.map((p) => teamById(p.team)), halfSeconds: m.halfSeconds });
      } else if (m.t === 'closed') {
        setMsg('Connection to the server was lost.');
        setRoom(null);
        setScreen((s) => (s === 'lobby' ? 'mp' : s));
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

  // ------------------------------------------------------------ results
  const onResult = (r) => {
    const side = match.mode === 'online' ? match.side : 0;
    if (r.winner === side) {
      const diff = r.score[side] - r.score[1 - side];
      const mult = match.mode === 'online' ? 1.3 : { easy: 0.6, medium: 1, hard: 1.5 }[match.difficulty] || 1;
      onScore?.(Math.round((100 + Math.max(0, diff) * 20) * mult));
    }
    if (match.cup) {
      const c = loadCup();
      if (c && myGame(c)) {
        let pens = r.pens;
        // a knockout tie cannot stay level
        if (r.score[0] === r.score[1] && !pens) pens = [0, 1];
        const next = playRound(c, r.score, pens);
        setCup(next);
        if (next.champion === next.teamId) onScore?.(next.size * 100);
      }
    }
  };

  const onExit = (to) => {
    if (match.mode === 'online') {
      if (to === 'menu') { leaveRoom(); return; }
      setScreen('lobby');
    } else if (match.cup) setScreen('cup'); // quitting a cup match just means replaying it
    else setScreen(to === 'done' ? 'kickoff' : 'menu');
  };

  if (screen === 'match' && match) return <MatchView key={matchKey} match={match} net={netRef.current} onExit={onExit} onResult={onResult} />;

  const head = (title, back) => (
    <div className="rs-head">
      <button className="btn small" onClick={back}>← Back</button>
      <h2>{title}</h2>
    </div>
  );

  if (screen === 'kickoff') {
    return (
      <div className="racer-setup">
        {head('Kick Off', () => setScreen('menu'))}
        <div className="card rs-opts">
          <Seg label="Difficulty" value={setup.difficulty} onChange={(v) => set('difficulty', v)} options={[['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']]} />
          <Seg label="Match length" value={setup.half} onChange={(v) => set('half', v)} options={LENGTHS} />
        </div>
        <div className="lobby-cols">
          <TeamPicker label="Your team" value={setup.home} onChange={(v) => set('home', v)} />
          <TeamPicker label="Opponent" value={setup.away} onChange={(v) => set('away', v)} />
        </div>
        <div className="sticky-start">
          <button className="btn primary big" onClick={() => play({ mode: 'local', teams: [teamById(setup.home), teamById(setup.away)], halfSeconds: setup.half, difficulty: setup.difficulty })}>
            ▶ {teamById(setup.home).code} v {teamById(setup.away).code}
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'cup') {
    const game = cup && myGame(cup);
    return (
      <div className="racer-setup">
        {head('Tournament', () => setScreen('menu'))}
        {!cup ? (
          <>
            <div className="card rs-opts">
              <Seg label="Teams" value={cupSize} onChange={setCupSize} options={[[4, '4'], [8, '8'], [16, '16']]} />
              <Seg label="Difficulty" value={setup.difficulty} onChange={(v) => set('difficulty', v)} options={[['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']]} />
              <Seg label="Match length" value={setup.half} onChange={(v) => set('half', v)} options={LENGTHS} />
            </div>
            <TeamPicker label="Your team" value={setup.home} onChange={(v) => set('home', v)} />
            <div className="sticky-start">
              <button className="btn primary big" onClick={() => setCup({ ...createCup(cupSize, setup.home), difficulty: setup.difficulty, half: setup.half })}>🏆 Start the cup</button>
            </div>
          </>
        ) : (
          <>
            <div className="card center pad">
              {cup.champion ? (
                <h3>{cup.champion === cup.teamId ? '🏆 You are the champions!' : `🏆 ${teamById(cup.champion).name} won the cup. ${cup.out ? 'You were knocked out.' : ''}`}</h3>
              ) : (
                <>
                  <h3>{roundName(cup.rounds.at(-1).length * 2)}</h3>
                  <p>{teamById(cup.teamId).name} v {teamById(game.a === cup.teamId ? game.b : game.a).name}</p>
                  <button
                    className="btn primary big"
                    onClick={() =>
                      play({
                        mode: 'local', cup: true, knockout: true, halfSeconds: cup.half, difficulty: cup.difficulty,
                        teams: [teamById(cup.teamId), teamById(game.a === cup.teamId ? game.b : game.a)],
                      })
                    }
                  >
                    ▶ Play match
                  </button>
                </>
              )}
              <button className="btn" onClick={() => setCup(null)}>{cup.champion ? 'New tournament' : 'Abandon tournament'}</button>
            </div>
            <div className="fb-bracket">
              {cup.rounds.map((round, i) => (
                <div key={i} className="fb-round">
                  <h4>{roundName(round.length * 2)}</h4>
                  {round.map((g, j) => (
                    <div key={j} className="fb-tie">
                      {[g.a, g.b].map((id, k) => (
                        <div key={id} className={`${g.winner === id ? 'win' : ''} ${id === cup.teamId ? 'mine' : ''}`}>
                          <Badge t={teamById(id)} />
                          <span>{teamById(id).name}</span>
                          <b>{g.score ? g.score[k] : ''}{g.pens ? ` (${g.pens[k]})` : ''}</b>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  if (screen === 'mp') {
    return (
      <div className="racer-setup">
        {head('Online 1 v 1', () => { netRef.current?.close(); netRef.current = null; setScreen('menu'); })}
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
                <p className="muted small">Join any open public room, or start one.</p>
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
                      <span><b>{r.host}</b>'s room</span>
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
    return (
      <div className="racer-setup">
        <div className="rs-head">
          <button className="btn small" onClick={leaveRoom}>← Leave room</button>
          <h2>Room <span className="roomcode">{room.code}</span></h2>
          <button className="btn small" onClick={() => navigator.clipboard?.writeText(room.code)}>Copy code</button>
        </div>
        {msg && <p className="error">{msg}</p>}
        <div className="card">
          <ul className="plist">
            {[0, 1].map((i) => {
              const p = room.players[i];
              return (
                <li key={i}>
                  {p ? <><Badge t={teamById(p.team)} /> <b>{p.name}</b> — {teamById(p.team).name} {p.id === room.host && '👑'} {p.id === you && <span className="muted">(you)</span>}</> : <span className="muted">Waiting for an opponent…</span>}
                </li>
              );
            })}
          </ul>
          {isHost ? (
            <>
              <Seg label="Match length" value={room.halfSeconds} onChange={(v) => netRef.current?.send({ t: 'cfg', halfSeconds: v })} options={LENGTHS} />
              <p><button className="btn primary big" disabled={room.players.length < 2} onClick={() => netRef.current?.send({ t: 'start' })}>▶ Kick off</button></p>
            </>
          ) : (
            <p>Waiting for the host to kick off…</p>
          )}
        </div>
        {mine && <TeamPicker label="Your team" value={mine.team} onChange={(v) => netRef.current?.send({ t: 'pick', team: v })} />}
      </div>
    );
  }

  return (
    <div className="racer-menu">
      <div className="rm-hero">
        <h2>⚽ Street Legends 11</h2>
        <p className="muted">11-a-side football in 3D: throw-ins, corners, offside, fouls, penalties. All clubs and players are fictional.</p>
      </div>
      <div className="mp-cards">
        <button className="card menu-card" onClick={() => setScreen('kickoff')}>
          <div className="mc-icon">⚽</div>
          <h3>Kick Off</h3>
          <p className="muted">Pick two teams and play the computer.</p>
        </button>
        <button className="card menu-card" onClick={() => setScreen('cup')}>
          <div className="mc-icon">🏆</div>
          <h3>Tournament</h3>
          <p className="muted">4, 8 or 16 team knockout cup with extra time and penalties.{cup && !cup.champion ? ' Cup in progress.' : ''}</p>
        </button>
        <button className="card menu-card" onClick={async () => { setScreen('mp'); if (user) send({ t: 'list' }); }}>
          <div className="mc-icon">🌍</div>
          <h3>Online 1 v 1</h3>
          <p className="muted">Quick match or private room with a code.</p>
          {!user && <span className="tag">🔒 Log in required</span>}
        </button>
      </div>
      <div className="card howto">
        <h3>Controls</h3>
        <div className="howgrid">
          <ul>
            <li><kbd>W A S D</kbd> or arrows: move and aim</li>
            <li><kbd>Shift</kbd> / <kbd>Space</kbd>: sprint</li>
            <li><kbd>C</kbd> camera · <kbd>M</kbd> mute · <kbd>Esc</kbd> pause</li>
          </ul>
          <ul>
            <li><kbd>J</kbd> pass · without the ball: switch player</li>
            <li><kbd>K</kbd> hold to shoot · without the ball: tackle</li>
            <li><kbd>L</kbd> through ball</li>
            <li><kbd>I</kbd> lob or cross · without the ball: slide tackle</li>
          </ul>
          <ul>
            <li>Phones get an on-screen stick and buttons.</li>
            <li>Gamepad: A pass, B shoot, Y through, X lob, RT sprint.</li>
            <li>Shooting: push up or down to pick a corner.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
