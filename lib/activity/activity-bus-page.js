// lib/activity/activity-bus-page.js -- the page script of activity_bus (panels/resident/activity_bus.html; D-activity).
// The one holder of a skin's connection to witness (the relay's /witness, served as any JSON-RPC backend:
// backends.json + witness.json, D-xipe-relay). It
//   - asks witness for a snapshot whenever the connection is (re)made, and holds the events that cross it
//   - tells the panels of the same skin each new event as activity.<kind> {event} (any kind: the bus does not
//     know them; a new kind of witness needs nothing here) and every snapshot as activity.snapshot {snapshot}
//   - answers a panel opened later with the state it keeps (activity.ask {req} -> activity.snapshot {req,
//     snapshot}, to the asker)
// It shows only whether events flow. It sends witness nothing but initialize and snapshot.
(function () {
  'use strict';
  var T = window.Tezcatl;
  var bus = T.bus;
  var q = new URLSearchParams(location.search);
  var root = q.get('root') || '.';
  T.panelFrame.init({ role: 'activity_bus', name: q.get('name') || 'activity_bus' });

  var S = T.activityState;
  var stateEl = document.getElementById('conn');
  var flowEl = document.getElementById('flow');
  var lastEl = document.getElementById('last');

  var st = S.create({});
  var conn = '…';
  var count = 0;
  var last = null;
  var lastAt = 0;
  var session = null;

  function siblings() { return T.skinPort.siblings(window) || []; }
  function mine(meta) {
    var id = meta && meta.from && meta.from.id;
    var sib = siblings();
    return !!id && (!sib.length || sib.some(function (s) { return s.id === id; }));
  }

  function show() {
    stateEl.textContent = conn;
    stateEl.className = conn === 'open' ? 'up' : conn === '…' || conn === 'connecting' ? '' : 'down';
    var busy = Date.now() - lastAt < 3000;
    flowEl.textContent = (busy ? 'running… ' : '') + count + ' events';
    flowEl.className = busy ? 'busy' : '';
    lastEl.textContent = last ? T.activityLog.line(last) : '';
    bus.post('panel.status', { text: 'witness ' + conn + ' · ' + flowEl.textContent });
  }

  function out(e) {
    var name = S.messageOf(e);
    if (!name) return;
    count += 1;
    last = e.address || e.kind;
    lastAt = Date.now();
    bus.post(name, { event: e });
  }

  function ask() {
    st.expect();
    session.send('snapshot', {});
  }

  T.config.load().then(function (c) {
    session = T.xipeSession.create({
      url: T.xipeSession.relayXipeUrl(c, '/witness'),
      root: root,
      on: {
        state: function (s) { conn = s; show(); },
        info: function (i) {
          if (i.kind === 'initialized') ask();
          else if (i.kind === 'error' || i.kind === 'exit') { conn = i.kind + (i.reason ? ': ' + i.reason : ''); show(); }
        },
        reply: function (r) {
          if (r.method !== 'snapshot') return;
          if (r.error) { conn = 'snapshot: ' + (r.error.message || JSON.stringify(r.error)); show(); return; }
          var after = st.load(r.result);
          bus.post('activity.snapshot', { snapshot: st.view() });
          after.forEach(out);
          show();
        },
        notify: function (n) {
          if (n.method !== 'witness/event') return;
          if (st.apply(n.params)) out(n.params);
          show();
        },
      },
    });
    show();
  }).catch(function (e) {
    conn = 'config: ' + (e && e.message || e);
    show();
  });

  bus.on('activity.ask', function (p, meta) {
    if (!p || !mine(meta) || st.waiting() || !st.sequence()) return;
    bus.post('activity.snapshot', { req: p.req, snapshot: st.view() }, { to: meta.from.id });
  });

  setInterval(show, 1000);
  show();
  window.activityBus = { count: function () { return count; }, conn: function () { return conn; }, view: function () { return st.view(); } };
})();
