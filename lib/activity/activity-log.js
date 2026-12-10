// lib/activity/activity-log.js -- the pure part of activity_log (D-activity): what witness sends, as tables of
// text for the matrix grid. The views: the runs (open runs and the applications), the steps of works (flow
// events of witness tui, when there are any), the terminal output, and one view a mirror. A mirror's rows are shown as witness sent them: objects by their keys,
// anything else as one value. Every cell is text with control characters shown (`\xNN`): the strings are the
// applications' and may be anything.
(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.Tezcatl = root.Tezcatl || {}).activityLog = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_COLUMNS = 40;
  const SAMPLE = 200;

  function s(v) { return v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v); }
  function line(v) {
    return s(v).replace(/[\x00-\x1f\x7f-\x9f]/g, function (c) { return '\\x' + c.charCodeAt(0).toString(16).padStart(2, '0'); });
  }
  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

  // the views of a state (activity-state's view()): runs, flows (when a work has given a step a status),
  // terminal, then each mirror by address
  function views(st) {
    return ['runs'].concat(st && st.flows && st.flows.length ? ['flows'] : [], ['terminal'],
      (st && st.mirrors || []).map(function (m) { return m.address; }));
  }

  const FLOW_COLUMNS = [['work', 'work'], ['step', 'step'], ['status', 'status'], ['target', 'target'], ['since', 'since']];
  // the status set last of each step of each work, by work and step
  function flowRows(st) {
    return (st.flows || []).map(function (f) {
      return { id: 'flow:' + f.source + '/' + f.step, cells: { work: line(f.source), step: line(f.step), status: line(f.status), target: line(f.target), since: line(clock(f.time)) } };
    });
  }

  const RUN_COLUMNS = [['address', 'address'], ['state', 'state'], ['run', 'run'], ['since', 'since']];
  // open runs first, then the applications that are not running
  function runRows(st) {
    const rows = (st.runs || []).map(function (r) {
      return { id: 'run:' + r.run_id, cells: { address: line(r.address), state: 'running', run: line(r.run_id), since: line(clock(r.time)) } };
    });
    (st.applications || []).forEach(function (a) {
      if (a.state === 'running') return;
      rows.push({ id: 'app:' + a.name, cells: { address: line('application ' + a.name), state: line(a.state), run: '', since: '' } });
    });
    return rows;
  }

  const TERMINAL_COLUMNS = [['source', 'source'], ['stream', 'stream'], ['line', 'line']];
  // a terminal event's lines -> rows; n numbers them in the order they came (ids never reused)
  function terminalRows(source, stream, lines, n0) {
    return lines.map(function (l, i) {
      return { id: 't' + (n0 + i), cells: { source: line(source), stream: line(stream), line: line(l) } };
    });
  }

  // a mirror's columns: the keys of its object rows in the order they first appear (a sample), else one value
  function mirrorColumns(rows) {
    const keys = [];
    let other = false;
    (rows || []).slice(0, SAMPLE).forEach(function (r) {
      if (isObj(r)) Object.keys(r).forEach(function (k) { if (keys.indexOf(k) < 0 && keys.length < MAX_COLUMNS) keys.push(k); });
      else other = true;
    });
    const cols = keys.map(function (k) { return ['k:' + k, k]; });
    if (other || !cols.length) cols.push(['value', 'value']);
    return cols;
  }

  // rows from position `first` on (positions count from the file's first row kept: truncated + index)
  function mirrorRows(rows, first) {
    return (rows || []).map(function (r, i) {
      const cells = {};
      if (isObj(r)) Object.keys(r).forEach(function (k) { cells['k:' + k] = line(r[k]); });
      else cells.value = line(r);
      return { id: 'r' + (first + i), cells: cells };
    });
  }

  // what a mirror's view says above its table: the file, its time, when witness read it, what was left out
  function mirrorHead(m) {
    if (!m) return '';
    if (m.op === 'gone') return line(m.path) + ' -- gone: ' + line(m.reason);
    const parts = [line(m.path), 'file ' + clock(m.mtime), 'read ' + clock(m.read_at), m.rows.length + ' rows'];
    if (m.truncated) parts.push(m.truncated + ' earlier left out');
    return parts.join(' · ');
  }

  // "2026-12-10T08:22:41.015Z" -> "12-10 08:22:41" (UTC, as witness wrote it); anything else as it is
  function clock(t) {
    const m = /^\d{4}-(\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(s(t));
    return m ? m[1] + ' ' + m[2] : s(t);
  }

  return {
    views: views, RUN_COLUMNS: RUN_COLUMNS, runRows: runRows, FLOW_COLUMNS: FLOW_COLUMNS, flowRows: flowRows, TERMINAL_COLUMNS: TERMINAL_COLUMNS, terminalRows: terminalRows,
    mirrorColumns: mirrorColumns, mirrorRows: mirrorRows, mirrorHead: mirrorHead, line: line, clock: clock,
  };
});
