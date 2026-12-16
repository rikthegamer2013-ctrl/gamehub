import { useEffect, useRef, useState } from 'react';
import { useImmersive, enterNative } from '../immersive.js';

const N = 20;
const CELL = 24;

function draw(canvas, g) {
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0b0c1a';
  ctx.fillRect(0, 0, N * CELL, N * CELL);
  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  for (let i = 1; i < N; i++) {
    ctx.beginPath();
    ctx.moveTo(i * CELL, 0);
    ctx.lineTo(i * CELL, N * CELL);
    ctx.moveTo(0, i * CELL);
    ctx.lineTo(N * CELL, i * CELL);
    ctx.stroke();
  }
  if (!g) return;
  ctx.fillStyle = '#ff4d8d';
  ctx.beginPath();
  ctx.arc(g.food.x * CELL + CELL / 2, g.food.y * CELL + CELL / 2, CELL / 2 - 3, 0, Math.PI * 2);
  ctx.fill();
  g.snake.forEach((p, i) => {
    ctx.fillStyle = i === 0 ? '#7cffb2' : '#38d98a';
    ctx.fillRect(p.x * CELL + 1, p.y * CELL + 1, CELL - 2, CELL - 2);
  });
}

function placeFood(snake) {
  for (;;) {
    const f = { x: Math.floor(Math.random() * N), y: Math.floor(Math.random() * N) };
    if (!snake.some((p) => p.x === f.x && p.y === f.y)) return f;
  }
}

export default function Snake({ onScore }) {
  const canvas = useRef(null);
  const g = useRef(null);
  const onScoreRef = useRef(onScore);
  onScoreRef.current = onScore;
  const [score, setScore] = useState(0);
  const [state, setState] = useState('idle'); // idle | playing | over

  const [full, toggleFull] = useImmersive(state !== 'idle');

  const start = () => {
    enterNative();
    const snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }];
    g.current = { snake, dir: { x: 1, y: 0 }, next: { x: 1, y: 0 }, food: placeFood(snake), score: 0 };
    setScore(0);
    setState('playing');
  };

  const turn = (x, y) => {
    const s = g.current;
    if (!s || (s.dir.x === -x && s.dir.y === -y)) return;
    s.next = { x, y };
  };

  useEffect(() => {
    draw(canvas.current, g.current);
  }, [state]);

  useEffect(() => {
    if (state !== 'playing') return;
    const id = setInterval(() => {
      const s = g.current;
      s.dir = s.next;
      const head = { x: s.snake[0].x + s.dir.x, y: s.snake[0].y + s.dir.y };
      if (head.x < 0 || head.y < 0 || head.x >= N || head.y >= N || s.snake.some((p) => p.x === head.x && p.y === head.y)) {
        setState('over');
        onScoreRef.current?.(s.score);
        return;
      }
      s.snake.unshift(head);
      if (head.x === s.food.x && head.y === s.food.y) {
        s.score += 10;
        setScore(s.score);
        s.food = placeFood(s.snake);
      } else {
        s.snake.pop();
      }
      draw(canvas.current, s);
    }, 110);
    return () => clearInterval(id);
  }, [state]);

  useEffect(() => {
    const keys = {
      ArrowUp: [0, -1], w: [0, -1], W: [0, -1],
      ArrowDown: [0, 1], s: [0, 1], S: [0, 1],
      ArrowLeft: [-1, 0], a: [-1, 0], A: [-1, 0],
      ArrowRight: [1, 0], d: [1, 0], D: [1, 0],
    };
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      const k = keys[e.key];
      if (k && g.current && state === 'playing') {
        e.preventDefault();
        turn(...k);
      } else if (e.key === ' ' && state !== 'playing') {
        e.preventDefault();
        start();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state]);

  return (
    <div className="game-box">
      {full && <button className="rbtn exit-full" onClick={toggleFull} title="Exit fullscreen">✕</button>}
      <div className="game-hud">
        <span>Score: <b>{score}</b></span>
        <span className="muted">Arrow keys / WASD</span>
      </div>
      <div className="canvas-wrap">
        <canvas ref={canvas} width={N * CELL} height={N * CELL} />
        {state !== 'playing' && (
          <div className="overlay">
            <h3>{state === 'over' ? `Game over: ${score}` : 'Snake'}</h3>
            <button className="btn primary" onClick={start}>{state === 'over' ? 'Play again' : 'Start'}</button>
            <p className="muted small">or press Space</p>
          </div>
        )}
      </div>
      <div className="dpad">
        <button onClick={() => turn(0, -1)} aria-label="Up">▲</button>
        <button onClick={() => turn(-1, 0)} aria-label="Left">◀</button>
        <button onClick={() => turn(0, 1)} aria-label="Down">▼</button>
        <button onClick={() => turn(1, 0)} aria-label="Right">▶</button>
      </div>
    </div>
  );
}
