# skk-lookup

Tools for looking up public player profiles in certain hack-and-slash game directly from the game servers

| Tool | What it does |
|---|---|
| `pgr-web` | Local web app for looking up players in the browser |
| `pgr-pack` | Builds the asset pack of names and icons that `pgr-web` shows |
| `pgr-client` | Logs in like the game client and queries profiles, showcased characters and character builds |
| `pgr-proto` | Decodes captured game traffic into readable packets |
| `capture.ps1` | Captures a login with Wireshark, extracts the game connection, decodes it and can fill in the client config |

these are unofficial tools, not affiliated with orignal developer. Using them against the official servers can break the game's terms of service

## Requirements

- [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0), and the [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0) for `pgr-web`
- [Node.js](https://nodejs.org/) and [pnpm](https://pnpm.io/), to build the `pgr-web` interface
- [Wireshark](https://www.wireshark.org/) with Npcap, for `capture.ps1`
- The transport key as a hex file at `pgr-proto/haru.key`. It is not included in this repository.
- [nugget-dl](https://github.com/vermilion10/nugget-dl) and a game install, for `pgr-pack`
- Configure nugget-dl first using its [setup instructions](https://github.com/vermilion10/nugget-dl#setup).

## pgr-web

A local web app on top of `pgr-client`: search a UID on any server, read the profile card, and open each showcased character's build.

```powershell
pnpm --dir pgr-web/ui install
pnpm --dir pgr-web/ui build
dotnet run --project pgr-web
```

The build step is needed once, and again after changing the interface. The server opens `http://127.0.0.1:5177` in your browser and only listens on this computer. It uses the same `pgr-client.json` as `pgr-client` (see [Setup](#setup)).

| Option | Description |
|---|---|
| `--config <file>` | Config file. Defaults to `pgr-client.json` in the current folder |
| `--pack <dir>` | Asset pack folder. Defaults to `pack` in the current folder |
| `--port <n>` | Port to listen on (default 5177) |
| `--history <dir>` | Where favourites and their history are saved (default `history`) |
| `--no-browser` | Do not open a browser on start |

- The first lookup on a server logs in to it; later lookups reuse that session, which closes after 5 idle minutes.
- Requests are spaced by `RequestDelayMilliseconds`, and results are cached for 10 minutes. **Refresh** fetches again.
- Builds load one at a time, when you open a character.
- The **Collection** and **Outfits** tabs show a player's collectibles, character outfits and weapon coatings, and load when opened. Sections the player shows to friends only or keeps private are not requested.
- **Add to favourites** keeps a player on the start page and records what changes between lookups: level, characters, collectibles, outfits, weapon coatings and the builds you open. The **History** tab lists the changes, and **Check for changes** fetches the profile, collection and outfits again. History is saved in `history/` on this computer and starts when the player is added.
- The **Compare** tab puts another player next to the one you are viewing, on the same or a different server: level, achievements, characters by rank, collectibles, outfits and weapon coatings, then every showcased character. Open a character both players have to compare power, equipment, CUB and skill levels.
- Lookups are linkable: the address keeps the server, UID and open character.
- With an asset pack (see [pgr-pack](#pgr-pack)), names and icons replace game IDs throughout. Profiles show the portrait frame, nameplate, tower title and medals. Builds show the weapon with its resonances and Harmony, the six memories with their resonances and set bonuses, the CUB with its equipped skills, and skills grouped as in the game.

To work on the interface with live reload, run `dotnet run --project pgr-web -- --no-browser` and `pnpm --dir pgr-web/ui dev`, then open the address Vite prints.

The server also answers JSON at `/api/servers`, `/api/status`, `/api/<server>/players/<uid>`, `/api/<server>/players/<uid>/characters/<characterId>`, `/api/<server>/players/<uid>/collection`, `/api/<server>/players/<uid>/outfits` (add `?refresh=true` to skip the cache) and `/api/<server>/cards?ids=<uid>,<uid>`. Saved data is at `/api/favourites` and `/api/<server>/players/<uid>/history`.

## pgr-pack

Builds the asset pack for `pgr-web` from a game install, using nugget-dl to read the game files: names come from the game's tables, and icons are extracted as WebP.

```powershell
dotnet run --project pgr-pack -- --asset-tool <path to NuggetDl.Cli.exe> --game-dir "<game install folder>"
```

The pack is written to `pack/` (about 40 MB). Rebuild it after a game update. The first run also builds nugget-dl's bundle name catalog and asset index, which takes a few minutes; later runs reuse them until the game is updated.

| Option | Description |
|---|---|
| `--asset-tool <file>` | nugget-dl's `NuggetDl.Cli.exe`. Can also be set with the `ASSET_TOOL` environment variable |
| `--game-dir <dir>` | Read from a local game install |
| `--preset <name>` | Read from a download server instead, e.g. `global` |
| `--out <dir>` | Output folder (default `pack`) |
| `--rescan` | Rebuild nugget-dl's bundle name catalog and asset index even if the game was not updated |
| `--keep-work` | Keep the extracted tables and images in `pack/.work` |

Icons the game files don't contain are left out and listed in `pack/missing-icons.txt`.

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

Decodes one or both directions of a game connection saved as raw bytes.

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

