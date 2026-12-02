// Run with: node test.js
const assert = require('assert');
const { computeStats, formatCompleted, formatDuration } = require('./docs/logic.js');

const H = 3600000;
const t0 = new Date(2026, 10, 30, 8, 0).getTime(); // Mon 30 Nov 2026 08:00 local
const at = (h) => new Date(t0 + h * H).toISOString();
const IP = { id: 'ip', name: 'In Progress' };
const TODO = { id: 'todo', name: 'Todo' };
const DONE = { id: 'done', name: 'Complete CW49' };
const move = (h, from, to) => ({ type: 'updateCard', date: at(h), data: { listBefore: from, listAfter: to } });
const complete = (h, on) => ({ type: 'updateCard', date: at(h), data: { card: { dueComplete: on }, old: { dueComplete: !on } } });
const base = { trackedIds: ['ip'], trackedNames: ['in progress'] };

// Two separate stays, completed, actions supplied newest-first like the API returns them.
let s = computeStats([
  complete(54, true),
  move(54, IP, DONE),
  move(50, TODO, IP),
  move(5, IP, TODO),
  move(2, TODO, IP),
  { type: 'createCard', date: at(0), data: { list: TODO } }
], { ...base, currentListId: 'done', dueComplete: true, now: t0 + 100 * H });
assert.strictEqual(s.inProgressMs, 7 * H);
assert.strictEqual(s.runningSince, null);
assert.strictEqual(formatCompleted(s.completedAt), 'Wed 12/2');

// Still in progress: counts up to now.
s = computeStats([{ type: 'createCard', date: at(0), data: { list: TODO } }, move(1, TODO, IP)],
  { ...base, currentListId: 'ip', dueComplete: false, now: t0 + 4 * H });
assert.strictEqual(s.inProgressMs, 3 * H);
assert.strictEqual(s.runningSince, t0 + 1 * H);
assert.strictEqual(s.completedAt, null);

// Created directly in In Progress.
s = computeStats([{ type: 'createCard', date: at(0), data: { list: IP } }, move(2, IP, DONE)],
  { ...base, currentListId: 'done', dueComplete: false, now: t0 + 9 * H });
assert.strictEqual(s.inProgressMs, 2 * H);

// Marked complete, then un-marked: no completion date.
s = computeStats([complete(1, true), complete(2, false)],
  { ...base, currentListId: 'todo', dueComplete: false, now: t0 + 9 * H });
assert.strictEqual(s.completedAt, null);

// Re-completed later: the latest tick wins.
s = computeStats([complete(1, true), complete(2, false), complete(30, true)],
  { ...base, currentListId: 'todo', dueComplete: true, now: t0 + 40 * H });
assert.strictEqual(formatCompleted(s.completedAt), 'Tue 12/1');

// List since renamed: matched by its id even though the name in history differs.
s = computeStats([move(0, TODO, { id: 'ip', name: 'Doing' }), move(3, { id: 'ip', name: 'Doing' }, TODO)],
  { ...base, currentListId: 'todo', dueComplete: false, now: t0 + 9 * H });
assert.strictEqual(s.inProgressMs, 3 * H);

// History says "in progress" but the card is elsewhere now: the open stay is not counted.
s = computeStats([move(0, TODO, IP)], { ...base, currentListId: 'todo', dueComplete: false, now: t0 + 9 * H });
assert.strictEqual(s.inProgressMs, 0);

// Never in progress.
s = computeStats([{ type: 'createCard', date: at(0), data: { list: TODO } }],
  { ...base, currentListId: 'todo', dueComplete: false, now: t0 + 9 * H });
assert.strictEqual(s.inProgressMs, 0);

assert.strictEqual(formatDuration(20000), '<1m');
assert.strictEqual(formatDuration(45 * 60000), '45m');
assert.strictEqual(formatDuration(3 * H + 20 * 60000), '3h 20m');
assert.strictEqual(formatDuration(52 * H), '2d 4h');

console.log('all tests passed');

// Card moved in from the Trello Inbox straight into In Progress.
s = computeStats([{ type: 'moveInboxCardToBoard', date: at(0), data: { list: IP } }, move(6, IP, DONE)],
  { ...base, currentListId: 'done', dueComplete: false, now: t0 + 9 * H });
assert.strictEqual(s.inProgressMs, 6 * H);
console.log('inbox test passed');
