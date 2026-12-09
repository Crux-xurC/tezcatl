// lib/xipe/xipe-bus-page.js -- the page script of xipe_bus (panels/resident/xipe_bus.html; D-xipe-bus).
// The one holder of a skin's /xipe connection, as the dialogue window's skin page used to be
// (panels/skins/xipe.html): a hidden panel so the input, output and dictionary become ordinary panels a
// synthesis places (syntheses/xipe.json), and `skin add xipe` works. Unlike citlalpol_bus -- which polls a
// read-only record file and a single reader avoids redundant reads -- /xipe is already a broadcast relay
// (every consumer sees every response); this bus exists for one connection and one send point per skin, not
// to de-duplicate reads (the difference from D-citlalpol-bus).
//
// Over the panel bus, to/from its siblings of the same skin (found by role, so pane names don't matter):
//   xipe_input (role "xipe-in")  --xipe.input {text}--> xipe_bus --`input` {text}--> Xipe Totec
//   Xipe Totec --replies, notify/*--> xipe_bus --code.set {text}--> xipe_output (role "xipe-out")
//   xipe_bus --xipe.sent {req} / xipe.answered {req, ok}--> the skin (a pair of work.json)
// A lone "@" in a line is the last reference (radar); the line is sent as it then reads -- its meaning is
// still Xipe Totec's. ?backend=<name> (default xipe) is which server the relay serves the same way (/<name>
// and <name>.json; D-xipe-relay); ?root= is the xipe.json entry name (default "."). Late-opened siblings get
// the transcript so far when they say code.ready.
(function () {
  'use strict';
  var T = window.Tezcatl;
  var bus = T.bus;
  var q = new URLSearchParams(location.search);
  var backend = /^[a-z][a-z0-9_]{0,31}$/.test(q.get('backend') || '') ? q.get('backend') : 'xipe';
  var xipeRoot = q.get('root') || '.';
  T.panelFrame.init({ role: 'xipe-bus', name: q.get('name') || (backend + '_bus') });

  var X = T.xipeTranscript;
  var MAX_LINES = 5000;
  var lines = [];
  var outId = null;
  var inId = null;
  var entries = [];
  var state = '…';

  // Only the panels of this bus's own skin (two xipe syntheses on one bus never feed each other), the same
  // scoping skin-dict.js and citlalpol_bus do.
  function siblings() { return T.skinPort.siblings(window) || []; }
  function mine(meta) {
    var id = meta && meta.from && meta.from.id;
    var sib = siblings();
    return !!id && (!sib.length || sib.some(function (s) { return s.id === id; }));
  }

  function status() {
    bus.post('panel.status', { text: state + '  (root ' + xipeRoot + ')' });
  }
  function show(more) {
    lines = X.append(lines, more, MAX_LINES);
    if (outId) bus.post('code.set', { text: lines.join('\n') + '\n' }, { to: outId });
  }

  // Siblings announce themselves with code.ready; keep the input and output ids by role (a late one still
  // gets the transcript, because show([]) pushes it when the output appears; and the dictionary words).
  bus.on('code.ready', function (_p, meta) {
    var from = meta && meta.from;
    if (!from || !mine(meta)) return;
    if (from.role === 'xipe-out') { outId = from.id; show([]); }
    if (from.role === 'xipe-in') { inId = from.id; bus.post('dict.words', { entries: entries }, { to: inId }); }
  });

  // The dictionary pane (dict_xipe) and the input, wired here as skin-dict.js wires them for a skin: the
  // skin page is gone in the synthesis, so the bus is the one place that knows which input uses the list.
  bus.on('dict.entries', function (p, meta) {
    if (!mine(meta)) return;
    entries = (p && Array.isArray(p.entries)) ? p.entries : [];
    if (inId) bus.post('dict.words', { entries: entries }, { to: inId });
  });
  bus.on('dict.pick', function (p, meta) {
    if (!mine(meta)) return;
    var word = p && p.word;
    if (typeof word === 'string' && inId) bus.post('insert', { text: word }, { to: inId });
  });
  bus.post('dict.query', {});

  // -- connection ----------------------------------------------------------------
  var session = null;
  var sending = Promise.resolve();
  T.config.load().then(function (c) {
    session = T.xipeSession.create({
      url: T.xipeSession.relayXipeUrl(c, '/' + backend),
      root: xipeRoot,
      on: {
        state: function (s) { state = s; status(); },
        // a line whose answer went with the old connection (Xipe Totec restarted) is over, unanswered
        info: function (i) {
          show(X.info(i));
          (i.ids || []).forEach(function (id) { bus.post('xipe.answered', { req: id, ok: false }); });
        },
        // said on the bus with the id of the line it answers: with xipe.sent, a pair of work.json
        reply: function (r) {
          show(X.reply(r));
          bus.post('xipe.answered', { req: r.id, ok: !r.error });
          var d = backend !== 'xipe' && r.result && r.result.data;
          if (d) bus.post('backend.data', { backend: backend, data: d });
        },
        notify: function (n) { show(X.notify(n)); },
      },
    });
    status();
  }).catch(function (e) {
    state = 'config: ' + (e && e.message || e);
    status();
  });

  function send(line) {
    sending = sending.then(function () {
      return T.radar.expand(bus, line, T.recvRefs.text).then(function (r) {
        if (r.error) { show(X.sent(line)); show(['# ' + r.error]); return; }
        show(X.sent(r.line));
        bus.post('xipe.sent', { req: session.input(r.line) });
      });
    });
  }

  bus.on('xipe.input', function (p, meta) {
    if (!(meta && meta.from && meta.from.role === 'xipe-in') || !mine(meta)) return;
    var text = p && typeof p.text === 'string' ? p.text : '';
    if (!session) { show(['# not connected yet']); return; }
    text.split(/\r?\n/).forEach(function (line) { if (line.trim()) send(line); });
  });

  // another backend's lines from a page of its own (to this backend's window only): backend.line is sent as
  // if typed (shown in the record), backend.prefill is put in the input for a person to send (never alone)
  if (backend !== 'xipe') {
    bus.on('backend.line', function (p) {
      if (!p || p.backend !== backend) return;
      var text = typeof p.text === 'string' ? p.text : '';
      if (!text.trim()) return;
      if (!session) { show(['# not connected yet']); return; }
      sending = sending.then(function () {
        show(X.sent(text));
        bus.post('xipe.sent', { req: session.input(text) });
      });
    });
    bus.on('backend.prefill', function (p) {
      if (!p || p.backend !== backend) return;
      var text = typeof p.text === 'string' ? p.text : '';
      if (!text || !inId) return;
      bus.post('code.set', { text: text }, { to: inId });
    });
  }

  window.addEventListener('pagehide', function () { if (session) session.close(); });
})();
