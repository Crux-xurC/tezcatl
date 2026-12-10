ExUnit.start()

Code.require_file(Path.expand("../../lib/relay/settings.exs", __DIR__))
Code.require_file(Path.expand("../../lib/relay/allowed_origins.exs", __DIR__))
Code.require_file(Path.expand("../../lib/relay/fs_validate.exs", __DIR__))
Code.require_file(Path.expand("../../lib/relay/fs_handler.exs", __DIR__))
Code.require_file(Path.expand("../../lib/relay/constituent_handler.exs", __DIR__))

# The constituent table (D-constituent): the shipped declaration and the
# person's rows merged by id, the places expanded, the states, a cell changed,
# a row added -- and /fs giving the files out as ~cons/<id>/<file>, written only
# when the row's edit is true.
defmodule ConstituentTest do
  use ExUnit.Case, async: false

  setup_all do
    {:ok, _} = Application.ensure_all_started(:cowboy)
    {:ok, _} = Application.ensure_all_started(:inets)

    dispatch =
      :cowboy_router.compile([
        {:_,
         [
           {"/fs", FsHandler, []}, {"/fs/read", FsHandler, []}, {"/fs/write", FsHandler, []}, {"/fs/stat", FsHandler, []},
           {"/fs/delete", FsHandler, []}, {"/fs/rename", FsHandler, []}, {"/fs/clone", FsHandler, []},
           {"/constituent", ConstituentHandler, []}, {"/constituent/:op", ConstituentHandler, []}
         ]}
      ])

    {:ok, _} = :cowboy.start_clear(:constituent_test, %{socket_opts: [{:ip, {127, 0, 0, 1}}, {:port, 0}]}, %{env: %{dispatch: dispatch}})
    on_exit(fn -> :cowboy.stop_listener(:constituent_test) end)
    %{port: :ranch.get_port(:constituent_test)}
  end

  setup do
    base = Path.join(System.tmp_dir!(), "constituent-#{System.unique_integer([:positive])}")
    app = Path.join(base, "app")
    cfg = Path.join(base, "cfg")
    home_cfg = Path.join(base, "xdg")
    File.mkdir_p!(app)
    File.mkdir_p!(Path.join(home_cfg, "tool"))
    File.write!(Path.join(app, "conf.json"), ~s({"shipped": true}))

    File.write!(Path.join(app, "constituent.json"), ~s({"rows": [
      {"id": "app.conf", "provider": "app", "file": "conf.json", "xdg": "$XDG_CONFIG_HOME/app/conf.json", "shipped": "conf.json", "desc": "the app's", "share": true, "edit": true},
      {"id": "tool.rc", "provider": "tool", "file": "rc", "xdg": "$XDG_CONFIG_HOME/tool/rc", "desc": "the tool's", "share": false, "edit": false}
    ]}))

    File.write!(Path.join([home_cfg, "tool", "rc"]), "set x\n")
    keys = ["TEZCATL_CONFIG_DIR", "XDG_CONFIG_HOME", "TEZCATL_FS_ROOT", "TEZCATL_WORK_DIR"]
    prev = Map.new(keys, &{&1, System.get_env(&1)})
    System.put_env("TEZCATL_CONFIG_DIR", cfg)
    System.put_env("XDG_CONFIG_HOME", home_cfg)
    System.put_env("TEZCATL_FS_ROOT", Path.join(base, "root"))
    System.put_env("TEZCATL_WORK_DIR", Path.join(base, "work"))
    cwd = File.cwd!()
    File.cd!(app)

    on_exit(fn ->
      File.cd!(cwd)
      Enum.each(prev, fn {k, v} -> if v, do: System.put_env(k, v), else: System.delete_env(k) end)
      File.rm_rf!(base)
    end)

    %{base: base, cfg: cfg, xdg: home_cfg}
  end

  defp by_id(id), do: Enum.find(elem(Constituent.table(), 0), &(&1["id"] == id))

  test "places: the XDG directories, ~, absolute; anything else refused", %{xdg: xdg} do
    assert Constituent.expand("$XDG_CONFIG_HOME/a/b") == {:ok, Path.join(xdg, "a/b")}
    assert Constituent.expand("~/x") == {:ok, Path.join(System.user_home!(), "x")}
    assert Constituent.expand("/etc/x") == {:ok, "/etc/x"}
    assert {:error, _} = Constituent.expand("relative/x")
    assert Constituent.contract(Path.join(xdg, "a/b")) == "$XDG_CONFIG_HOME/a/b"
  end

  test "states: shipped (only tezcatl's default), own, missing" do
    assert by_id("app.conf")["state"] == "shipped"
    assert by_id("tool.rc")["state"] == "own"
    assert by_id("app.conf")["mine"] == false
  end

  test "a cell changed goes into the person's table; a shipped row's id/provider are not changed", %{cfg: cfg} do
    assert {:ok, r} = Constituent.edit("tool.rc", "desc", "mine now")
    assert r["desc"] == "mine now"
    assert {:ok, r} = Constituent.edit("tool.rc", "9", "true")
    assert r["edit"] == true
    assert {:error, _} = Constituent.edit("tool.rc", "provider", "x")
    assert {:error, _} = Constituent.edit("tool.rc", "share", "maybe")
    assert {:error, _} = Constituent.edit("tool.rc", "path", "relative")
    assert %{"rows" => [%{"id" => "tool.rc", "desc" => "mine now", "edit" => true}]} = :json.decode(File.read!(Path.join(cfg, "constituent.json")))
  end

  test "a row added for a file: its id from where it is, not editable until said", %{xdg: xdg} do
    File.mkdir_p!(Path.join(xdg, "nvim"))
    File.write!(Path.join(xdg, "nvim/init.lua"), "-- x\n")
    assert {:ok, r} = Constituent.add("$XDG_CONFIG_HOME/nvim/init.lua")
    assert %{"id" => "nvim.init", "provider" => "nvim", "file" => "init.lua", "state" => "own", "edit" => false, "mine" => true} = r
    assert {:error, _} = Constituent.add(Path.join(xdg, "nvim/init.lua"))
    # a row of one's own: its provider can be changed
    assert {:ok, %{"provider" => "neovim"}} = Constituent.edit("nvim.init", "provider", "neovim")
  end

  test "a cell by name or number" do
    {:ok, r} = Constituent.row("tool.rc")
    assert Constituent.cell(r, "9") == {:ok, "edit", false}
    assert Constituent.cell(r, "desc") == {:ok, "desc", "the tool's"}
    assert {:error, _} = Constituent.cell(r, "10")
  end

  # -- through HTTP ---------------------------------------------------------

  defp req(port, method, route, query, body \\ "") do
    url = ~c"http://127.0.0.1:#{port}#{route}?#{URI.encode_query(query)}"
    hs = [{~c"origin", ~c"http://127.0.0.1:4001"}]
    request = if method == :get, do: {url, hs}, else: {url, hs, ~c"text/plain", body}
    {:ok, {{_, code, _}, _h, resp}} = :httpc.request(method, request, [], body_format: :binary)
    {code, resp}
  end

  test "GET /constituent: the rows with their columns", %{port: port} do
    {200, body} = req(port, :get, "/constituent", %{})
    j = :json.decode(body)
    assert j["columns"] == ~w(id provider file xdg path desc state share edit)
    assert Enum.map(j["rows"], & &1["id"]) == ["app.conf", "tool.rc"]
    assert {404, _} = req(port, :get, "/constituent", %{id: "nope"})
  end

  test "~cons: read any row (the shipped default when none of one's own), written only when editable", %{port: port, xdg: xdg} do
    assert {200, "set x\n"} = req(port, :get, "/fs/read", %{path: "~cons/tool.rc/rc"})
    assert {200, ~s({"shipped": true})} = req(port, :get, "/fs/read", %{path: "~cons/app.conf/conf.json"})
    assert {403, b} = req(port, :put, "/fs/write", %{path: "~cons/tool.rc/rc"}, "no\n")
    assert b =~ "not_editable"
    assert File.read!(Path.join(xdg, "tool/rc")) == "set x\n"
    # editable: written at its place, the directory made
    assert {200, _} = req(port, :put, "/fs/write", %{path: "~cons/app.conf/conf.json"}, "{}")
    assert File.read!(Path.join(xdg, "app/conf.json")) == "{}"
    assert by_id("app.conf")["state"] == "own"
  end

  test "~cons is never listed, deleted, moved or cloned; ~cons/<unknown> refused", %{port: port} do
    assert {400, _} = req(port, :get, "/fs", %{path: "~cons"})
    assert {400, _} = req(port, :delete, "/fs/delete", %{path: "~cons/tool.rc/rc"})
    assert {400, _} = req(port, :post, "/fs/clone", %{path: "~cons/tool.rc/rc"})
    assert {400, _} = req(port, :get, "/fs/read", %{path: "~cons/nope/x"})
  end

  test "POST edit / add / own; own copies the shipped default to the place", %{port: port, xdg: xdg} do
    assert {200, b} = req(port, :post, "/constituent/edit", %{id: "tool.rc", column: "path", value: "$XDG_CONFIG_HOME/tool/moved"})
    assert :json.decode(b)["row"]["state"] == "missing"
    assert {200, _} = req(port, :post, "/constituent/own", %{id: "app.conf"})
    assert File.read!(Path.join(xdg, "app/conf.json")) == ~s({"shipped": true})
    assert {400, _} = req(port, :post, "/constituent/own", %{id: "tool.rc"})
    assert {200, _} = req(port, :post, "/constituent/add", %{path: "/etc/hostname"})
  end
end
