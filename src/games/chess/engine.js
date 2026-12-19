// Chess rules. Pure JavaScript with no browser parts, so the server (server/chess.js) uses the same
// file to check online moves.
// Board: 64 squares, index 0 = a8 ... 7 = h8, 56 = a1 ... 63 = h1. Pieces: 'PNBRQK' white,
// 'pnbrqk' black, '' empty.

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const FILES = 'abcdefgh';
export const sqName = (i) => FILES[i & 7] + (8 - (i >> 3));
export const sqIndex = (name) => (8 - Number(name[1])) * 8 + FILES.indexOf(name[0]);
export const isWhite = (p) => p !== '' && p === p.toUpperCase();
export const colorOf = (p) => (p === '' ? null : isWhite(p) ? 'w' : 'b');
const typeOf = (p) => p.toLowerCase();

const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const ROOK = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const BISHOP = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const at = (r, f) => (r >= 0 && r < 8 && f >= 0 && f < 8 ? r * 8 + f : -1);

export function fromFen(fen = START_FEN) {
  const [placement, turn, castle, ep, half, full] = fen.trim().split(/\s+/);
  const board = [];
  for (const ch of placement.replace(/\//g, '')) {
    if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) board.push('');
    else board.push(ch);
  }
  if (board.length !== 64) throw new Error('bad FEN');
  const st = {
    board,
    turn: turn === 'b' ? 'b' : 'w',
    castling: { K: castle.includes('K'), Q: castle.includes('Q'), k: castle.includes('k'), q: castle.includes('q') },
    ep: ep && ep !== '-' ? sqIndex(ep) : -1,
    half: Number(half) || 0,
    full: Number(full) || 1,
    history: [],
  };
  st.history = [positionKey(st)];
  return st;
}

export function toFen(st) {
  let out = '';
  for (let r = 0; r < 8; r++) {
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = st.board[r * 8 + f];
      if (!p) empty++;
      else {
        if (empty) out += empty;
        empty = 0;
        out += p;
      }
    }
    if (empty) out += empty;
    if (r < 7) out += '/';
  }
  const c = st.castling;
  const castle = (c.K ? 'K' : '') + (c.Q ? 'Q' : '') + (c.k ? 'k' : '') + (c.q ? 'q' : '') || '-';
  return `${out} ${st.turn} ${castle} ${st.ep >= 0 ? sqName(st.ep) : '-'} ${st.half} ${st.full}`;
}

// what counts for "the same position" in the threefold-repetition rule
export function positionKey(st) {
  const c = st.castling;
  return st.board.map((p) => p || '.').join('') + st.turn + (c.K ? 'K' : '') + (c.Q ? 'Q' : '') + (c.k ? 'k' : '') + (c.q ? 'q' : '') + st.ep;
}

/** Is square `sq` attacked by side `by` ('w' or 'b')? */
export function attacked(board, sq, by) {
  const r = sq >> 3;
  const f = sq & 7;
  const own = (p, t) => p !== '' && colorOf(p) === by && typeOf(p) === t;
  // pawns: a white pawn attacks upwards (towards row 0)
  const pr = by === 'w' ? r + 1 : r - 1;
  for (const df of [-1, 1]) {
    const i = at(pr, f + df);
    if (i >= 0 && own(board[i], 'p')) return true;
  }
  for (const [dr, df] of KNIGHT) {
    const i = at(r + dr, f + df);
    if (i >= 0 && own(board[i], 'n')) return true;
  }
  for (const [dr, df] of KING) {
    const i = at(r + dr, f + df);
    if (i >= 0 && own(board[i], 'k')) return true;
  }
  for (const [dirs, kinds] of [[ROOK, 'rq'], [BISHOP, 'bq']]) {
    for (const [dr, df] of dirs) {
      let rr = r + dr;
      let ff = f + df;
      while (rr >= 0 && rr < 8 && ff >= 0 && ff < 8) {
        const p = board[rr * 8 + ff];
        if (p !== '') {
          if (colorOf(p) === by && kinds.includes(typeOf(p))) return true;
          break;
        }
        rr += dr;
        ff += df;
      }
    }
  }
  return false;
}

