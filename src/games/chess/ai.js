// Computer opponent: alpha-beta search with capture search at the end and the usual piece-square
// tables. Levels: easy (looks 1 move ahead, makes mistakes), medium, hard (thinks up to ~2 s).
import { legalMoves, makeMove, inCheck, positionKey } from './engine.js';

const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
// tables are written from White's side with a8 first, the same order as the board
const PST = {
  p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
  kEnd: [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50],
};
const MATE = 100000;
const STOP = Symbol('stop');

/** Score from the side to move's point of view, in hundredths of a pawn. */
export function evaluate(st) {
  const b = st.board;
  let heavy = 0; // non-pawn material, to tell when the endgame starts
  for (const p of b) if (p && !'pPkK'.includes(p)) heavy += VAL[p.toLowerCase()];
  const endgame = heavy <= 2600;
  let score = 0;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const white = p === p.toUpperCase();
    const t = p.toLowerCase();
    const idx = white ? i : i ^ 56; // mirror the table for Black
    const table = t === 'k' && endgame ? PST.kEnd : PST[t];
    const v = VAL[t] + table[idx];
    score += white ? v : -v;
  }
  return st.turn === 'w' ? score : -score;
}

// captures of big pieces by small ones first, so the search can cut more
const order = (moves, first) =>
  moves
    .map((m) => ({
      m,
      k: (first && m.from === first.from && m.to === first.to && m.promo === first.promo ? 1e6 : 0) +
        (m.captured ? 10 * VAL[m.captured.toLowerCase()] - VAL[m.piece.toLowerCase()] + 1000 : 0) + (m.promo ? 800 : 0),
    }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.m);

function quiesce(st, alpha, beta, ctx, qdepth) {
  if (++ctx.nodes % 1024 === 0 && Date.now() > ctx.deadline) throw STOP;
  const stand = evaluate(st);
  if (stand >= beta || qdepth >= 6) return stand;
  if (stand > alpha) alpha = stand;
  const caps = order(legalMoves(st).filter((m) => m.captured || m.promo));
  for (const m of caps) {
    const s = -quiesce(makeMove(st, m, false), -beta, -alpha, ctx, qdepth + 1);
    if (s >= beta) return s;
    if (s > alpha) alpha = s;
  }
  return alpha;
}

function search(st, depth, alpha, beta, ply, ctx) {
  if (++ctx.nodes % 1024 === 0 && Date.now() > ctx.deadline) throw STOP;
  if (st.half >= 100) return 0;
  const moves = legalMoves(st);
  if (!moves.length) return inCheck(st) ? -MATE + ply : 0;
  if (depth <= 0) return quiesce(st, alpha, beta, ctx, 0);
  let best = -Infinity;
  for (const m of order(moves)) {
    const s = -search(makeMove(st, m, false), depth - 1, -beta, -alpha, ply + 1, ctx);
    if (s > best) best = s;
    if (s > alpha) alpha = s;
    if (alpha >= beta) break;
  }
  return best;
}

const LEVELS = {
  easy: { depth: 1, ms: 400, noise: 140 },
  medium: { depth: 3, ms: 1000, noise: 25 },
  hard: { depth: 6, ms: 2000, noise: 0 },
};

/** Picks the computer's move: { from, to, promo } or null when there is none. */
export function chooseMove(st, level = 'medium', rand = Math.random) {
  const cfg = LEVELS[level] || LEVELS.medium;
  const moves = legalMoves(st);
  if (!moves.length) return null;
  if (moves.length === 1) return moves[0];
  const seen = new Set(st.history || []);
  const ctx = { nodes: 0, deadline: Date.now() + cfg.ms };
  let best = moves[0];
  let scored = moves.map((m) => ({ m, s: 0 }));
  for (let depth = 1; depth <= cfg.depth; depth++) {
    try {
      const round = [];
      let alpha = -Infinity;
      for (const m of order(moves, best)) {
        const after = makeMove(st, m, false);
        // aim for a win, not a draw by repeating the same position
        let s = seen.has(positionKey(after)) ? 0 : -search(after, depth - 1, -Infinity, -alpha, 1, ctx);
        s += cfg.noise ? (rand() - 0.5) * 2 * cfg.noise : 0;
        round.push({ m, s });
        if (s > alpha) alpha = s;
      }
      round.sort((a, b) => b.s - a.s);
      scored = round;
      best = round[0].m;
      if (round[0].s > MATE / 2) break; // found a mate
    } catch (e) {
      if (e !== STOP) throw e;
      break; // out of time: keep the last finished depth
    }
  }
  return scored[0].m;
}
