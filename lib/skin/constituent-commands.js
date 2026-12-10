// lib/skin/constituent-commands.js -- the `cons …` lines of a skin's input form (D-constituent; the lines are
// read by lib/view/constituent.js parse). What each does is in that file's head. wire(h) does it for a page.
(function (root) {
  'use strict';

  const ANSWER_MS = 6000;

  // h: { bus, C (lib/view/constituent.js), recv(text, cls, ref), base() -> relay's http base | null,
  //      panels() -> [{id, bus, place, focused}] (this skin's constituent panels), addPanel() -> bool,
  //      open(path) -> Promise<{ok, message, ref}> (a code_editor here that has it, else a new one),
  //      view(path) -> Promise<{ok, message, ref}> (a code_editor of its own, read only),
  //      minimum(text, purpose) -> Promise<text | null> (a code_vi_minimum; null: dropped),
  //      [wait(fn, ms)] }
  // -> { handle(line) -> false (not this line) | bool | Promise<bool>, look(id, column) -> Promise<value> }
  function wire(h) {
    const C = h.C;
    const wait = h.wait || function (fn, ms) { return setTimeout(fn, ms); };
    let seq = 0;
    const asking = {};
    function err(t, ref) { h.recv('! ' + t, 'err', ref || null); return false; }

    // the intent constituent.look, through the input panel (it runs the intents)
    h.bus.on('intent.ran', function (p) {
      const a = p && asking[p.req];
      if (!a) return;
      delete asking[p.req];
      if (p.ok) a.resolve(p.payload && typeof p.payload === 'object' ? p.payload.value : p.payload);
      else a.reject(new Error(p.error || 'failed'));
    });
    function look(id, column) {
      return new Promise(function (resolve, reject) {
        const req = 'cons-' + Date.now().toString(36) + '-' + (++seq);
        asking[req] = { resolve: resolve, reject: reject };
        h.bus.post('intent.run', { req: req, id: 'constituent.look', args: { id: id, column: column } });
        wait(function () {
          if (!asking[req]) return;
          delete asking[req];
          reject(new Error('no answer from the intent constituent.look ── is an input panel open (it runs the intents)?'));
        }, ANSWER_MS);
      });
    }

    function reload() {
      h.panels().forEach(function (p) { if (p.bus) h.bus.post('matrix.reload', {}, { to: p.bus }); });
    }

    function show() {
      const all = h.panels();
      const p = all.filter(function (x) { return x.focused; })[0] || all[0];
      if (!p) return h.addPanel();
      reload();
      h.recv('cons ── the table read again in the constituent panel at ' + p.place, null, { kind: 'panel', id: p.id });
      return true;
    }

    function base() {
      const b = h.base();
      if (!b) throw new Error('the relay\'s address is not known yet (config.json)');
      return b;
    }

    function edit(c) {
      function send(value) {
        return C.change(base(), 'edit', { id: c.id, column: c.column, value: value }).then(function (j) {
          reload();
          h.recv('cons edit ── ' + c.id + ' ' + c.column + ' = ' + C.show(j.row[c.column]));
          return true;
        });
      }
      if (c.value != null) return send(c.value);
      // no value: the cell's text in a code_vi_minimum, :m sends it back
      return C.row(base(), c.id).then(function (row) {
        h.recv('cons edit ── ' + c.id + ' ' + c.column + ': change it in the code_vi_minimum, :m sends it (:q drops it)');
        return h.minimum(row[c.column] == null ? '' : String(row[c.column]), 'cons edit ' + c.id + ' ' + c.column).then(function (text) {
          if (text == null) { h.recv('cons edit ── ' + c.id + ' ' + c.column + ' left as it was'); return false; }
          return send(String(text).replace(/\n+$/, ''));
        });
      });
    }

    function run(c) {
      if (c.op === 'show') return Promise.resolve(show());
      if (c.op === 'look') {
        return look(c.id, c.column).then(function (v) {
          h.recv('cons look ── ' + c.id + ' ' + c.column + ': ' + C.show(v));
          return true;
        });
      }
      if (c.op === 'view') {
        return C.row(base(), c.id).then(function (row) {
          if (row.state === 'missing') return err('cons view ── ' + c.id + ' has no file at ' + row.at + ' (nor a shipped one)');
          return h.view(C.filePath(row)).then(function (r) {
            if (!r.ok) return err('cons view ── ' + r.message);
            h.recv('cons view ── ' + c.id + ' (' + (row.state === 'shipped' ? 'the shipped default' : row.at) + '), read only', null, r.ref);
            return true;
          });
        });
      }
      if (c.op === 'open') {
        // the edit column first, through the intent (D-constituent); the relay refuses a write anyway
        return look(c.id, 'edit').then(function (editable) {
          if (editable !== true) return err('cons open ── ' + c.id + ' is not editable (its edit column) ── cons view ' + c.id + ' reads it; cons edit ' + c.id + ' edit true allows it');
          return C.row(base(), c.id).then(function (row) {
            // a shipped default: a copy of one's own made at its place first (the copy replaces it whole)
            const own = row.state === 'shipped'
              ? C.change(base(), 'own', { id: c.id }).then(function (j) { h.recv('cons open ── the shipped ' + row.file + ' copied to ' + j.at + ' (yours replaces it whole)'); reload(); })
              : Promise.resolve();
            return own.then(function () { return h.open(C.filePath(row)); }).then(function (r) {
              if (!r.ok) return err('cons open ── ' + r.message);
              h.recv('cons open ── ' + c.id + ' (' + row.at + ')', null, r.ref);
              return true;
            });
          });
        });
      }
      if (c.op === 'edit') return edit(c);
      if (c.op === 'add') {
        return C.change(base(), 'add', { path: c.path }).then(function (j) {
          reload();
          h.recv('cons add ── ' + j.row.id + ' (' + j.row.xdg + ', ' + j.row.state + ') ── not editable until cons edit ' + j.row.id + ' edit true');
          return true;
        });
      }
      return Promise.resolve(err(C.USAGE));
    }

    // a line of ours always answers a promise (false: it failed, said) -- a bare false
    // would hand the line on to the next family
    function handle(line) {
      const c = C.parse(line);
      if (!c) return false;
      if (c.error) return Promise.resolve(err(c.error));
      try {
        return run(c).catch(function (e) { return err('cons ' + c.op + ' ── ' + (e && e.message || e)); });
      } catch (e) {
        return Promise.resolve(err('cons ' + c.op + ' ── ' + (e && e.message || e)));
      }
    }

    return { handle: handle, look: look };
  }

  const api = { wire };
  if (typeof module === 'object' && module.exports) module.exports = api;
  (root.Tezcatl = root.Tezcatl || {}).constituentCommands = api;
})(typeof self !== 'undefined' ? self : this);
