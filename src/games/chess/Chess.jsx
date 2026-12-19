import { useEffect, useMemo, useRef, useState } from 'react';
import { useImmersive, enterNative } from '../../immersive.js';
import { tr } from '../../i18n/index.js';
import { fromFen, toFen, legalMoves, makeMove, findMove, status, san, colorOf, kingSquare, sqName } from './engine.js';

// ︎ keeps phones from drawing the pawn as an emoji
const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const glyph = (p) => GLYPH[p.toLowerCase()] + '︎';
const POINTS = { easy: [10, 3], medium: [25, 8], hard: [60, 20] }; // [win, draw]
const REASON = {
  checkmate: 'Checkmate',
  stalemate: 'Stalemate',
  fifty: '50-move rule',
  repetition: 'Same position three times',
  material: 'Not enough pieces to win',
  resign: 'Resigned',
  agreed: 'Draw agreed',
  left: 'Opponent left',
};

function Board({ fen, flip, selectable, onMove, last, check }) {
  const st = useMemo(() => fromFen(fen), [fen]);
  const [sel, setSel] = useState(-1);
  const [promo, setPromo] = useState(null); // { from, to }
  useEffect(() => {
    setSel(-1);
    setPromo(null);
  }, [fen]);

  const moves = useMemo(() => (selectable ? legalMoves(st) : []), [st, selectable]);
  const targets = useMemo(() => new Set(moves.filter((m) => m.from === sel).map((m) => m.to)), [moves, sel]);
  const checkSq = check ? kingSquare(st.board, st.turn) : -1;

  const tap = (i) => {
    if (!selectable || promo) return;
    if (sel >= 0 && targets.has(i)) {
      const options = moves.filter((m) => m.from === sel && m.to === i);
      if (options.length > 1) return setPromo({ from: sel, to: i });
      onMove(sel, i, null);
      setSel(-1);
      return;
    }
    setSel(st.board[i] && colorOf(st.board[i]) === st.turn && i !== sel ? i : -1);
  };

  const cells = [];
  for (let k = 0; k < 64; k++) {
    const i = flip ? 63 - k : k;
    const p = st.board[i];
    const dark = ((i >> 3) + (i & 7)) % 2 === 1;
    const cls = ['sq', dark ? 'dark' : 'light'];
    if (i === sel) cls.push('sel');
    if (last && (i === last.from || i === last.to)) cls.push('last');
    if (i === checkSq) cls.push('incheck');
    if (targets.has(i)) cls.push(p ? 'hitcap' : 'hint');
    const row = k >> 3;
    const col = k & 7;
    cells.push(
      <button key={i} className={cls.join(' ')} onClick={() => tap(i)} aria-label={sqName(i) + (p ? ' ' + p : '')}>
        {col === 0 && <span className="rank">{sqName(i)[1]}</span>}
        {row === 7 && <span className="file">{sqName(i)[0]}</span>}
        {p && <span className={`pc ${colorOf(p)}`}>{glyph(p)}</span>}
      </button>,
    );
  }
  return (
    <div className="cb-wrap">
      <div className="cb">{cells}</div>
      {promo && (
        <div className="cb-promo">
          <p>Promote to</p>
          <div>
            {'qrnb'.map((t) => (
              <button key={t} className={`pc ${st.turn}`} onClick={() => { onMove(promo.from, promo.to, t); setPromo(null); setSel(-1); }}>
                {glyph(t)}
              </button>
            ))}
          </div>
          <button className="btn small" onClick={() => setPromo(null)}>Cancel</button>
        </div>
      )}
    </div>
  );
}

function MoveList({ moves }) {
  const end = useRef(null);
  useEffect(() => {
    // the list scrolls itself, not the page (scrollIntoView would also move the page on phones)
    const box = end.current?.parentElement;
    if (box) box.scrollTop = box.scrollHeight;
  }, [moves.length]);
  const rows = [];
  for (let i = 0; i < moves.length; i += 2) rows.push([i / 2 + 1, moves[i], moves[i + 1] || '']);
  return (
    <div className="cb-moves">
      {rows.length === 0 ? <span className="muted small">No moves yet</span> : rows.map(([n, a, b]) => (
        <div key={n}><span className="muted">{n}.</span> <b>{a}</b> <b>{b}</b></div>
      ))}
      <span ref={end} />
    </div>
  );
}

