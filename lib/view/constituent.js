// lib/view/constituent.js -- the settings files' table (D-constituent), the pure part: the `cons` lines
// of a skin's input form, a cell of a row, the path a code_editor opens a row's file by.
//
//   cons                        the constituent panel (the table): the one here read again, else one added
//   cons look <id> <column>     one cell, asked through the intent constituent.look (column: a name or 1..9)
//   cons view <id>              the row's file in a code_editor of its own, read only
//   cons open <id>              the edit column asked (constituent.look); true: the file in a code_editor
//   cons edit <id> <column> [<value>]  one cell changed (path, desc, share, edit; of a row of one's own also
//                               provider, file, xdg); no value: a code_vi_minimum with the cell's text, :m sends it
//   cons add <path>             a row for a file (~/..., $XDG_CONFIG_HOME/..., absolute)
//
// The relay keeps the table and gives the files out as ~cons/<id>/<file> (lib/relay/constituent.exs):
// read for any row, written only for a row whose edit is true.
(function (root) {
  'use strict';

  const COLUMNS = ['id', 'provider', 'file', 'xdg', 'path', 'desc', 'state', 'share', 'edit'];
  const USAGE = 'cons / look <id> <column> / view <id> / open <id> / edit <id> <column> [<value>] / add <path>';
  const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

  // a column by name or number -> its name | null
  function column(c) {
    const s = String(c == null ? '' : c).trim();
    if (COLUMNS.indexOf(s) >= 0) return s;
    if (/^[1-9]$/.test(s)) return COLUMNS[Number(s) - 1];
    return null;
  }

  // a line -> null (not its) | {op, id?, column?, value?, path?} | {error}
  function parse(line) {
    const m = /^\s*cons(?:\s+([\s\S]*))?$/.exec(String(line == null ? '' : line));
    if (!m) return null;
    const rest = (m[1] || '').trim();
    if (!rest) return { op: 'show' };
    const w = /^(\S+)(?:\s+([\s\S]*))?$/.exec(rest);
    const op = w[1];
    const args = (w[2] || '').trim();
    const words = args ? args.split(/\s+/) : [];
    function id(x) { return ID.test(x || '') ? null : { error: 'cons ' + op + ' ── "' + (x || '') + '" is not a row id (' + USAGE + ')' }; }
    if (op === 'look') {
      if (words.length !== 2) return { error: 'cons look <id> <column> (column: ' + COLUMNS.join(' ') + ', or 1..9)' };
      const bad = id(words[0]); if (bad) return bad;
      const c = column(words[1]);
      if (!c) return { error: 'cons look ── no column "' + words[1] + '" (' + COLUMNS.join(' ') + ', or 1..9)' };
      return { op: 'look', id: words[0], column: c };
    }
    if (op === 'view' || op === 'open') {
      if (words.length !== 1) return { error: 'cons ' + op + ' <id>' };
      const bad = id(words[0]); if (bad) return bad;
      return { op: op, id: words[0] };
    }
    if (op === 'edit') {
      const e = /^(\S+)\s+(\S+)(?:\s+([\s\S]*))?$/.exec(args);
      if (!e) return { error: 'cons edit <id> <column> [<value>]' };
      const bad = id(e[1]); if (bad) return bad;
      const c = column(e[2]);
      if (!c) return { error: 'cons edit ── no column "' + e[2] + '" (' + COLUMNS.join(' ') + ', or 1..9)' };
      const r = { op: 'edit', id: e[1], column: c };
      if (e[3] != null && e[3].trim() !== '') r.value = e[3].trim();
      return r;
    }
    if (op === 'add') {
      if (!args) return { error: 'cons add <path> (~/..., $XDG_CONFIG_HOME/..., or absolute)' };
      if (!/^(~|\$HOME|\$XDG_[A-Z]+_HOME)(\/|$)|^\//.test(args)) return { error: 'cons add ── a path from ~, $HOME, $XDG_..._HOME, or absolute: "' + args + '"' };
      return { op: 'add', path: args };
    }
    return { error: USAGE };
  }

  // the path a code_editor opens a row's file by: ~cons/<id>/<file> (the file's name gives the language)
  function filePath(row) {
    return '~cons/' + row.id + '/' + (row.file || 'file');
  }

  // a cell as a line says it
  function show(v) {
    if (v == null || v === '') return '(empty)';
    return typeof v === 'string' ? v : JSON.stringify(v);
  }

  // GET /constituent?id= from the relay at base -> Promise<row> | rejects with the relay's words
  function row(base, id, fetchFn) {
    const f = fetchFn || root.fetch.bind(root);
    return f(base + '/constituent?id=' + encodeURIComponent(id), { cache: 'no-store' }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status));
        return j.row;
      });
    });
  }

  // POST /constituent/<op>?... -> Promise<answer> | rejects
  function change(base, op, query, fetchFn) {
    const f = fetchFn || root.fetch.bind(root);
    const q = Object.keys(query).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(query[k]); }).join('&');
    return f(base + '/constituent/' + op + '?' + q, { method: 'POST' }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status));
        return j;
      });
    });
  }

  const api = { COLUMNS, USAGE, column, parse, filePath, show, row, change };
  if (typeof module === 'object' && module.exports) module.exports = api;
  (root.Tezcatl = root.Tezcatl || {}).constituent = api;
})(typeof self !== 'undefined' ? self : this);
