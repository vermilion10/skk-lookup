using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PgrProto;

public static class Program
{
    private const string Usage = """
        Usage: pgr-proto <stream-file>... [--key <hex-file>] [--plain] [--name <text>] [--raw-json] [--out <file>]

          <stream-file>   One direction of a TCP stream saved as raw bytes
                          (Wireshark: Follow > TCP Stream, Show data as Raw, pick a direction, Save as)
          --key <file>    Hex key file. Defaults to haru.key in the current folder, then next to the program
          --plain         Do not try to decrypt frames
          --name <text>   Only print packets whose name contains this text
          --raw-json      Print payloads as compact JSON on one line
          --out <file>    Write packets to this file as UTF-8 instead of the console
        """;

    private static readonly JsonSerializerOptions PrettyJson = new()
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public static int Main(string[] args)
    {
        var files = new List<string>();
        string? keyPath = null;
        string? nameFilter = null;
        var plain = false;
        var rawJson = false;
        string? outPath = null;

        for (var i = 0; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "--key" when i + 1 < args.Length:
                    keyPath = args[++i];
                    break;
                case "--name" when i + 1 < args.Length:
                    nameFilter = args[++i];
                    break;
                case "--plain":
                    plain = true;
                    break;
                case "--raw-json":
                    rawJson = true;
                    break;
                case "--out" when i + 1 < args.Length:
                    outPath = args[++i];
                    break;
                case "-h" or "--help":
                    Console.WriteLine(Usage);
                    return 0;
                default:
                    if (args[i].StartsWith("--", StringComparison.Ordinal))
                    {
                        Console.Error.WriteLine($"Unknown option {args[i]}");
                        Console.Error.WriteLine(Usage);
                        return 2;
                    }

                    files.Add(args[i]);
                    break;
            }
        }

        if (files.Count == 0)
        {
            Console.Error.WriteLine(Usage);
            return 2;
        }

        HaruCrypt? crypt = null;
        if (!plain)
        {
            var resolvedKey = ResolveKey(keyPath);
            if (resolvedKey is null)
            {
                Console.Error.WriteLine("No key file found; pass --key or --plain");
                return 2;
            }

            crypt = HaruCrypt.FromHexFile(resolvedKey);
        }

        Console.OutputEncoding = new UTF8Encoding(false);
        using var outWriter = outPath is null ? null : new StreamWriter(outPath, false, new UTF8Encoding(false));
        if (outWriter is not null)
        {
            Console.SetOut(outWriter);
        }

        var failures = 0;
        foreach (var file in files)
        {
            failures += DecodeFile(file, crypt, nameFilter, rawJson);
        }

        if (outPath is not null)
        {
            Console.Error.WriteLine($"Wrote {Path.GetFullPath(outPath)}");
        }

        return failures == 0 ? 0 : 1;
    }

    private static string? ResolveKey(string? keyPath)
    {
        if (keyPath is not null)
        {
            return File.Exists(keyPath) ? keyPath : null;
        }

        return new[] { "haru.key", Path.Combine(AppContext.BaseDirectory, "haru.key") }.FirstOrDefault(File.Exists);
    }

    private static int DecodeFile(string file, HaruCrypt? crypt, string? nameFilter, bool rawJson)
    {
        var label = Path.GetFileName(file);
        var captured = Frames.StripCaptureGaps(File.ReadAllBytes(file));
        foreach (var gap in captured.Gaps)
        {
            Console.Error.WriteLine($"[{label}] capture is missing {gap.MissingBytes} bytes at @{gap.Offset}");
        }

        var index = 0;
        var skips = 0;
        long skippedBytes = 0;

        foreach (var item in Frames.Scan(captured, crypt))
        {
            if (item.Frame is null || item.Packet is null)
            {
                skips++;
                skippedBytes += item.SkippedBytes;
                Console.WriteLine($"[{label}] skipped {item.SkippedBytes} bytes at @{item.Offset}: {item.Problem}");
                continue;
            }

            index++;
            var frame = item.Frame;
            var packet = item.Packet;
            if (nameFilter is not null && (packet.Name is null || !packet.Name.Contains(nameFilter, StringComparison.OrdinalIgnoreCase)))
            {
                continue;
            }

            Console.WriteLine(Header(label, index, frame, packet));
            if (packet.Content is { Length: > 0 })
            {
                Console.WriteLine(FormatContent(packet.Content, rawJson));
            }
        }

        Console.Error.WriteLine($"[{label}] {index} frames, {captured.Gaps.Count} capture gaps, {skips} skipped regions ({skippedBytes} bytes)");
        return skips;
    }

    private static string Header(string label, int index, RawFrame frame, GamePacket packet)
    {
        var encryption = packet.Encrypted ? "enc" : "plain";
        var detail = packet.Type switch
        {
            PacketType.Exception => $"Id={packet.Id} Code={packet.Code} {packet.Message}",
            PacketType.Push => packet.Name,
            _ => $"Id={packet.Id} {packet.Name}",
        };
        return $"[{label}] #{index} @{frame.Offset} len={frame.Body.Length} {encryption} No={packet.No} {packet.Type} {detail}";
    }

    private static string FormatContent(byte[] content, bool rawJson)
    {
        string json;
        try
        {
            json = Frames.ContentToJson(content);
        }
        catch (Exception e)
        {
            return $"  <payload not MessagePack: {e.Message}; {content.Length} bytes>";
        }

        if (rawJson)
        {
            return json;
        }

        try
        {
            return JsonNode.Parse(json)?.ToJsonString(PrettyJson) ?? json;
        }
        catch (JsonException)
        {
            return json;
        }
    }
}
