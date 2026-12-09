# `lib/xipe/xipe-bus-page.js`

The page script of `xipe_bus`: the one holder of a skin's `/xipe` connection and single send point, so Xipe Totec's input, output and
dictionary are ordinary panels a synthesis places (`syntheses/xipe_set.json`), and `skin add xipe_set` works.

**Decisions homed here**: [D-xipe-bus](#d-xipe-bus)

**Takes part in**: [D-synthesis](lib-skin-synthesis.js.md#d-synthesis), [D-xipe-dialogue](lib-xipe-xipe-session.js.md#d-xipe-dialogue),
[D-xipe-relay](lib-relay-xipe_socket.exs.md#d-xipe-relay), [D-dictionary](lib-list-dict.js.md#d-dictionary)

<a id="d-xipe-bus"></a>

## D-xipe-bus — the dialogue window's one /xipe connection moves from the skin page into a hidden panel, so the input, output and dictionary are a synthesis

**Decided** (2026-11-30, crux): the Xipe Totec dialogue window was a skin page (`panels/skins/xipe.html`) that held the one `/xipe`
connection and wired its panes (input, output, dictionary) to it. That made the window un-composable: `skin add xipe` failed, because a
skin is opened as a window, never added into a frame. The connection and its wiring move into a hidden panel, `xipe_bus`, so the three
visible parts become ordinary panels (`xipe_input`, `xipe_output`, `dict_xipe`) that the synthesis `xipe_set` places together
([D-synthesis](lib-skin-synthesis.js.md#d-synthesis)). `skin add xipe_set` adds them; the launcher's `xipe` opens them as a frame
(`frame.html?synthesis=xipe_set`), as `matrix` opens `matrix_set`.

- **`xipe_bus`** holds the connection ([`xipe-session.js`](lib-xipe-xipe-session.js.md)) and is the one send point. Over the panel bus,
  to and from the siblings of its own skin (found by **role**, so pane names do not matter):
  - `xipe_input` (role `xipe-in`) → `xipe.input {text}` → `xipe_bus` → Xipe Totec's `input {text}`;
  - Xipe Totec's replies and `notify/*` → `xipe_bus` → `code.set {text}` → `xipe_output` (role `xipe-out`);
  - a pair of `work.json` with `xipe.sent {req}` and `xipe.answered {req, ok}`.
  - A lone `@` in a line is the last reference ([radar](lib-skin-recv-refs.js.md#d-references)); the line is sent as it then reads, its
    meaning still Xipe Totec's.
- **The dictionary is wired here too.** The skin page is gone, so `xipe_bus` does what [`skin-dict.js`](lib-list-dict.js.md#d-dictionary)
  did for a skin: the dict pane's `dict.entries` become `dict.words` for the input, and `dict.pick` an `insert`. Scoped to its own
  skin's siblings, so two xipe syntheses on one bus never feed each other.
- **A hidden panel, not a bus like citlalpol's.** `/xipe` is already a broadcast relay (every consumer sees every response), so this is
  not the "one reader avoids redundant reads" of [D-citlalpol-bus](lib-citlalpol-citlalpol-bus-page.js.md#d-citlalpol-bus); it exists for
  one connection and one send point per skin. Its state shows on the band (`panel.status`).
- **`?backend=` and `?root=` in its query** (defaults `xipe` and `.`). `xipe_set.json` gives `xipe_bus` `backend=xipe`, `root=.`; the
  `?backend=<name>` generalization ([D-xipe-relay](lib-relay-xipe_socket.exs.md#d-xipe-relay)) lives on for now in the standalone window
  `panels/skins/xipe.html?backend=<name>` (Nanahuatzin's `/nana` window). Making `skin add <backend>` place a parameterized synthesis for
  any backend is left for when a second backend is surfaced.

**Not chosen**: keeping the connection in the skin page and only adding a synthesis (two relay code paths, and `skin add xipe` still
impossible); a visible bus panel like `citlalpol_bus` (nothing to show but connection state, which the band carries); a shared relay
module imported by both the skin page and the panel (the skin page for `xipe` goes away — the window is the synthesis; only the deferred
`?backend=` window keeps the old page).

**Verified**: `test/e2e/frame_xipe_set.mjs` (`skin add xipe_set` against the real Xipe Totec copy: the four panels placed, `xipe_bus`
connects and relays a line to the transcript, the dictionary wired through the bus — yank → `p` stores → completion, `Enter` in the dict
inserts; and `frame.html?synthesis=xipe_set` as the window).
