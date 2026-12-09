using System.Buffers;
using System.Buffers.Binary;
using System.Text;
using System.Text.RegularExpressions;
using MessagePack;

namespace PgrProto;

public enum PacketType
{
    Request = 0,
    Response = 1,
    Push = 2,
    Exception = 3,
}

public sealed record RawFrame(long Offset, byte[] Body);

public sealed record CaptureGap(long Offset, int MissingBytes);

public sealed record CapturedStream(byte[] Data, IReadOnlyList<CaptureGap> Gaps);

public sealed record ScanItem(long Offset, RawFrame? Frame, GamePacket? Packet, string? Problem, long SkippedBytes);

public sealed record GamePacket(
    int No,
    PacketType Type,
    int? Id,
    string? Name,
    byte[]? Content,
    int? Code,
    string? Message,
    bool Encrypted);

public static class Frames
{
    public const int MaxFrameLength = 1 << 22;

    public static readonly MessagePackSerializerOptions Options = MessagePackSerializerOptions.Standard
        .WithCompression(MessagePackCompression.Lz4Block)
        .WithSecurity(MessagePackSecurity.UntrustedData);

    public static readonly MessagePackSerializerOptions PlainOptions = MessagePackSerializerOptions.Standard
        .WithSecurity(MessagePackSecurity.UntrustedData);

    public static byte[] SerializeContent(object? content)
    {
        var buffer = new ArrayBufferWriter<byte>();
        var writer = new MessagePackWriter(buffer);
        WriteValue(ref writer, content);
        writer.Flush();
        return buffer.WrittenSpan.ToArray();
    }

    private static void WriteValue(ref MessagePackWriter writer, object? value)
    {
        switch (value)
        {
            case null:
                writer.WriteNil();
                break;
            case string text:
                writer.Write(text);
                break;
            case bool flag:
                writer.Write(flag);
                break;
            case byte[] bytes:
                writer.Write(bytes);
                break;
            case sbyte or short or int or long:
                writer.Write(Convert.ToInt64(value));
                break;
            case byte or ushort or uint or ulong:
                writer.Write(Convert.ToUInt64(value));
                break;
            case float single:
                writer.Write(single);
                break;
            case double number:
                writer.Write(number);
                break;
            case System.Collections.IDictionary map:
                writer.WriteMapHeader(map.Count);
                foreach (System.Collections.DictionaryEntry entry in map)
                {
                    WriteValue(ref writer, entry.Key);
                    WriteValue(ref writer, entry.Value);
                }

                break;
            case System.Collections.IEnumerable items:
                var list = items.Cast<object?>().ToList();
                writer.WriteArrayHeader(list.Count);
                foreach (var item in list)
                {
                    WriteValue(ref writer, item);
                }

                break;
            default:
                throw new NotSupportedException($"Cannot write {value.GetType().Name} as MessagePack");
        }
    }

    [MessagePackFormatter(typeof(RawMessageFormatter))]
    internal sealed class RawMessage(byte[] bytes)
    {
        public byte[] Bytes { get; } = bytes;
    }

    internal sealed class RawMessageFormatter : MessagePack.Formatters.IMessagePackFormatter<RawMessage>
    {
        public void Serialize(ref MessagePackWriter writer, RawMessage value, MessagePackSerializerOptions options) =>
            writer.WriteRaw(value.Bytes);

        public RawMessage Deserialize(ref MessagePackReader reader, MessagePackSerializerOptions options) =>
            throw new NotSupportedException();
    }

    public static int ReadFrameLength(ReadOnlySpan<byte> header)
    {
        var length = BinaryPrimitives.ReadInt32LittleEndian(header);
        if (length < 1 || length > MaxFrameLength)
        {
            throw new InvalidDataException($"Invalid frame length {length}");
        }

        return length;
    }

    private static readonly Regex CaptureGapMarker = new(@"\[(\d+) bytes missing in capture file\]", RegexOptions.CultureInvariant);

    public static CapturedStream StripCaptureGaps(byte[] raw)
    {
        var text = Encoding.Latin1.GetString(raw);
        var gaps = new List<CaptureGap>();
        using var cleaned = new MemoryStream(raw.Length);
        var position = 0;
        foreach (Match match in CaptureGapMarker.Matches(text))
        {
            cleaned.Write(raw, position, match.Index - position);
            gaps.Add(new CaptureGap(cleaned.Length, int.Parse(match.Groups[1].Value)));
            position = match.Index + match.Length;
        }

        cleaned.Write(raw, position, raw.Length - position);
        return new CapturedStream(cleaned.ToArray(), gaps);
    }

    public static IEnumerable<ScanItem> Scan(CapturedStream captured, HaruCrypt? crypt)
    {
        var data = captured.Data;
        long offset = 0;
        while (offset < data.Length)
        {
            if (TryFrameAt(captured, offset, crypt, out var frame, out var packet))
            {
                yield return new ScanItem(offset, frame, packet, null, 0);
                offset += 4 + frame.Body.Length;
                continue;
            }

            var reason = DescribeFailure(captured, offset);
            var next = offset + 1;
            while (next < data.Length && !TryFrameAt(captured, next, crypt, out _, out _))
            {
                next++;
            }

            yield return new ScanItem(offset, null, null, reason, next - offset);
            offset = next;
        }
    }

