# `lib/activity/activity-map-page.js`

The page script of activity_map: a person's SVG moved by witness's events, by the rules of an `activity.json`. Its pure part is
`lib/activity/activity-map.js`, its picture `lib/activity/activity-map-svg.js`, the frame's line `lib/skin/activity-map-commands.js`.

**Takes part in**: [D-activity](lib-activity-activity-bus-page.js.md#d-activity) (where it is decided; this page says what the two
files a person makes must be)

What follows is what the code does; when they disagree, the code is right and this page is to be fixed.

## What the SVG must be

The picture is the person's file, made with any editor (Inkscape …). activity_map draws it and changes its objects; it never runs it.

| Requirement | Why / what happens otherwise |
|---|---|
| A UTF-8 text file under the FS root or `~work/`, at most 5 MB | It is read through the relay's `/fs/read` (text only, that size) |
| Well-formed XML with the root `<svg xmlns="http://www.w3.org/2000/svg">` | It is parsed as `image/svg+xml`; anything else is refused with the parser's message |
| A `viewBox` on the root | The picture is fitted to the panel (`width` / `height` 100%); without one it is not scaled |
| Every object a rule names has an `id`: a letter or `_` first, then letters, digits, `_ . : -` (at most 128), unique in the file | Objects are found by `getElementById`; a rule naming one the picture lacks is shown as an error (`n`) |
| The objects are SVG elements, not inside `<foreignObject>` | `<foreignObject>` is taken out whole |
| A colour to change is the object's `fill` **attribute**, not `fill` in its `style` or in a `<style>` rule | `color` (and `pulse` / `blink` with `color`) set the `fill` attribute; CSS outranks an attribute, so a styled fill would not change |
| Likewise no `visibility`, `filter` or `animation` in the object's `style` / CSS | `hide` / `show` set the `visibility` attribute; `glow`, `pulse`, `blink`, `travel` are CSS classes and variables set on the object |
| An object for `text` is a `<text>` or `<tspan>` with text only (no child elements) | `text` replaces its text; `reset` gives the first text back only to an element without children |
| An object for `rotate` keeps its own `transform` on a parent `<g>` | `rotate` sets the object's `transform` (about the centre of its box); `reset` gives the first one back |
| A path for `travel` is an element with a `d` (a `<path>`), with an `id`; **the travelling object drawn at 0,0** (e.g. `<circle cx="0" cy="0" r="6"/>`) | The object is moved along the path with CSS `offset-path`; its own position adds to the path's, so an object drawn elsewhere travels a shifted path |
| Nothing it needs from outside the file: no linked or embedded pictures (also no `data:` URIs), web fonts, external `<use>` | Every `href` / `xlink:href` / `src` not starting with `#` is taken out, and every `url(...)` not to `#…`; a `<style>` with `@import` or such a `url()` is emptied; and a CSP loads nothing. Draw pictures as paths; system fonts only |
| No scripts, event handlers, links or animations of its own | `<script>`, `on*` attributes, `<iframe>` `<object>` `<embed>` `<audio>` `<video>`, and SMIL (`<animate>`, `<set>`, `<animateMotion>`, `<animateTransform>`, `<animateColor>`, `<discard>`) are taken out (they can set an `href`). Movement is the rules' effects. Whatever was taken out is listed in the notes (`n`) |

Even if something gets past the sanitizing, the picture is in an iframe sandboxed without `allow-scripts` and under the CSP
`default-src 'none'; style-src 'unsafe-inline'; img-src data:` — each of the three guards alone stopped a hostile SVG in the checks
(`test/e2e/activity_map.mjs`). Under `prefers-reduced-motion` the pulsing, blinking and travelling do not move.

## What activity.json must be

```json
{ "version": 1,
  "image": "flow.svg",
  "rules": [
    { "when": "running:xipe_totec/*/eval",
      "effects": [ { "target": "eval", "type": "pulse", "color": "#1cc8ff", "period_ms": 800 },
                   { "target": "label", "type": "text", "value": "calculating" } ] },
    { "when": "completed:xipe_totec/*/eval",
      "effects": [ { "target": "eval", "type": "reset" },
                   { "target": "eval", "type": "color", "value": "#22c55e", "for_ms": 3000 } ] } ] }
```

| Key | Requirement |
|---|---|
| the file | UTF-8 JSON, an object, under the FS root or `~work/`, given by the frame's `activity_map <path>` (or the panel's `?path=`) |
| `version` | `1` |
| `image` | The SVG's path **relative to activity.json's directory** (`..` may be used; the relay keeps it inside the FS root), or `~work/…`. Not absolute, not a URL |
| `rules` | An array, applied in the order written |
| `rules[].when` | A pattern of witness's addresses: `*` stands for any run of characters (`/` too); every other character is itself (`.` is a dot). The whole address must match |
| `rules[].effects` | A non-empty array of effects (below), applied in order |

A rule with a mistake is left out and said (`n`, and on the receiving side); the other rules still work. A missing or unreadable
file, or a file that is not JSON, is said and nothing is drawn.

**Effects** — every effect has `target` (an `id` of the picture) and `type`; any effect may have `for_ms` (a number ≥ 0): after it
the object is put back as it was before its first effect (all its effects, not only that one).

| `type` | Also | What it does |
|---|---|---|
| `color` | `value` (required): a colour — `#rgb` … `#rrggbbaa`, a name, `rgb(…)` / `hsl(…)` | sets `fill` |
| `glow` | `color` (default `#0cf`) | a glow around the object |
| `pulse` | `color`, `period_ms` (default 1000) | fades in and out; with `color`, also sets `fill` |
| `blink` | `color`, `period_ms` (default 500) | on and off |
| `show` / `hide` | — | `visibility` visible / hidden |
| `text` | `value` (required; shown as text) | the object's text |
| `rotate` | `deg` (default 0) | turned about the centre of its box |
| `travel` | `path` (required): the `id` of a path of the picture; `period_ms` (default 2000) | moves along the path, again and again |
| `reset` | — | back to how it was before its first effect |

**Addresses** (witness's `docs/protocol.md`; `<source>` is an application's or a mirror's source name in witness's configuration):

| Address | When |
|---|---|
| `running:<source>/<step>` | a run starts (a managed process: step `process`; a tool reporting steps: its own step names, which may have `/`) |
| `completed:<source>/<step>`, `error:<source>/<step>` | it ends (every run ends with one of the two, also when witness restarts) |
| `terminal:<source>/stdout`, `terminal:<source>/stderr` | the process wrote lines |
| `matrix:<source>/<mirror>` | a mirrored file changed (or went missing); a work's target's terminal (witness tui): `matrix:<work>.<target>/pane` |
| `flow:<work>/<step>/<status>` | a step of a work was given a status in witness tui (`todo`, `doing`, `done`, `stopped`; witness's `docs/work.md`) — e.g. a picture of the flow, a step coloured by its status |

**When rules are applied**: each event as it comes. When the bus (re)connects to witness, a snapshot comes: the picture is put back as
it was and the rules of the runs open now (`running:…`) and of each step's last status (`flow:…`; witness keeps them across its
restarts) are applied again, in the order they happened; output, mirrors and ended runs from before are not replayed — write rules so
that what a running step shows is set by its `running:` rule and taken away by its `completed:` / `error:` rules, and so that each
status of a step sets what it shows (a `reset` first, as a step goes from `doing` to `done`).

**Making the two agree**: `n` shows the ids the rules name that the picture lacks, the rules that never matched, and the last
addresses no rule matched (copy one into a `when`). `r` reads activity.json and the picture again.
