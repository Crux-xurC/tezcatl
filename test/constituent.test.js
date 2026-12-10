// The settings files' table (D-constituent): the `cons` lines and what each does with the frame.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const C = require(path.join(__dirname, '../lib/view/constituent.js'));
const W = require(path.join(__dirname, '../lib/skin/constituent-commands.js'));

test('cons lines: look / view / open / edit / add, and what is not one', () => {
  assert.equal(C.parse('consx'), null);
  assert.equal(C.parse('matrix get x'), null);
  assert.deepEqual(C.parse('cons'), { op: 'show' });
  assert.deepEqual(C.parse('cons look tezcatl.lsp 9'), { op: 'look', id: 'tezcatl.lsp', column: 'edit' });
  assert.deepEqual(C.parse('cons look tezcatl.lsp desc'), { op: 'look', id: 'tezcatl.lsp', column: 'desc' });
  assert.match(C.parse('cons look tezcatl.lsp 10').error, /no column/);
  assert.match(C.parse('cons look tezcatl.lsp').error, /look <id> <column>/);
  assert.deepEqual(C.parse('cons view nvim.init'), { op: 'view', id: 'nvim.init' });
  assert.deepEqual(C.parse('cons open nvim.init'), { op: 'open', id: 'nvim.init' });
  assert.deepEqual(C.parse('cons edit nvim.init path'), { op: 'edit', id: 'nvim.init', column: 'path' });
  assert.deepEqual(C.parse('cons edit nvim.init desc my editor, the lua one'), { op: 'edit', id: 'nvim.init', column: 'desc', value: 'my editor, the lua one' });
  assert.deepEqual(C.parse('cons add ~/.config/nvim/init.lua'), { op: 'add', path: '~/.config/nvim/init.lua' });
  assert.deepEqual(C.parse('cons add $XDG_CONFIG_HOME/emacs/init.el'), { op: 'add', path: '$XDG_CONFIG_HOME/emacs/init.el' });
  assert.match(C.parse('cons add relative/x').error, /a path from/);
  assert.match(C.parse('cons frob x').error, /cons \//);
  assert.match(C.parse('cons view ../x').error, /not a row id/);
  assert.equal(C.filePath({ id: 'nvim.init', file: 'init.lua' }), '~cons/nvim.init/init.lua');
  assert.equal(C.show(''), '(empty)');
  assert.equal(C.show(true), 'true');
});

// a fake frame: the bus records posts; intent.run is answered as the input panel would
function frame(opts) {
  opts = opts || {};
  const said = [], posted = [], listeners = {};
  const rows = Object.assign({
    'a.conf': { id: 'a.conf', file: 'conf.json', state: 'own', at: '/x/conf.json', edit: true, desc: 'd' },
    'b.rc': { id: 'b.rc', file: 'rc', state: 'own', at: '/x/rc', edit: false },
  }, opts.rows || {});
  const bus = {
    on(t, fn) { (listeners[t] = listeners[t] || []).push(fn); return () => {}; },
    post(t, p, o) {
      posted.push([t, p, o]);
      if (t === 'intent.run' && !opts.noInput) {
        const r = rows[p.args.id];
        queueMicrotask(() => (listeners['intent.ran'] || []).forEach((f) => f(r
          ? { req: p.req, ok: true, payload: { id: r.id, column: p.args.column, value: r[p.args.column] } }
          : { req: p.req, ok: false, error: 'no constituent' })));
      }
    },
  };
  const fetchLog = [];
  const Cx = Object.assign({}, C, {
    row: (base, id) => (rows[id] ? Promise.resolve(rows[id]) : Promise.reject(new Error('no constituent "' + id + '"'))),
    change: (base, op, q) => { fetchLog.push([op, q]); return Promise.resolve(op === 'own' ? { at: '/x/conf.json' } : { row: Object.assign({}, rows[q.id] || { id: 'n.new', xdg: q.path, state: 'own' }, q.column ? { [q.column]: q.value } : {}) }); },
  });
  const opened = [];
  const h = W.wire({
    bus, C: Cx, recv: (t, cls) => said.push([t, cls || null]),
    base: () => 'http://relay',
    panels: () => opts.panels || [],
    addPanel: () => { said.push(['added', null]); return true; },
    open: (p) => { opened.push(['open', p]); return Promise.resolve({ ok: true, ref: null }); },
    view: (p) => { opened.push(['view', p]); return Promise.resolve({ ok: true, ref: null }); },
    minimum: (text) => { opened.push(['minimum', text]); return Promise.resolve(opts.minimum === undefined ? 'new text\n' : opts.minimum); },
    wait: (fn) => setTimeout(fn, 5),
  });
  return { h, said, posted, opened, fetchLog };
}

test('cons look asks the intent constituent.look and says the cell', async () => {
  const f = frame();
  const r = await f.h.handle('cons look a.conf desc');
  assert.equal(r, true, JSON.stringify(f.said));
  assert.equal(f.posted[0][0], 'intent.run');
  assert.deepEqual(f.posted[0][1].args, { id: 'a.conf', column: 'desc' });
  assert.match(f.said.at(-1)[0], /a\.conf desc: d/);
});

test('cons open: the edit column first; true opens ~cons/<id>/<file>, false refuses', async () => {
  const f = frame();
  assert.equal(await f.h.handle('cons open a.conf'), true);
  assert.deepEqual(f.opened, [['open', '~cons/a.conf/conf.json']]);
  assert.equal(f.posted[0][1].args.column, 'edit');
  assert.equal(await f.h.handle('cons open b.rc'), false);
  assert.match(f.said.at(-1)[0], /not editable/);
  assert.equal(f.opened.length, 1);
});

test('cons open of a shipped default: a copy of one\'s own made first', async () => {
  const f = frame({ rows: { 's.json': { id: 's.json', file: 's.json', state: 'shipped', at: '/x/s.json', edit: true } } });
  assert.equal(await f.h.handle('cons open s.json'), true);
  assert.deepEqual(f.fetchLog, [['own', { id: 's.json' }]]);
  assert.deepEqual(f.opened, [['open', '~cons/s.json/s.json']]);
});

test('cons open with no input panel: said, nothing opened', async () => {
  const f = frame({ noInput: true });
  assert.equal(await f.h.handle('cons open a.conf'), false);
  assert.match(f.said.at(-1)[0], /input panel/);
  assert.equal(f.opened.length, 0);
});

test('cons view: read only, whatever its edit column', async () => {
  const f = frame();
  assert.equal(await f.h.handle('cons view b.rc'), true);
  assert.deepEqual(f.opened, [['view', '~cons/b.rc/rc']]);
});

test('cons edit: with a value sent at once; without, through a code_vi_minimum; dropped: nothing', async () => {
  const f = frame({ panels: [{ id: 'p', bus: 'pb', place: '1 1', focused: true }] });
  assert.equal(await f.h.handle('cons edit a.conf desc mine'), true);
  assert.deepEqual(f.fetchLog[0], ['edit', { id: 'a.conf', column: 'desc', value: 'mine' }]);
  assert.ok(f.posted.some((x) => x[0] === 'matrix.reload' && x[2].to === 'pb'));
  assert.equal(await f.h.handle('cons edit a.conf desc'), true);
  assert.deepEqual(f.opened[0], ['minimum', 'd']);
  assert.deepEqual(f.fetchLog[1], ['edit', { id: 'a.conf', column: 'desc', value: 'new text' }]);
  const g = frame({ minimum: null });
  assert.equal(await g.h.handle('cons edit a.conf desc'), false);
  assert.equal(g.fetchLog.length, 0);
});

test('cons add, cons alone; a bad line is answered, not handed on', async () => {
  const f = frame();
  assert.equal(await f.h.handle('cons add ~/.config/nvim/init.lua'), true);
  assert.deepEqual(f.fetchLog[0], ['add', { path: '~/.config/nvim/init.lua' }]);
  assert.equal(await f.h.handle('cons'), true);
  assert.equal(f.said.at(-1)[0], 'added');
  const r = f.h.handle('cons look');
  assert.notEqual(r, false);
  assert.equal(await r, false);
  assert.equal(f.h.handle('consider this'), false);
});
