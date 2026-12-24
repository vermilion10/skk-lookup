using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PgrWeb;

public sealed class PlayerHistory(WebOptions options, ILogger<PlayerHistory> logger)
{
    private readonly object _lock = new();

    public void Record(string server, long uid, string kind, JsonObject response)
    {
        if (response["error"] is not null)
        {
            return;
        }

        lock (_lock)
        {
            try
            {
                if (Load(server, uid) is not { } file || !IsFavourite(file))
                {
                    return;
                }

                if (Append(file, kind, response))
                {
                    Save(server, uid, file);
                }
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException or FormatException)
            {
                logger.LogWarning("Could not save history for {Uid} on {Server}: {Message}", uid, server, e.Message);
            }
        }
    }

    public void AddFavourite(string server, long uid, IEnumerable<(string Kind, JsonObject Response)> known)
    {
        lock (_lock)
        {
            var file = Load(server, uid) ?? new JsonObject
            {
                ["server"] = server,
                ["uid"] = uid,
                ["name"] = null,
                ["favourite"] = true,
                ["sections"] = new JsonObject(),
            };
            file["favourite"] = true;
            foreach (var (kind, response) in known)
            {
                Append(file, kind, response);
            }

            Save(server, uid, file);
        }
    }

    public void RemoveFavourite(string server, long uid)
    {
        lock (_lock)
        {
            if (Load(server, uid) is { } file)
            {
                file["favourite"] = false;
                Save(server, uid, file);
            }
        }
    }

    public void Clear(string server, long uid)
    {
        lock (_lock)
        {
            if (Load(server, uid) is not { } file)
            {
                return;
            }

            if (IsFavourite(file))
            {
                file["sections"] = new JsonObject();
                Save(server, uid, file);
            }
            else
            {
                File.Delete(PathOf(server, uid));
            }
        }
    }

    public JsonObject Read(string server, long uid)
    {
        lock (_lock)
        {
            return Load(server, uid) ?? new JsonObject
            {
                ["server"] = server,
                ["uid"] = uid,
                ["name"] = null,
                ["favourite"] = false,
                ["sections"] = new JsonObject(),
            };
        }
    }

    public JsonArray Favourites()
    {
        var favourites = new List<JsonObject>();
        lock (_lock)
        {
            if (!Directory.Exists(options.HistoryPath))
            {
                return [];
            }

            foreach (var path in Directory.EnumerateFiles(options.HistoryPath, "*.json"))
            {
                try
                {
                    if (JsonNode.Parse(File.ReadAllText(path)) is JsonObject file && IsFavourite(file))
                    {
                        favourites.Add(new JsonObject
                        {
                            ["server"] = file["server"]?.DeepClone(),
                            ["uid"] = file["uid"]?.DeepClone(),
                            ["name"] = file["name"]?.DeepClone(),
                            ["lastChecked"] = (file["sections"]?["profile"] as JsonArray)?.LastOrDefault()?["seen"]?.DeepClone(),
                        });
                    }
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException)
                {
                    logger.LogWarning("Could not read {Path}: {Message}", path, e.Message);
                }
            }
        }

        return new JsonArray(favourites.OrderBy(f => f["name"]?.ToString(), StringComparer.OrdinalIgnoreCase).ToArray<JsonNode?>());
    }

    private static bool Append(JsonObject file, string kind, JsonObject response)
    {
        if (response["fetchedAt"] is not { } fetched)
        {
            return false;
        }

        var at = TimeOf(fetched);
        if (kind == "player" && response["player"]?["Name"] is { } name)
        {
            file["name"] = name.ToString();
        }

        if (file["sections"] is not JsonObject sections)
        {
            file["sections"] = sections = new JsonObject();
        }

        var changed = false;
        foreach (var (section, state) in SnapshotState.From(kind, response))
        {
            if (sections[section] is not JsonArray snapshots)
            {
                sections[section] = snapshots = new JsonArray();
            }

            var last = snapshots.LastOrDefault();
            if (last?["seen"] is { } seen && at <= TimeOf(seen))
            {
                continue;
            }

            var stamp = at.ToString("O", CultureInfo.InvariantCulture);
            if (last?["state"]?.ToJsonString() == state.ToJsonString())
            {
                last!["seen"] = stamp;
            }
            else
            {
                snapshots.Add(new JsonObject { ["at"] = stamp, ["seen"] = stamp, ["state"] = state });
            }

            changed = true;
        }

        return changed;
    }

    private static DateTimeOffset TimeOf(JsonNode node) =>
        node.AsValue().TryGetValue<DateTimeOffset>(out var time)
            ? time
            : DateTimeOffset.Parse(node.ToString(), CultureInfo.InvariantCulture);

    private static bool IsFavourite(JsonObject file) => file["favourite"]?.GetValueKind() == JsonValueKind.True;

    private JsonObject? Load(string server, long uid)
    {
        var path = PathOf(server, uid);
        return File.Exists(path) ? JsonNode.Parse(File.ReadAllText(path)) as JsonObject : null;
    }

    private void Save(string server, long uid, JsonObject file)
    {
        Directory.CreateDirectory(options.HistoryPath);
        var path = PathOf(server, uid);
        var temporary = path + ".tmp";
        File.WriteAllText(temporary, file.ToJsonString());
        File.Move(temporary, path, overwrite: true);
    }

    private string PathOf(string server, long uid)
    {
        var safe = string.Concat(server.ToLowerInvariant().Select(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_' ? c : '_'));
        return Path.Combine(options.HistoryPath, $"{safe}-{uid}.json");
    }
}
