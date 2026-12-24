using System.Globalization;
using System.Diagnostics;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PgrPack;

public static class Program
{
    private static readonly string[] TableBundles =
    [
        "assets/temp/bytes/share/attrib.ab",
        "assets/temp/bytes/share/character.ab",
        "assets/temp/bytes/share/character/enhanceskill.ab",
        "assets/temp/bytes/share/character/grade.ab",
        "assets/temp/bytes/share/character/skill.ab",
        "assets/temp/bytes/share/equip.ab",
        "assets/temp/bytes/share/fashion.ab",
        "assets/temp/bytes/share/headportrait.ab",
        "assets/temp/bytes/share/medal.ab",
        "assets/temp/bytes/share/nameplate.ab",
        "assets/temp/bytes/share/partner.ab",
        "assets/temp/bytes/share/scoretitle.ab",
        "assets/temp/bytes/share/weaponfashion.ab",
        "assets/temp/bytes/client/character.ab",
        "assets/temp/bytes/client/character/enhanceskill.ab",
        "assets/temp/bytes/client/character/skill.ab",
        "assets/temp/bytes/client/equip.ab",
        "assets/temp/bytes/client/nameplate.ab",
        "assets/temp/bytes/client/partner.ab",
        "assets/temp/bytes/client/weaponfashion.ab",
    ];

    private static readonly string[] ImageExtensions = [".png", ".jpg", ".tga"];

    public static async Task<int> Main(string[] args)
    {
        string? assetTool = Environment.GetEnvironmentVariable("ASSET_TOOL");
        string? gameDir = null;
        string? preset = null;
        var output = "pack";
        var rescan = false;
        var keepWork = false;

        for (var i = 0; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "--asset-tool" when i + 1 < args.Length:
                    assetTool = args[++i];
                    break;
                case "--game-dir" when i + 1 < args.Length:
                    gameDir = args[++i];
                    break;
                case "--preset" when i + 1 < args.Length:
                    preset = args[++i];
                    break;
                case "--out" when i + 1 < args.Length:
                    output = args[++i];
                    break;
                case "--rescan":
                    rescan = true;
                    break;
                case "--keep-work":
                    keepWork = true;
                    break;
                default:
                    return Usage();
            }
        }

        if (assetTool is null || (gameDir is null) == (preset is null))
        {
            return Usage();
        }

        if (!File.Exists(assetTool))
        {
            Console.Error.WriteLine($"asset tool not found at {assetTool}; build it and pass the path to NuggetDl.Cli.exe");
            return 1;
        }

        string[] source = gameDir is not null ? ["--primary", "local", "--game-dir", gameDir] : ["--preset", preset!];
        output = Path.GetFullPath(output);
        var work = Path.Combine(output, ".work");
        var clock = Stopwatch.StartNew();

        try
        {
            if (Directory.Exists(work))
            {
                Directory.Delete(work, true);
            }

            Directory.CreateDirectory(work);

            Console.WriteLine("Extracting tables");
            await RunAsync(assetTool, ["extract", .. TableBundles, "--output", Path.Combine(work, "tables"), .. source], quiet: true);

            var assetIndex = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "nugget-dl", "asset-index.tsv");
            var outdated = gameDir is not null && File.Exists(assetIndex) && GameIndexTime(gameDir) > File.GetLastWriteTimeUtc(assetIndex);
            if (rescan || outdated || !File.Exists(assetIndex))
            {
                Console.WriteLine(outdated ? "The game was updated since the asset index was built" : "Preparing the asset index");
                Console.WriteLine("Reading bundle names (scan-names)");
                await RunAsync(assetTool, ["scan-names", .. source], quiet: false);
                Console.WriteLine("Building the asset index (scan-assets)");
                await RunAsync(assetTool, ["scan-assets", .. source], quiet: false);
            }

            Console.WriteLine("Reading tables");
            var builder = new PackBuilder(Path.Combine(work, "tables", "assets", "temp", "bytes"));
            var data = builder.Build();

