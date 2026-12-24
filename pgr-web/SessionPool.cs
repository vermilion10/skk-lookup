using System.Collections.Concurrent;
using System.Text.Json.Nodes;
using PgrClient;

namespace PgrWeb;

public sealed record WebOptions(string ConfigPath, TimeSpan IdleTimeout, TimeSpan CacheLifetime, string HistoryPath);

public sealed record SessionStatus(string LoginServer, string? Name, bool Connected, DateTimeOffset? ConnectedAt, DateTimeOffset? LastUsed);

public sealed class SessionPool : IAsyncDisposable
{
    private sealed class Slot
    {
        public SemaphoreSlim Lock { get; } = new(1, 1);
        public GateSession? Session { get; set; }
        public string? Name { get; set; }
        public DateTimeOffset? ConnectedAt { get; set; }
        public DateTimeOffset LastRequest { get; set; }
        public DateTimeOffset? LastUsed { get; set; }
    }

    private readonly WebOptions _options;
    private readonly ILogger<SessionPool> _logger;
    private readonly ConcurrentDictionary<string, Slot> _slots = new(StringComparer.OrdinalIgnoreCase);
    private readonly Timer _reaper;

    public SessionPool(WebOptions options, ILogger<SessionPool> logger)
    {
        _options = options;
        _logger = logger;
        _reaper = new Timer(_ => _ = CloseIdleAsync(), null, TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(30));
    }

    public string ConfigPath => _options.ConfigPath;

    public ClientConfig ConfigFor(string server) => ClientConfig.Load(_options.ConfigPath, server);

    public async Task<JsonObject> CallAsync(string server, string request, object? content, CancellationToken ct)
    {
        var config = ConfigFor(server);
        var slot = _slots.GetOrAdd(config.LoginServer, _ => new Slot());
        await slot.Lock.WaitAsync(ct);
        try
        {
            for (var attempt = 0; ; attempt++)
            {
                if (slot.Session is null || slot.Session.IsClosed)
                {
                    await CloseAsync(slot);
                    var loggedIn = await GameLogin.LoginAsync(config, message => _logger.LogInformation("[{Server}] {Message}", server, message), null, ct);
                    slot.Session = loggedIn.Session;
                    slot.Name = server;
                    slot.ConnectedAt = DateTimeOffset.Now;
                    slot.LastRequest = DateTimeOffset.Now;
                }

                var wait = slot.LastRequest + TimeSpan.FromMilliseconds(Math.Max(0, config.RequestDelayMilliseconds)) - DateTimeOffset.Now;
                if (wait > TimeSpan.Zero)
                {
                    await Task.Delay(wait, ct);
                }

                try
                {
                    var reply = await slot.Session.CallAsync(request, content, ct);
                    slot.LastRequest = DateTimeOffset.Now;
                    slot.LastUsed = DateTimeOffset.Now;
                    _logger.LogInformation("[{Server}] {Request} -> code {Code}", server, request, GateSession.CodeOf(reply));
                    return reply;
                }
                catch (ClientException) when (attempt == 0 && slot.Session.IsClosed)
                {
                    _logger.LogWarning("[{Server}] connection dropped during {Request}; logging in again", server, request);
                }
            }
        }
        finally
        {
            slot.Lock.Release();
        }
    }

    public IReadOnlyList<SessionStatus> Status() =>
        _slots.Select(pair => new SessionStatus(
                pair.Key,
                pair.Value.Name,
                pair.Value.Session is { IsClosed: false },
                pair.Value.ConnectedAt,
                pair.Value.LastUsed))
            .ToList();

    private async Task CloseIdleAsync()
    {
        foreach (var (host, slot) in _slots)
        {
            if (slot.Session is null || slot.LastRequest + _options.IdleTimeout > DateTimeOffset.Now || !await slot.Lock.WaitAsync(0))
            {
                continue;
            }

            try
            {
                _logger.LogInformation("[{Server}] closing idle session", slot.Name ?? host);
                await CloseAsync(slot);
            }
            finally
            {
                slot.Lock.Release();
            }
        }
    }

    private static async Task CloseAsync(Slot slot)
    {
        if (slot.Session is not null)
        {
            await slot.Session.DisposeAsync();
            slot.Session = null;
            slot.ConnectedAt = null;
        }
    }

    public async ValueTask DisposeAsync()
    {
        await _reaper.DisposeAsync();
        foreach (var slot in _slots.Values)
        {
            await CloseAsync(slot);
        }
    }
}
