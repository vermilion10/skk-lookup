using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace PgrClient;

public sealed record GateTicket(string Token, string Host, int Port);

public static class LoginServer
{
    private const string UnityVersion = "2022.3.52f1c1";

    private sealed class LoginReply
    {
        [JsonPropertyName("code")]
        public int Code { get; set; }

        [JsonPropertyName("token")]
        public string? Token { get; set; }

        [JsonPropertyName("ip")]
        public string? Ip { get; set; }

        [JsonPropertyName("port")]
        public int Port { get; set; }
    }

    public static async Task<GateTicket> LoginAsync(ClientConfig config, CancellationToken ct)
    {
        var query = string.Join("&", new[]
        {
            ("loginType", config.LoginType.ToString()),
            ("userId", config.UserId),
            ("projectId", config.ProjectId),
            ("token", config.SdkToken),
            ("deviceId", config.DeviceId),
            ("pkgId", config.PkgId),
        }.Select(p => $"{p.Item1}={Uri.EscapeDataString(p.Item2)}"));

        var baseUrl = config.LoginServer.Contains("://", StringComparison.Ordinal) ? config.LoginServer : "http://" + config.LoginServer;
        var url = $"{baseUrl.TrimEnd('/')}/api/Login/Login?{query}";

        using var http = new HttpClient(new HttpClientHandler { AutomaticDecompression = System.Net.DecompressionMethods.All })
        {
            Timeout = TimeSpan.FromSeconds(config.TimeoutSeconds),
        };
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.UserAgent.ParseAdd($"UnityPlayer/{UnityVersion} (UnityWebRequest/1.0, libcurl/8.10.1-DEV)");
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("*/*"));
        request.Headers.Add("X-Unity-Version", UnityVersion);

        using var response = await http.SendAsync(request, ct);
        var body = await response.Content.ReadAsStringAsync(ct);
        if (!response.IsSuccessStatusCode)
        {
            throw new ClientException($"Login server returned HTTP {(int)response.StatusCode}");
        }

        LoginReply? reply;
        try
        {
            reply = JsonSerializer.Deserialize<LoginReply>(body);
        }
        catch (JsonException)
        {
            throw new ClientException($"Login server reply is not JSON ({body.Length} characters)");
        }

        if (reply is null || reply.Code != 0)
        {
            throw new ClientException(DescribeRefusal(reply?.Code));
        }

        if (string.IsNullOrEmpty(reply.Token) || string.IsNullOrEmpty(reply.Ip) || reply.Port <= 0)
        {
            throw new ClientException("Login server reply has no gate token or address");
        }

        return new GateTicket(reply.Token, reply.Ip, reply.Port);
    }

    private static string DescribeRefusal(int? code)
    {
        var meaning = code switch
        {
            1 => "the game server is under maintenance",
            4 => "SdkToken is invalid or expired. It must be the token from the login request's URL, not the Token inside LoginRequest in decoded.txt. Log in to the game while capture.ps1 -WriteConfig runs to update it",
            9 => "the server is full, try again later",
            11 or 12 => "this account is banned",
            _ => null,
        };
        return meaning is null
            ? $"Login server refused the login with code {code?.ToString() ?? "(none)"}"
            : $"Login server refused the login with code {code}: {meaning}";
    }
}
