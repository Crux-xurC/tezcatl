'use strict';
// lib/skin/locate-commands.js: the `panel locate ...` lines (D-panel-locate) -- a work's terminals in one
// line of the skin, one shown and the others made small
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../lib/skin/locate-commands.js');
const F = require('../lib/skin/frame-layout.js');

const LIST = {
  version: 1, work: 'lean',
  steps: [
    { n: 1, target: 'a', msg: 'start a' },
    { n: 2, target: 'b', msg: 'check b' },
    { n: 4, target: 'a', msg: 'finish' },
    { n: 3, target: 'c', msg: '' },
  ],
  targets: {
    a: { cmd: ['witness', 'pane', 'lean', 'a'] },
    b: { cmd: ['witness', 'pane', 'lean', 'b'] },
    c: { cmd: ['witness', 'pane', 'lean', 'c'] },
  },
};

test('parse: open <path> [<line>], pickup <n>, sync, alone; another line is not ours', () => {
  assert.equal(L.parse('skin add xterm'), null);
  assert.equal(L.parse('panels'), null);
  assert.equal(L.parse('panel').error, L.USAGE);
  assert.equal(L.parse('panel warp 3').error, L.USAGE);
  assert.deepEqual(L.parse('panel locate'), { cmd: 'show' });
  assert.deepEqual(L.parse(' panel  locate open /w/lean.json '), { cmd: 'open', path: 'w/lean.json', line: null });
  assert.deepEqual(L.parse('panel locate open ~work/l.json 2', (a) => ({ path: a })), { cmd: 'open', path: '~work/l.json', line: 2 });
  assert.match(L.parse('panel locate open x.json two').error, /the line is a number/);
  assert.match(L.parse('panel locate open').error, /one path/);
  assert.match(L.parse('panel locate open bad', () => ({ error: 'outside the FS root' })).error, /outside the FS root/);
  assert.deepEqual(L.parse('panel locate pickup 3'), { cmd: 'pickup', n: 3 });
  assert.match(L.parse('panel locate pickup 0').error, /pickup <n>/);
  assert.match(L.parse('panel locate pickup').error, /pickup <n>/);
  assert.deepEqual(L.parse('panel locate sync'), { cmd: 'sync' });
  assert.equal(L.parse('panel locate sync now').error, L.USAGE);
});

test('check: what witness locate prints; the steps by number, the targets in the order of their first step', () => {
  const c = L.check(JSON.stringify(LIST));
  assert.equal(c.error, undefined);
  assert.deepEqual(c.list.steps.map((s) => s.n), [1, 2, 3, 4]);
  assert.deepEqual(c.list.order, ['a', 'b', 'c']);
  assert.deepEqual(c.list.targets.b.cmd, ['witness', 'pane', 'lean', 'b']);
  assert.equal(L.bandText(c.list, 'a'), 'a (1, 4)');
});

test('check: what is refused, and why', () => {
  const bad = (f) => { const d = JSON.parse(JSON.stringify(LIST)); f(d); return L.check(JSON.stringify(d)).error; };
  assert.match(L.check('{').error, /not JSON/);
  assert.match(L.check('[]').error, /not a JSON object/);
  assert.match(bad((d) => { d.version = 2; }), /"version" 2 is not known/);
  assert.match(bad((d) => { d.work = 'a.b'; }), /"work" must be a name/);
  assert.match(bad((d) => { d.targets.a.cmd = []; }), /target a: "cmd" must be a non-empty array/);
  assert.match(bad((d) => { d.targets.a.cmd = ['witness', 'pane', '/my works/l.json', 'a']; }), /has a blank/);
  assert.match(bad((d) => { d.steps = []; }), /"steps" must be a non-empty array/);
  assert.match(bad((d) => { d.steps[1].n = 1; }), /step 1 is there twice/);
  assert.match(bad((d) => { d.steps[0].target = 'z'; }), /step 1: no target "z"/);
  assert.match(bad((d) => { d.steps[0].n = 1.5; }), /integer ≥ 1/);
  assert.equal(bad((d) => { delete d.version; }), undefined);
});

// a skin with one line: x (a bare panel), then the list's terminals a, b, c as blocks
function skin() {
  let s = F.create('B');
  s.columns[1].push({ id: 'x', panel: 'tree', ratio: 1, block: null });
  ['a', 'b', 'c'].forEach((t) => s.columns[0].push({ id: 'p' + t, panel: 'xterm', ratio: 1, block: { text: t } }));
  s.focus = { col: 2, row: 1 };
  return s;
}

