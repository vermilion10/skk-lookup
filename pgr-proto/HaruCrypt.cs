namespace PgrProto;

public sealed class HaruCrypt
{
    private readonly byte[] _key;

    public HaruCrypt(byte[] key)
    {
        if (key.Length == 0)
        {
            throw new ArgumentException("Key is empty", nameof(key));
        }

        _key = key;
    }

    public static HaruCrypt FromHexFile(string path)
    {
        var hex = new string(File.ReadAllText(path).Where(Uri.IsHexDigit).ToArray());
        return new HaruCrypt(Convert.FromHexString(hex));
    }

    public void Encrypt(Span<byte> data)
    {
        var count = data.Length;
        var lengthKey = _key[count % _key.Length];
        for (var i = 0; i < count; i++)
        {
            var value = data[i] ^ lengthKey;
            if (i > 0)
            {
                value ^= data[i - 1];
            }

            value ^= _key[i % _key.Length];
            var shift = ((i + 1 < count ? data[i + 1] : 0) + count) % 8;
            data[i] = RotateRight((byte)value, shift);
        }
    }

    public void Decrypt(Span<byte> data)
    {
        var count = data.Length;
        var lengthKey = _key[count % _key.Length];
        for (var i = count - 1; i >= 0; i--)
        {
            var shift = ((i + 1 < count ? data[i + 1] : 0) + count) % 8;
            var value = RotateLeft(data[i], shift) ^ _key[i % _key.Length];
            if (i > 0)
            {
                value ^= data[i - 1];
            }

            data[i] = (byte)(value ^ lengthKey);
        }
    }

    private static byte RotateRight(byte value, int shift) => (byte)((value >> shift) | (value << (8 - shift)));

    private static byte RotateLeft(byte value, int shift) => (byte)((value << shift) | (value >> (8 - shift)));
}
