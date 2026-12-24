using System.Diagnostics;
using System.Text.Json.Nodes;
using Microsoft.Extensions.FileProviders;
using PgrClient;
using PgrWeb;

const string Everyone = "everyone";

var configPath = "pgr-client.json";
var port = 5177;
var openBrowser = true;
var packPath = "pack";
var historyPath = "history";
for (var i = 0; i < args.Length; i++)
{
    switch (args[i])
    {
        case "--config" when i + 1 < args.Length:
            configPath = args[++i];
            break;
        case "--port" when i + 1 < args.Length && int.TryParse(args[i + 1], out var parsed):
            port = parsed;
            i++;
            break;
        case "--pack" when i + 1 < args.Length:
            packPath = args[++i];
            break;
        case "--history" when i + 1 < args.Length:
            historyPath = args[++i];
            break;
        case "--no-browser":
            openBrowser = false;
            break;
        default:
            Console.Error.WriteLine("Usage: pgr-web [--config <file>] [--pack <dir>] [--history <dir>] [--port <n>] [--no-browser]");
            return 2;
    }
}

configPath = Path.GetFullPath(configPath);
packPath = Path.GetFullPath(packPath);
historyPath = Path.GetFullPath(historyPath);
var packAvailable = File.Exists(Path.Combine(packPath, "data.json"));
var builder = WebApplication.CreateBuilder(new WebApplicationOptions { ContentRootPath = AppContext.BaseDirectory, WebRootPath = Path.Combine(AppContext.BaseDirectory, "wwwroot") });
builder.Logging.AddFilter("Microsoft", LogLevel.Warning);
builder.WebHost.UseUrls($"http://127.0.0.1:{port}");
builder.Services.AddSingleton(new WebOptions(configPath, TimeSpan.FromMinutes(5), TimeSpan.FromMinutes(10), historyPath));
builder.Services.AddSingleton<SessionPool>();
builder.Services.AddSingleton<LookupCache>();
builder.Services.AddSingleton<PlayerHistory>();

var app = builder.Build();
var url = $"http://127.0.0.1:{port}";

app.UseDefaultFiles();
app.UseStaticFiles();
if (packAvailable)
{
    app.UseStaticFiles(new StaticFileOptions
    {
        FileProvider = new PhysicalFileProvider(packPath),
        RequestPath = "/pack",
        OnPrepareResponse = context => context.Context.Response.Headers.CacheControl =
            context.File.Name == "data.json" ? "no-cache" : "public, max-age=3600",
    });
}

var api = app.MapGroup("/api");

api.MapGet("/servers", () =>
{
    try
    {
        var config = ClientConfig.Read(configPath);
        var servers = config.AllServers()
            .Select(pair => new JsonObject { ["name"] = pair.Key, ["loginServer"] = pair.Value })
            .ToArray<JsonNode?>();
        return Results.Json(new JsonObject
        {
            ["servers"] = new JsonArray(servers),
            ["defaultServer"] = config.Server ?? config.AllServers().Keys.FirstOrDefault(),
            ["accountConfigured"] = config.HasAccount,
            ["configPath"] = configPath,
            ["packAvailable"] = packAvailable,
            ["packPath"] = packPath,
        });
    }
    catch (ClientException e)
    {
        return Results.Json(new JsonObject { ["error"] = e.Message }, statusCode: 500);
    }
});

api.MapGet("/status", (SessionPool pool) => Results.Json(pool.Status()));

api.MapGet("/{server}/players/{uid:long}", (string server, long uid, bool? refresh, SessionPool pool, LookupCache cache, PlayerHistory history, CancellationToken ct) =>
    Tracked(server, uid, "player", pool, history, config => LoadPlayer(config, server, uid, refresh == true, pool, cache, ct)));

api.MapGet("/favourites", (PlayerHistory history) => Stored(() => Results.Json(history.Favourites())));