    private static bool TryFrameAt(CapturedStream captured, long offset, HaruCrypt? crypt, out RawFrame frame, out GamePacket packet)
    {
        frame = null!;
        packet = null!;
        var data = captured.Data;
        if (offset + 4 > data.Length)
        {
            return false;
        }

        var length = BinaryPrimitives.ReadInt32LittleEndian(data.AsSpan((int)offset, 4));
        var end = offset + 4 + length;
        if (length < 1 || length > MaxFrameLength || end > data.Length || captured.Gaps.Any(g => g.Offset > offset && g.Offset < end))
        {
            return false;
        }

        try
        {
            var body = data.AsSpan((int)offset + 4, length).ToArray();
            packet = Decode(body, crypt);
            frame = new RawFrame(offset, body);
            return true;
        }
        catch (InvalidDataException)
        {
            return false;
        }
    }

    private static string DescribeFailure(CapturedStream captured, long offset)
    {
        var data = captured.Data;
        if (offset + 4 > data.Length)
        {
            return "trailing bytes";
        }

        var length = BinaryPrimitives.ReadInt32LittleEndian(data.AsSpan((int)offset, 4));
        var reach = length is >= 1 and <= MaxFrameLength ? Math.Min(data.Length, offset + 4 + length) : offset + 4;
        var gap = captured.Gaps.FirstOrDefault(g => g.Offset >= offset && g.Offset <= reach);
        if (gap is not null)
        {
            return $"capture gap, {gap.MissingBytes} bytes missing";
        }

        if (length < 1 || length > MaxFrameLength)
        {
            return $"invalid frame length {length}";
        }

        return offset + 4 + length > data.Length ? "frame cut off at end of stream" : "undecodable frame";
    }

    public static GamePacket Decode(byte[] body, HaruCrypt? crypt)
    {
        if (crypt is not null)
        {
            var decrypted = body.ToArray();
            crypt.Decrypt(decrypted);
            if (TryParse(decrypted, true, out var packet))
            {
                return packet;
            }
        }

        if (TryParse(body, false, out var plain))
        {
            return plain;
        }

        throw new InvalidDataException("Frame is neither a Haru-encrypted nor a plaintext packet");
    }

    public static byte[] Encode(GamePacket packet, HaruCrypt? crypt)
    {
        object?[] inner = packet.Type switch
        {
            PacketType.Request or PacketType.Response => [packet.Id ?? 0, packet.Name, packet.Content],
            PacketType.Push => [packet.Name, packet.Content],
            PacketType.Exception => [packet.Id ?? 0, packet.Code ?? 0, packet.Message],
            _ => throw new ArgumentOutOfRangeException(nameof(packet)),
        };

        var payload = SerializeContent(inner);
        var outer = SerializeContent(new object?[] { packet.No, (int)packet.Type, payload });
        var body = WidenLz4Header(MessagePackSerializer.Serialize(new RawMessage(outer), Options));
        if (crypt is not null)
        {
            crypt.Encrypt(body);
        }

        var frame = new byte[4 + body.Length];
        BinaryPrimitives.WriteInt32LittleEndian(frame, body.Length);
        body.CopyTo(frame, 4);
        return frame;
    }

    private static byte[] WidenLz4Header(byte[] body)
    {
        const sbyte Lz4BlockExtension = 99;
        var reader = new MessagePackReader(body);
        if (reader.NextMessagePackType != MessagePackType.Extension)
        {
            return body;
        }

        var header = reader.ReadExtensionFormatHeader();
        if (header.TypeCode != Lz4BlockExtension)
        {
            return body;
        }

        var headerLength = (int)reader.Consumed;
        var widened = new byte[6 + body.Length - headerLength];
        widened[0] = 0xc9;
        BinaryPrimitives.WriteUInt32BigEndian(widened.AsSpan(1, 4), header.Length);
        widened[5] = unchecked((byte)Lz4BlockExtension);
        body.AsSpan(headerLength).CopyTo(widened.AsSpan(6));
        return widened;
    }

    public static string ContentToJson(byte[] content) =>
        MessagePackSerializer.ConvertToJson(content, Options);

    private static bool TryParse(byte[] body, bool encrypted, out GamePacket packet)
    {
        packet = null!;
        try
        {
            if (MessagePackSerializer.Deserialize<object>(body, Options) is not object[] { Length: 3 } outer)
            {
                return false;
            }

            var no = Convert.ToInt32(outer[0]);
            var type = (PacketType)Convert.ToInt32(outer[1]);
            if (outer[2] is not byte[] payload || !Enum.IsDefined(type))
            {
                return false;
            }

            if (MessagePackSerializer.Deserialize<object>(payload, Options) is not object[] inner)
            {
                return false;
            }

            packet = type switch
            {
                PacketType.Request or PacketType.Response when inner.Length >= 3 =>
                    new GamePacket(no, type, Convert.ToInt32(inner[0]), inner[1] as string, inner[2] as byte[], null, null, encrypted),
                PacketType.Push when inner.Length >= 2 =>
                    new GamePacket(no, type, null, inner[0] as string, inner[1] as byte[], null, null, encrypted),
                PacketType.Exception when inner.Length >= 2 =>
                    new GamePacket(no, type, Convert.ToInt32(inner[0]), null, null, Convert.ToInt32(inner[1]), inner.Length > 2 ? inner[2] as string : null, encrypted),
                _ => null!,
            };
            return packet is not null;
        }
        catch (Exception e) when (e is MessagePackSerializationException or InvalidCastException or FormatException or OverflowException)
        {
            return false;
        }
    }
}
