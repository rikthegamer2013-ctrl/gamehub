import { games } from '../games/index.js';
import GameGrid from '../components/GameGrid.jsx';

const features = [
  { to: '#/chat', icon: '💬', title: 'Chat', text: 'Talk with other players in the live lobby.', login: true },
  { to: '#/browser', icon: '🌐', title: 'Browser', text: 'Open websites through the server, so they see its address, not yours.', login: true },
  { to: '#/ai', icon: '🤖', title: 'AI assistant', text: 'Ask for tips, strategy or ideas. Runs remotely, nothing heavy on your device.' },
  { to: '#/account', icon: '👤', title: 'Account', text: 'Username + password only. No email needed.', login: false },
];

export default function Home({ user }) {
  return (
    <>
      <section className="hero">
        <h1>Play. Chat. Browse. <span className="grad">Ask.</span></h1>
        <p>Free browser games, a live chat, a private browser and an AI assistant, all in one place.</p>
        <div className="row">
          <a className="btn primary big" href={`#/game/${games[0].id}`}>▶ Play now</a>
          {!user && <a className="btn big" href="#/account">Create account</a>}
        </div>
      </section>

      <h2 className="section">Games</h2>
      <GameGrid />

      <h2 className="section">How to get to everything</h2>
      <div className="grid">
        {features.map((f) => (
          <a key={f.to} className="card feature" href={f.to}>
            <div className="icon">{f.icon}</div>
            <h3>{f.title}</h3>
            <p className="muted">{f.text}</p>
            <span className="tag">{f.login ? (user ? 'Unlocked ✓' : '🔒 Log in required') : 'Open'}</span>
          </a>
        ))}
      </div>
      <ol className="steps card">
        <li><b>Play</b> any game right away, no account needed.</li>
        <li><b>Create an account</b> (top right) to unlock chat, browser and AI, and to save scores.</li>
        <li><b>Use the menu bar</b> at the top to jump between Games, Chat, Browser and AI.</li>
      </ol>
    </>
  );
}