api.MapPut("/{server}/players/{uid:long}/favourite", (string server, long uid, SessionPool pool, LookupCache cache, PlayerHistory history, CancellationToken ct) =>
    Lookup(server, pool, async config =>
    {
        var player = await LoadPlayer(config, server, uid, false, pool, cache, ct);
        if (player["error"] is not null)
        {
            return player;
        }

        return Change(() =>
        {
            history.AddFavourite(NameOf(config, server), uid, cache.ForPlayer(config.LoginServer, uid));
            return new JsonObject { ["favourite"] = true };
        });
    }));

api.MapDelete("/{server}/players/{uid:long}/favourite", (string server, long uid, SessionPool pool, PlayerHistory history) =>
    Lookup(server, pool, config => Task.FromResult(Change(() =>
    {
        history.RemoveFavourite(NameOf(config, server), uid);
        return new JsonObject { ["favourite"] = false };
    }))));

api.MapGet("/{server}/players/{uid:long}/history", (string server, long uid, SessionPool pool, PlayerHistory history) =>
    Lookup(server, pool, config => Task.FromResult(Change(() => history.Read(NameOf(config, server), uid)))));

api.MapDelete("/{server}/players/{uid:long}/history", (string server, long uid, SessionPool pool, PlayerHistory history) =>
    Lookup(server, pool, config => Task.FromResult(Change(() =>
    {
        history.Clear(NameOf(config, server), uid);
        return history.Read(NameOf(config, server), uid);
    }))));

api.MapGet("/{server}/players/{uid:long}/collection", (string server, long uid, bool? refresh, SessionPool pool, LookupCache cache, PlayerHistory history, CancellationToken ct) =>
    Tracked(server, uid, "collection", pool, history, async config =>
    {
        var player = await LoadPlayer(config, server, uid, false, pool, cache, ct);
        if (player["error"] is not null)
        {
            return player;
        }

        var visibility = VisibilityOf(player, "TitleType");
        if (visibility != Everyone)
        {
            return Section(server, uid, ("visibility", visibility), ("titles", new JsonArray()));
        }

        return await cache.GetOrAddAsync($"{config.LoginServer}|collection|{uid}", refresh == true, async () =>
        {
            var reply = await pool.CallAsync(server, "QueryPlayerTitleRequest", GameLogin.Ordered(("PlayerId", uid)), ct);
            return GameError(reply) ?? Section(server, uid, ("visibility", visibility), ("titles", reply["Titles"]?.DeepClone() ?? new JsonArray()));
        });
    }));

api.MapGet("/{server}/players/{uid:long}/outfits", (string server, long uid, bool? refresh, SessionPool pool, LookupCache cache, PlayerHistory history, CancellationToken ct) =>
    Tracked(server, uid, "outfits", pool, history, async config =>
    {
        var player = await LoadPlayer(config, server, uid, false, pool, cache, ct);
        if (player["error"] is not null)
        {
            return player;
        }

        var characterVisibility = VisibilityOf(player, "FashionType");
        var weaponVisibility = VisibilityOf(player, "WeaponFashionType");
        return await cache.GetOrAddAsync($"{config.LoginServer}|outfits|{uid}|{characterVisibility}|{weaponVisibility}", refresh == true, async () =>
        {
            JsonNode outfits = new JsonArray();
            JsonNode? colors = null;
            JsonNode coatings = new JsonArray();
            if (characterVisibility == Everyone)
            {
                var reply = await pool.CallAsync(server, "QueryPlayerFashionRequest", GameLogin.Ordered(("PlayerId", uid)), ct);
                if (GameError(reply) is { } error)
                {
                    return error;
                }

                outfits = reply["Fashions"]?.DeepClone() ?? outfits;
                colors = reply["FashionColors"]?.DeepClone();
            }

            if (weaponVisibility == Everyone)
            {
                var reply = await pool.CallAsync(server, "QueryPlayerWeaponFashionRequest", GameLogin.Ordered(("PlayerId", uid)), ct);
                if (GameError(reply) is { } error)
                {
                    return error;
                }

                coatings = reply["WeaponFashions"]?.DeepClone() ?? coatings;
            }

            return Section(
                server,
                uid,
                ("outfitsVisibility", characterVisibility),
                ("outfits", outfits),
                ("outfitColors", colors),
                ("coatingsVisibility", weaponVisibility),
                ("coatings", coatings));
        });
    }));

