import { useEffect, useState } from 'react';
import { api } from './api.js';
import GameGrid from './components/GameGrid.jsx';
import Gate from './components/Gate.jsx';
import Home from './pages/Home.jsx';
import GamePage from './pages/GamePage.jsx';
import Chat from './pages/Chat.jsx';
import Browser from './pages/Browser.jsx';
import AI from './pages/AI.jsx';
import Account from './pages/Account.jsx';
import { lang, setLang } from './i18n/index.js';
import { LANGUAGES } from './i18n/languages.js';

function useRoute() {
  const read = () => location.hash.replace(/^#/, '') || '/';
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

const nav = [
  { to: '/', label: 'Home' },
  { to: '/games', label: 'Games', match: '/game' },
  { to: '/chat', label: 'Chat' },
  { to: '/browser', label: 'Browser' },
  { to: '/ai', label: 'AI' },
];

export default function App() {
  const route = useRoute();
  const [user, setUser] = useState(undefined); // undefined = loading

  useEffect(() => {
    api.me().then((r) => setUser(r.user)).catch(() => setUser(null));
  }, []);

  if (user === undefined) return <div className="center pad muted">Loading…</div>;

  let page;
  if (route === '/') page = <Home user={user} />;
  else if (route === '/games') page = <><h2 className="section">Games</h2><GameGrid /></>;
  else if (route.startsWith('/game/')) page = <GamePage id={route.slice(6)} user={user} />;
  else if (route === '/chat') page = <Gate user={user} onUser={setUser} what="chat"><Chat user={user} /></Gate>;
  else if (route === '/browser') page = <Gate user={user} onUser={setUser} what="the browser"><Browser /></Gate>;
  else if (route === '/ai') page = <AI user={user} />;
  else if (route === '/account') page = <Account user={user} onUser={setUser} />;
  else page = <Home user={user} />;

  return (
    <>
      <header className="top">
        <a className="logo" href="#/">🎮 Game<span className="grad">Hub</span></a>
        <nav>
          {nav.map((n) => (
            <a key={n.to} href={'#' + n.to} className={(n.match ? route.startsWith(n.match) : route === n.to) ? 'on' : ''}>
              {n.label}
            </a>
          ))}
        </nav>
        <select className="lang" data-noi18n value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language">
          {Object.entries(LANGUAGES).map(([code, name]) => (
            <option key={code} value={code}>{name}</option>
          ))}
        </select>
        <a className="btn small" href="#/account">{user ? `👤 ${user.name}` : 'Log in'}</a>
      </header>
      <main>{page}</main>
      <footer className="foot muted small">
        GameHub · built with React · Browser: Scramjet (AGPL-3.0) · Emoji: Noto by Google (CC BY 4.0) ·{' '}
        <a href="https://github.com/rikthegamer2013-ctrl/gamehub" target="_blank" rel="noreferrer">Source code</a>
      </footer>
    </>
  );
}
