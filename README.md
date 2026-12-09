# skk-lookup

Tools for looking up public player profiles in certain hack-and-slash game directly from the game servers

| Tool | What it does |
|---|---|
| `pgr-client` | Logs in like the game client and queries profiles, showcased characters and character builds |
| `pgr-proto` | Decodes captured game traffic into readable packets |
| `capture.ps1` | Captures a login with Wireshark, extracts the game connection, decodes it and can fill in the client config |

these are unofficial tools, not affiliated with orignal developer. Using them against the official servers can break the game's terms of service

## Requirements

- [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)
- [Wireshark](https://www.wireshark.org/) with Npcap, for `capture.ps1`
- The transport key as a hex file at `pgr-proto/haru.key`. It is not included in this repository.

## pgr-client

### Setup

Copy `pgr-client/pgr-client.example.json` to `pgr-client.json` in the folder you run from, and fill in the account values from a captured login (`UserId`, `SdkToken`, `DeviceId`, `PkgId`). `capture.ps1 -WriteConfig` does this for you.

### Usage

```powershell
dotnet run --project pgr-client -- <command> [arguments] [options]
```

| Command | Description |
|---|---|
| `check` | Log in and report whether the session works |
| `detail <uid>` | Profile card |
| `characters <uid>` | Showcased characters |
| `character <uid> <characterId>` | One character's full build |
| `cards <uid> [uid...]` | Short cards for several players |
| `profile <uid>` | Profile card and showcased characters; add `--builds` for every showcased build |

| Option | Description |
|---|---|
| `--server <name>` | `ap` (alias `sea`), `eu` or `na`, plus any added under `Servers` in the config |
| `--config <file>` | Config file. Defaults to `pgr-client.json` in the current folder |
| `--out <file>` | Write the JSON result to a file (UTF-8) instead of the console |
| `--builds` | With `profile`, also fetch every showcased character's build |
| `--verbose` | Log each request, reply, push and pause with timings |

Player IDs belong to one server, so pass the server the player is on. One account can log in to all three Global servers.

### Configuration

| Field | Description |
|---|---|
| `Server` | Default server name |
| `Servers` | Extra or overridden servers, as `"name": "host:port"` |
| `LoginServer` | Login server used when no server name is given |
| `UserId`, `SdkToken`, `DeviceId`, `PkgId`, `ProjectId` | Account values from the login request |
| `ApplicationVersion`, `DocumentVersion` | Client versions; update after a game patch |
| `RequestDelayMilliseconds` | Pause between requests (default 500) |
| `HeartbeatSeconds`, `TimeoutSeconds` | Heartbeat interval and reply timeout |

## pgr-proto

Decodes one or both directions of a game connection saved as raw bytes

```powershell
dotnet run --project pgr-proto -- client.bin server.bin --out decoded.txt
```

| Option | Description |
|---|---|
| `--out <file>` | Write the decoded packets to a file as UTF-8 |
| `--name <text>` | Only show packets whose name contains this text |
| `--raw-json` | One line of JSON per packet |
| `--plain` | Do not decrypt |
| `--key <file>` | Key file, if not `haru.key` next to the program |

Gaps that Wireshark marks in a saved stream are skipped, and decoding resumes at the next complete packet.

## capture.ps1

```powershell
.\capture.ps1 -WriteConfig
```

Starts a capture on the main network adapter, waits while you log in to the game and press Enter, then finds the login request, follows the game connection named in its reply, writes `client.bin` and `server.bin`, and decodes them. Output goes to `captures\<date-time>\`.

| Option | Description |
|---|---|
| `-WriteConfig` | Update `pgr-client.json` from the captured login, including the server and client versions |
| `-ConfigPath <file>` | Config file to update |
| `-ReadFile <file>` | Analyse an existing `.pcapng` instead of capturing |
| `-Seconds <n>` | Stop the capture after this many seconds |
| `-Interface <name>` | Capture adapter, if not the main one |
| `-NoDecode` | Only extract the connection |


