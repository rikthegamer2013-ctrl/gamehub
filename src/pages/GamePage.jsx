import { Component, Suspense, useEffect, useState } from 'react';
import { games } from '../games/index.js';
import { api } from '../api.js';

// If a game's file can't be downloaded (bad connection, or the site was updated meanwhile),
// show a message with a reload button instead of a blank page.
class GameError extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card game-loading">
        <p>Couldn't load the game. Check your connection and try again.</p>
        <button className="btn primary" onClick={() => location.reload()}>Try again</button>
      </div>
    );
  }
}

export default function GamePage({ id, user }) {
  const game = games.find((g) => g.id === id);
  const [board, setBoard] = useState([]);
  const [saved, setSaved] = useState('');

  const load = () => api.scores(id).then((r) => setBoard(r.scores)).catch(() => {});
  useEffect(() => {
    setSaved('');
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!game) {
    return (
      <div className="gate">
        <h2>Game not found</h2>
        <a className="btn primary" href="#/">Back home</a>
      </div>
    );
  }

  const onScore = async (score) => {
    if (!user) return setSaved('Log in to save your score to the leaderboard.');
    try {
      await api.submitScore(id, score);
      setSaved(`Score ${score} sent to the leaderboard.`);
      load();
    } catch (e) {
      setSaved(e.message);
    }
  };

  const Game = game.Component;
  return (
    <div className={`game-page${game.wide ? ' wide' : ''}`}>
      <div>
        <h1>{game.emoji} {game.title}</h1>
        <p className="muted">{game.desc}</p>
        <GameError key={id}>
          <Suspense fallback={<div className="card game-loading"><p className="muted">Loading the game…</p></div>}>
            <Game onScore={onScore} user={user} />
          </Suspense>
        </GameError>
        {saved && <p className="muted small">{saved}</p>}
      </div>
      <aside className="card">
        <b>🏆 Top players</b>
        {board.length === 0 ? (
          <p className="muted small">No scores yet. Be the first!</p>
        ) : (
          <ol className="board">
            {board.map((s) => (
              <li key={s.user}>
                <span>{s.user}</span>
                <b>{s.score}</b>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  );
}