            var assetList = Path.Combine(work, "icons.txt");
            await File.WriteAllLinesAsync(assetList, builder.Icons.Keys.Order(StringComparer.Ordinal));
            Console.WriteLine($"Extracting {builder.Icons.Count} icons");
            var images = Path.Combine(work, "images");
            var iconExit = await RunAsync(assetTool, ["extract", "--asset-list", assetList, "--output", images, .. source], quiet: true, allowFailure: true);

            var iconsDir = Path.Combine(output, "icons");
            if (Directory.Exists(iconsDir))
            {
                Directory.Delete(iconsDir, true);
            }

            var copied = 0;
            var missing = new List<string>();
            foreach (var (asset, uses) in builder.Icons)
            {
                var extracted = Path.Combine(images, Path.ChangeExtension(asset, ".webp").Replace('/', Path.DirectorySeparatorChar));
                if (!File.Exists(extracted))
                {
                    missing.Add(asset);
                    foreach (var (node, key) in uses)
                    {
                        node[key] = null;
                    }

                    continue;
                }

                var relative = PackBuilder.IconUrl(asset);
                var destination = Path.Combine(output, relative.Replace('/', Path.DirectorySeparatorChar));
                Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
                File.Copy(extracted, destination, true);
                copied++;
            }

            data["builtAt"] = DateTimeOffset.Now;
            data["iconCount"] = copied;
            var json = data.ToJsonString(new JsonSerializerOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
            await File.WriteAllTextAsync(Path.Combine(output, "data.json"), json);
            await File.WriteAllLinesAsync(Path.Combine(output, "missing-icons.txt"), missing.Order(StringComparer.Ordinal));

            foreach (var (table, count) in builder.Counts)
            {
                Console.WriteLine($"  {table,-22} {count,6}");
            }

            Console.WriteLine($"Wrote {Path.Combine(output, "data.json")} and {copied} icons in {clock.Elapsed.TotalSeconds:0} s");
            if (missing.Count > 0)
            {
                Console.WriteLine($"{missing.Count} icons were not found in the game files (listed in missing-icons.txt) and are left out");
            }

            if (iconExit != 0 && missing.Count == 0)
            {
                Console.Error.WriteLine("The asset tool reported errors while extracting icons; check its output above");
            }

            return 0;
        }
        catch (Exception e) when (e is PackException or InvalidDataException or IOException)
        {
            Console.Error.WriteLine(e.Message);
            return 1;
        }
        finally
        {
            if (!keepWork && Directory.Exists(work))
            {
                Directory.Delete(work, true);
            }
        }
    }

    private static DateTime GameIndexTime(string gameDir) =>
        new[] { "document", "download", "resource" }
            .Select(folder => Path.Combine(gameDir, "PGR_Data", "StreamingAssets", folder, "matrix", "index"))
            .Where(File.Exists)
            .Select(File.GetLastWriteTimeUtc)
            .DefaultIfEmpty(DateTime.MinValue)
            .Max();

    private static int Usage()
    {
        Console.Error.WriteLine("Usage: pgr-pack --asset-tool <NuggetDl.Cli.exe> (--game-dir <install> | --preset <name>) [--out <dir>] [--rescan] [--keep-work]");
        Console.Error.WriteLine("The asset tool path can also come from the ASSET_TOOL environment variable.");
        return 2;
    }

    private static async Task<int> RunAsync(string exe, string[] arguments, bool quiet, bool allowFailure = false)
    {
        var info = new ProcessStartInfo(exe)
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
        };
        foreach (var argument in arguments)
        {
            info.ArgumentList.Add(argument);
        }

        using var process = Process.Start(info) ?? throw new PackException($"Could not start {exe}");
        var errors = new List<string>();
        var stdout = Task.Run(async () =>
        {
            while (await process.StandardOutput.ReadLineAsync() is { } line)
            {
                if (!quiet)
                {
                    Console.WriteLine($"  {line}");
                }
            }
        });
        var stderr = Task.Run(async () =>
        {
            while (await process.StandardError.ReadLineAsync() is { } line)
            {
                if (line.StartsWith("Patch source", StringComparison.Ordinal))
                {
                    continue;
                }

                lock (errors)
                {
                    errors.Add(line);
                }

                if (!quiet)
                {
                    Console.Error.WriteLine($"  {line}");
                }
            }
        });

        await process.WaitForExitAsync();
        await Task.WhenAll(stdout, stderr);

        if (process.ExitCode != 0 && !allowFailure)
        {
            if (quiet)
            {
                foreach (var line in errors.TakeLast(10))
                {
                    Console.Error.WriteLine($"  {line}");
                }
            }

            throw new PackException($"asset tool {arguments[0]} failed with exit code {process.ExitCode}");
        }

        return process.ExitCode;
    }

    internal static bool IsImagePath(string value) =>
        value.StartsWith("Assets/", StringComparison.OrdinalIgnoreCase)
        && ImageExtensions.Any(extension => value.EndsWith(extension, StringComparison.OrdinalIgnoreCase));
}

