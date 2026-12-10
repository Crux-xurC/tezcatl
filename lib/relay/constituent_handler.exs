defmodule ConstituentHandler do
  # /constituent: the table of settings files (D-constituent, Constituent).
  #
  #   GET  /constituent             -> {"columns":[...],"rows":[row + state, at, mine],"problems":[...]}
  #   GET  /constituent?id=<id>     -> {"row":{...}} | 404 {"error"}
  #   POST /constituent/edit?id=&column=&value=   one cell -> {"ok":true,"row"} | 400 {"error"}
  #   POST /constituent/add?path=[&desc=]          a row for a file -> {"ok":true,"row"}
  #   POST /constituent/own?id=     the shipped default copied to the person's place (to edit it) -> {"ok":true,"at"}
  #
  # The files themselves are read and written through /fs as ~cons/<id>/<file>
  # (FsHandler). GET answers allowed origins (CORS) like /env; POST is
  # Origin-strict like /fs/write.
  require Logger

  def init(req0, state) do
    origin = :cowboy_req.header("origin", req0, :undefined)
    qs = :cowboy_req.parse_qs(req0)
    q = fn k -> case :proplists.get_value(k, qs, :undefined) do v when is_binary(v) -> v; _ -> nil end end
    req = handle(:cowboy_req.method(req0), :cowboy_req.path(req0), q, origin, req0)
    {:ok, req, state}
  end

  defp handle("OPTIONS", _route, _q, origin, req) do
    headers =
      case AllowedOrigins.acao(origin) do
        nil ->
          %{"vary" => "origin"}

        allowed ->
          %{
            "vary" => "origin",
            "access-control-allow-origin" => allowed,
            "access-control-allow-methods" => "GET, POST, OPTIONS",
            "access-control-allow-headers" => "content-type",
            "access-control-max-age" => "600"
          }
      end

    :cowboy_req.reply(204, headers, "", req)
  end

  defp handle("GET", "/constituent", q, origin, req) do
    case q.("id") do
      nil ->
        {rows, problems} = Constituent.table()
        json(200, %{"columns" => Constituent.columns(), "rows" => rows, "problems" => problems}, origin, req)

      id ->
        case Constituent.row(id) do
          {:ok, r} -> json(200, %{"row" => r}, origin, req)
          {:error, why} -> json(404, %{"error" => why}, origin, req)
        end
    end
  end

  defp handle("POST", "/constituent/" <> op, q, origin, req) when op in ["edit", "add", "own"] do
    case AllowedOrigins.check(origin) do
      {:error, o} ->
        Logger.info("constituent: rejecting #{op}, disallowed Origin #{inspect(o)}")
        :cowboy_req.reply(403, %{"content-type" => "text/plain"}, "forbidden origin\n", req)

      :ok ->
        r =
          case op do
            "edit" -> Constituent.edit(q.("id") || "", q.("column") || "", q.("value") || "")
            "add" -> Constituent.add(q.("path") || "", %{"desc" => q.("desc")})
            "own" -> with {:ok, at} <- Constituent.own_copy(q.("id") || ""), do: {:ok, %{"at" => at}}
          end

        case r do
          {:ok, %{"id" => _} = row} -> json(200, %{"ok" => true, "row" => row}, origin, req)
          {:ok, m} -> json(200, Map.put(m, "ok", true), origin, req)
          {:error, why} -> json(400, %{"error" => why}, origin, req)
        end
    end
  end

  defp handle(_m, _route, _q, origin, req), do: json(405, %{"error" => "method not allowed"}, origin, req)

  defp json(status, map, origin, req) do
    headers = %{"content-type" => "application/json; charset=utf-8", "cache-control" => "no-store", "vary" => "origin"}

    headers =
      case AllowedOrigins.acao(origin) do
        nil -> headers
        allowed -> Map.put(headers, "access-control-allow-origin", allowed)
      end

    :cowboy_req.reply(status, headers, IO.iodata_to_binary(:json.encode(map)), req)
  end
end
