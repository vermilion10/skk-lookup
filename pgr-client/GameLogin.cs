using System.Text.Json.Nodes;
using PgrProto;

namespace PgrClient;

public sealed record LoggedInSession(GateSession Session, GateTicket Ticket, JsonObject Login);

public static class GameLogin
{
    public static readonly IReadOnlyDictionary<int, string> KnownCodes = new Dictionary<int, string>
    {
        [20037001] = "player not found",
        [20037002] = "hidden by the player's privacy settings",
    };

    public static async Task<LoggedInSession> LoginAsync(ClientConfig config, Action<string>? status, Action<string>? log, CancellationToken ct)
    {
        var crypt = HaruCrypt.FromHexFile(ResolveKey(config.KeyFile));
        var timeout = TimeSpan.FromSeconds(config.TimeoutSeconds);

        status?.Invoke(config.Server is null ? $"Logging in through {config.LoginServer}" : $"Logging in to {config.Server} through {config.LoginServer}");
        var ticket = await LoginServer.LoginAsync(config, ct);
        status?.Invoke($"Gate {ticket.Host}:{ticket.Port}");

        var session = await GateSession.ConnectAsync(ticket, crypt, timeout, log, ct);
        try
        {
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
            status?.Invoke("Logged in");

            session.StartHeartbeat(TimeSpan.FromSeconds(Math.Max(1, config.HeartbeatSeconds)));
            return new LoggedInSession(session, ticket, login);
        }
        catch
        {
            await session.DisposeAsync();
            throw;
        }
    }

    public static Dictionary<string, object?> Ordered(params (string Key, object? Value)[] fields)
    {
        var map = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var (key, value) in fields)
        {
            map.Add(key, value);
        }

        return map;
    }

    public static string? MeaningOf(int code) => KnownCodes.GetValueOrDefault(code);

    public static string ResolveKey(string? keyFile)
    {
        var candidates = keyFile is not null
            ? [keyFile]
            : new[] { "haru.key", Path.Combine(AppContext.BaseDirectory, "haru.key") };
        return candidates.FirstOrDefault(File.Exists)
            ?? throw new ClientException("No haru.key found; set KeyFile in the config");
    }

    private static void RequireSuccess(string request, JsonObject reply)
    {
        var code = GateSession.CodeOf(reply);
        if (code is not 0)
        {
            throw new ClientException($"{request} was refused with code {code?.ToString() ?? "(none)"}");
        }
    }
}
