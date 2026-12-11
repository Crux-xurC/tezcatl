// lib/skin/locate-commands.js -- the `panel locate ...` lines of a skin's input form (D-panel-locate):
// a work's terminals as panels of one line of the skin, one of them shown and the others made small --
// what witness tui's ③ does with tmux panes (witness's docs/work.md "Panes without the flow window").
//   panel locate open <path> [<line>]   read a list (what `witness locate WORK` prints) and add an xterm
//                                       for each target not open yet, in that line (none: the focused one)
//   panel locate pickup <n>             step n's terminal back to its size and focused; every other
//                                       terminal of the list made small (block min: its band)
//   panel locate sync                   read the list again
//   panel locate                        the steps, one a line, with where their terminal is
// The list is read as it is: the steps (n, target, msg) and each target's command (an xterm's ?cmd=).
// Nothing of the work is decided here; msg is shown, never read. parse / check / pick are pure;
// wire(h) does them for a page.
(function (root) {
  'use strict';

  const USAGE = 'panel locate open <path> [<line>] / pickup <n> / sync';
  const NAME = /^[A-Za-z0-9_-]+$/;
  const MIN = 'band';

  // a line -> null (not a panel line) | {cmd: 'open', path, line} | {cmd: 'pickup', n} | {cmd: 'sync'} | {cmd: 'show'} | {error}
  function parse(line, resolve) {
    const w = String(line == null ? '' : line).trim().split(/\s+/).filter(Boolean);
    if (w[0] !== 'panel') return null;
    if (w[1] !== 'locate') return { error: USAGE };
    if (w.length === 2) return { cmd: 'show' };
    if (w[2] === 'open') {
      if (w.length < 4 || w.length > 5) return { error: 'panel locate open <path> [<line>] (one path, without blanks)' };
      const r = resolve ? resolve(w[3]) : { path: w[3].replace(/^\/+/, '') };
      if (r.error) return { error: 'panel locate open ── ' + r.error };
      let at = null;
      if (w[4] != null) {
        if (!/^[1-9]\d*$/.test(w[4])) return { error: 'panel locate open ── the line is a number (1, 2 ...): ' + w[4] };
        at = Number(w[4]);
      }
      return { cmd: 'open', path: r.path, line: at };
    }
    if (w[2] === 'pickup') {
      if (w.length !== 4 || !/^[1-9]\d*$/.test(w[3])) return { error: 'panel locate pickup <n> (n: a step of the list)' };
      return { cmd: 'pickup', n: Number(w[3]) };
    }
    if (w[2] === 'sync' && w.length === 3) return { cmd: 'sync' };
    return { error: USAGE };
  }

  // the list's text -> {list: {work, steps: [{n, target, msg}], targets: {id: {cmd: [..]}}, order: [id]}} | {error}
  // order: the targets in the order their first step comes
  function check(text) {
    let d;
    try { d = JSON.parse(text); } catch (e) { return { error: 'not JSON (' + e.message + ')' }; }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { error: 'the list is not a JSON object' };
    if (d.version != null && d.version !== 1) return { error: '"version" ' + JSON.stringify(d.version) + ' is not known (1)' };
    if (typeof d.work !== 'string' || !NAME.test(d.work)) return { error: '"work" must be a name (letters, digits, _ or -)' };
    if (!d.targets || typeof d.targets !== 'object' || Array.isArray(d.targets)) return { error: '"targets" must be an object' };
    const targets = {};
    for (const id of Object.keys(d.targets)) {
      const t = d.targets[id];
      if (!NAME.test(id)) return { error: 'target ' + JSON.stringify(id) + ': the id must be letters, digits, _ or -' };
      const cmd = t && t.cmd;
      if (!Array.isArray(cmd) || !cmd.length || !cmd.every((x) => typeof x === 'string' && x !== '')) {
        return { error: 'target ' + id + ': "cmd" must be a non-empty array of strings' };
      }
      // an xterm's ?cmd= is split at blanks
      const blank = cmd.filter((x) => /\s/.test(x))[0];
      if (blank) return { error: 'target ' + id + ': ' + JSON.stringify(blank) + ' has a blank (a terminal\'s command is split at blanks)' };
      targets[id] = { cmd: cmd.slice() };
    }
    if (!Array.isArray(d.steps) || !d.steps.length) return { error: '"steps" must be a non-empty array' };
    const steps = [];
    const seen = {};
    for (const s of d.steps) {
      const n = s && s.n;
      if (!Number.isInteger(n) || n < 1) return { error: 'a step\'s "n" must be an integer ≥ 1: ' + JSON.stringify(s) };
      if (seen[n]) return { error: 'step ' + n + ' is there twice' };
      seen[n] = true;
      if (!Object.prototype.hasOwnProperty.call(targets, s.target)) return { error: 'step ' + n + ': no target ' + JSON.stringify(s.target) + ' in "targets"' };
      steps.push({ n, target: s.target, msg: typeof s.msg === 'string' ? s.msg : '' });
    }
    steps.sort((a, b) => a.n - b.n);
    const order = [];
    steps.forEach((s) => { if (order.indexOf(s.target) < 0) order.push(s.target); });
    return { list: { work: d.work, steps, targets, order } };
  }

  // what a target's band says: the target and its steps -- "xipe (1, 4)"
  function bandText(list, id) {
    return id + ' (' + list.steps.filter((s) => s.target === id).map((s) => s.n).join(', ') + ')';
  }

  // step n of the list made the one shown: its terminal back to its size and focused, every other terminal
  // of the list small. ids: {target: panel id}; find(state, id) -> {col, row} | null.
  // -> {state, step, id, place, missing: [targets whose panel is not in the skin]} | {error}
  function pick(state, list, ids, n, find) {
    const step = list.steps.filter((s) => s.n === n)[0];
    if (!step) return { error: 'no step ' + n + ' in the list (' + list.steps.map((s) => s.n).join(', ') + ')' };
    const s = JSON.parse(JSON.stringify(state));
    const missing = [];
    let place = null;
    list.order.forEach((t) => {
      const at = ids[t] ? find(s, ids[t]) : null;
      if (!at) { missing.push(t); return; }
      const p = s.columns[at.col - 1][at.row - 1];
      if (p.block === null) return;   // a bare panel cannot be made small
      const b = Object.assign({}, p.block || {});
      if (t === step.target) { delete b.min; place = at; } else b.min = MIN;
      p.block = b;
    });
    if (!place) return { error: 'step ' + n + ' ── ' + step.target + ' is not open here (panel locate open adds it)' };
    s.focus = place;
    return { state: s, step, id: ids[step.target], place, missing };
  }

  // h: { F (lib/skin/frame-layout.js), ctx, recv(text, cls, ref), resolve(arg) -> {path} | {error},
  //      read(path) -> Promise<text>, state(), setState(s), keep(), render(), focusId(id, enterIt),
  //      opening: {id: query} (what a panel is opened with: an xterm's {cmd}) }
  // -> { handle(line) -> false (not this line) | bool | Promise<bool> }
  function wire(h) {
    const F = h.F;
    let path = null;      // the list read last
    let list = null;
    const ids = {};       // "<work>.<target>" -> the xterm's panel id
    function err(t) { h.recv('! ' + t, 'err'); return false; }
    function key(t) { return list.work + '.' + t; }
    function idsNow() { const o = {}; list.order.forEach((t) => { if (ids[key(t)]) o[t] = ids[key(t)]; }); return o; }
    function placeOf(t) { const at = ids[key(t)] ? F.find(h.state(), ids[key(t)]) : null; return at ? F.placeText(at) : null; }

    function read(p) {
      return h.read(p).then(function (text) {
        const c = check(text);
        if (c.error) throw new Error(p + ': ' + c.error);
        return c.list;
      });
    }

    function open(c) {
      return read(c.path).then(function (got) {
        path = c.path;
        list = got;
        let s = h.state();
        const col = c.line || (s.focus && s.focus.col) || 1;
        if (!s.columns[col - 1]) return err('panel locate open ── there is no line ' + col + ' (' + s.columns.length + ')');
        const added = [];
        const made = {};   // kept once every one is added
        let last = null;
        list.order.forEach(function (t) {
          if (placeOf(t)) return;
          const r = F.apply(s, F.parse('skin add ' + col + ' xterm'), h.ctx);
          if (r.error) throw new Error(r.error);
          s = r.state;
          const p = F.at(s, s.focus);
          p.block = Object.assign({}, p.block || {}, { text: bandText(list, t) });
          made[p.id] = t;
          added.push(t);
          last = p.id;
        });
        Object.keys(made).forEach(function (id) { h.opening[id] = { cmd: list.targets[made[id]].cmd.join(' ') }; ids[key(made[id])] = id; });
        h.setState(s);
        h.keep();
        h.render();
        if (last) h.focusId(last, true);
        h.recv('panel locate ── ' + list.work + ': ' + list.steps.length + ' step(s), ' + list.order.length + ' terminal(s)' +
          (added.length ? ' ── added in line ' + col + ': ' + added.join(' ') : ' ── all open already') + ' ── panel locate pickup <n>',
          null, last ? { kind: 'panel', id: last } : null);
        return true;
      }).catch(function (e) { return err('panel locate open ── ' + (e && e.message || e)); });
    }

    function pickup(c) {
      if (!list) return err('panel locate pickup ── no list read (panel locate open <path> first)');
      const r = pick(h.state(), list, idsNow(), c.n, F.find);
      if (r.error) return err('panel locate pickup ── ' + r.error);
      h.setState(r.state);
      h.keep();
      h.render();
      h.focusId(r.id, true);
      h.recv('step ' + r.step.n + ' ── ' + r.step.target + (r.step.msg ? ': ' + r.step.msg : '') + ' (at ' + F.placeText(r.place) + ')' +
        (r.missing.length ? ' ── not open: ' + r.missing.join(' ') + ' (panel locate open adds them)' : ''), null, { kind: 'panel', id: r.id });
      return true;
    }

    function sync() {
      if (!path) return err('panel locate sync ── no list read (panel locate open <path> first)');
      const was = list;
      return read(path).then(function (got) {
        list = got;
        const gone = was.order.filter((t) => list.order.indexOf(t) < 0 || was.work !== list.work);
        const fresh = list.order.filter((t) => !placeOf(t));
        h.recv('panel locate sync ── ' + path + ': ' + list.steps.length + ' step(s)' +
          (fresh.length ? ' ── not open: ' + fresh.join(' ') + ' (panel locate open ' + path + ' adds them)' : '') +
          (gone.length ? ' ── no longer in the list (their panels stay): ' + gone.join(' ') : ''));
        return true;
      }).catch(function (e) { return err('panel locate sync ── ' + (e && e.message || e)); });
    }

    function show() {
      if (!list) return err('panel locate ── no list read (panel locate open <path> first)');
      h.recv('panel locate ── ' + list.work + ' (' + path + ')');
      const s = h.state();
      list.steps.forEach(function (st) {
        const id = ids[key(st.target)];
        const at = id ? F.find(s, id) : null;
        const p = at ? F.at(s, at) : null;
        h.recv(st.n + ' ' + st.target + (st.msg ? ' ── ' + st.msg : '') + ' ── ' +
          (at ? 'at ' + F.placeText(at) + (p.block && p.block.min ? ' (small)' : '') : 'not open'), null, at ? { kind: 'panel', id: id } : null);
      });
      return true;
    }

    // false is "not this line" (lib/skin/frame-lines.js): a line of ours answers a promise, failed or not
    function handle(line) {
      const c = parse(line, h.resolve);
      if (!c) return false;
      try {
        if (c.error) return Promise.resolve(err(c.error));
        if (c.cmd === 'open') return open(c);
        if (c.cmd === 'pickup') return Promise.resolve(pickup(c));
        if (c.cmd === 'sync') return sync();
        return Promise.resolve(show());
      } catch (e) {
        return Promise.resolve(err('panel locate ── ' + ((e && e.message) || e)));
      }
    }

    return { handle };
  }

  const api = { USAGE, parse, check, pick, bandText, wire };
  if (typeof module === 'object' && module.exports) module.exports = api;
  (root.Tezcatl = root.Tezcatl || {}).locateCommands = api;
})(typeof self !== 'undefined' ? self : this);
