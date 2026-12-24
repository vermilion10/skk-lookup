using System.Text.Json;
using System.Text.Json.Nodes;

namespace PgrWeb;

public static class SnapshotState
{
    private const string Everyone = "everyone";

    public static IEnumerable<(string Section, JsonObject State)> From(string kind, JsonObject response)
    {
        switch (kind)
        {
            case "player":
                if (response["player"] is JsonObject player)
                {
                    yield return ("profile", Profile(player));
                }

                if (Number(response["charactersCode"]) == 0 && response["characters"] is JsonArray { Count: > 0 } characters)
                {
                    yield return ("characters", ById(characters, c => Pick(c, "Level", "Quality")));
                }

                break;
            case "collection":
                if (response["visibility"]?.ToString() == Everyone && response["titles"] is JsonArray titles)
                {
                    yield return ("titles", ById(titles, t => Pick(t, "Quality", "Score")));
                }

                break;
            case "outfits":
                if (response["outfitsVisibility"]?.ToString() == Everyone)
                {
                    var colors = (response["outfitColors"] as JsonObject)?.SelectMany(pair => Items(pair.Value)) ?? [];
                    yield return ("outfits", new JsonObject { ["ids"] = Sorted(Items(response["outfits"])), ["colors"] = Sorted(colors) });
                }

                if (response["coatingsVisibility"]?.ToString() == Everyone)
                {
                    yield return ("coatings", new JsonObject { ["ids"] = Sorted(Items(response["coatings"])) });
                }

                break;
            case "character":
                if (response["build"] is JsonObject build && build["CharacterData"] is JsonObject)
                {
                    yield return ($"build:{response["characterId"]}", Build(build));
                }

                break;
        }
    }

    private static JsonObject Profile(JsonObject player) => new()
    {
        ["Name"] = player["Name"]?.ToString(),
        ["Level"] = Number(player["Level"]),
        ["Achievement"] = Number((player["AchievementDetail"] as JsonObject)?["Achievement"]),
        ["Guild"] = (player["GuildDetail"] as JsonObject)?["GuildName"]?.ToString() ?? "",
    };

    private static JsonObject Build(JsonObject build)
    {
        var character = (JsonObject)build["CharacterData"]!;
        var equips = Items(build["EquipData"]).OfType<JsonObject>()
            .Select(e => new JsonObject
            {
                ["TemplateId"] = Number(e["TemplateId"]),
                ["Level"] = Number(e["Level"]),
                ["Breakthrough"] = Number(e["Breakthrough"]),
                ["Harmony"] = Number((e["WeaponOverrunData"] as JsonObject)?["Level"]),
                ["Resonances"] = new JsonArray(Items(e["ResonanceInfo"]).OfType<JsonObject>()
                    .OrderBy(r => Number(r["Slot"]))
                    .Select(r => (JsonNode?)Pick(r, "Slot", "Type", "TemplateId"))
                    .ToArray()),
                ["Hypertuned"] = Sorted(Items(e["AwakeSlotList"])),
            })
            .OrderBy(e => Number(e["TemplateId"]))
            .ToArray<JsonNode?>();
        var skills = new JsonObject();
        foreach (var skill in Items(character["SkillList"]).Concat(Items(character["EnhanceSkillList"])).OfType<JsonObject>().OrderBy(s => Number(s["Id"])))
        {
            skills[Number(skill["Id"]).ToString()] = Number(skill["Level"]);
        }

        return new JsonObject
        {
            ["Character"] = Pick(character, "Grade", "LiberateLv", "Ability"),
            ["Equips"] = new JsonArray(equips),
            ["Partner"] = build["PartnerData"] is JsonObject partner && Number(partner["TemplateId"]) > 0
                ? Pick(partner, "TemplateId", "Level", "BreakThrough", "Quality")
                : null,
            ["Skills"] = skills,
        };
    }

    private static JsonObject ById(JsonArray items, Func<JsonObject, JsonObject> select)
    {
        var result = new JsonObject();
        foreach (var item in items.OfType<JsonObject>().OrderBy(i => Number(i["Id"])))
        {
            result[Number(item["Id"]).ToString()] = select(item);
        }

        return result;
    }

    private static JsonObject Pick(JsonObject source, params string[] keys)
    {
        var result = new JsonObject();
        foreach (var key in keys)
        {
            result[key] = Number(source[key]);
        }

        return result;
    }

    private static IEnumerable<JsonNode?> Items(JsonNode? node) => node as JsonArray ?? [];

    private static JsonArray Sorted(IEnumerable<JsonNode?> ids) =>
        new(ids.Select(Number).Distinct().Order().Select(id => (JsonNode?)JsonValue.Create(id)).ToArray());

    private static long Number(JsonNode? node) =>
        node?.GetValueKind() == JsonValueKind.Number && double.TryParse(node.ToJsonString(), System.Globalization.CultureInfo.InvariantCulture, out var value)
            ? (long)Math.Round(value)
            : 0;
}
