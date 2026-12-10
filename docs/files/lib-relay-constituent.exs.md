# `lib/relay/constituent.exs`

The settings files of the tools a person uses, as one table (`Constituent`), and the files themselves given out by the relay as
`~cons/<id>/<file>`. Its HTTP entrance is `lib/relay/constituent_handler.exs` (`/constituent`); the frame's `cons` lines are
`lib/view/constituent.js` (parsing) and `lib/skin/constituent-commands.js` (what each does); the intent `constituent.look` is
`lib/view/constituent-intent.js`; the panel is the table (`matrix.html`) of the declared kind `matrix_kinds/constituent.json`.

**Decisions homed here**: [D-constituent](#d-constituent)

<a id="d-constituent"></a>

## D-constituent — one table of the settings files; the files opened from it, written only where the table allows

**Decided** (2026-12-10, crux). Loose coupling put each tool's settings in its own place (each tool's XDG files, Citlalpol's
`access.json`, activity pictures, witness works, and a person's own `init.el` or nvim files), which is right for each and hard to find
as a whole: getting lost among them was the problem with nvim and Emacs. With mict the places are the same on every machine, so one
table can name them.

**The table** — nine columns, in this order:

| Column | What | Who writes it |
|---|---|---|
| `id` | the row's name (`tezcatl.lsp`, `nvim.init`) | the declaration, or `cons add` |
| `provider` | the tool it belongs to | the same |
| `file` | the file's name | the same |
| `xdg` | where mict's packages look: from `$XDG_CONFIG_HOME`, `$XDG_DATA_HOME`, `$XDG_STATE_HOME`, `$XDG_CACHE_HOME`, `~`, or absolute | the same |
| `path` | where the person keeps it when they moved it; empty: `xdg` | the person (`cons edit`) |
| `desc` | the author's description | the declaration; the person for their own rows |
| `state` | `own` (a file is there), `shipped` (none, but tezcatl ships a default), `missing` — not stored, looked at each time | the relay |
| `share` | may it be handed to a sharing tool (`local.env`, `box.json`, keys: no) | the person |
| `edit` | may tezcatl write it | the person |

Rows come from tezcatl's own declaration (`constituent.json` in the relay's directory, shipped) and the person's table
(`constituent.json` in the config directory, D-read-only-place), merged by id: a person's row of the same id changes the cells it
gives. **Unlike a settings file, the person's table does not replace the shipped one whole**: it holds only the cells changed and the
rows added, so a shipped row that changes later is not hidden by an old copy. Of a shipped row only `path desc share edit` are changed
(`id provider file xdg` are the declaration's); of a row of one's own also `provider file xdg`.

**The lines** (the frame; blanks separate the words, as every frame line): `cons` (the panel), `cons look <id> <column>`, `cons view
<id>`, `cons open <id>`, `cons edit <id> <column> [<value>]`, `cons add <path>`.

- **`look` is an intent** (`constituent.look`, crux): the question "what is this cell" is one any page can ask through the input
  panel (`intent constituent.look id=… column=…`), not only the frame. A browser intent could not answer before; `browser.answers`
  (`lib/vent/resolver.js`, `lib/vent/input-panel.js`) lets one, its backend's value (or promise) sent back in `intent.ran`
- **`open` asks the `edit` column through that intent first**, then opens the file in a `code_editor` (crux: "the intent asks the ninth
  column, then code_editor opens it"). A shipped default is copied to its place first (`POST /constituent/own`): the copy then
  replaces the shipped one whole (D-read-only-place), which is what editing it means. `view` opens it read only in a `code_editor` of
  its own (`code.configure {readOnly}`), whatever its `edit`, so that one being edited is never made read only
- **`edit` changes a cell**, not the file (crux: "when the path is rewritten, a cell at a time"); with no value the cell's text goes
  to a `code_vi_minimum` and `:m` sends it (D-minimum). A row added (`cons add`) is not editable until `cons edit <id> edit true`: a
  file a person names is not written to before they say so
- **The relay enforces it, not only the page** (crux, 2026-12-10): `~cons/<id>/<file>` is a third root of `/fs` beside the FS root
  and `~work`. It is read (`/fs/read`, `/fs/stat`) for any row in the table, and written (`/fs/write`) only for a row whose `edit` is
  true (else 403 `not_editable`); it is never listed, moved, deleted or cloned. So the settings files outside the FS root (`~/.config/…`)
  are reachable, and only those the table names: widening the FS root to the home directory was the other choice, and would have
  opened everything to every panel. The directory of a place is made when it is written (the table fixed it), unlike the FS root's
- **The table is a declared kind of `matrix`** (`matrix_kinds/constituent.json`, a source `{"relay": "/constituent"}`), not a panel of
  its own: the grid, the keys, `v` and `radar` come with it, so `radar` then `cons open @` works. A declared kind may read only relay
  routes that change nothing (`RELAY_GET` in `lib/xipe/matrix-kinds.js`)

**Not done here** (`docs/issues.md`): the other tools declaring their own rows (each package's declaration gathered by mict, so that a
person's table needs only their own files), and the sharing tool (a repository shipped with mict that copies the rows whose `share`
is true and places them at their `xdg` on the receiving side). The E2E stack gives the relay XDG directories of its own, so a row's
place is never this machine's `~/.config`.

Since tezcatl's own rows name `$XDG_CONFIG_HOME/tezcatl/…`, a person who moved the config directory with `TEZCATL_CONFIG_DIR` sets their
rows' `path` (`cons edit tezcatl.lsp path …`).
