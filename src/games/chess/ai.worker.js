// Runs the computer's thinking off the main thread, so the board stays smooth on slow tablets.
import { chooseMove } from './ai.js';

self.onmessage = (e) => {
  const { id, st, level } = e.data;
  try {
    const m = chooseMove(st, level);
    self.postMessage({ id, move: m && { from: m.from, to: m.to, promo: m.promo || null } });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
