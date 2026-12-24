using System.Text;

namespace PgrPack;

public sealed class Table
{
    private readonly Dictionary<string, int> _columns;

    private Table(string name, string[] header, List<string[]> rows)
    {
        Name = name;
        _columns = header.Select((column, index) => (column, index))
            .GroupBy(pair => pair.column, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.First().index, StringComparer.Ordinal);
        Rows = rows;
    }

    public string Name { get; }

    public List<string[]> Rows { get; }

    public bool Has(string column) => _columns.ContainsKey(column);

    public string Get(string[] row, string column) =>
        _columns.TryGetValue(column, out var index) && index < row.Length ? row[index] : "";

    public List<string> List(string[] row, string column)
    {
        var values = new List<string>();
        for (var i = 0; Has($"{column}[{i}]"); i++)
        {
            var value = Get(row, $"{column}[{i}]");
            if (value.Length > 0)
            {
                values.Add(value);
            }
        }

        return values;
    }

    public static Table Read(string path)
    {
        var records = Parse(File.ReadAllText(path, Encoding.UTF8)).ToList();
        if (records.Count == 0)
        {
            throw new InvalidDataException($"{path} is empty");
        }

        return new Table(Path.GetFileNameWithoutExtension(path), records[0], records.Skip(1).Where(r => r.Length > 1 || r[0].Length > 0).ToList());
    }

    private static IEnumerable<string[]> Parse(string text)
    {
        var fields = new List<string>();
        var field = new StringBuilder();
        var quoted = false;
        for (var i = 0; i < text.Length; i++)
        {
            var c = text[i];
            if (quoted)
            {
                if (c == '"')
                {
                    if (i + 1 < text.Length && text[i + 1] == '"')
                    {
                        field.Append('"');
                        i++;
                    }
                    else
                    {
                        quoted = false;
                    }
                }
                else
                {
                    field.Append(c);
                }

                continue;
            }

            switch (c)
            {
                case '"':
                    quoted = true;
                    break;
                case ',':
                    fields.Add(field.ToString());
                    field.Clear();
                    break;
                case '\r':
                    break;
                case '\n':
                    fields.Add(field.ToString());
                    field.Clear();
                    yield return fields.ToArray();
                    fields.Clear();
                    break;
                default:
                    field.Append(c);
                    break;
            }
        }

        if (field.Length > 0 || fields.Count > 0)
        {
            fields.Add(field.ToString());
            yield return fields.ToArray();
        }
    }
}
