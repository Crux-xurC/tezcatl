ExUnit.start()

Code.require_file(Path.expand("../../lib/relay/settings.exs", __DIR__))

# D-read-only-place: a person's copy of a settings file in the config directory replaces the
# shipped one (the relay's cwd); the FS root is TEZCATL_FS_ROOT, else the home directory.
defmodule TezcatlSettingsTest do
  use ExUnit.Case, async: false

  setup do
    base = Path.join(System.tmp_dir!(), "tezcatl-settings-#{System.unique_integer([:positive])}")
    File.mkdir_p!(Path.join(base, "app"))
    File.mkdir_p!(Path.join(base, "cfg"))
    keys = ["TEZCATL_CONFIG_DIR", "XDG_CONFIG_HOME", "TEZCATL_FS_ROOT", "TEZCATL_TERM_DIR"]
    prev = Map.new(keys, &{&1, System.get_env(&1)})
    cwd = File.cwd!()
    File.cd!(Path.join(base, "app"))

    on_exit(fn ->
      File.cd!(cwd)
      Enum.each(prev, fn {k, v} -> if v, do: System.put_env(k, v), else: System.delete_env(k) end)
      File.rm_rf!(base)
    end)

    %{base: base}
  end

  test "the person's copy replaces the shipped one; else the shipped one", %{base: base} do
    System.put_env("TEZCATL_CONFIG_DIR", Path.join(base, "cfg"))
    File.write!(Path.join([base, "app", "lsp.json"]), "{}")
    File.write!(Path.join([base, "cfg", "xipe.json"]), "{}")
    assert TezcatlSettings.path("xipe.json") == Path.join([base, "cfg", "xipe.json"])
    assert TezcatlSettings.path("lsp.json") == Path.join(File.cwd!(), "lsp.json")
    # neither: the shipped place, so a reader reports the file as missing there
    assert TezcatlSettings.path("backends.json") == Path.join(File.cwd!(), "backends.json")
  end

  test "the config directory: TEZCATL_CONFIG_DIR, else XDG_CONFIG_HOME/tezcatl", %{base: base} do
    System.delete_env("TEZCATL_CONFIG_DIR")
    System.put_env("XDG_CONFIG_HOME", base)
    assert TezcatlSettings.config_dir() == Path.join(base, "tezcatl")
    System.put_env("TEZCATL_CONFIG_DIR", Path.join(base, "cfg"))
    assert TezcatlSettings.config_dir() == Path.join(base, "cfg")
  end

  test "a terminal's directory: TEZCATL_TERM_DIR, else the FS root", %{base: base} do
    System.delete_env("TEZCATL_TERM_DIR")
    System.put_env("TEZCATL_FS_ROOT", base)
    assert TezcatlSettings.term_dir() == base
    System.put_env("TEZCATL_TERM_DIR", Path.join(base, "app"))
    assert TezcatlSettings.term_dir() == Path.join(base, "app")
  end

  test "the FS root: TEZCATL_FS_ROOT, else the home directory -- not the relay's directory", %{base: base} do
    System.delete_env("TEZCATL_FS_ROOT")
    assert TezcatlSettings.fs_root() == System.user_home!()
    System.put_env("TEZCATL_FS_ROOT", base)
    assert TezcatlSettings.fs_root() == base
  end
end