public sealed class PackException(string message) : Exception(message);

public sealed class PackBuilder(string tablesRoot)
{
    private const string TexturePrefix = "assets/product/texture/";

    public Dictionary<string, List<(JsonObject Node, string Key)>> Icons { get; } = new(StringComparer.Ordinal);

    public List<(string Table, int Count)> Counts { get; } = [];

    public static string IconUrl(string asset)
    {
        var path = asset.StartsWith(TexturePrefix, StringComparison.Ordinal) ? asset[TexturePrefix.Length..] : asset;
        return "icons/" + Path.ChangeExtension(path, ".webp");
    }

    public JsonObject Build()
    {
        var elements = Map(Load("client/character/characterelement.csv"), "Id", (t, r, o) =>
        {
            o["name"] = t.Get(r, "ElementName");
            Icon(o, "icon", t.Get(r, "Icon"));
        });

        var ranks = Map(Load("client/character/characterqualityicon.csv"), "Quality", (t, r, o) =>
        {
            o["label"] = t.Get(r, "Desc");
            Icon(o, "icon", t.Get(r, "Icon"));
        });

        var grades = new JsonObject();
        var gradeTable = Load("share/character/grade/charactergrade.csv");
        foreach (var row in gradeTable.Rows)
        {
            var characterId = gradeTable.Get(row, "CharacterId");
            if (grades[characterId] is not JsonObject perCharacter)
            {
                perCharacter = new JsonObject();
                grades[characterId] = perCharacter;
            }

            var grade = new JsonObject { ["name"] = gradeTable.Get(row, "GradeName") };
            Icon(grade, "icon", gradeTable.Get(row, "GradeIcon"));
            perCharacter[gradeTable.Get(row, "Grade")] = grade;
        }

        var characters = Map(Load("share/character/character.csv"), "Id", (t, r, o) =>
        {
            o["name"] = t.Get(r, "Name");
            o["tradeName"] = t.Get(r, "TradeName");
            o["element"] = Number(t.Get(r, "Element"));
            o["defaultFashionId"] = Number(t.Get(r, "DefaultNpcFashtionId"));
            o["code"] = t.Get(r, "Code");
        });

        foreach (var (id, node) in characters)
        {
            if (node is JsonObject character && grades.TryGetPropertyValue(id, out var characterGrades) && characterGrades is not null)
            {
                grades.Remove(id);
                character["grades"] = characterGrades;
            }
        }

        var fashions = Map(Load("share/fashion/fashion.csv"), "Id", (t, r, o) =>
        {
            o["characterId"] = Number(t.Get(r, "CharacterId"));
            o["name"] = t.Get(r, "Name");
            Icon(o, "headIcon", t.Get(r, "RoundnessHeadIcon"));
            Icon(o, "portrait", t.Get(r, "BigHeadIcon"));
            Icon(o, "icon", t.Get(r, "BigIcon"));
            o["quality"] = Number(t.Get(r, "Quality"));
            o["from"] = GameTime(t.Get(r, "ShowTimeStr"));
        });

        var colorTable = Load("share/fashion/fashioncolor.csv");
        foreach (var row in colorTable.Rows)
        {
            if (fashions[colorTable.Get(row, "TargetFashionId")] is JsonObject variant)
            {
                variant["colorId"] = Number(colorTable.Get(row, "Id"));
                variant["colorOf"] = Number(colorTable.Get(row, "OriginalFashionId"));
            }
        }

        var coatingTable = Load("share/weaponfashion/weaponfashion.csv");
        var coatingRows = coatingTable.Rows.ToDictionary(row => coatingTable.Get(row, "Id"), StringComparer.Ordinal);
        var weaponCoatings = Map(Load("client/weaponfashion/weaponfashionres.csv"), "Id", (t, r, o) =>
        {
            o["name"] = t.Get(r, "Name");
            o["description"] = t.Get(r, "Description");
            o["quality"] = Number(t.Get(r, "Quality"));
            Icon(o, "icon", t.Get(r, "BigIcon"));
            if (coatingRows.TryGetValue(t.Get(r, "Id"), out var row))
            {
                o["from"] = GameTime(coatingTable.Get(row, "EffectTimeStr"));
                o["until"] = GameTime(coatingTable.Get(row, "ExpireTimeStr"));
            }
        });

        var suitTable = Load("share/equip/equipsuit.csv");
        var suits = Map(suitTable, "Id", (t, r, o) =>
        {
            o["name"] = t.Get(r, "Name");
            Icon(o, "icon", t.Get(r, "IconPath"));
            var bonuses = new JsonArray();
            for (var i = 0; i < 6; i++)
            {
                var text = t.Get(r, $"SkillDescription[{i}]");
                if (text.Length > 0)
                {
                    bonuses.Add(new JsonObject { ["pieces"] = i + 1, ["text"] = text });
                }
            }

            o["bonuses"] = bonuses;
        });

        var equipRes = Load("client/equip/equipres.csv");
        var iconByEquip = equipRes.Rows.ToDictionary(row => equipRes.Get(row, "Id"), row => equipRes.Get(row, "IconPath"), StringComparer.Ordinal);
        var equips = Map(Load("share/equip/equip.csv"), "Id", (t, r, o) =>
        {
            o["name"] = t.Get(r, "Name");
            o["type"] = Number(t.Get(r, "Type"));
            o["site"] = Number(t.Get(r, "Site"));
            o["star"] = Number(t.Get(r, "Quality"));
            o["suitId"] = Number(t.Get(r, "SuitId"));
            o["characterId"] = Number(t.Get(r, "CharacterId"));
            Icon(o, "icon", iconByEquip.GetValueOrDefault(t.Get(r, "Id"), ""));
        });

        var partners = Map(Load("share/partner/partner.csv"), "Id", (t, r, o) =>
        {
            o["name"] = t.Get(r, "Name");
            o["description"] = t.Get(r, "Desc");
            Icon(o, "icon", t.Get(r, "Icon"));
        });

        var partnerQuality = Load("share/partner/partnerquality.csv");
        foreach (var row in partnerQuality.Rows)
        {
            if (partners[partnerQuality.Get(row, "PartnerId")] is not JsonObject partner)
            {
                continue;
            }

            if (partner["stars"] is not JsonObject stars)
            {
                stars = new JsonObject();
                partner["stars"] = stars;
            }

            var costs = new JsonArray();
            foreach (var cost in partnerQuality.List(row, "StarCostChipCount"))
            {
                costs.Add(Number(cost));
            }

            stars[partnerQuality.Get(row, "Quality")] = costs;
        }

        var partnerSkills = new JsonObject();
        var partnerSkillTable = Load("client/partner/partnerskillinfo.csv");
        foreach (var row in partnerSkillTable.Rows)
        {
            var skillId = partnerSkillTable.Get(row, "SkillId");
            if (skillId.Length > 0 && !partnerSkills.ContainsKey(skillId))
            {
                var skill = new JsonObject { ["name"] = partnerSkillTable.Get(row, "Name") };
                Icon(skill, "icon", partnerSkillTable.Get(row, "Icon"));
                partnerSkills[skillId] = skill;
            }
        }

        Counts.Add(("partnerskills", partnerSkills.Count));

        var harmony = new JsonObject();
        var harmonyTable = Load("share/equip/weaponoverrun.csv");
        foreach (var row in harmonyTable.Rows.OrderBy(row => int.TryParse(harmonyTable.Get(row, "Level"), out var level) ? level : int.MaxValue))
        {
            var weaponId = harmonyTable.Get(row, "WeaponId");
            if (harmony[weaponId] is not JsonArray levels)
            {
                levels = new JsonArray();
                harmony[weaponId] = levels;
            }

            levels.Add(new JsonObject
            {
                ["level"] = Number(harmonyTable.Get(row, "Level")),
                ["label"] = harmonyTable.Get(row, "LevelName").Replace("_", " +", StringComparison.Ordinal),
                ["text"] = harmonyTable.Get(row, "Desc"),
            });
        }

        Counts.Add(("harmony", harmony.Count));

        void Resonance(Table t, string[] r, JsonObject o)
        {
            o["name"] = t.Get(r, "Name");
            o["description"] = t.Get(r, "Description");
            Icon(o, "icon", t.Get(r, "Icon"));
        }

        var resonances = new JsonObject
        {
            ["1"] = Map(Load("share/attrib/attribpool.csv"), "Id", Resonance),
            ["2"] = Map(Load("share/character/skill/characterskillpool.csv"), "SkillId", Resonance),
            ["3"] = Map(Load("share/equip/weaponskill.csv"), "Id", Resonance),
        };

        var portraits = Map(Load("share/headportrait/headportrait.csv"), "Id", (t, r, o) =>
        {
            o["name"] = t.Get(r, "Name");
            o["type"] = Number(t.Get(r, "Type"));
            Icon(o, "icon", t.Get(r, "ImgSrc"));
        });

        var medals = Map(Load("share/medal/medal.csv"), "Id", (t, r, o) =>
        {
            o["name"] = t.Get(r, "Name");
            Icon(o, "icon", t.Get(r, "MedalIcon"));
        });

        var contentTable = Load("client/nameplate/nameplatecontentmap.csv");
        var contentById = contentTable.Rows.ToDictionary(row => contentTable.Get(row, "Id"), row => contentTable.Get(row, "Text"), StringComparer.Ordinal);
        var nameplates = Map(Load("share/nameplate/nameplate.csv"), "Id", (t, r, o) =>
        {
            var hasText = t.Get(r, "IconType") != "1";
            o["name"] = NameplateText(contentById, t.Get(r, "Name"));
            o["description"] = NameplateText(contentById, t.Get(r, "Description"));
            o["text"] = hasText ? NameplateText(contentById, t.Get(r, "Title")) : null;
            o["outline"] = hasText ? HexColor(t.Get(r, "OutLineColor")) : null;
            Icon(o, "icon", t.Get(r, hasText ? "BackBoard" : "Icon"));
        });

        var titles = Map(Load("share/scoretitle/scoretitle.csv"), "Id", (t, r, o) =>
        {
            o["name"] = t.Get(r, "Name");
            var badge = t.Get(r, "MedalIcon");
            Icon(o, "icon", badge.Length > 0 ? badge : t.Get(r, "MedalImg"));
            Icon(o, "image", t.Get(r, "MedalImg"));
            o["description"] = t.Get(r, "WorldDesc");
            o["priority"] = Number(t.Get(r, "Priority"));
            o["showScore"] = t.Get(r, "ShowScore") == "1";
        });

        var detail = Load("client/character/skill/characterskillupgradedetail.csv");
        var skillIcons = detail.Rows
            .GroupBy(row => detail.Get(row, "RefId"), StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => detail.Get(group.First(), "Icon"), StringComparer.Ordinal);
        var upgrades = Load("client/character/skill/characterskillupgradedes.csv");
        var skills = new JsonObject();
        foreach (var row in upgrades.Rows.OrderBy(row => int.TryParse(upgrades.Get(row, "Level"), out var level) ? level : int.MaxValue))
        {
            var skillId = upgrades.Get(row, "SkillId");
            if (skillId.Length == 0 || skills.ContainsKey(skillId))
            {
                continue;
            }

            var skill = new JsonObject { ["name"] = upgrades.Get(row, "Name") };
            Icon(skill, "icon", skillIcons.GetValueOrDefault(upgrades.Get(row, "RefId"), ""));
            skills[skillId] = skill;
        }

        var leap = Load("client/character/enhanceskill/enhanceskillupgradedes.csv");
        foreach (var row in leap.Rows)
        {
            var skillId = leap.Get(row, "SkillId");
            if (skillId.Length > 0 && !skills.ContainsKey(skillId))
            {
                var isUniframe = leap.Get(row, "TypeDes").StartsWith("Uniframe", StringComparison.OrdinalIgnoreCase);
                var skill = new JsonObject { ["name"] = leap.Get(row, "Name"), ["group"] = isUniframe ? 5 : 6 };
                Icon(skill, "icon", leap.Get(row, "Icon"));
                skills[skillId] = skill;
            }
        }

        var groupTable = Load("share/character/skill/characterskillgroup.csv");
        var skillsByGroup = groupTable.Rows.ToDictionary(row => groupTable.Get(row, "Id"), row => groupTable.List(row, "SkillId"), StringComparer.Ordinal);
        var characterSkills = Load("share/character/skill/characterskill.csv");
        foreach (var row in characterSkills.Rows)
        {
            for (var i = 0; characterSkills.Has($"SkillGroupId[{i}]") && characterSkills.Has($"Pos[{i}]"); i++)
            {
                foreach (var skillId in skillsByGroup.GetValueOrDefault(characterSkills.Get(row, $"SkillGroupId[{i}]"), []))
                {
                    if (skills[skillId] is JsonObject skill)
                    {
                        skill["group"] = Number(characterSkills.Get(row, $"Pos[{i}]"));
                        skill["order"] = i;
                    }
                }
            }
        }

        var skillGroups = Map(Load("client/character/skill/characterskillgate.csv"), "Id", (t, r, o) => o["name"] = t.Get(r, "Name"));

        Counts.Add(("skills", skills.Count));

        return new JsonObject
        {
            ["elements"] = elements,
            ["ranks"] = ranks,
            ["characters"] = characters,
            ["fashions"] = fashions,
            ["weaponCoatings"] = weaponCoatings,
            ["equips"] = equips,
            ["suits"] = suits,
            ["harmony"] = harmony,
            ["resonances"] = resonances,
            ["partners"] = partners,
            ["partnerSkills"] = partnerSkills,
            ["portraits"] = portraits,
            ["medals"] = medals,
            ["nameplates"] = nameplates,
            ["titles"] = titles,
            ["skills"] = skills,
            ["skillGroups"] = skillGroups,
        };
    }