const resultText = (result, reason, me) => {
  if (!result) return '';
  const why = REASON[reason] || '';
  if (result === '1/2-1/2') return `Draw · ${why}`;
  const winner = result === '1-0' ? 'w' : 'b';
  if (me) return `${winner === me ? 'You win! 🎉' : 'You lose.'} · ${why}`;
  return `${winner === 'w' ? 'White' : 'Black'} wins · ${why}`;
};

// ---------------------------------------------------------------- local games (computer / 2 players)
function LocalGame({ mode, level, side, onExit, onScore }) {
  const [hist, setHist] = useState(() => [{ st: fromFen(), san: null, last: null }]);
  const [flip, setFlip] = useState(mode === 'ai' && side === 'b');
  const [thinking, setThinking] = useState(false);
  const [full, toggleFull] = useImmersive(true);
  const worker = useRef(null);
  const reqId = useRef(0);
  const scored = useRef(false);
  const cur = hist[hist.length - 1];
  const st = cur.st;
  const s = useMemo(() => status(st), [st]);
  const computerTurn = mode === 'ai' && !s.over && st.turn !== side;

  useEffect(() => {
    try {
      worker.current = new Worker(new URL('./ai.worker.js', import.meta.url), { type: 'module' });
    } catch {
      worker.current = null;
    }
    return () => worker.current?.terminate();
  }, []);

  const apply = (m) =>
    setHist((h) => {
      const top = h[h.length - 1];
      return [...h, { st: makeMove(top.st, m), san: san(top.st, m), last: { from: m.from, to: m.to } }];
    });

  // the computer's turn
  useEffect(() => {
    if (!computerTurn) return;
    const id = ++reqId.current;
    setThinking(true);
    const done = (move) => {
      if (id !== reqId.current) return; // an old answer after undo or a new game
      setThinking(false);
      const m = move && findMove(st, move.from, move.to, move.promo);
      if (m) apply(m);
    };
    const plain = { board: st.board, turn: st.turn, castling: st.castling, ep: st.ep, half: st.half, full: st.full, history: st.history };
    const w = worker.current;
    if (w) {
      w.onmessage = (e) => e.data.id === id && done(e.data.move);
      w.onerror = () => done(legalMoves(st)[0]);
      w.postMessage({ id, st: plain, level });
    } else {
      import('./ai.js').then(({ chooseMove }) => setTimeout(() => done(chooseMove(st, level)), 30));
    }
    return () => {
      reqId.current++;
      setThinking(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st, computerTurn]);

  useEffect(() => {
    if (!s.over) {
      scored.current = false;
      return;
    }
    if (mode !== 'ai' || scored.current) return;
    scored.current = true;
    const [win, draw] = POINTS[level];
    const mine = side === 'w' ? '1-0' : '0-1';
    const add = s.result === mine ? win : s.result === '1/2-1/2' ? draw : 0;
    if (add) onScore?.(add);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.over]);

  const onMove = (from, to, promo) => {
    const m = findMove(st, from, to, promo);
    if (m) apply(m);
  };
  const undo = () => {
    reqId.current++;
    setThinking(false);
    setHist((h) => {
      if (h.length <= 1) return h;
      let n = h.length - 2; // take back one move...
      // ...and against the computer, go back to the last time it was your turn
      if (mode === 'ai') while (n > 0 && h[n].st.turn !== side) n--;
      return h.slice(0, n + 1);
    });
  };
  const restart = () => {
    reqId.current++;
    setThinking(false);
    setHist([{ st: fromFen(), san: null, last: null }]);
  };

  const sans = hist.slice(1).map((x) => x.san);
  const turnText =
    mode === 'ai'
      ? thinking ? 'Computer is thinking…' : st.turn === side ? 'Your move' : ''
      : `${st.turn === 'w' ? 'White' : 'Black'} to move`;
  const label = s.over ? resultText(s.result, s.reason, mode === 'ai' ? side : null) : `${turnText}${s.check ? ' · Check!' : ''}`;

  return (
    <div className="game-box chess-box">
      {full && <button className="rbtn exit-full" onClick={toggleFull} title="Exit fullscreen">✕</button>}
      <div className="chess">
        <Board fen={toFen(st)} flip={flip} selectable={!s.over && !computerTurn} onMove={onMove} last={cur.last} check={s.check} />
        <div className="cb-side">
          <div className="banner cb-status">{label}</div>
          <p className="muted small">
            {mode === 'ai' ? `Vs computer · ${level === 'easy' ? 'Easy' : level === 'medium' ? 'Medium' : 'Hard'} · You play ${side === 'w' ? 'White' : 'Black'}` : '2 players on this device'}
          </p>
          <MoveList moves={sans} />
          <div className="cb-btns">
            <button className="btn small" onClick={undo} disabled={hist.length <= 1}>↶ Undo</button>
            <button className="btn small" onClick={() => setFlip((f) => !f)}>⇅ Flip board</button>
            <button className="btn small primary" onClick={restart}>New game</button>
            <button className="btn small" onClick={onExit}>Menu</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- online
function OnlineGame({ how, code: joinCode, onExit }) {
  const [room, setRoom] = useState(null);
  const [err, setErr] = useState('');
  const [conn, setConn] = useState('connecting');
  const [flip, setFlip] = useState(false);
  const ws = useRef(null);
  const [full, toggleFull] = useImmersive(!!room?.fen);

  useEffect(() => {
    const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/chess`);
    ws.current = s;
    s.onopen = () => {
      setConn('open');
      s.send(JSON.stringify(how === 'join' ? { t: 'join', code: joinCode } : { t: how === 'private' ? 'create' : 'quick', priv: how === 'private' }));
    };
    s.onmessage = (e) => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.t === 'state') {
        setRoom(m);
        setErr('');
      } else if (m.t === 'err') setErr(m.msg);
    };
    s.onclose = () => setConn('closed');
    return () => {
      try {
        s.send(JSON.stringify({ t: 'leave' }));
      } catch {}
      s.close();
    };
  }, [how, joinCode]);

  const sendMsg = (o) => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(o));
  useEffect(() => {
    setFlip(room?.you === 'b');
  }, [room?.you]);

  if (!room) {
    return (
      <div className="game-box">
        <div className="banner">{err || (conn === 'closed' ? 'Could not connect to the server.' : 'Connecting…')}</div>
        <button className="btn" onClick={onExit}>Back</button>
      </div>
    );
  }

  const me = room.you;
  const opp = me === 'w' ? 'b' : 'w';
  const waiting = !room.names[opp];
  const myTurn = room.playing && room.fen && room.fen.split(' ')[1] === me;
  let label;
  if (room.result) label = resultText(room.result, room.reason, me);
  else if (!room.fen) label = 'Waiting for an opponent…';
  else label = (myTurn ? 'Your move' : `${room.names[opp]} is thinking…`) + (room.check ? ' · Check!' : '');

  return (
    <div className="game-box chess-box">
      {full && <button className="rbtn exit-full" onClick={toggleFull} title="Exit fullscreen">✕</button>}
      <div className="chess">
        {room.fen ? (
          <Board fen={room.fen} flip={flip} selectable={!!myTurn} onMove={(from, to, promo) => sendMsg({ t: 'move', from, to, promo })} last={room.last} check={room.check} />
        ) : (
          <div className="cb-wait card">
            <h3>Room code: <span className="grad">{room.code}</span></h3>
            <p className="muted">{room.priv ? 'Send this code to a friend. They pick Online → Join with a code.' : 'Waiting for someone to join…'}</p>
          </div>
        )}
        <div className="cb-side">
          <div className="banner cb-status">{label}</div>
          {err && <p className="error small">{err}</p>}
          <p className="small">
            ⬜ <b>{room.names.w || '…'}</b> &nbsp;vs&nbsp; ⬛ <b>{room.names.b || '…'}</b>
            <br />
            <span className="muted">Room {room.code}{room.priv ? ' (private)' : ''}</span>
          </p>
          {room.fen && <MoveList moves={room.moves} />}
          {room.drawOffer && room.drawOffer !== me && !room.result && (
            <div className="cb-offer">
              <span>{room.names[opp]} offers a draw.</span>
              <button className="btn small primary" onClick={() => sendMsg({ t: 'draw' })}>Accept</button>
              <button className="btn small" onClick={() => sendMsg({ t: 'decline' })}>Decline</button>
            </div>
          )}
          <div className="cb-btns">
            {room.playing && (
              <>
                <button className="btn small" disabled={room.drawOffer === me} onClick={() => sendMsg({ t: 'draw' })}>{room.drawOffer === me ? 'Draw offered' : '½ Offer draw'}</button>
                <button className="btn small" onClick={() => confirm(tr('Resign this game?')) && sendMsg({ t: 'resign' })}>🏳 Resign</button>
              </>
            )}
            {room.result && !waiting && (
              <button className="btn small primary" disabled={room.rematch.includes(me)} onClick={() => sendMsg({ t: 'rematch' })}>
                {room.rematch.includes(me) ? 'Waiting for rematch…' : room.rematch.length ? 'Accept rematch' : 'Rematch'}
              </button>
            )}
            {room.fen && <button className="btn small" onClick={() => setFlip((f) => !f)}>⇅ Flip board</button>}
            <button className="btn small" onClick={onExit}>Leave</button>
          </div>
          {room.result && waiting && <p className="muted small">Waiting for a new opponent in room {room.code}…</p>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- menu
export default function Chess({ onScore, user }) {
  const [screen, setScreen] = useState(null); // null = menu
  const [level, setLevel] = useState('easy');
  const [color, setColor] = useState('w');
  const [code, setCode] = useState('');
  const points = useRef(0); // this visit's total, sent to the leaderboard like the other games
  const addPoints = (n) => {
    points.current += n;
    onScore?.(points.current);
  };

  const go = (s) => {
    enterNative();
    setScreen(s);
  };
  const back = () => setScreen(null);

  if (screen?.mode === 'ai' || screen?.mode === 'local')
    return <LocalGame key={screen.key} mode={screen.mode} level={screen.level} side={screen.side} onExit={back} onScore={addPoints} />;
  if (screen?.mode === 'online') return <OnlineGame key={screen.key} how={screen.how} code={screen.code} onExit={back} />;

  const startAi = () => {
    const side = color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
    go({ mode: 'ai', level, side, key: Date.now() });
  };

  return (
    <div className="chess-menu">
      <div className="card">
        <h3>🤖 Vs computer</h3>
        <div className="seg">
          {[['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']].map(([v, l]) => (
            <button key={v} className={level === v ? 'on' : ''} onClick={() => setLevel(v)}>{l}</button>
          ))}
        </div>
        <div className="seg">
          {[['w', '⬜ White'], ['b', '⬛ Black'], ['r', '🎲 Random']].map(([v, l]) => (
            <button key={v} className={color === v ? 'on' : ''} onClick={() => setColor(v)}>{l}</button>
          ))}
        </div>
        <button className="btn primary" onClick={startAi}>Play</button>
        <p className="muted small">Wins earn leaderboard points: Easy 10, Medium 25, Hard 60.</p>
      </div>
      <div className="card">
        <h3>👥 2 players</h3>
        <p className="muted small">Take turns on this device.</p>
        <button className="btn" onClick={() => go({ mode: 'local', side: 'w', key: Date.now() })}>Play</button>
      </div>
      <div className="card">
        <h3>🌍 Online</h3>
        {user ? (
          <>
            <button className="btn primary" onClick={() => go({ mode: 'online', how: 'quick', key: Date.now() })}>Quick match</button>
            <button className="btn" onClick={() => go({ mode: 'online', how: 'private', key: Date.now() })}>Create private room</button>
            <form className="cb-join" onSubmit={(e) => { e.preventDefault(); if (code.trim()) go({ mode: 'online', how: 'join', code: code.trim(), key: Date.now() }); }}>
              <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Room code" maxLength={8} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
              <button className="btn">Join with a code</button>
            </form>
          </>
        ) : (
          <p className="muted small">
            <a href="#/account" className="grad">Log in</a> to play against other people.
          </p>
        )}
      </div>
    </div>
  );
}