test('pick: step n\'s terminal back to its size and focused, every other one of the list small (its band)', () => {
  const list = L.check(JSON.stringify(LIST)).list;
  const ids = { a: 'pa', b: 'pb', c: 'pc' };
  let s = skin();
  let r = L.pick(s, list, ids, 3, F.find);
  assert.equal(r.id, 'pc');
  assert.deepEqual(r.place, { col: 1, row: 3 });
  assert.deepEqual(r.state.focus, { col: 1, row: 3 });
  assert.deepEqual(r.state.columns[0].map((p) => p.block.min || null), ['band', 'band', null]);
  assert.equal(r.state.columns[0][0].block.text, 'a');          // the band's text stays
  assert.equal(r.state.columns[1][0].block, null);              // not of the list: untouched
  assert.equal(s.columns[0][0].block.min, undefined);           // the state given is not changed
  // step 4 is a's too
  r = L.pick(r.state, list, ids, 4, F.find);
  assert.deepEqual(r.state.columns[0].map((p) => p.block.min || null), [null, 'band', 'band']);
  assert.deepEqual(r.missing, []);
});

test('pick: a step not in the list; a terminal closed', () => {
  const list = L.check(JSON.stringify(LIST)).list;
  const s = skin();
  assert.match(L.pick(s, list, { a: 'pa', b: 'pb', c: 'pc' }, 5, F.find).error, /no step 5 in the list \(1, 2, 3, 4\)/);
  assert.match(L.pick(s, list, { a: 'pa', b: 'pb' }, 3, F.find).error, /step 3 ── c is not open here/);
  const r = L.pick(s, list, { a: 'pa', c: 'gone' }, 1, F.find);
  assert.deepEqual(r.missing, ['b', 'c']);
});

// wire: open adds an xterm per target in the line, with its command and its band; pickup; sync; show
test('wire: open, pickup, open again, sync, show', async () => {
  let state = F.create('B');
  state.focus = null;
  const said = [];
  const opening = {};
  let seq = 0;
  let text = JSON.stringify(LIST);
  let focused = null;
  const h = {
    F, opening,
    ctx: { resolve: (n) => (n === 'xterm' ? 'xterm' : null), newId: () => 'n' + (++seq) },
    recv: (t, cls) => said.push((cls === 'err' ? 'ERR ' : '') + t.replace(/^! /, '')),
    read: (p) => (p === 'w/lean.json' ? Promise.resolve(text) : Promise.reject(new Error('no such file'))),
    state: () => state, setState: (s) => { state = s; }, keep: () => {}, render: () => {}, focusId: (id) => { focused = id; },
  };
  const w = L.wire(h);
  assert.equal(w.handle('skin add xterm'), false);
  assert.equal(await w.handle('panel locate pickup 1'), false);
  assert.match(said.pop(), /^ERR panel locate pickup ── no list read/);

  assert.equal(await w.handle('panel locate open w/lean.json 2'), true);
  assert.match(said.pop(), /lean: 4 step\(s\), 3 terminal\(s\) ── added in line 2: a b c/);
  assert.deepEqual(state.columns[1].map((p) => p.block.text), ['a (1, 4)', 'b (2)', 'c (3)']);
  assert.deepEqual(state.columns[1].map((p) => opening[p.id].cmd), ['witness pane lean a', 'witness pane lean b', 'witness pane lean c']);

  assert.equal(await w.handle('panel locate pickup 2'), true);
  assert.equal(said.pop(), 'step 2 ── b: check b (at 2 2)');
  assert.equal(focused, state.columns[1][1].id);
  assert.deepEqual(state.columns[1].map((p) => p.block.min || null), ['band', null, 'band']);
  assert.equal(await w.handle('panel locate pickup 9'), false);
  assert.match(said.pop(), /no step 9/);

  // again: nothing added
  assert.equal(await w.handle('panel locate open w/lean.json'), true);
  assert.match(said.pop(), /all open already/);
  assert.equal(state.columns[1].length, 3);

  // a target added to the work, one taken away
  const d = JSON.parse(text);
  d.targets.d = { cmd: ['witness', 'pane', 'lean', 'd'] };
  d.steps = d.steps.filter((s) => s.target !== 'c').concat([{ n: 5, target: 'd', msg: '' }]);
  delete d.targets.c;
  text = JSON.stringify(d);
  assert.equal(await w.handle('panel locate sync'), true);
  assert.match(said.pop(), /not open: d \(panel locate open w\/lean\.json adds them\) ── no longer in the list \(their panels stay\): c/);

  said.length = 0;
  assert.equal(await w.handle('panel locate'), true);
  assert.equal(said[0], 'panel locate ── lean (w/lean.json)');
  assert.deepEqual(said.slice(1), ['1 a ── start a ── at 2 1 (small)', '2 b ── check b ── at 2 2', '4 a ── finish ── at 2 1 (small)', '5 d ── not open']);

  assert.equal(await w.handle('panel locate open nope.json'), false);
  assert.match(said.pop(), /^ERR panel locate open ── no such file/);
});
