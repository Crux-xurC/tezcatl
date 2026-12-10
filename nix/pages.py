#!/usr/bin/env python3
"""pages.py -- tezcatl's page server (D-read-only-place): python's http.server over the
tezcatl directory, which may be read-only (a Nix store path), with the person's own files
looked up first.

  /local/...       the config directory's local/ (a person's skins, themes, panels), else
                   the tezcatl directory's local/ (a checkout that kept it there)
  /fonts/...       $XDG_DATA_HOME/tezcatl/fonts/ (fonts tezcatl does not distribute), else
                   the tezcatl directory's fonts/
  /<settings>      a settings file at the top (config.json, lsp.json ... SETTINGS below):
                   the person's copy in the config directory replaces the shipped one
                   whole; else the shipped one
  anything else    the tezcatl directory, as before

The config directory: $TEZCATL_CONFIG_DIR, else $XDG_CONFIG_HOME/tezcatl, else
~/.config/tezcatl -- the same place the relay looks (lib/relay/settings.exs).

  python3 pages.py --bind 127.0.0.1 --directory <tezcatl> <port>
"""
import argparse
import functools
import http.server
import os
import posixpath
import urllib.parse

# the settings files at the top a person may replace (the pages fetch them; the relay
# reads its own through lib/relay/settings.exs)
SETTINGS = {
    "config.json", "lsp.json", "code.json", "compile.json", "project_env.json",
    "work.json", "xipe.json", "citlalpol.json",
}


def config_dir():
    d = os.environ.get("TEZCATL_CONFIG_DIR")
    if d:
        return os.path.abspath(os.path.expanduser(d))
    base = os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config")
    return os.path.join(base, "tezcatl")


def data_dir():
    base = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    return os.path.join(base, "tezcatl")


def inside(base, parts):
    """base joined with the URL's parts, or None when a part would leave it."""
    if any(p in ("", ".", "..") or os.sep in p for p in parts):
        return None
    return os.path.join(base, *parts)


class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        clean = posixpath.normpath(urllib.parse.unquote(urllib.parse.urlsplit(path).path))
        parts = [p for p in clean.split("/") if p]
        if parts and parts[0] in ("local", "fonts") and len(parts) > 1:
            own = inside(config_dir() if parts[0] == "local" else data_dir(), parts)
            if own and os.path.exists(own):
                return own
        elif len(parts) == 1 and parts[0] in SETTINGS:
            own = os.path.join(config_dir(), parts[0])
            if os.path.isfile(own):
                return own
        return super().translate_path(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bind", default="127.0.0.1")
    ap.add_argument("--directory", required=True)
    ap.add_argument("port", type=int)
    a = ap.parse_args()
    handler = functools.partial(Handler, directory=a.directory)
    with http.server.ThreadingHTTPServer((a.bind, a.port), handler) as httpd:
        httpd.serve_forever()


if __name__ == "__main__":
    main()
