// To add a game: create src/games/yourgame.jsx (default-export a React component
// that receives `onScore(number)` and `user` props), then add one line below.
// Set wide: true for games that need the full page width.
// Big games are loaded only when someone opens them (lazy), so the home page stays small.
import { lazy } from 'react';
import Snake from './snake.jsx';
import TicTacToe from './tictactoe.jsx';

const Racer = lazy(() => import('./racer/Racer.jsx'));
const Football = lazy(() => import('./football/Football.jsx'));
const Fps = lazy(() => import('./fps/Fps.jsx'));
const Chess = lazy(() => import('./chess/Chess.jsx'));

export const games = [
  { id: 'fps', title: 'Arena Five', emoji: '🎯', color: '#7c5cff', desc: 'First-person shooter: 5 characters, free-for-all and team deathmatch.', wide: true, Component: Fps },
  { id: 'football', title: 'Street Legends 11', emoji: '⚽', color: '#35b85a', desc: '11-a-side 3D football: kick off, tournament, online 1v1.', wide: true, Component: Football },
  { id: 'racer', title: 'Turbo GP', emoji: '🏎️', color: '#ff3b3b', desc: 'Arcade F1 racing: 20 tracks, pit stops, turbo, multiplayer.', wide: true, Component: Racer },
  { id: 'chess', title: 'Chess', emoji: '♟️', color: '#c9a36b', desc: 'Play the computer (3 levels), a friend on the same device, or online.', wide: true, Component: Chess },
  { id: 'snake', title: 'Snake', emoji: '🐍', color: '#38d98a', desc: 'Eat, grow, don\'t crash.', Component: Snake },
  { id: 'tictactoe', title: 'Tic-Tac-Toe', emoji: '❌', color: '#ff9f43', desc: 'Beat the computer. Hard mode is unbeatable.', Component: TicTacToe },
];