api.MapGet("/{server}/players/{uid:long}/characters/{characterId:long}", (string server, long uid, long characterId, bool? refresh, SessionPool pool, LookupCache cache, PlayerHistory history, CancellationToken ct) =>
    Tracked(server, uid, "character", pool, history, async config => await cache.GetOrAddAsync($"{config.LoginServer}|character|{uid}|{characterId}", refresh == true, async () =>
    {
        var build = await pool.CallAsync(server, "QueryCharacterInfoRequest", GameLogin.Ordered(("PlayerId", uid), ("CharacterId", characterId)), ct);
        if (GameError(build) is { } error)
        {
            return error;
        }

        build.Remove("Code");
        return new JsonObject
        {
            ["server"] = server,
            ["uid"] = uid,
            ["characterId"] = characterId,
            ["fetchedAt"] = DateTimeOffset.Now,
            ["build"] = build,
        };
    })));

api.MapGet("/{server}/cards", (string server, string ids, SessionPool pool, CancellationToken ct) =>
    Lookup(server, pool, async _ =>
    {
        var parsed = ids.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(id => long.TryParse(id, out var n) && n > 0 ? n : -1)
            .ToArray();
        if (parsed.Length is 0 or > 50 || parsed.Any(n => n < 0))
        {
            return new JsonObject { ["error"] = "ids must be 1 to 50 comma-separated player ids", ["status"] = 400 };
        }

        var reply = await pool.CallAsync(server, "GetPlayerInfoListRequest", GameLogin.Ordered(("Ids", parsed)), ct);
        return GameError(reply) ?? new JsonObject
        {
            ["server"] = server,
            ["fetchedAt"] = DateTimeOffset.Now,
            ["players"] = reply["PlayerInfoList"]?.DeepClone() ?? new JsonArray(),
        };
    }));

app.MapFallback(async context =>
{
    if (context.Request.Path.StartsWithSegments("/api") || context.Request.Path.StartsWithSegments("/pack"))
    {
        context.Response.StatusCode = 404;
        await context.Response.WriteAsJsonAsync(new { error = "unknown endpoint" });
        return;
    }

    var index = Path.Combine(app.Environment.WebRootPath, "index.html");
    if (File.Exists(index))
    {
        context.Response.ContentType = "text/html; charset=utf-8";
        await context.Response.SendFileAsync(index);
        return;
    }

    context.Response.ContentType = "text/plain; charset=utf-8";
    await context.Response.WriteAsync("The UI is not built yet. Run `pnpm install` and `pnpm build` in pgr-web/ui, then restart.");
});

app.Lifetime.ApplicationStarted.Register(() =>
{
    Console.WriteLine($"pgr-web is running at {url} (config: {configPath})");
    Console.WriteLine(packAvailable ? $"Asset pack: {packPath}" : $"No asset pack at {packPath}; names and icons are off (build one with pgr-pack)");
    if (openBrowser)
    {
        try
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch (Exception e)
        {
            Console.Error.WriteLine($"Could not open a browser: {e.Message}");
        }
    }
});

await app.RunAsync();
return 0;

static Task<JsonObject> LoadPlayer(ClientConfig config, string server, long uid, bool refresh, SessionPool pool, LookupCache cache, CancellationToken ct) =>
    cache.GetOrAddAsync($"{config.LoginServer}|player|{uid}", refresh, async () =>
    {
        var detail = await pool.CallAsync(server, "QueryPlayerDetailRequest", GameLogin.Ordered(("PlayerId", uid)), ct);
        if (GameError(detail) is { } error)
        {
            return error;
        }

        var characters = await pool.CallAsync(server, "QueryPlayerCharacterListRequest", GameLogin.Ordered(("PlayerId", uid)), ct);
        var charactersCode = GateSession.CodeOf(characters) ?? 0;
        return new JsonObject
        {
            ["server"] = server,
            ["uid"] = uid,
            ["fetchedAt"] = DateTimeOffset.Now,
            ["player"] = detail["Detail"]?.DeepClone(),
            ["characters"] = characters["CharacterShows"]?.DeepClone() ?? new JsonArray(),
            ["charactersCode"] = charactersCode,
            ["charactersMessage"] = charactersCode == 0 ? null : GameLogin.MeaningOf(charactersCode) ?? $"server answered code {charactersCode}",
        };
    });

