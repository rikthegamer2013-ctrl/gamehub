// Knockout cup: your matches are played, the others are simulated from squad ratings. Pure JS.
import { TEAMS, teamById } from './teams.js';

const ROUND_NAMES = { 16: 'Round of 16', 8: 'Quarter-finals', 4: 'Semi-finals', 2: 'Final' };
export const roundName = (teamsLeft) => ROUND_NAMES[teamsLeft] || `Last ${teamsLeft}`;

const shuffle = (a, rnd) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const pair = (ids) => {
  const out = [];
  for (let i = 0; i < ids.length; i += 2) out.push({ a: ids[i], b: ids[i + 1], score: null, pens: null, winner: null });
  return out;
};

export function createCup(size, teamId, rnd = Math.random) {
  const others = shuffle(TEAMS.filter((t) => t.id !== teamId).map((t) => t.id), rnd).slice(0, size - 1);
  const ids = shuffle([teamId, ...others], rnd);
  return { size, teamId, rounds: [pair(ids)], champion: null, out: false };
}

function poisson(mean, rnd) {
  const L = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rnd();
  } while (p > L && k < 12);
  return k - 1;
}

export function simulate(aId, bId, rnd = Math.random) {
  const diff = teamById(aId).rating - teamById(bId).rating;
  const score = [poisson(Math.max(0.35, 1.35 + diff * 0.13), rnd), poisson(Math.max(0.35, 1.35 - diff * 0.13), rnd)];
  let pens = null;
  if (score[0] === score[1]) {
    const w = rnd() < 0.5 + diff * 0.02 ? 0 : 1;
    const lose = 2 + Math.floor(rnd() * 3);
    pens = w === 0 ? [lose + 1, lose] : [lose, lose + 1];
  }
  return { score, pens };
}

const winnerOf = (g) => (g.score[0] !== g.score[1] ? (g.score[0] > g.score[1] ? g.a : g.b) : g.pens[0] > g.pens[1] ? g.a : g.b);

export const myGame = (cup) => (cup.champion || cup.out ? null : cup.rounds.at(-1).find((g) => (g.a === cup.teamId || g.b === cup.teamId) && !g.score) || null);

/** Record the player's result (score/pens given as [mine, theirs]), then finish the round. */
export function playRound(cup, mine, minePens, rnd = Math.random) {
  const next = structuredClone(cup);
  const round = next.rounds.at(-1);
  for (const g of round) {
    if (g.score) continue;
    if (g.a === next.teamId || g.b === next.teamId) {
      const flip = g.b === next.teamId;
      g.score = flip ? [mine[1], mine[0]] : [...mine];
      g.pens = minePens ? (flip ? [minePens[1], minePens[0]] : [...minePens]) : null;
    } else Object.assign(g, simulate(g.a, g.b, rnd));
    g.winner = winnerOf(g);
  }
  advance(next, rnd);
  return next;
}

function advance(cup, rnd) {
  for (;;) {
    const winners = cup.rounds.at(-1).map((g) => g.winner);
    if (!winners.includes(cup.teamId)) cup.out = true;
    if (winners.length === 1) {
      cup.champion = winners[0];
      return;
    }
    cup.rounds.push(pair(winners));
    if (!cup.out) return;
    // you are out: play the rest of the cup to find a champion
    for (const g of cup.rounds.at(-1)) {
      Object.assign(g, simulate(g.a, g.b, rnd));
      g.winner = winnerOf(g);
    }
  }
}
