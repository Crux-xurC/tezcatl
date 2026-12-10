defmodule Constituent do
  @moduledoc """
  The settings files of the tools a person uses, as one table (D-constituent).

  Rows come from two places, read each time they are asked for:

    * tezcatl's own declaration, shipped: `constituent.json` in the relay's
      directory (its cwd: the repository, or the package's copy)
    * the person's: `constituent.json` in the config directory
      (TezcatlSettings.config_dir/0) -- rows of their own (`cons add`), and
      cells changed of shipped rows (`cons edit`), by id

  Both are `{"rows": [row, ...]}`. A row:

      {"id": "witness.applications", "provider": "witness",
       "file": "applications.json",
       "xdg": "$XDG_CONFIG_HOME/witness/applications.json",
       "path": "", "desc": "...", "share": false, "edit": true,
       "shipped": "config.json"}

  `xdg` is where mict's packages look (a path from an XDG directory, `~`, or
  absolute); `path` is where the person keeps it when they moved it (empty:
  `xdg`). `state` is not stored: `own` (a file is there), `shipped` (none, but
  tezcatl ships a default: `shipped`, from the relay's directory), `missing`.
  `share`: may the file be handed to a sharing tool; `edit`: may tezcatl write
  it. The relay gives the files out as `~cons/<id>/<file>` (FsHandler): read
  for any row, written only for a row whose `edit` is true.
  """

  @name "constituent.json"
  @columns ~w(id provider file xdg path desc state share edit)
  # the cells a person may change; of a row of their own also provider/file/xdg
  @editable ~w(path desc share edit)
  @own_editable ~w(provider file xdg path desc share edit)
  @id ~r/^[A-Za-z0-9][A-Za-z0-9_.-]*$/
  @prefix "~cons"

  def columns, do: @columns
  def prefix, do: @prefix

  @doc "The person's table file."
  def own_file, do: Path.join(TezcatlSettings.config_dir(), @name)

  @doc "The shipped declaration."
  def shipped_file, do: Path.join(File.cwd!(), @name)

  @doc "-> {rows, problems}: the merged table, each row with its state and where it is (`at`)."
  def table do
    {shipped, p1} = read_rows(shipped_file())
    {own, p2} = read_rows(own_file())
    ids = Enum.map(shipped, & &1["id"])
    own_by = Map.new(own, &{&1["id"], &1})

    merged =
      Enum.map(shipped, fn r -> Map.merge(r, Map.get(own_by, r["id"], %{})) |> Map.put("mine", false) end) ++
        (own |> Enum.reject(&(&1["id"] in ids)) |> Enum.map(&Map.put(&1, "mine", true)))

    {Enum.map(merged, &complete/1), p1 ++ p2}
  end

  @doc "-> {:ok, row} | {:error, why}"
  def row(id) do
    {rows, _} = table()

    case Enum.find(rows, &(&1["id"] == id)) do
      nil -> {:error, "no constituent \"#{id}\" (cons lists them)"}
      r -> {:ok, r}
    end
  end

  @doc "A cell as the table shows it: column by name or by number (1..9)."
  def cell(row, column) do
    with {:ok, key} <- column_key(column), do: {:ok, key, Map.get(row, key)}
  end

  def column_key(c) when is_binary(c) do
    cond do
      c in @columns -> {:ok, c}
      match?({n, ""} when n in 1..9, Integer.parse(c)) -> {:ok, Enum.at(@columns, elem(Integer.parse(c), 0) - 1)}
      true -> {:error, "no column \"#{c}\" (#{Enum.join(@columns, " ")}, or 1..9)"}
    end
  end

  def column_key(_), do: {:error, "a column is a name or a number"}

  @doc """
  `~cons/<id>[/<anything>]` -> {:ok, abs, row} | {:error, why} | :not_cons.
  mode :read gives the shipped default when the person has none; :write the
  place, and only for a row whose `edit` is true.
  """
  def locate(path_q, mode) when is_binary(path_q) do
    case String.split(path_q, "/", parts: 3) do
      [@prefix | rest] when rest != [] ->
        with {:ok, r} <- row(hd(rest)),
             {:ok, place} <- place(r) do
          cond do
            mode == :write and r["edit"] != true ->
              {:error, :not_editable, r}

            mode == :read and not File.exists?(place) and r["state"] == "shipped" ->
              {:ok, shipped_abs(r), r}

            true ->
              {:ok, place, r}
          end
        end

      [@prefix] ->
        {:error, "~cons/<id>: which constituent"}

      _ ->
        :not_cons
    end
  end

  @doc "Where the row's file is: `path` when set, else `xdg`, expanded."
  def place(row) do
    case to_string(Map.get(row, "path") || "") do
      "" -> expand(to_string(Map.get(row, "xdg") || ""))
      p -> expand(p)
    end
  end

  @doc "Expand $XDG_CONFIG_HOME, $XDG_DATA_HOME, $XDG_STATE_HOME, $XDG_CACHE_HOME, $HOME, ~ -> {:ok, abs} | {:error, why}."
  def expand(s) when is_binary(s) do
    home = System.user_home!()

    xdg = fn var, dflt ->
      case System.get_env(var) do
        "/" <> _ = d -> d
        _ -> Path.join(home, dflt)
      end
    end

    vars = [
      {"$XDG_CONFIG_HOME", fn -> xdg.("XDG_CONFIG_HOME", ".config") end},
      {"$XDG_DATA_HOME", fn -> xdg.("XDG_DATA_HOME", ".local/share") end},
      {"$XDG_STATE_HOME", fn -> xdg.("XDG_STATE_HOME", ".local/state") end},
      {"$XDG_CACHE_HOME", fn -> xdg.("XDG_CACHE_HOME", ".cache") end},
      {"$HOME", fn -> home end},
      {"~", fn -> home end}
    ]

    hit = Enum.find(vars, fn {v, _} -> s == v or String.starts_with?(s, v <> "/") end)

    cond do
      String.contains?(s, <<0>>) -> {:error, "a NUL byte in the path"}
      hit -> {v, f} = hit; {:ok, Path.expand(f.() <> String.replace_prefix(s, v, ""))}
      String.starts_with?(s, "/") -> {:ok, Path.expand(s)}
      true -> {:error, "a place is absolute, or starts with ~, $HOME or $XDG_..._HOME: \"#{s}\""}
    end
  end

  @doc "A path the other way: under an XDG directory or the home -> written with it."
  def contract(abs) do
    home = System.user_home!()

    bases = [
      {"$XDG_CONFIG_HOME", elem(expand("$XDG_CONFIG_HOME"), 1)},
      {"$XDG_DATA_HOME", elem(expand("$XDG_DATA_HOME"), 1)},
      {"$XDG_STATE_HOME", elem(expand("$XDG_STATE_HOME"), 1)},
      {"$XDG_CACHE_HOME", elem(expand("$XDG_CACHE_HOME"), 1)},
      {"~", home}
    ]

    case Enum.find(bases, fn {_, b} -> String.starts_with?(abs, b <> "/") end) do
      {v, b} -> v <> String.replace_prefix(abs, b, "")
      nil -> abs
    end
  end

  @doc "Change one cell of a row -> {:ok, row} | {:error, why}. Written into the person's table."
  def edit(id, column, value) do
    with {:ok, r} <- row(id),
         {:ok, key} <- column_key(column),
         :ok <- may_edit(r, key),
         {:ok, v} <- coerce(key, value) do
      changed =
        own_write(fn rows ->
          if Enum.any?(rows, &(&1["id"] == id)),
            do: {:ok, Enum.map(rows, &if(&1["id"] == id, do: Map.put(&1, key, v), else: &1))},
            else: {:ok, rows ++ [%{"id" => id, key => v}]}
        end)

      if changed == :ok, do: row(id), else: changed
    end
  end

  defp may_edit(r, key) do
    allowed = if r["mine"], do: @own_editable, else: @editable

    if key in allowed,
      do: :ok,
      else: {:error, "#{key} of #{r["id"]} is not changed here (#{Enum.join(allowed, " ")})"}
  end

  defp coerce(k, v) when k in ["share", "edit"] do
    case v do
      b when is_boolean(b) -> {:ok, b}
      s when s in ["true", "yes", "1"] -> {:ok, true}
      s when s in ["false", "no", "0"] -> {:ok, false}
      _ -> {:error, "#{k} is true or false"}
    end
  end

  defp coerce(k, v) when k in ["path", "xdg"] do
    v = to_string(v)

    cond do
      v == "" and k == "path" -> {:ok, ""}
      true -> with {:ok, _} <- expand(v), do: {:ok, v}
    end
  end

  defp coerce(_k, v), do: {:ok, to_string(v)}

  @doc "Add a row for a file -> {:ok, row} | {:error, why}. Its id from the file's directory and name."
  def add(path, opts \\ %{}) do
    with {:ok, abs} <- expand(to_string(path)) do
      xdg = contract(abs)
      provider = opts["provider"] || provider_of(abs)
      file = Path.basename(abs)
      {rows, _} = table()

      if Enum.any?(rows, &(match?({:ok, ^abs}, place(&1)))) do
        {:error, "#{xdg} is in the table already"}
      else
        id = unique_id(slug(provider) <> "." <> slug(Path.rootname(file)), Enum.map(rows, & &1["id"]))

        new = %{
          "id" => id, "provider" => provider, "file" => file, "xdg" => xdg, "path" => "",
          "desc" => to_string(opts["desc"] || ""), "share" => false, "edit" => false
        }

        case own_write(fn rs -> {:ok, rs ++ [new]} end) do
          :ok -> row(id)
          e -> e
        end
      end
    end
  end

  # the directory under ~/.config (or the XDG one) names who keeps it
  defp provider_of(abs) do
    xdg = contract(abs)

    case String.split(xdg, "/") do
      ["$XDG_" <> _, p | [_ | _]] -> p
      ["~", "." <> _ = d, p | [_ | _]] when d in [".config", ".local"] -> p
      _ -> abs |> Path.dirname() |> Path.basename() |> String.trim_leading(".")
    end
  end

  defp slug(s), do: s |> String.replace(~r/[^A-Za-z0-9_.-]+/, "_") |> String.trim("_") |> then(&if(&1 == "", do: "file", else: &1))

  defp unique_id(base, ids) do
    base = if Regex.match?(@id, base), do: base, else: "file." <> base

    if base in ids,
      do: Enum.find(Stream.iterate(2, &(&1 + 1)), &((base <> "-#{&1}") not in ids)) |> then(&(base <> "-#{&1}")),
      else: base
  end

  @doc "Copy the shipped default to the person's place (opening a shipped one to edit) -> {:ok, abs} | {:error, why}."
  def own_copy(id) do
    with {:ok, r} <- row(id),
         true <- r["edit"] == true || {:error, "#{id} is not editable (cons edit #{id} edit true)"},
         {:ok, place} <- place(r) do
      cond do
        File.exists?(place) -> {:ok, place}
        r["state"] != "shipped" -> {:ok, place}
        true ->
          with :ok <- File.mkdir_p(Path.dirname(place)),
               :ok <- File.cp(shipped_abs(r), place) do
            {:ok, place}
          else
            {:error, e} -> {:error, "could not copy the shipped one: #{inspect(e)}"}
          end
      end
    end
  end

  # -- the table's own files ------------------------------------------------

  defp read_rows(file) do
    case File.read(file) do
      {:error, :enoent} ->
        {[], []}

      {:error, e} ->
        {[], ["#{file}: #{inspect(e)}"]}

      {:ok, bytes} ->
        try do
          case :json.decode(bytes) do
            %{"rows" => rows} when is_list(rows) ->
              {good, bad} = Enum.split_with(rows, &(is_map(&1) and is_binary(&1["id"]) and Regex.match?(@id, &1["id"])))
              # a JSON null is a cell not given
              good = Enum.map(good, fn r -> Map.reject(r, fn {_, v} -> v == :null end) end)
              {good, Enum.map(bad, &"#{file}: a row without a good id: #{inspect(&1)}")}

            _ ->
              {[], ["#{file}: not {\"rows\": [...]}"]}
          end
        rescue
          _ -> {[], ["#{file}: not JSON"]}
        end
    end
  end

  # read, change, write the person's table (made when first needed)
  defp own_write(fun) do
    file = own_file()
    {rows, problems} = read_rows(file)

    if problems != [] and File.exists?(file) do
      {:error, "the person's table is not as it should be: " <> Enum.join(problems, "; ")}
    else
      case fun.(rows) do
        {:ok, new} ->
          body = IO.iodata_to_binary(:json.format(%{"rows" => new}))

          with :ok <- File.mkdir_p(Path.dirname(file)),
               :ok <- File.write(file <> ".tmp", body),
               :ok <- File.rename(file <> ".tmp", file) do
            :ok
          else
            {:error, e} -> {:error, "could not write #{file}: #{inspect(e)}"}
          end

        e ->
          e
      end
    end
  end

  defp shipped_abs(r), do: Path.join(File.cwd!(), to_string(r["shipped"]))

  defp complete(r) do
    r =
      Map.merge(%{"provider" => "", "file" => "", "xdg" => "", "path" => "", "desc" => "", "share" => false, "edit" => false}, r)

    case place(r) do
      {:ok, at} ->
        state =
          cond do
            File.exists?(at) -> "own"
            is_binary(r["shipped"]) and r["shipped"] != "" and File.regular?(shipped_abs(r)) -> "shipped"
            true -> "missing"
          end

        Map.merge(r, %{"state" => state, "at" => at})

      {:error, why} ->
        Map.merge(r, %{"state" => "bad place: " <> why, "at" => ""})
    end
  end
end
