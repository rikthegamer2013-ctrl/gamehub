import { useEffect, useRef, useState } from 'react';
import { useImmersive, enterNative } from '../immersive.js';

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

function winner(b) {
  for (const [x, y, z] of LINES) if (b[x] && b[x] === b[y] && b[x] === b[z]) return b[x];
  return b.every(Boolean) ? 'draw' : null;
}

function minimax(b, player) {
  const w = winner(b);
  if (w === 'O') return { score: 1 };
  if (w === 'X') return { score: -1 };
  if (w === 'draw') return { score: 0 };
  let best = null;
  for (let i = 0; i < 9; i++) {
    if (b[i]) continue;
    b[i] = player;
    const { score } = minimax(b, player === 'O' ? 'X' : 'O');
    b[i] = null;
    if (best === null || (player === 'O' ? score > best.score : score < best.score)) best = { score, move: i };
  }
  return best;
}

function computerMove(b, level) {
  const empty = b.map((v, i) => (v ? null : i)).filter((v) => v !== null);
  if (level === 'easy' && Math.random() < 0.6) return empty[Math.floor(Math.random() * empty.length)];
  return minimax([...b], 'O').move;
}

export default function TicTacToe({ onScore }) {
  const [board, setBoard] = useState(Array(9).fill(null));
  const [level, setLevel] = useState('easy');
  const [points, setPoints] = useState(0);
  const [thinking, setThinking] = useState(false);
  const [full, toggleFull] = useImmersive(board.some(Boolean));
  const timer = useRef(null);
  const result = winner(board);
  const counted = useRef(false);

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (!result) {
      counted.current = false;
      return;
    }
    if (counted.current) return;
    counted.current = true;
    const add = result === 'X' ? (level === 'hard' ? 30 : 10) : result === 'draw' ? 3 : 0;
    const total = points + add;
    setPoints(total);
    if (add) onScore?.(total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const play = (i) => {
    if (board[i] || result || thinking) return;
    const b = [...board];
    b[i] = 'X';
    setBoard(b);
    if (winner(b)) return;
    setThinking(true);
    timer.current = setTimeout(() => {
      const m = computerMove(b, level);
      const nb = [...b];
      nb[m] = 'O';
      setBoard(nb);
      setThinking(false);
    }, 350);
  };

  const reset = () => {
    clearTimeout(timer.current);
    setThinking(false);
    setBoard(Array(9).fill(null));
  };

  return (
    <div className="game-box">
      {full && <button className="rbtn exit-full" onClick={toggleFull} title="Exit fullscreen">✕</button>}
      <div className="game-hud">
        <span>Points: <b>{points}</b></span>
        <label className="muted">
          Level{' '}
          <select value={level} onChange={(e) => { setLevel(e.target.value); reset(); }}>
            <option value="easy">Easy</option>
            <option value="hard">Hard (unbeatable)</option>
          </select>
        </label>
      </div>
      <div className="ttt-grid">
        {board.map((v, i) => (
          <button key={i} className={`ttt-cell ${v || ''}`} onClick={() => { enterNative(); play(i); }} aria-label={`Cell ${i + 1}`}>
            {v}
          </button>
        ))}
      </div>
      <div className="banner">
        {result === 'X' ? 'You win! 🎉' : result === 'O' ? 'Computer wins.' : result === 'draw' ? "It's a draw." : thinking ? 'Thinking…' : 'Your turn (X)'}
        {result && <button className="btn primary small" onClick={reset}>Next round</button>}
      </div>
    </div>
  );
}