    private Table Load(string relative)
    {
        var path = Path.Combine(tablesRoot, relative.Replace('/', Path.DirectorySeparatorChar));
        if (!File.Exists(path))
        {
            throw new PackException($"Table {relative} was not extracted; the game files may have changed layout");
        }

        return Table.Read(path);
    }

    private JsonObject Map(Table table, string key, Action<Table, string[], JsonObject> fill)
    {
        var result = new JsonObject();
        foreach (var row in table.Rows)
        {
            var id = table.Get(row, key);
            if (id.Length == 0 || result.ContainsKey(id))
            {
                continue;
            }

            var node = new JsonObject();
            fill(table, row, node);
            result[id] = node;
        }

        Counts.Add((table.Name, result.Count));
        return result;
    }

    private void Icon(JsonObject node, string key, string tablePath)
    {
        if (!Program.IsImagePath(tablePath))
        {
            node[key] = null;
            return;
        }

        var asset = tablePath.Trim().Replace('\\', '/').ToLowerInvariant();
        node[key] = IconUrl(asset);
        if (!Icons.TryGetValue(asset, out var uses))
        {
            uses = [];
            Icons[asset] = uses;
        }

        uses.Add((node, key));
    }

    private static string NameplateText(Dictionary<string, string> contentById, string code)
    {
        if (!long.TryParse(code, out var number))
        {
            return "";
        }

        var text = contentById.GetValueOrDefault((number % 10000).ToString(), "");
        var value = number / 10000;
        return value > 0 ? text.Replace("{0}", value.ToString(), StringComparison.Ordinal) : text;
    }

    private static string? GameTime(string value) =>
        DateTime.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var time)
            ? time.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture)
            : null;

    private static string? HexColor(string value)
    {
        var hex = value.Trim().TrimStart('#');
        return hex.Length is 6 or 8 && hex.All(Uri.IsHexDigit) ? "#" + hex : null;
    }

    private static JsonNode? Number(string value) =>
        long.TryParse(value, out var number) ? JsonValue.Create(number) : null;
}
