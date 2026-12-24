using System.Collections.Concurrent;
using System.Text.Json.Nodes;

namespace PgrWeb;

public sealed class LookupCache(WebOptions options)
{
    private readonly ConcurrentDictionary<string, (DateTimeOffset Expires, JsonObject Value)> _entries = new(StringComparer.OrdinalIgnoreCase);

    public async Task<JsonObject> GetOrAddAsync(string key, bool refresh, Func<Task<JsonObject>> load)
    {
        if (!refresh && _entries.TryGetValue(key, out var entry) && entry.Expires > DateTimeOffset.Now)
        {
            var cached = (JsonObject)entry.Value.DeepClone();
            cached["cached"] = true;
            return cached;
        }

        var value = await load();
        if (value["error"] is null)
        {
            _entries[key] = (DateTimeOffset.Now + options.CacheLifetime, (JsonObject)value.DeepClone());
        }

        value["cached"] = false;
        return value;
    }

    public IReadOnlyList<(string Kind, JsonObject Response)> ForPlayer(string loginServer, long uid) =>
        _entries
            .Select(entry => (Parts: entry.Key.Split('|'), entry.Value.Value))
            .Where(entry => entry.Parts.Length >= 3
                && entry.Parts[0].Equals(loginServer, StringComparison.OrdinalIgnoreCase)
                && entry.Parts[2] == uid.ToString())
            .Select(entry => (entry.Parts[1], (JsonObject)entry.Value.DeepClone()))
            .ToList();
}