static Task<IResult> Tracked(string server, long uid, string kind, SessionPool pool, PlayerHistory history, Func<ClientConfig, Task<JsonObject>> run) =>
    Lookup(server, pool, async config =>
    {
        var result = await run(config);
        history.Record(NameOf(config, server), uid, kind, result);
        return result;
    });

static string NameOf(ClientConfig config, string server) =>
    config.AllServers().Where(pair => pair.Value == config.LoginServer).Select(pair => pair.Key).FirstOrDefault() ?? server;

static bool IsStorageError(Exception e) => e is IOException or UnauthorizedAccessException or System.Text.Json.JsonException;

static JsonObject Change(Func<JsonObject> run)
{
    try
    {
        return run();
    }
    catch (Exception e) when (IsStorageError(e))
    {
        return new JsonObject { ["error"] = $"could not use the saved history: {e.Message}", ["status"] = 500 };
    }
}

static IResult Stored(Func<IResult> run)
{
    try
    {
        return run();
    }
    catch (Exception e) when (IsStorageError(e))
    {
        return Results.Json(new JsonObject { ["error"] = $"could not read the favourites: {e.Message}" }, statusCode: 500);
    }
}

static string VisibilityOf(JsonObject player, string setting) =>
    (player["player"]?["AppearanceSettingInfo"]?[setting]?.ToString()) switch
    {
        "1" => Everyone,
        "2" => "friends",
        _ => "hidden",
    };

static JsonObject Section(string server, long uid, params (string Key, JsonNode? Value)[] fields)
{
    var section = new JsonObject { ["server"] = server, ["uid"] = uid, ["fetchedAt"] = DateTimeOffset.Now, ["cached"] = false };
    foreach (var (key, value) in fields)
    {
        section[key] = value;
    }

    return section;
}

static async Task<IResult> Lookup(string server, SessionPool pool, Func<ClientConfig, Task<JsonObject>> run)
{
    ClientConfig config;
    try
    {
        var raw = ClientConfig.Read(pool.ConfigPath);
        if (!raw.KnowsServer(server))
        {
            return Results.Json(new JsonObject { ["error"] = $"unknown server '{server}'" }, statusCode: 400);
        }

        config = pool.ConfigFor(server);
    }
    catch (ClientException e)
    {
        return Results.Json(new JsonObject { ["error"] = e.Message }, statusCode: 500);
    }

    try
    {
        var result = await run(config);
        var status = result["status"]?.GetValue<int>() ?? (result["error"] is null ? 200 : 502);
        result.Remove("status");
        return Results.Json(result, statusCode: status);
    }
    catch (ClientException e)
    {
        return Results.Json(new JsonObject { ["error"] = e.Message }, statusCode: 502);
    }
    catch (HttpRequestException e)
    {
        return Results.Json(new JsonObject { ["error"] = $"login server unreachable: {e.Message}" }, statusCode: 502);
    }
    catch (TaskCanceledException)
    {
        return Results.Json(new JsonObject { ["error"] = "the game server did not answer in time" }, statusCode: 504);
    }
}

static JsonObject? GameError(JsonObject reply)
{
    var code = GateSession.CodeOf(reply) ?? 0;
    if (code == 0)
    {
        return null;
    }

    return new JsonObject
    {
        ["error"] = GameLogin.MeaningOf(code) ?? $"server answered code {code}",
        ["code"] = code,
        ["status"] = code switch { 20037001 => 404, 20037002 => 403, _ => 502 },
    };
}
