using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using PgrProto;

namespace PgrClient;

public static class Program
{
    private const string Usage = """
        Usage: pgr-client <command> [arguments] [--server <name>] [--config <file>] [--out <file>] [--verbose]

        Commands:
          check                            Log in and report whether the session works
          detail <uid>                     Profile card (QueryPlayerDetailRequest)
          characters <uid>                 Showcased characters (QueryPlayerCharacterListRequest)
          character <uid> <characterId>    One character's build (QueryCharacterInfoRequest)
          cards <uid> [uid...]             Short cards for several players (GetPlayerInfoListRequest)
          profile <uid>                    Detail and showcased characters; add --builds for every showcased build

        Options:
          --server <name>   Server to log in to: ap (alias sea), eu or na, plus any listed under "Servers" in the config.
                            Defaults to "Server" in the config, then to its LoginServer
          --config <file>   Account and server settings. Defaults to pgr-client.json in the current folder
          --out <file>      Write the JSON result to this file as UTF-8 instead of the console
          --verbose         Log every request, reply and push name to stderr
          --builds          With profile, also fetch the full build of every showcased character
        """;

    private static readonly JsonSerializerOptions PrettyJson = new()
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private static readonly Dictionary<int, string> KnownCodes = new()
    {
        [20037001] = "player not found",
        [20037002] = "hidden by the player's privacy settings",
    };

    public static async Task<int> Main(string[] args)
    {
        var positional = new List<string>();
        var configPath = "pgr-client.json";
        string? server = null;
        string? outPath = null;
        var verbose = false;
        var withBuilds = false;

        for (var i = 0; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "--server" when i + 1 < args.Length:
                    server = args[++i];
                    break;
                case "--config" when i + 1 < args.Length:
                    configPath = args[++i];
                    break;
                case "--out" when i + 1 < args.Length:
                    outPath = args[++i];
                    break;
                case "--builds":
                    withBuilds = true;
                    break;
                case "--verbose":
                    verbose = true;
                    break;
                case "-h" or "--help":
                    Console.WriteLine(Usage);
                    return 0;
                default:
                    if (args[i].StartsWith("--", StringComparison.Ordinal))
                    {
                        Console.Error.WriteLine($"Unknown option {args[i]}");
                        return 2;
                    }

                    positional.Add(args[i]);
                    break;
            }
        }

        if (positional.Count == 0 || !TryParseCommand(positional, out var command, out var ids))
        {
            Console.Error.WriteLine(Usage);
            return 2;
        }

        Console.OutputEncoding = new UTF8Encoding(false);
        using var cancel = new CancellationTokenSource();
        Console.CancelKeyPress += (_, e) =>
        {
            e.Cancel = true;
            cancel.Cancel();
        };

