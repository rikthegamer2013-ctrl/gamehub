// Tiny JSON-file "database". Good enough for a small community site.
// Swap for SQLite/Postgres if the site grows large.
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('data');
const file = path.join(dir, 'db.json');

export const db = { users: {}, sessions: {}, messages: [], scores: {} };

try {
  Object.assign(db, JSON.parse(fs.readFileSync(file, 'utf8')));
} catch {
  /* first run */
}

let timer = null;
export function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    fs.mkdirSync(dir, { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, file);
  }, 200);
}

export function flushSync() {
  if (timer) clearTimeout(timer);
  timer = null;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(db));
}

// Usernames are keyed with a prefix so names like "__proto__" are harmless.
export const userKey = (name) => 'u_' + name.toLowerCase();
