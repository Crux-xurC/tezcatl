// lib/skin/activity-map-commands.js -- the `activity_map <path>` line of a skin's input form (the line is read
// by lib/activity/activity-map.js parse; D-activity):
//   activity_map <path>   the activity_map panel meant now reads that activity.json (activity_map.load {path});
//                         with none here, an activity_map panel is added for it
// The panel meant: the focused one, else the first of this skin. The panel says what came of it itself
// (recv.say). wire(h) does it for a page.
(function (root) {
  'use strict';

  // h: { bus, M (lib/activity/activity-map.js), recv(text, cls, ref),
  //      add(path) -> bool (an activity_map panel added, said on the receiving side),
  //      panels() -> [{id, bus, place, focused}] (this skin's activity_map panels) }
  // -> { handle(line) -> false (not this line) | bool }
  function wire(h) {
    function err(t, ref) { h.recv('! ' + t, 'err', ref || null); return false; }

    function open(path) {
      const all = h.panels();
      const p = all.filter(function (x) { return x.focused; })[0] || all[0];
      if (!p) return h.add(path);
      if (!p.bus) return err('activity_map ── the activity_map panel at ' + p.place + ' is still loading', { kind: 'panel', id: p.id });
      h.bus.post('activity_map.load', { path: path }, { to: p.bus });
      h.recv('activity_map ── ' + path + ' in the activity_map panel at ' + p.place, null, { kind: 'panel', id: p.id });
      return true;
    }

    function handle(line) {
      const c = h.M.parse(line);
      if (!c) return false;
      if (c.error) return err('activity_map ── ' + c.error);
      return open(c.path);
    }

    return { handle: handle, open: open };
  }

  const api = { wire };
  if (typeof module === 'object' && module.exports) module.exports = api;
  (root.Tezcatl = root.Tezcatl || {}).activityMapCommands = api;
})(typeof self !== 'undefined' ? self : this);
