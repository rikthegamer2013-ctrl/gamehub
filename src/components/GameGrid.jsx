import { games } from '../games/index.js';

export default function GameGrid() {
  return (
    <div className="grid">
      {games.map((g) => (
        <a key={g.id} className="card game-card" href={`#/game/${g.id}`} style={{ '--c': g.color }}>
          <div className="thumb">{g.emoji}</div>
          <h3>{g.title}</h3>
          <p className="muted">{g.desc}</p>
        </a>
      ))}
      <div className="card game-card soon">
        <div className="thumb">＋</div>
        <h3>More coming</h3>
        <p className="muted">New games are added regularly.</p>
      </div>
    </div>
  );
}
