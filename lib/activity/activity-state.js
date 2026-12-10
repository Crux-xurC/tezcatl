// lib/activity/activity-state.js -- the pure part of activity_bus and activity_log (D-activity): witness's
// snapshot and events (witness's docs/protocol.md, schema 1) folded into the current state -- open runs, the
// last terminal lines of each source and stream, the mirrors' rows, the applications, and the status set last
// of each step of each work (flow events, witness tui). Nothing here reads a
// string's meaning: addresses, kinds and rows are carried as witness sent them.
//
// A snapshot replaces everything; events after it are applied when their sequence is greater than the
// snapshot's (one asked for while events flow may cross them: `expect()` holds those until `load()`).
(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.Tezcatl = root.Tezcatl || {}).activityState = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const KIND = /^[a-z][a-z0-9_]{0,31}$/;

  // the panel-bus message an event goes out as: activity.<kind>; a kind of another shape goes nowhere
  function messageOf(event) {
    return event && typeof event.kind === 'string' && KIND.test(event.kind) ? 'activity.' + event.kind : null;
  }

  function create(opts) {
    const tail = Math.max(1, (opts && opts.tail) || 200);
    const maxRows = Math.max(1, (opts && opts.maxRows) || 5000);
    let seq = 0;
    let runs = {};
    let terminal = {};
    let mirrors = {};
    let apps = [];
    let flows = {};       // work + step -> its last flow event
    let held = null;      // events that came while a snapshot was awaited

    function isEvent(e) { return e && typeof e === 'object' && !Array.isArray(e) && Number.isInteger(e.sequence); }

    function put(e) {
      if (e.sequence <= seq) return false;
      seq = e.sequence;
      const k = e.kind;
      if (k === 'running' && e.run_id) runs[e.run_id] = e;
      else if ((k === 'completed' || k === 'error') && e.run_id) delete runs[e.run_id];
      else if (k === 'terminal' && Array.isArray(e.lines)) {
        const key = String(e.source) + '\u0000' + String(e.stream);
        const kept = (terminal[key] ? terminal[key].lines : []).concat(e.lines.map(String));
        terminal[key] = { source: String(e.source), stream: String(e.stream), lines: kept.slice(-tail) };
      } else if (k === 'flow' && typeof e.address === 'string') {
        flows[String(e.source) + '\u0000' + String(e.step)] = e;
      } else if (k === 'matrix' && typeof e.address === 'string') {
        const prev = mirrors[e.address];
        const rows = Array.isArray(e.rows) ? e.rows : [];
        if (e.op === 'append' && prev && prev.op !== 'gone') {
          const all = prev.rows.concat(rows);
          const drop = Math.max(0, all.length - maxRows);
          const m = Object.assign({}, e, { op: 'reset', rows: all.slice(drop), truncated: (prev.truncated || 0) + (e.truncated || 0) + drop });
          delete m.sha256;
          mirrors[e.address] = m;
        } else {
          mirrors[e.address] = Object.assign({}, e, { rows: rows.slice(-maxRows) });
        }
      }
      return true;
    }

    return {
      // a snapshot is on its way: hold events until it comes
      expect: function () { if (!held) held = []; },
      waiting: function () { return !!held; },

      // the snapshot (witness's `snapshot` result) -> the held events applied after it
      load: function (s) {
        s = s || {};
        seq = Number.isInteger(s.sequence) ? s.sequence : 0;
        runs = {};
        (s.runs || []).forEach(function (r) { if (r && r.run_id) runs[r.run_id] = r; });
        terminal = {};
        (s.terminal || []).forEach(function (t) {
          if (t && Array.isArray(t.lines)) terminal[String(t.source) + '\u0000' + String(t.stream)] = { source: String(t.source), stream: String(t.stream), lines: t.lines.map(String).slice(-tail) };
        });
        mirrors = {};
        (s.mirrors || []).forEach(function (m) { if (m && typeof m.address === 'string') mirrors[m.address] = Object.assign({}, m, { rows: Array.isArray(m.rows) ? m.rows.slice(-maxRows) : [] }); });
        apps = Array.isArray(s.applications) ? s.applications.slice() : [];
        flows = {};
        (s.flows || []).forEach(function (f) { if (f && typeof f.address === 'string') flows[String(f.source) + '\u0000' + String(f.step)] = f; });
        const h = held || [];
        held = null;
        return h.filter(put);
      },

      // an event -> whether it is new (applied); held while a snapshot is awaited
      apply: function (e) {
        if (!isEvent(e)) return false;
        if (held) { held.push(e); return false; }
        return put(e);
      },

      sequence: function () { return seq; },
      // the state in the snapshot's own shape (what a panel opened later is given)
      view: function () {
        return {
          sequence: seq,
          runs: Object.keys(runs).map(function (k) { return runs[k]; }).sort(function (a, b) { return a.sequence - b.sequence; }),
          terminal: Object.keys(terminal).sort().map(function (k) { return terminal[k]; }),
          mirrors: Object.keys(mirrors).sort().map(function (k) { return mirrors[k]; }),
          applications: apps.slice(),
          flows: Object.keys(flows).map(function (k) { return flows[k]; }).sort(function (a, b) {
            return String(a.source) < String(b.source) ? -1 : String(a.source) > String(b.source) ? 1 : (Number(a.step) || 0) - (Number(b.step) || 0);
          }),
        };
      },
    };
  }

  // is the message from the activity_bus of this skin? (siblings: the skin port's list, null alone)
  function fromMyBus(meta, siblings) {
    const id = meta && meta.from && meta.from.id;
    return !!id && (siblings || []).some(function (s) { return s.id === id && s.role === 'activity_bus'; });
  }

  return { create: create, messageOf: messageOf, fromMyBus: fromMyBus };
});