export const kingSquare = (board, color) => board.indexOf(color === 'w' ? 'K' : 'k');
export const inCheck = (st, color = st.turn) => {
  const k = kingSquare(st.board, color);
  return k >= 0 && attacked(st.board, k, color === 'w' ? 'b' : 'w');
};

/** Moves that follow the piece rules, before checking whether they leave the king in check. */
function pseudoMoves(st) {
  const { board, turn } = st;
  const enemy = turn === 'w' ? 'b' : 'w';
  const moves = [];
  const add = (from, to, extra) => moves.push({ from, to, piece: board[from], captured: board[to], ...extra });
  for (let from = 0; from < 64; from++) {
    const p = board[from];
    if (!p || colorOf(p) !== turn) continue;
    const r = from >> 3;
    const f = from & 7;
    const t = typeOf(p);
    if (t === 'p') {
      const dir = turn === 'w' ? -1 : 1;
      const startRow = turn === 'w' ? 6 : 1;
      const lastRow = turn === 'w' ? 0 : 7;
      const pushPromo = (to, extra = {}) => {
        if (to >> 3 === lastRow) for (const pr of 'qrbn') add(from, to, { ...extra, promo: turn === 'w' ? pr.toUpperCase() : pr });
        else add(from, to, extra);
      };
      const one = at(r + dir, f);
      if (one >= 0 && board[one] === '') {
        pushPromo(one);
        const two = at(r + 2 * dir, f);
        if (r === startRow && board[two] === '') add(from, two, { double: true });
      }
      for (const df of [-1, 1]) {
        const to = at(r + dir, f + df);
        if (to < 0) continue;
        if (board[to] !== '' && colorOf(board[to]) === enemy) pushPromo(to);
        else if (to === st.ep && board[to] === '') add(from, to, { ep: true, captured: turn === 'w' ? 'p' : 'P' });
      }
    } else if (t === 'n' || t === 'k') {
      for (const [dr, df] of t === 'n' ? KNIGHT : KING) {
        const to = at(r + dr, f + df);
        if (to >= 0 && colorOf(board[to]) !== turn) add(from, to);
      }
      if (t === 'k') {
        // castling: king and rook unmoved (the rights say so), squares between empty, and the king
        // not in check, not crossing or landing on an attacked square
        const c = st.castling;
        const home = turn === 'w' ? 60 : 4;
        if (from === home && !attacked(board, home, enemy)) {
          const rook = turn === 'w' ? 'R' : 'r';
          if ((turn === 'w' ? c.K : c.k) && board[home + 3] === rook && board[home + 1] === '' && board[home + 2] === '' &&
            !attacked(board, home + 1, enemy) && !attacked(board, home + 2, enemy)) add(from, home + 2, { castle: 'k' });
          if ((turn === 'w' ? c.Q : c.q) && board[home - 4] === rook && board[home - 1] === '' && board[home - 2] === '' && board[home - 3] === '' &&
            !attacked(board, home - 1, enemy) && !attacked(board, home - 2, enemy)) add(from, home - 2, { castle: 'q' });
        }
      }
    } else {
      const dirs = t === 'r' ? ROOK : t === 'b' ? BISHOP : [...ROOK, ...BISHOP];
      for (const [dr, df] of dirs) {
        let rr = r + dr;
        let ff = f + df;
        while (rr >= 0 && rr < 8 && ff >= 0 && ff < 8) {
          const to = rr * 8 + ff;
          if (board[to] === '') add(from, to);
          else {
            if (colorOf(board[to]) === enemy) add(from, to);
            break;
          }
          rr += dr;
          ff += df;
        }
      }
    }
  }
  return moves;
}

