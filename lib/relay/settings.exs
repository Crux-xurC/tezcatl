defmodule TezcatlSettings do
  @moduledoc """
  Where the relay finds a settings file and the FS root (D-read-only-place).

  tezcatl runs from a place it does not write to (a Nix store path): the files it
  ships are the defaults, in the relay's directory (its cwd: the repository, or
  the package's copy). A person's own copy of a settings file, under the same
  name in the config directory, replaces the shipped one as a whole (no
  merging): `$TEZCATL_CONFIG_DIR`, else `$XDG_CONFIG_HOME/tezcatl`, else
  `~/.config/tezcatl`. The page server (nix/pages.py) looks the same way for
  the files the pages fetch.

  The FS root is `TEZCATL_FS_ROOT`, else the home directory -- never the relay's
  directory, which may be read-only and is not the person's files.
  """

  @doc "The person's config directory (it may not exist)."
  def config_dir do
    case System.get_env("TEZCATL_CONFIG_DIR") do
      d when is_binary(d) and d != "" ->
        Path.expand(d)

      _ ->
        base =
          case System.get_env("XDG_CONFIG_HOME") do
            x when is_binary(x) and x != "" -> x
            _ -> Path.join(System.user_home!(), ".config")
          end

        Path.join(base, "tezcatl")
    end
  end

  @doc "The path of the settings file `name`: the person's copy if there is one, else the shipped one."
  def path(name) do
    own = Path.join(config_dir(), name)
    if File.regular?(own), do: own, else: Path.join(File.cwd!(), name)
  end

  @doc """
  Where a terminal starts when its page asks for no directory: TEZCATL_TERM_DIR,
  else the FS root. Programs that keep things per directory (Claude Code's
  history) see the same directory every time, whatever the relay's own.
  """
  def term_dir do
    case System.get_env("TEZCATL_TERM_DIR") do
      d when is_binary(d) and d != "" -> Path.expand(d)
      _ -> fs_root()
    end
  end

  @doc "The FS root: TEZCATL_FS_ROOT, else the home directory."
  def fs_root do
    case System.get_env("TEZCATL_FS_ROOT") do
      r when is_binary(r) and r != "" -> r
      _ -> System.user_home!()
    end
  end
end
