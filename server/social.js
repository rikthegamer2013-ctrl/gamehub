// Friends, blocking and direct messages. You can only message someone after both of you agreed.
import crypto from 'node:crypto';
import { db, save, userKey } from './db.js';

const MAX_FRIENDS = 200;
const MAX_PENDING = 50;
const KEEP = 200; // messages kept per conversation

db.social ??= {};
db.dms ??= {};

const nameOf = (key) => db.users[key]?.name;
const rec = (key) => (db.social[key] ??= { friends: [], incoming: [], blocked: [], unread: {} });
const has = (list, v) => list.includes(v);
const drop = (list, v) => {
  const i = list.indexOf(v);
  if (i >= 0) list.splice(i, 1);
};
const convo = (a, b) => [a, b].sort().join('|');

export function socialState(key) {
  const me = rec(key);
  const names = (list) => list.map(nameOf).filter(Boolean).sort();
  const unread = {};
  for (const [k, n] of Object.entries(me.unread)) if (nameOf(k)) unread[nameOf(k)] = n;
  return {
    type: 'social',
    friends: names(me.friends),
    incoming: names(me.incoming),
    outgoing: names(Object.keys(db.social).filter((k) => has(db.social[k].incoming, key))),
    blocked: names(me.blocked),
    unread,
  };
}

/** Handles one message from a logged-in socket. send(userName, obj) reaches all of that user's tabs. */
export function handleSocial(user, m, send, limited) {
  const me = userKey(user);
  const refresh = (key) => nameOf(key) && send(nameOf(key), socialState(key));
  const fail = (error) => send(user, { type: 'error', error });
  const target = typeof (m.user ?? m.to ?? m.with) === 'string' ? userKey(String(m.user ?? m.to ?? m.with).slice(0, 20)) : '';
  if (!Object.hasOwn(db.users, target) || target === me) return fail('No player with that name.');
  const mine = rec(me);
  const theirs = rec(target);

  const befriend = () => {
    drop(mine.incoming, target);
    drop(theirs.incoming, me);
    if (!has(mine.friends, target)) mine.friends.push(target);
    if (!has(theirs.friends, me)) theirs.friends.push(me);
  };
  const separate = () => {
    drop(mine.friends, target);
    drop(theirs.friends, me);
    drop(mine.incoming, target);
    drop(theirs.incoming, me);
    delete mine.unread[target];
    delete theirs.unread[me];
  };

  if (m.type === 'friend') {
    switch (m.action) {
      case 'request':
        if (limited('friendreq:' + me, 10, 60_000)) return fail('You are sending too fast.');
        if (has(mine.blocked, target)) return fail('Unblock this player first.');
        if (has(mine.friends, target)) return;
        if (mine.friends.length >= MAX_FRIENDS) return fail('Your friends list is full.');
        if (has(mine.incoming, target)) befriend(); // they had already asked
        // someone who blocked you is never told, and never sees the request
        else if (!has(theirs.blocked, me) && !has(theirs.incoming, me) && theirs.incoming.length < MAX_PENDING) theirs.incoming.push(me);
        send(user, { type: 'note', text: 'Friend request sent.' });
        break;
      case 'accept':
        if (!has(mine.incoming, target)) return;
        befriend();
        break;
      case 'decline':
        drop(mine.incoming, target);
        break;
      case 'remove':
        separate();
        break;
      case 'block':
        separate();
        if (!has(mine.blocked, target)) mine.blocked.push(target);
        break;
      case 'unblock':
        drop(mine.blocked, target);
        break;
      default:
        return;
    }
    save();
    refresh(me);
    refresh(target);
    return;
  }

  // direct messages: friends only
  if (!has(mine.friends, target)) return fail('You can only message friends.');
  const id = convo(me, target);
  if (m.type === 'dmopen') {
    delete mine.unread[target];
    save();
    send(user, { type: 'dmhistory', with: nameOf(target), messages: (db.dms[id] || []).slice(-100) });
    refresh(me);
  } else if (m.type === 'dm' && typeof m.text === 'string') {
    if (limited('dm:' + me, 5, 5000)) return fail('You are sending too fast.');
    const text = m.text.replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!text) return;
    const msg = { id: crypto.randomUUID(), user, text, ts: Date.now() };
    const list = (db.dms[id] ??= []);
    list.push(msg);
    if (list.length > KEEP) list.splice(0, list.length - KEEP);
    theirs.unread[me] = Math.min(99, (theirs.unread[me] || 0) + 1);
    save();
    send(user, { type: 'dm', with: nameOf(target), message: msg });
    send(nameOf(target), { type: 'dm', with: user, message: msg });
    refresh(target);
  }
}
