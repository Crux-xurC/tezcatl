// lib/activity/activity-log-page.js -- the page script of activity_log (panels/resident/activity_log.html; D-activity).
// What witness sends, from the activity_bus of the same skin only, as tables: the runs, the steps of works
// (witness tui's statuses, a view once there are any), the terminal output,
// and one view a mirror (a file an application wrote, mirrored by witness for viewing: it may lag the file
// and is never an input to anything). t / T go to the next / previous view. On opening it asks the bus for
// what it keeps (activity.ask), then follows activity.<kind>; a snapshot (the bus reconnected) replaces all.
// Terminal lines and a mirror's appended rows are only added at the bottom (D-citlalpol-bus's exception to
// D-matrix-shell); a mirror's reset replaces its table. p pauses (what comes meanwhile waits, then is applied).
// It reads only: operating an application is through its own way in, never here.
(function () {
  'use strict';
  var T = window.Tezcatl;
  var bus = T.bus;
  var S = T.activityState, L = T.activityLog;
  var params = new URLSearchParams(location.search);
  T.panelFrame.init({ role: 'activity_log', name: params.get('name') || 'activity_log' });

  var gridEl = document.getElementById('grid-wrap');
  var viewEl = document.getElementById('view');
  var headEl = document.getElementById('where');
  var stateEl = document.getElementById('state');
  if (T.panelFrame.setFocusTarget) T.panelFrame.setFocusTarget(gridEl);

  var grid = T.matrixGrid.create({ el: gridEl, bus: bus });
  var MAX_TERMINAL = 5000;

  var st = S.create({});          // the state as the bus has it (folded here too: no event is missed between asks)
  var term = [];                  // terminal rows in the order they came
  var tn = 0;
  var view = 'runs';
  var shown = {};                 // id -> cells of what the table holds (for the e2e checks: the grid keeps its own)
  var answered = false;
  var paused = false;
  var waiting = [];

  function siblings() { return T.skinPort.siblings(window) || []; }
  function views() { return L.views(st.view()); }
  function mirror(a) { return st.view().mirrors.find(function (m) { return m.address === a; }); }

  function say() {
    var vs = views();
    viewEl.textContent = (vs.indexOf(view) + 1) + '/' + vs.length + ' ' + view;
    headEl.textContent = view === 'runs' ? st.view().runs.length + ' running' : view === 'flows' ? st.view().flows.length + ' steps' : view === 'terminal' ? term.length + ' lines' : L.mirrorHead(mirror(view));
    var parts = [];
    if (!answered) parts.push(siblings().length ? 'no activity_bus in this skin (skin add activity_bus)' : 'alone: open it in a skin with activity_bus');
    else if (paused) parts.push('paused' + (waiting.length ? ' · ' + waiting.length + ' waiting' : ''));
    stateEl.textContent = parts.join(' · ');
    stateEl.className = !answered ? 'none' : paused ? 'paused' : '';
  }

  function cols(list) { return list.map(function (c) { return { key: c[0], label: c[1] }; }); }

  // the whole table of the current view
  function setRows(rows) {
    shown = {};
    rows.forEach(function (r) { shown[r.id] = r.cells; });
    grid.setRows(rows);
  }
  function draw() {
    if (view === 'runs') { grid.setColumns(cols(L.RUN_COLUMNS)); setRows(L.runRows(st.view())); }
    else if (view === 'flows') { grid.setColumns(cols(L.FLOW_COLUMNS)); setRows(L.flowRows(st.view())); }
    else if (view === 'terminal') { grid.setColumns(cols(L.TERMINAL_COLUMNS)); setRows(term); }
    else {
      var m = mirror(view);
      var rows = m ? m.rows : [];
      grid.setColumns(cols(L.mirrorColumns(rows)));
      setRows(L.mirrorRows(rows, m && m.truncated || 0));
    }
    grid.render();
    say();
  }

  function atBottom() { return gridEl.scrollTop + gridEl.clientHeight >= gridEl.scrollHeight - 4; }
  function addRows(rows) {
    var end = atBottom();
    rows.forEach(function (r) { shown[r.id] = r.cells; grid.patchRow(r.id, r.cells); });
    grid.render();
    if (end) gridEl.scrollTop = gridEl.scrollHeight;
  }

  function take(e) {
    if (!st.apply(e)) return;
    if (e.kind === 'terminal' && Array.isArray(e.lines)) {
      var rows = L.terminalRows(e.source, e.stream, e.lines, tn);
      tn += rows.length;
      term = term.concat(rows);
      if (term.length > MAX_TERMINAL) term = term.slice(term.length - MAX_TERMINAL);
      if (view === 'terminal') addRows(rows);
    } else if (e.kind === 'matrix' && e.address === view) {
      var m = mirror(view);
      if (e.op === 'append' && m && L.mirrorColumns(e.rows).every(function (c) { return grid.getState().columns.some(function (g) { return g.key === c[0]; }); })) {
        addRows(L.mirrorRows(e.rows, (m.truncated || 0) + m.rows.length - e.rows.length));
      } else draw();
    } else if (view === 'runs' && (e.kind === 'running' || e.kind === 'completed' || e.kind === 'error')) draw();
    else if (view === 'flows' && e.kind === 'flow') draw();
    say();
  }

  function load(snap) {
    st.load(snap);
    term = [];
    (snap.terminal || []).forEach(function (t) {
      var rows = L.terminalRows(t.source, t.stream, t.lines || [], tn);
      tn += rows.length;
      term = term.concat(rows);
    });
    if (views().indexOf(view) < 0) view = 'runs';
    draw();
  }

  function fromBus(meta) { return S.fromMyBus(meta, siblings()); }
  bus.on('activity.snapshot', function (p, meta) {
    if (!fromBus(meta) || !p || !p.snapshot) return;
    if (p.req && p.req.indexOf(reqTag) !== 0) return;
    answered = true;
    if (paused) waiting = [];
    load(p.snapshot);
  });
  // the kinds this panel shows (the bus passes any kind on; a later one is simply not taken here)
  function onEvent(p, meta) {
    if (!fromBus(meta) || !p || !p.event) return;
    if (paused) { waiting.push(p.event); say(); return; }
    take(p.event);
  }
  bus.on('activity.running', onEvent);
  bus.on('activity.completed', onEvent);
  bus.on('activity.error', onEvent);
  bus.on('activity.terminal', onEvent);
  bus.on('activity.matrix', onEvent);
  bus.on('activity.flow', onEvent);

  var reqTag = 'al-' + Math.random().toString(36).slice(2, 8) + '-';
  var asks = 0;
  (function ask() {
    if (answered) return;
    bus.post('activity.ask', { req: reqTag + (++asks) });
    say();
    setTimeout(ask, 2000);
  })();

  function turn(d) {
    var vs = views();
    var i = vs.indexOf(view);
    view = vs[(i + d + vs.length) % vs.length];
    draw();
  }

  gridEl.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (grid.getState().filterPrompt) { var n0 = T.keymap.normalize(e); if (n0 && grid.handleKey(n0)) { e.preventDefault(); grid.render(); } return; }
    if (e.key === 't' || e.key === 'T') { e.preventDefault(); turn(e.key === 't' ? 1 : -1); return; }
    if (e.key === 'p') {
      e.preventDefault();
      paused = !paused;
      if (!paused) { var w = waiting; waiting = []; w.forEach(take); }
      say();
      return;
    }
    var n = T.keymap.normalize(e);
    if (n && grid.handleKey(n)) { e.preventDefault(); grid.render(); }
  });

  draw();
  window.activityLog = {
    views: views,
    view: function () { return view; },
    turn: turn,
    paused: function () { return paused; },
    cells: function () { return grid.getState().order.map(function (id) { return shown[id]; }); },
    head: function () { return headEl.textContent; },
  };
})();
