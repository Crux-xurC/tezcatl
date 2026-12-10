// lib/activity/activity-map-page.js -- the page script of activity_map (panels/resident/activity_map.html; D-activity).
// A picture moved by witness's events: activity.json (the frame's `activity_map <path>`, or ?path=) names an SVG
// and rules; each event of the activity_bus of the same skin is matched by its address against the rules, and
// the effects of every rule that matches are applied to the picture's objects, in the order written. The
// panel knows neither witness nor what the picture is of: the two meet only in activity.json.
//
// A snapshot (on opening, and whenever the bus reconnected) puts the picture back as it was and applies the
// rules of the runs open now and of each step's last status (flow events of witness tui), in the order they
// happened; what passed before it (ended runs, output, mirrors) is not replayed.
// r reads the files again, n shows / hides the notes: objects the rules name that the picture lacks (errors),
// rules that never matched, addresses no rule matched -- what a person needs to make the two agree.
(function () {
  'use strict';
  var T = window.Tezcatl;
  var bus = T.bus;
  var M = T.activityMap, S = T.activityState, SVG = T.activityMapSvg;
  var params = new URLSearchParams(location.search);
  T.panelFrame.init({ role: 'activity_map', name: params.get('name') || 'activity_map' });

  var picEl = document.getElementById('pic');
  var whatEl = document.getElementById('what');
  var stateEl = document.getElementById('state');
  var notesEl = document.getElementById('notes');
  if (T.panelFrame.setFocusTarget) T.panelFrame.setFocusTarget(document.body);

  var path = params.get('path') || null;
  var compiled = null;         // {image, rules, problems}
  var pic = null;              // the mounted picture
  var book = null;             // M.ledger
  var errors = [];             // what is wrong now (the files, missing objects, effects that failed)
  var answered = false;
  var runs = [];               // the open runs of the last snapshot and after (their running events)
  var flows = [];              // the last flow event of each step of each work
  var applied = 0;
  var reqTag = 'am-' + Math.random().toString(36).slice(2, 8) + '-';

  function siblings() { return T.skinPort.siblings(window) || []; }
  function tell(text, err) { bus.post('recv.say', { text: text, cls: err ? 'err' : null }); }

  function fsBase() {
    return T.config.load().then(function (cfg) {
      var u = cfg && cfg.connections && cfg.connections[0] && cfg.connections[0].url;
      if (!u) throw new Error('config.json has no relay URL');
      var x = new URL(u);
      return (x.protocol === 'wss:' ? 'https:' : 'http:') + '//' + x.host;
    });
  }
  function read(p) {
    return fsBase().then(function (b) { return fetch(b + '/fs/read?path=' + encodeURIComponent(p), { cache: 'no-store' }); })
      .then(function (r) {
        if (!r.ok) return r.text().then(function (t) { var m = ''; try { m = JSON.parse(t).error; } catch (_) {} throw new Error('cannot read ' + p + (m ? ': ' + m : ' (HTTP ' + r.status + ')')); });
        return r.text();
      });
  }

  function say() {
    var parts = [];
    if (!path) parts.push('no activity.json (activity_map <path>)');
    else if (!answered) parts.push(siblings().length ? 'no activity_bus in this skin (skin add activity_bus)' : 'alone: open it in a skin with activity_bus');
    else parts.push(applied + ' effects applied');
    if (errors.length) parts.push(errors.length + ' error' + (errors.length > 1 ? 's' : '') + ' (n)');
    var never = book ? book.never().length : 0;
    var un = book ? book.unmatched().length : 0;
    if (never || un) parts.push(never + ' rules unmatched · ' + un + ' addresses unmatched (n)');
    stateEl.textContent = parts.join(' · ');
    stateEl.className = errors.length ? 'err' : !path || !answered ? 'none' : '';
    if (!notesEl.hidden) notes();
  }

  function notes() {
    var lines = [];
    if (errors.length) lines.push('errors:', ...errors.map(function (e) { return '  ' + e; }));
    if (book) {
      var never = book.never();
      if (never.length) lines.push('rules that never matched:', ...never.map(function (r) { return '  ' + r; }));
      var un = book.unmatched();
      if (un.length) lines.push('addresses no rule matched (the last ' + un.length + '):', ...un.map(function (a) { return '  ' + a; }));
    }
    if (pic && pic.removed.length) lines.push('taken out of the picture: ' + pic.removed.join(', '));
    notesEl.textContent = lines.length ? lines.join('\n') : 'nothing to note';
  }

  function fail(msg) { errors.push(msg); say(); tell('! activity_map ── ' + msg, true); }

  function load(p) {
    path = p;
    errors = [];
    compiled = null;
    book = null;
    whatEl.textContent = p;
    document.title = 'activity_map ' + p + ' — Tezcatl';
    say();
    return read(p).then(function (text) {
      var doc;
      try { doc = JSON.parse(text); } catch (_) { throw new Error(p + ' is not JSON'); }
      var c = M.compile(doc, p);
      if (c.error) throw new Error(c.error);
      compiled = c;
      book = M.ledger(c.rules);
      errors = c.problems.slice();
      return read(c.image);
    }).then(function (svg) {
      return SVG.mount(picEl, svg);
    }).then(function (m) {
      if (m.error) throw new Error(compiled.image + ': ' + m.error);
      pic = m;
      whatEl.textContent = p + ' · ' + compiled.image + ' · ' + compiled.rules.length + ' rules';
      M.missing(compiled.rules, pic.has).forEach(function (id) { errors.push('no object "' + id + '" in ' + compiled.image + ' (the rules name it)'); });
      replay();
      say();
      tell('activity_map ── ' + p + (errors.length ? ' (' + errors.length + ' to fix: n shows them)' : ''), !!errors.length);
    }).catch(function (e) { pic = null; fail(e && e.message || String(e)); });
  }

  function effects(address) {
    if (!compiled || !pic) return;
    var hits = M.matching(compiled.rules, address);
    book.seen(address, hits);
    hits.forEach(function (r) {
      r.effects.forEach(function (e) {
        var err = pic.apply(e);
        if (err) { if (errors.indexOf(err) < 0) errors.push(err); }
        else applied += 1;
      });
    });
  }

  // the picture as the open runs say now
  function replay() {
    if (!pic) return;
    pic.resetAll();
    runs.concat(flows).sort(function (a, b) { return (a.sequence || 0) - (b.sequence || 0); }).forEach(function (e) { effects(e.address); });
  }

  function take(e) {
    if (!e || typeof e.address !== 'string') return;
    if (e.kind === 'running') runs.push(e);
    else if (e.kind === 'completed' || e.kind === 'error') runs = runs.filter(function (r) { return r.run_id !== e.run_id; });
    else if (e.kind === 'flow') flows = flows.filter(function (f) { return !(f.source === e.source && f.step === e.step); }).concat([e]);
    effects(e.address);
    say();
  }

  function fromBus(meta) { return S.fromMyBus(meta, siblings()); }
  bus.on('activity.snapshot', function (p, meta) {
    if (!fromBus(meta) || !p || !p.snapshot) return;
    if (p.req && p.req.indexOf(reqTag) !== 0) return;
    answered = true;
    runs = (p.snapshot.runs || []).slice();
    flows = (p.snapshot.flows || []).slice();
    replay();
    say();
  });
  function onEvent(p, meta) { if (fromBus(meta) && p && p.event) take(p.event); }
  bus.on('activity.running', onEvent);
  bus.on('activity.completed', onEvent);
  bus.on('activity.error', onEvent);
  bus.on('activity.terminal', onEvent);
  bus.on('activity.matrix', onEvent);
  bus.on('activity.flow', onEvent);

  // the frame's `activity_map <path>` (lib/skin/activity-map-commands.js)
  bus.onMine('activity_map.load', function (p) { if (p && typeof p.path === 'string' && p.path) load(p.path); });

  var asks = 0;
  (function ask() {
    if (answered) return;
    bus.post('activity.ask', { req: reqTag + (++asks) });
    say();
    setTimeout(ask, 2000);
  })();

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'r' && path) { e.preventDefault(); load(path); }
    else if (e.key === 'n') { e.preventDefault(); notesEl.hidden = !notesEl.hidden; say(); }
  });

  if (path) load(path); else say();
  window.activityMap = {
    path: function () { return path; },
    errors: function () { return errors.slice(); },
    applied: function () { return applied; },
    never: function () { return book ? book.never() : []; },
    unmatched: function () { return book ? book.unmatched() : []; },
    removed: function () { return pic ? pic.removed.slice() : []; },
    doc: function () { return pic ? pic.frame.contentDocument : null; },
    load: load,
  };
})();