        try
        {
            var config = ClientConfig.Load(configPath, server);
            var started = System.Diagnostics.Stopwatch.GetTimestamp();
            var result = await RunAsync(config, command, ids, verbose, withBuilds, cancel.Token);
            Console.Error.WriteLine($"Finished in {System.Diagnostics.Stopwatch.GetElapsedTime(started).TotalSeconds:0.0} s");
            var json = result.ToJsonString(PrettyJson);
            if (outPath is null)
            {
                Console.WriteLine(json);
            }
            else
            {
                await File.WriteAllTextAsync(outPath, json, new UTF8Encoding(false));
                Console.Error.WriteLine($"Wrote {Path.GetFullPath(outPath)}");
            }

            return 0;
        }
        catch (ClientException e)
        {
            Console.Error.WriteLine(e.Message);
            return 1;
        }
        catch (OperationCanceledException)
        {
            Console.Error.WriteLine("Cancelled");
            return 130;
        }
    }

    private static bool TryParseCommand(List<string> positional, out string command, out long[] ids)
    {
        command = positional[0];
        ids = [];
        var numbers = positional.Skip(1).Select(a => long.TryParse(a, out var n) && n > 0 ? n : -1).ToArray();
        if (numbers.Any(n => n < 0))
        {
            return false;
        }

        ids = numbers;
        return command switch
        {
            "check" => ids.Length == 0,
            "detail" or "characters" or "profile" => ids.Length == 1,
            "character" => ids.Length == 2,
            "cards" => ids.Length >= 1,
            _ => false,
        };
    }

    private static async Task<JsonNode> RunAsync(ClientConfig config, string command, long[] ids, bool verbose, bool withBuilds, CancellationToken ct)
    {
        var clock = System.Diagnostics.Stopwatch.StartNew();
        Action<string>? log = verbose ? message => Console.Error.WriteLine($"[{clock.Elapsed.TotalSeconds,7:0.000}s] {message}") : null;
        var crypt = HaruCrypt.FromHexFile(ResolveKey(config.KeyFile));
        var timeout = TimeSpan.FromSeconds(config.TimeoutSeconds);

        Console.Error.WriteLine(config.Server is null ? $"Logging in through {config.LoginServer}" : $"Logging in to {config.Server} through {config.LoginServer}");
        var ticket = await LoginServer.LoginAsync(config, ct);
        Console.Error.WriteLine($"Gate {ticket.Host}:{ticket.Port}");

        await using var session = await GateSession.ConnectAsync(ticket, crypt, timeout, log, ct);

        var handshake = await session.CallAsync("HandshakeRequest", Ordered(
            ("ApplicationVersion", config.ApplicationVersion),
            ("DocumentVersion", config.DocumentVersion)), ct);
        RequireSuccess("HandshakeRequest", handshake);

        var login = await session.CallAsync("LoginRequest", Ordered(
            ("LoginType", config.LoginType),
            ("PkgId", config.PkgId),
            ("UserId", config.UserId),
            ("IsCloudGame", 0),
            ("Token", ticket.Token),
            ("DeviceId", config.DeviceId),
            ("ProjectId", config.ProjectId),
            ("ClientVersion", config.DocumentVersion),
            ("LoginPlatform", config.LoginPlatform)), ct);
        RequireSuccess("LoginRequest", login);
        Console.Error.WriteLine("Logged in");
        session.StartHeartbeat(TimeSpan.FromSeconds(Math.Max(1, config.HeartbeatSeconds)));

        var delay = TimeSpan.FromMilliseconds(Math.Max(0, config.RequestDelayMilliseconds));

        switch (command)
        {
            case "check":
                await PauseAsync(delay, log, ct);
                return new JsonObject
                {
                    ["LoggedIn"] = true,
                    ["Server"] = config.Server,
                    ["Gate"] = $"{ticket.Host}:{ticket.Port}",
                    ["UtcServerTime"] = login["UtcServerTime"]?.DeepClone(),
                    ["PushesReceived"] = new JsonArray(session.Pushes.Keys.Order(StringComparer.Ordinal).Select(n => (JsonNode?)n).ToArray()),
                };
            case "detail":
                return Annotate(await session.CallAsync("QueryPlayerDetailRequest", Ordered(("PlayerId", ids[0])), ct));
            case "characters":
                return Annotate(await session.CallAsync("QueryPlayerCharacterListRequest", Ordered(("PlayerId", ids[0])), ct));
            case "character":
                return Annotate(await session.CallAsync("QueryCharacterInfoRequest", Ordered(("PlayerId", ids[0]), ("CharacterId", ids[1])), ct));
            case "cards":
                return Annotate(await session.CallAsync("GetPlayerInfoListRequest", Ordered(("Ids", ids)), ct));
            case "profile":
                return await ProfileAsync(session, ids[0], withBuilds, delay, log, ct);
            default:
                throw new ClientException($"Unknown command {command}");
        }
    }

    private static async Task<JsonNode> ProfileAsync(GateSession session, long playerId, bool withBuilds, TimeSpan delay, Action<string>? log, CancellationToken ct)
    {
        var detail = Annotate(await session.CallAsync("QueryPlayerDetailRequest", Ordered(("PlayerId", playerId)), ct));
        var result = new JsonObject { ["Detail"] = detail };
        if (GateSession.CodeOf(detail) != 0)
        {
            return result;
        }

        await PauseAsync(delay, log, ct);
        var characters = Annotate(await session.CallAsync("QueryPlayerCharacterListRequest", Ordered(("PlayerId", playerId)), ct));
        result["Characters"] = characters;
        if (!withBuilds || GateSession.CodeOf(characters) != 0 || characters["CharacterShows"] is not JsonArray shows)
        {
            return result;
        }

        var builds = new JsonObject();
        foreach (var show in shows.OfType<JsonObject>())
        {
            if (show["Id"] is not JsonValue idValue || !idValue.TryGetValue<long>(out var characterId))
            {
                continue;
            }

            await PauseAsync(delay, log, ct);
            builds[characterId.ToString()] = Annotate(await session.CallAsync(
                "QueryCharacterInfoRequest", Ordered(("PlayerId", playerId), ("CharacterId", characterId)), ct));
        }

        result["Builds"] = builds;
        return result;
    }

    private static async Task PauseAsync(TimeSpan delay, Action<string>? log, CancellationToken ct)
    {
        if (delay <= TimeSpan.Zero)
        {
            return;
        }

        log?.Invoke($"pausing {delay.TotalMilliseconds:0} ms (RequestDelayMilliseconds)");
        await Task.Delay(delay, ct);
    }

    private static Dictionary<string, object?> Ordered(params (string Key, object? Value)[] fields)
    {
        var map = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var (key, value) in fields)
        {
            map.Add(key, value);
        }

        return map;
    }

    private static void RequireSuccess(string request, JsonObject reply)
    {
        var code = GateSession.CodeOf(reply);
        if (code is not 0)
        {
            throw new ClientException($"{request} was refused with code {code?.ToString() ?? "(none)"}");
        }
    }

    private static JsonObject Annotate(JsonObject reply)
    {
        if (GateSession.CodeOf(reply) is { } code and not 0)
        {
            reply["CodeMeaning"] = KnownCodes.GetValueOrDefault(code, "unknown");
            Console.Error.WriteLine($"Server answered code {code} ({reply["CodeMeaning"]})");
        }

        return reply;
    }

    private static string ResolveKey(string? keyFile)
    {
        var candidates = keyFile is not null
            ? [keyFile]
            : new[] { "haru.key", Path.Combine(AppContext.BaseDirectory, "haru.key") };
        return candidates.FirstOrDefault(File.Exists)
            ?? throw new ClientException("No haru.key found; set KeyFile in the config");
    }
}
