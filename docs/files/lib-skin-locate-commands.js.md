# `lib/skin/locate-commands.js`

The `panel locate ...` lines of a skin's input form: a work's terminals as panels of one line of the skin, one shown and the others
made small. Wired by `lib/skin/frame-code.js` (`locateLine`), run from `lib/skin/frame-lines.js` (the line `panel`). Its pure parts
(`parse`, `check`, `pick`) are tested in `test/locate-commands.test.js`; the whole in a browser by `test/e2e/panel_locate.mjs`.

**Decisions homed here**: [D-panel-locate](#d-panel-locate)

What follows is what the code does; when they disagree, the code is right and this page is to be fixed.

## Lines

| Line | What it does |
|---|---|
| `panel locate open <path> [<line>]` | read the list (a path under the FS root or `~work/`), and add an xterm for each target that has none in this frame yet, at the end of that line (none: the focused one, else the 1st). Each xterm runs the target's `cmd` (`xterm.html?cmd=`), its band says the target and its steps (`a (1, 4)`). Again: nothing is added for the targets open |
| `panel locate pickup <n>` | step `n`'s terminal back to its size and focused (entered, so typing goes there); every other terminal of the list made small (`block min`: its band). A number not in the list is refused and nothing changes |
| `panel locate sync` | read the list again; targets new to it are said (`open` adds them), targets gone from it are said (their panels stay) |
| `panel locate` | the steps, one a line: the target, `msg`, where its terminal is and whether it is small |

## The list

What `witness locate WORK` prints (witness's `docs/work.md` "Panes without the flow window"):

```json
{ "version": 1, "work": "lean",
  "steps": [ { "n": 1, "target": "a", "msg": "start a" }, { "n": 2, "target": "b", "msg": "check b" } ],
  "targets": { "a": { "cmd": ["witness", "pane", "lean", "a"] }, "b": { "cmd": ["witness", "pane", "lean", "b"] } } }
```

A step a line; several steps may have one target (one terminal). `version` may be left out (1). Refused, with why: not JSON, a `work`
or target id that is not letters, digits, `_`, `-`; a `cmd` that is not a non-empty array of strings, or has a string with a blank (an
xterm's `?cmd=` is split at blanks); no steps; a step number twice; a step naming a target not in `targets`. `msg` is shown as it is,
never read.

<a id="d-panel-locate"></a>

## D-panel-locate — a work's terminals are xterms of one line of the skin, and choosing a step is making the others small

**What**: tezcatl does what witness tui's ③ does with tmux panes — one target's terminal shown, the others running out of sight —
with its own skin. A list (steps and the command of each target's terminal) is read; each target gets an xterm in one line;
`pickup <n>` unmins step n's terminal and mins every other of the list. The list comes from witness (`witness locate`), and each
terminal is `witness pane <work> <target>`, which attaches to that target's own tmux session on witness's tmux server.

**Why**:
- Choosing a step is one command whatever the step: the person says the step's number, and which panels become small is computed from
  the list. No panel or block keeps anything of its own for it; the list is the record.
- The terminals stay witness's: started as ③'s are (`cwd`, `command`, `env`), their output in the same pane log that witness mirrors
  (activity_log's `matrix:<work>.<target>/pane`). tezcatl only shows them.
- What a work is (its file, which steps are right) is witness's. tezcatl reads only the list's shape; a step witness found wrong is
  already left out, and `msg` is shown, never interpreted (the core of the design: no backend's text is parsed).
- The list is generic: steps and commands. Any tool printing that shape can use it.

**Not chosen**:
- *A witness_panel passing targets over the bus, and a `where` searching every skin for the panels* (the first idea): the terminals
  live in the line `open` made, so where they are is known; the roll call (`work.who`) is not needed.
- *Running the target's `command` in the xterm directly*: the pane log and its mirror would be lost, and closing the panel would end
  the program. Attaching keeps both with witness.
- *Attaching to witness tui's own session*: a tmux client shows its session's current window, and ③ swaps panes inside it; one
  session a target lets each xterm show its own. witness refuses a work in both at once.
- *`pickup` through the focused block's `block min`*: it would move the focus round every panel; the frame's state is changed at once.
- *A min of a line (`block min line`)*: the band stays, so each small terminal still says which target it is.

**Outside it**: the xterms' commands are kept only in this page's memory (as `env xterm`'s directory): after the frame's window is
reloaded, its xterms start plain shells and the list is forgotten — `skin del` them and `panel locate open` again. A terminal moved
to another line or closed is found where it is or said as not open.
