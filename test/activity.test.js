'use strict';
// witness in Tezcatl (D-activity): the state folded from a snapshot and events (held while a snapshot is
// awaited, old sequences dropped, mirrors' appends folded, runs ended), who counts as this skin's bus, and
// what witness sends as rows of text.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const S = require(path.join(__dirname, '../lib/activity/activity-state.js'));
const L = require(path.join(__dirname, '../lib/activity/activity-log.js'));

const ev = (sequence, o) => Object.assign({ schema: 1, sequence, time: '2026-12-10T08:22:41.015Z', source: 's' }, o);

test('events: activity.<kind> for any kind of the right shape, nothing for others', () => {
  assert.equal(S.messageOf({ kind: 'running' }), 'activity.running');
  assert.equal(S.messageOf({ kind: 'later_kind' }), 'activity.later_kind');
  assert.equal(S.messageOf({ kind: 'Bad.Kind' }), null);
  assert.equal(S.messageOf({}), null);
});

test('state: runs open and end, terminal lines kept to the tail, old sequences dropped', () => {
  const st = S.create({ tail: 2 });
  assert.equal(st.apply(ev(1, { kind: 'running', run_id: 'a', address: 'running:s/process' })), true);
  assert.equal(st.apply(ev(2, { kind: 'terminal', stream: 'stdout', lines: ['x', 'y', 'z'] })), true);
  assert.equal(st.apply(ev(2, { kind: 'terminal', stream: 'stdout', lines: ['again'] })), false);
  assert.equal(st.apply({ kind: 'running' }), false, 'no sequence: not an event');
  let v = st.view();
  assert.deepEqual(v.runs.map((r) => r.run_id), ['a']);
  assert.deepEqual(v.terminal, [{ source: 's', stream: 'stdout', lines: ['y', 'z'] }]);
  st.apply(ev(3, { kind: 'error', run_id: 'a', address: 'error:s/process' }));
  assert.deepEqual(st.view().runs, []);
  assert.equal(st.sequence(), 3);
});

test('state: a snapshot replaces all; events that crossed it are held and applied after it if newer', () => {
  const st = S.create({});
  st.apply(ev(1, { kind: 'running', run_id: 'old' }));
  st.expect();
  assert.equal(st.waiting(), true);
  assert.equal(st.apply(ev(10, { kind: 'running', run_id: 'crossed-before' })), false);
  assert.equal(st.apply(ev(12, { kind: 'running', run_id: 'after' })), false);
  const after = st.load({ sequence: 11, runs: [{ run_id: 'b', sequence: 5 }], terminal: [], mirrors: [], applications: [{ name: 's', state: 'running' }] });
  assert.deepEqual(after.map((e) => e.sequence), [12]);
  assert.equal(st.waiting(), false);
  assert.deepEqual(st.view().runs.map((r) => r.run_id), ['b', 'after']);
  assert.deepEqual(st.view().applications, [{ name: 's', state: 'running' }]);
});

test('state: a mirror is replaced by a reset, grown by an append (capped), and gone', () => {
  const st = S.create({ maxRows: 3 });
  const a = 'matrix:s/t';
  st.apply(ev(1, { kind: 'matrix', address: a, op: 'reset', rows: [1, 2], truncated: 0, sha256: 'h', path: '/p' }));
  st.apply(ev(2, { kind: 'matrix', address: a, op: 'append', rows: [3, 4], truncated: 0, path: '/p' }));
  let m = st.view().mirrors[0];
  assert.deepEqual(m.rows, [2, 3, 4]);
  assert.equal(m.truncated, 1);
  assert.equal(m.op, 'reset');
  assert.equal('sha256' in m, false);
  st.apply(ev(3, { kind: 'matrix', address: a, op: 'gone', rows: [], reason: 'no such file', path: '/p' }));
  st.apply(ev(4, { kind: 'matrix', address: a, op: 'append', rows: [9], truncated: 0, path: '/p' }));
  m = st.view().mirrors[0];
  assert.deepEqual(m.rows, [9], 'an append after gone starts again');
});

test("bus: only an activity_bus among the siblings is this skin's", () => {
  const sib = [{ id: 'b1', role: 'activity_bus' }, { id: 'x', role: 'xterm' }];
  assert.equal(S.fromMyBus({ from: { id: 'b1' } }, sib), true);
  assert.equal(S.fromMyBus({ from: { id: 'x' } }, sib), false);
  assert.equal(S.fromMyBus({ from: { id: 'b1' } }, null), false);
});

test('log: views, runs, terminal lines and mirrors as rows of text', () => {
  const v = { runs: [ev(1, { run_id: 'r1', address: 'running:s/eval' })], applications: [{ name: 's', state: 'running' }, { name: 'u', state: 'exited' }],
    mirrors: [{ address: 'matrix:s/t' }], terminal: [] };
  assert.deepEqual(L.views(v), ['runs', 'terminal', 'matrix:s/t']);
  assert.deepEqual(L.runRows(v).map((r) => [r.id, r.cells.state, r.cells.since]), [['run:r1', 'running', '12-10 08:22:41'], ['app:u', 'exited', '']]);
  assert.deepEqual(L.terminalRows('s', 'stderr', ['a\x1b[31mb'], 7), [{ id: 't7', cells: { source: 's', stream: 'stderr', line: 'a\\x1b[31mb' } }]);
  const rows = [{ id: 1, name: 'x' }, { id: 2, extra: { n: 1 } }, 'plain'];
  assert.deepEqual(L.mirrorColumns(rows).map((c) => c[1]), ['id', 'name', 'extra', 'value']);
  assert.deepEqual(L.mirrorColumns([]).map((c) => c[1]), ['value']);
  assert.deepEqual(L.mirrorRows(rows, 5).map((r) => [r.id, r.cells]),
    [['r5', { 'k:id': '1', 'k:name': 'x' }], ['r6', { 'k:id': '2', 'k:extra': '{"n":1}' }], ['r7', { value: 'plain' }]]);
  assert.match(L.mirrorHead({ path: '/p/t.jsonl', mtime: '2026-12-10T01:02:03Z', read_at: '2026-12-10T01:02:04.5Z', rows: [1], truncated: 2, op: 'reset' }),
    /^\/p\/t\.jsonl · file 12-10 01:02:03 · read 12-10 01:02:04 · 1 rows · 2 earlier left out$/);
  assert.equal(L.mirrorHead({ path: '/p', op: 'gone', reason: 'no such file' }), '/p -- gone: no such file');
});
