# `lib/activity/activity-bus-page.js`

The page script of activity_bus: the one connection of its skin to witness, passing every event to the skin's activity panels.

**Decisions homed here**: [D-activity](#d-activity)

**Takes part in**: [D-xipe-relay](lib-relay-xipe_socket.exs.md#d-xipe-relay) (witness is one more backend the relay serves),
[D-citlalpol-bus](lib-citlalpol-citlalpol-bus-page.js.md#d-citlalpol-bus) (the same bus, log and asking shape),
[D-matrix-shell](lib-xipe-matrix-grid.js.md#d-matrix-shell) (activity_log is its exception, as citlalpol_log is),
[D-poca-secret](lib-relay-secret_gate.exs.md#d-poca-secret)

<a id="d-activity"></a>

## D-activity — witness's events reach a skin through one bus panel over the relay's /witness, and the activity panels only show them

**Decided** (2026-12-10, crux): [witness](https://github.com/Crux-xurC/witness) (another program, not part of Tezcatl: it starts
the applications it is given and records their runs, their output, the steps they report and read-only mirrors of the files they
write; its protocol is its `docs/protocol.md`) is seen in Tezcatl through panels of one skin:

- **The way in is the relay's existing one.** witness is a WebSocket server speaking JSON-RPC 2.0, so the relay serves it as any such
  backend ([D-xipe-relay](lib-relay-xipe_socket.exs.md#d-xipe-relay)): `"witness"` in the relay root's `backends.json` and
  `witness.json` (`{".": {"mode": "connect", "host": "127.0.0.1", "port": 4500}}`), and the pages use `/witness`. No route of its own,
  no authentication between daemons: the relay connects out to witness as it does to Xipe Totec, and witness refuses a connection
  with an `Origin` (a browser) as `xipe start` does
- **activity_bus** — the one connection for its skin (`lib/xipe/xipe-session.js`, as xipe_bus). On every (re)connection it asks witness
  for a snapshot and holds the events that cross it; then each new event goes to the panels of the same skin as `activity.<kind>
  {event}` and each snapshot as `activity.snapshot {snapshot}`. **It does not know the kinds**: any kind of witness's shape is posted
  as `activity.<kind>`, so a kind witness adds later needs only its takers. It answers a panel opened later with the state it keeps
  (`activity.ask` → `activity.snapshot {req, snapshot}`, to the asker). It shows only whether events flow; it sends witness nothing but
  `initialize` and `snapshot`
- **activity_log** — what witness sends as tables (the matrix grid), from the bus of its own skin only, in views turned with `t` / `T`:
  the runs (open runs, and applications that are not running), the **steps of works** (once there are any: the status set last of each
  step in witness tui, `flow` events — where a person is, 2026-12-10), the terminal output (source, stream, line), and **one view a mirror**
  (its rows by their keys, anything else as one value; above it the file, its time, when witness read it, what was left out). Terminal
  lines and a mirror's appended rows are only added at the bottom (the exception of D-citlalpol-bus, for the same reason); a mirror's
  reset replaces its table. `p` pauses (what comes meanwhile waits, counted). A snapshot (witness restarted, the relay reconnected)
  replaces everything the log had
- **witness and witness_set** (2026-12-10, crux: like claude and codex, a terminal, but one that can be told apart and placed by a
  skin). `witness` is `xterm.html?cmd=witness tui` — witness's flow window (a work's steps, the terminal each happens in, switched in
  tmux; witness's `docs/work.md`). It is a terminal and nothing more: the panel knows no work, the person chooses one inside (`/resume`,
  `/open`); closing it detaches, the work's terminals stay. `syntheses/witness_set.json` puts it (the main) beside activity_bus (a
  one-line bar) and activity_log, so the steps' statuses (`flows`) are seen as they are set. activity_map is not in it: it needs its
  file (`activity_map <path>`), and the frame's line reaches the skin's activity_map panels, not one inside a synthesis
- **activity_map** — a picture moved by the events (2026-12-10, crux: the picture and the correspondence are two things a person
  makes, nested in one file). `activity.json` names an SVG (relative to it) and rules: `when`, a pattern of addresses (`*` for any
  run of characters, nothing else special), and effects on objects of the picture by `id` — `color`, `glow`, `pulse`, `blink`, `show`,
  `hide`, `text`, `rotate`, `travel` (along a path of the picture), `reset`, each may end by itself after `for_ms`. Every rule that
  matches is applied, in the order written. The panel knows neither witness nor what the picture is of; **they meet only in
  activity.json**, so a picture of a network or a mimic diagram needs no code. The frame's `activity_map <path>` gives it the file
  (under the FS root or `~work/`, read through `/fs/read`); `r` reads again. A snapshot puts the picture back and applies the open
  runs' rules; what passed before it is not replayed. **To make the two agree**, `n` shows: objects the rules name that the picture
  lacks (errors), rules that never matched and addresses no rule matched (notes); a bad rule is left out and said, the others work.
  **The picture is a person's file and may be hostile**: three guards, each of which alone stopped a hostile SVG in the checks made
  before (a `<script>`, `on*` handlers, `javascript:` links, `<set>` on an href, `<foreignObject>`, outside `<image>`, `@import` and
  `url()`): it is sanitized (`DOMParser` runs nothing; those are taken out, and said in the notes), shown in an iframe sandboxed without
  `allow-scripts`, and under a CSP that loads nothing from outside. Effects are CSS classes and variables set from the panel; the
  picture's own animations (SMIL) are taken out, so a picture is drawn, not programmed. **What the SVG and activity.json must be**:
  [lib/activity/activity-map-page.js](lib-activity-activity-map-page.js.md)

**What the panels never do**: operate an application (input goes through the application's own way in, never through witness or
here), interpret a line or a row (every value is text, control characters shown as `\xNN`), or use a mirror as an input — a mirror
is for viewing and may lag its file (witness's `docs/scope.md`).

**Why a bus and not a connection a panel**: one connection and one snapshot a skin, and panels that come and go get the state from the
bus (as citlalpol_bus); the relay's connection to witness is shared anyway, so the bus is about one place that holds the state.

**Alternatives**: witness pushing to a new relay route `/witness` (the first plan, mict-witness development plan; it needed a route,
a daemon-to-relay authentication and resending, all of which the relay's backend connection already has); tables carried as rows a
tool sends (`row` in each message) instead of witness's mirrors (the merging of many tables would have been Tezcatl's); a panel per
kind of event (the log's views keep one table and one set of keys).
