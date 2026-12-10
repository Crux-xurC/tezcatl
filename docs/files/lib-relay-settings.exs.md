# `lib/relay/settings.exs`

Where the relay finds a settings file and the FS root (`TezcatlSettings`). Its counterpart for the pages is `nix/pages.py`, the page
server, which looks the same way for the files the pages fetch.

**Decisions homed here**: [D-read-only-place](#d-read-only-place)

<a id="d-read-only-place"></a>

## D-read-only-place — tezcatl runs from a place it does not write to; a person's files are looked up first, in the XDG directories

**Decided** (2026-12-10, crux; the course of 2026-12-01: change Tezcatl rather than copy it somewhere writable). tezcatl may run from a
read-only place (a Nix store path, through mict), so it writes nothing into its own directory and reads a person's own files from
elsewhere. What it writes was already outside (`$XDG_STATE_HOME/tezcatl/`: `ids`, `mirror`, `work`, `juncture`; the dictionary and the
tree skin's slots in `~work/` since 2026-12-01). What a person keeps is now looked up first:

| What | Where it is looked for, in order |
|---|---|
| A settings file the pages fetch (`config.json`, `lsp.json`, `code.json`, `compile.json`, `project_env.json`, `work.json`, `xipe.json`, `citlalpol.json`) | the config directory, else the one shipped (the tezcatl directory) |
| A settings file the relay reads (`backends.json`, `<backend>.json` such as `xipe.json` or `witness.json`, `lsp.json`, `project_env.json`) | the config directory, else the relay's directory (its cwd: the shipped one) |
| `local/` (a person's skins, thema, docks, blocks, syntheses, `list_kinds/panels_and_skins.json`), served at `/local/` | the config directory's `local/`, else the tezcatl directory's `local/` |
| `fonts/` (Senobi Gothic, never distributed), served at `/fonts/` | `$XDG_DATA_HOME/tezcatl/fonts/`, else the tezcatl directory's `fonts/` |
| `local.env` (this machine's variables), sourced by `nix/t`, `nix/db` and the dev shell | the config directory's, else the tezcatl directory's |
| The FS root | `TEZCATL_FS_ROOT`, else **the home directory** (was: the relay's directory) |
| Where a terminal starts when its page asks for no directory | `TEZCATL_TERM_DIR`, else the FS root (was: the relay's directory) |

The config directory is `$TEZCATL_CONFIG_DIR`, else `$XDG_CONFIG_HOME/tezcatl`, else `~/.config/tezcatl`.

- **A person's copy replaces the shipped file as a whole**, no merging: what is read is one file a person can open and read, and a shipped
  file that changes does not mix with an old copy unseen. The cost: a person who changes one key of `config.json` keeps a whole copy
- **The shipped place stays the fallback**, so a checkout that keeps its git-ignored files beside the pages (`local/`, `fonts/`,
  `backends.json`, `local.env`) works as before; nothing has to be moved for it
- **The FS root's default is the home directory**, not the relay's directory: in a package that directory is a store path, not the
  person's files. Refusing to start without `TEZCATL_FS_ROOT` was the other choice; the home directory is what a person opening files
  expects
- **A terminal asked for no directory starts in `TEZCATL_TERM_DIR`, else the FS root** (2026-12-10, crux), not in the relay's
  directory: from the package that is a store path, and a program that keeps things per directory (Claude Code's history, which
  `/resume` lists) found itself in a new place. `TEZCATL_TERM_DIR` (`local.env`) keeps the directory a person's terminals have
  always started in
- **The page server is `nix/pages.py`** (python's `http.server` with the lookups above), not `python3 -m http.server`, which serves one
  directory only. Only the names listed are looked up at the top; anything else is served from the tezcatl directory as before (so
  `backends.json`, never fetched by the pages, is not served from the config directory). A path that would leave `local/` or `fonts/`
  is refused
- The E2E stack (`test/e2e/stack.sh`) gives the page server and the relay a config directory of their own, so this machine's
  `~/.config/tezcatl/` is never read by the tests

**The package** (`nix build`, `packages.default`: `bin/tezcatl`, 2026-12-10): the tracked files under `share/tezcatl/` in the store,
started by `nix/t` as `t` is. It names its own Elixir, Python and the relay's Hex packages by absolute path (`TEZCATL_ELIXIR`,
`TEZCATL_PYTHON`, `TEZCATL_PA`); `nix/t` takes them, passes none on, and gives the person's `PATH` to the relay. Checked from the store
with a bare `PATH` on ports of its own: the pages, the settings from the config directory, a terminal getting exactly the `PATH` given.

**Only the Nix build does this** (the 2026-12-02 rule: a difference the Nix and the Nix-free version do not share is written down):

- The relay's Hex packages are given to the relay alone as `-pa` (one per `ebin` directory), not as `ERL_LIBS` as the dev shell does:
  every terminal, language server and Xipe Totec REPL the relay starts would inherit `ERL_LIBS`
- `nix/t` keeps the `PATH` it was given in `TEZCATL_USER_PATH` and the relay (`main.exs`) puts it back first thing: `elixir`'s and
  `erl`'s start scripts put Erlang's directories in front, which the relay's children would inherit. In the dev shell this changes
  nothing visible (Erlang is on the shell's `PATH` already)
- erlexec (terminals) needs `SHELL` or `USER` in the environment; a start from a login (Poca's box, a terminal) has both

**Not chosen**: a writable copy of the package to run from (the course of 2026-12-01); merging a person's JSON over the shipped one;
reading settings from the FS root.

**Files**: `lib/relay/settings.exs`, `nix/pages.py`, `nix/t`, `nix/db` (`local.env`), `flake.nix` (the package; the dev shell's `local.env`), `main.exs` (`backends.json`),
`lib/relay/xipe_socket.exs`, `lib/relay/lsp_socket.exs`, `lib/relay/project_env.exs`, `test/relay/settings_test.exs`,
`test/e2e/stack.sh`.
