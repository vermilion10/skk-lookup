using System.Text.Json;

namespace PgrClient;

public sealed class ClientConfig
{
    public static readonly IReadOnlyDictionary<string, string> KnownServers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
    {
        ["ap"] = "47.245.98.102:2333",
        ["eu"] = "8.209.96.201:2333",
        ["na"] = "47.77.201.91:2333",
    };

    private static readonly IReadOnlyDictionary<string, string> ServerAliases = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
    {
        ["sea"] = "ap",
        ["asia"] = "ap",
        ["europe"] = "eu",
    };

    public string LoginServer { get; set; } = "";
    public string? Server { get; set; }
    public Dictionary<string, string> Servers { get; set; } = [];
    public string UserId { get; set; } = "";
    public string SdkToken { get; set; } = "";
    public string DeviceId { get; set; } = "";
    public string PkgId { get; set; } = "";
    public string ProjectId { get; set; } = "";
    public int LoginType { get; set; } = 5;
    public int LoginPlatform { get; set; }
    public string ApplicationVersion { get; set; } = "4.9.0";
    public string DocumentVersion { get; set; } = "4.9.12";
    public int HeartbeatSeconds { get; set; } = 10;
    public int RequestDelayMilliseconds { get; set; } = 500;
    public int TimeoutSeconds { get; set; } = 15;
    public string? KeyFile { get; set; }

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
    };

    public static ClientConfig Read(string path)
    {
        if (!File.Exists(path))
        {
            throw new ClientException($"Config file {Path.GetFullPath(path)} not found; copy pgr-client.example.json and fill it in");
        }

        return JsonSerializer.Deserialize<ClientConfig>(File.ReadAllText(path), JsonOptions)
            ?? throw new ClientException($"Config file {path} is empty");
    }

    public bool HasAccount =>
        !string.IsNullOrWhiteSpace(UserId) && !string.IsNullOrWhiteSpace(SdkToken)
        && !string.IsNullOrWhiteSpace(DeviceId) && !string.IsNullOrWhiteSpace(PkgId);

    public static ClientConfig Load(string path, string? server)
    {
        var config = Read(path);

        var serverName = string.IsNullOrWhiteSpace(server) ? config.Server : server;
        if (!string.IsNullOrWhiteSpace(serverName))
        {
            config.Server = serverName;
            config.LoginServer = config.ResolveServer(serverName);
        }

        var missing = new[]
            {
                (nameof(LoginServer), config.LoginServer),
                (nameof(UserId), config.UserId),
                (nameof(SdkToken), config.SdkToken),
                (nameof(DeviceId), config.DeviceId),
                (nameof(PkgId), config.PkgId),
            }
            .Where(field => string.IsNullOrWhiteSpace(field.Item2))
            .Select(field => field.Item1)
            .ToList();
        if (missing.Count > 0)
        {
            throw new ClientException($"Config file {path} is missing: {string.Join(", ", missing)}");
        }

        return config;
    }

    public IReadOnlyDictionary<string, string> AllServers()
    {
        var all = new Dictionary<string, string>(KnownServers, StringComparer.OrdinalIgnoreCase);
        foreach (var (name, host) in Servers)
        {
            all[name] = host;
        }

        return all;
    }

    public bool KnowsServer(string name) =>
        AllServers().ContainsKey(name) || (ServerAliases.TryGetValue(name, out var alias) && AllServers().ContainsKey(alias));

    private string ResolveServer(string name)
    {
        var all = AllServers();
        if (all.TryGetValue(name, out var host) && !string.IsNullOrWhiteSpace(host))
        {
            return host;
        }

        if (ServerAliases.TryGetValue(name, out var alias) && all.TryGetValue(alias, out host))
        {
            return host;
        }

        throw new ClientException($"Unknown server '{name}'; known servers: {string.Join(", ", all.Keys.Order(StringComparer.OrdinalIgnoreCase))} (add more under \"Servers\" in the config)");
    }
}

public sealed class ClientException(string message) : Exception(message);