/** Plays a move and returns the new position. `track` keeps the repetition history (off in the AI). */
export function makeMove(st, m, track = true) {
  const board = st.board.slice();
  const white = st.turn === 'w';
  let piece = board[m.from];
  board[m.from] = '';
  if (m.ep) board[m.to + (white ? 8 : -8)] = '';
  if (m.promo) piece = white ? m.promo.toUpperCase() : m.promo.toLowerCase();
  board[m.to] = piece;
  if (m.castle === 'k') {
    board[m.to - 1] = board[m.to + 1];
    board[m.to + 1] = '';
  } else if (m.castle === 'q') {
    board[m.to + 1] = board[m.to - 2];
    board[m.to - 2] = '';
  }
  const c = { ...st.castling };
  const t = typeOf(m.piece);
  if (t === 'k') {
    if (white) c.K = c.Q = false;
    else c.k = c.q = false;
  }
  for (const sq of [m.from, m.to]) {
    if (sq === 63) c.K = false;
    if (sq === 56) c.Q = false;
    if (sq === 7) c.k = false;
    if (sq === 0) c.q = false;
  }
  const next = {
    board,
    turn: white ? 'b' : 'w',
    castling: c,
    ep: m.double ? (m.from + m.to) / 2 : -1,
    half: t === 'p' || m.captured ? 0 : st.half + 1,
    full: white ? st.full : st.full + 1,
    history: st.history,
  };
  if (track) next.history = [...(st.history || []), positionKey(next)];
  return next;
}

/** All legal moves for the side to move. */
export function legalMoves(st) {
  const me = st.turn;
  const enemy = me === 'w' ? 'b' : 'w';
  return pseudoMoves(st).filter((m) => {
    const after = makeMove(st, m, false);
    return !attacked(after.board, kingSquare(after.board, me), enemy);
  });
}

function insufficient(board) {
  const rest = [];
  for (let i = 0; i < 64; i++) if (board[i] && typeOf(board[i]) !== 'k') rest.push([typeOf(board[i]), i]);
  if (rest.length === 0) return true;
  if (rest.length === 1 && (rest[0][0] === 'n' || rest[0][0] === 'b')) return true;
  if (rest.every(([t]) => t === 'b')) {
    const shade = (i) => ((i >> 3) + (i & 7)) % 2;
    return rest.every(([, i]) => shade(i) === shade(rest[0][1]));
  }
  return false;
}

/**
 * Game state: { over, result: '1-0' | '0-1' | '1/2-1/2' | null, reason, check }
 * reason: checkmate, stalemate, fifty, repetition, material
 */
export function status(st) {
  const check = inCheck(st);
  const moves = legalMoves(st);
  if (!moves.length) {
    if (check) return { over: true, result: st.turn === 'w' ? '0-1' : '1-0', reason: 'checkmate', check };
    return { over: true, result: '1/2-1/2', reason: 'stalemate', check };
  }
  if (insufficient(st.board)) return { over: true, result: '1/2-1/2', reason: 'material', check };
  if (st.half >= 100) return { over: true, result: '1/2-1/2', reason: 'fifty', check };
  const key = st.history?.[st.history.length - 1];
  if (key && st.history.filter((k) => k === key).length >= 3) return { over: true, result: '1/2-1/2', reason: 'repetition', check };
  return { over: false, result: null, reason: '', check };
}

/** Standard notation for a legal move, e.g. Nf3, exd5, O-O, e8=Q+, Qh7#. */
export function san(st, m) {
  let s;
  if (m.castle) s = m.castle === 'k' ? 'O-O' : 'O-O-O';
  else {
    const t = typeOf(m.piece);
    const capture = !!m.captured;
    if (t === 'p') {
      s = (capture ? FILES[m.from & 7] + 'x' : '') + sqName(m.to);
      if (m.promo) s += '=' + m.promo.toUpperCase();
    } else {
      const twins = legalMoves(st).filter((o) => o.to === m.to && o.from !== m.from && o.piece === m.piece);
      let dis = '';
      if (twins.length) {
        if (!twins.some((o) => (o.from & 7) === (m.from & 7))) dis = FILES[m.from & 7];
        else if (!twins.some((o) => o.from >> 3 === m.from >> 3)) dis = String(8 - (m.from >> 3));
        else dis = sqName(m.from);
      }
      s = t.toUpperCase() + dis + (capture ? 'x' : '') + sqName(m.to);
    }
  }
  const after = makeMove(st, m, false);
  if (inCheck(after)) s += legalMoves(after).length ? '+' : '#';
  return s;
}

/** Finds the legal move from → to (with promotion piece if needed), or null. */
export function findMove(st, from, to, promo) {
  const list = legalMoves(st).filter((m) => m.from === from && m.to === to);
  if (!list.length) return null;
  if (list.length === 1) return list[0];
  const want = String(promo || 'q').toLowerCase();
  return list.find((m) => m.promo && m.promo.toLowerCase() === want) || null;
}
