[CmdletBinding()]
param(
    [string]$Interface,
    [int]$Seconds = 0,
    [string]$ReadFile,
    [string]$OutDir,
    [string]$Filter = "tcp and not port 80 and not port 443",
    [int]$LoginPort = 2333,
    [switch]$WriteConfig,
    [string]$ConfigPath = "pgr-client.json",
    [string]$WiresharkDir,
    [switch]$NoDecode
)

$ErrorActionPreference = "Stop"
$previousOutputEncoding = [Console]::OutputEncoding
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

Add-Type -TypeDefinition @"
public static class CaptureHex
{
    public static byte[] Decode(string hex)
    {
        var bytes = new byte[hex.Length / 2];
        for (var i = 0; i < bytes.Length; i++)
        {
            bytes[i] = System.Convert.ToByte(hex.Substring(i * 2, 2), 16);
        }
        return bytes;
    }
}
"@

function Find-WiresharkDir {
    if ($WiresharkDir) { return $WiresharkDir }
    $onPath = Get-Command tshark.exe -ErrorAction SilentlyContinue
    if ($onPath) { return Split-Path $onPath.Source }
    $keys = @(
        "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*",
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*"
    )
    $installed = Get-ItemProperty $keys -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -like "Wireshark*" -and $_.InstallLocation } |
        Select-Object -First 1
    if ($installed -and (Test-Path (Join-Path $installed.InstallLocation "tshark.exe"))) { return $installed.InstallLocation }
    $default = Join-Path $env:ProgramFiles "Wireshark"
    if (Test-Path (Join-Path $default "tshark.exe")) { return $default }
    throw "Wireshark not found; pass -WiresharkDir"
}

function Get-DefaultInterface {
    $route = Get-NetRoute -DestinationPrefix "0.0.0.0/0" -ErrorAction SilentlyContinue |
        ForEach-Object {
            $ipInterface = Get-NetIPInterface -InterfaceIndex $_.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
            [pscustomobject]@{ Alias = $_.InterfaceAlias; Metric = $_.RouteMetric + $ipInterface.InterfaceMetric }
        } |
        Sort-Object Metric |
        Select-Object -First 1
    if (-not $route) { throw "No default network route found; pass -Interface" }
    return $route.Alias
}

function Invoke-Decoder {
    param([string[]]$Arguments)
    $ErrorActionPreference = "Continue"
    & dotnet @Arguments 2>&1 | ForEach-Object { Write-Host "$_" }
    return $LASTEXITCODE
}

function Invoke-TShark {
    param([string[]]$Arguments)
    $ErrorActionPreference = "Continue"
    $output = & $script:TShark @Arguments 2>$null
    if ($LASTEXITCODE -ne 0) { throw "tshark failed: $($Arguments -join ' ')" }
    return @($output)
}

function Get-QueryValues {
    param([string]$Uri)
    $values = @{}
    $query = ($Uri -split "\?", 2)[1]
    if (-not $query) { return $values }
    foreach ($pair in $query -split "&") {
        $parts = $pair -split "=", 2
        $value = ""
        if ($parts.Count -gt 1) { $value = [Uri]::UnescapeDataString($parts[1].Replace("+", " ")) }
        $values[[Uri]::UnescapeDataString($parts[0])] = $value
    }
    return $values
}

function Split-RawStream {
    param([string[]]$Lines, [int]$GatePort)
    $client = New-Object System.Text.StringBuilder
    $server = New-Object System.Text.StringBuilder
    $node0Port = $null
    $inData = $false
    foreach ($line in $Lines) {
        if ($line -match "^Node 0: .*:(\d+)$") { $node0Port = [int]$Matches[1]; continue }
        if ($line -match "^Node 1: ") { $inData = $true; continue }
        if (-not $inData) { continue }
        if ($line -like "=====*") { break }
        if ($line.StartsWith("`t")) { [void]$server.Append($line.Trim()) } else { [void]$client.Append($line.Trim()) }
    }
    $clientBytes = [CaptureHex]::Decode($client.ToString())
    $serverBytes = [CaptureHex]::Decode($server.ToString())
    if ($node0Port -eq $GatePort) { return @($serverBytes, $clientBytes) }
    return @($clientBytes, $serverBytes)
}

function Save-Config {
    param([hashtable]$Login, [string]$LoginHost, [string]$Decoded)
    $config = [pscustomobject]@{}
    if (Test-Path $ConfigPath) { $config = Get-Content $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json }
    $values = [ordered]@{
        LoginServer = $LoginHost
        UserId      = $Login["userId"]
        SdkToken    = $Login["token"]
        DeviceId    = $Login["deviceId"]
        PkgId       = $Login["pkgId"]
        ProjectId   = $Login["projectId"]
    }
    if ($Login["loginType"] -match "^\d+$") { $values["LoginType"] = [int]$Login["loginType"] }
    if ($Decoded -and (Test-Path $Decoded)) {
        $text = Get-Content $Decoded -Raw -Encoding UTF8
        if ($text -match '"ApplicationVersion": "([^"]+)"') { $values["ApplicationVersion"] = $Matches[1] }
        if ($text -match '"DocumentVersion": "([^"]+)"') { $values["DocumentVersion"] = $Matches[1] }
    }
    $knownServers = @{ "47.245.98.102:2333" = "ap"; "8.209.96.201:2333" = "eu"; "47.77.201.91:2333" = "na" }
    if ($config.PSObject.Properties["Servers"]) {
        foreach ($entry in $config.Servers.PSObject.Properties) { $knownServers[[string]$entry.Value] = $entry.Name }
    }
    if ($knownServers.ContainsKey($LoginHost)) { $values["Server"] = $knownServers[$LoginHost] }
    elseif ($config.PSObject.Properties["Server"]) { $config.PSObject.Properties.Remove("Server") }
    foreach ($key in $values.Keys) {
        if ($null -ne $values[$key]) { $config | Add-Member -NotePropertyName $key -NotePropertyValue $values[$key] -Force }
    }
    $json = $config | ConvertTo-Json -Depth 5
    $target = $ConfigPath
    if (-not [IO.Path]::IsPathRooted($target)) { $target = Join-Path (Get-Location) $target }
    [IO.File]::WriteAllText($target, $json, (New-Object System.Text.UTF8Encoding $false))
    return $values
}

try {
    $wireshark = Find-WiresharkDir
    $script:TShark = Join-Path $wireshark "tshark.exe"
    $dumpcap = Join-Path $wireshark "dumpcap.exe"

    if (-not $OutDir) { $OutDir = Join-Path "captures" (Get-Date -Format "yyyyMMdd-HHmmss") }
    New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
    $OutDir = (Resolve-Path $OutDir).Path

    if ($ReadFile) {
        $pcap = (Resolve-Path $ReadFile).Path
    }
    else {
        if (-not $Interface) { $Interface = Get-DefaultInterface }
        $pcap = Join-Path $OutDir "capture.pcapng"
        $dumpArgs = @("-i", $Interface, "-f", $Filter, "-w", $pcap, "-q")
        if ($Seconds -gt 0) { $dumpArgs += @("-a", "duration:$Seconds") }
        $errorLog = Join-Path $OutDir "dumpcap.log"
        $process = Start-Process -FilePath $dumpcap -ArgumentList ($dumpArgs | ForEach-Object { if ($_ -match "\s") { "`"$_`"" } else { $_ } }) -NoNewWindow -PassThru -RedirectStandardError $errorLog
        Start-Sleep -Seconds 2
        if ($process.HasExited) { throw "dumpcap stopped right away: $(Get-Content $errorLog -Raw)" }
        Write-Host "Capturing on '$Interface' with filter '$Filter'"
        if ($Seconds -gt 0) {
            Write-Host "Start the game and log in now; capture stops after $Seconds seconds"
            $process.WaitForExit()
        }
        else {
            Write-Host "Start the game and log in now, open the profiles you want, then press Enter here to stop"
            [void](Read-Host)
            Start-Sleep -Seconds 2
            Stop-Process -Id $process.Id
            $process.WaitForExit()
        }
        if (-not (Test-Path $pcap)) { throw "No capture file was written: $(Get-Content $errorLog -Raw)" }
    }
    Write-Host "Capture file: $pcap"

    $requests = Invoke-TShark @("-r", $pcap, "-n", "-d", "tcp.port==$LoginPort,http", "-Y", "http.request", "-T", "fields", "-e", "tcp.stream", "-e", "http.host", "-e", "http.request.uri") |
        Where-Object { $_ -match "/api/Login/Login" }
    if (-not $requests) { throw "No /api/Login/Login request in the capture. Start capturing before pressing login, or pass -LoginPort if the login server uses another port" }
    $loginFields = (@($requests)[-1]) -split "`t"
    $loginStream = $loginFields[0]
    $loginHost = $loginFields[1]
    $login = Get-QueryValues $loginFields[2]
    Write-Host "Login request: http://$loginHost/api/Login/Login (loginType=$($login['loginType']), $(@($requests).Count) login(s) in capture)"

    $loginText = (Invoke-TShark @("-r", $pcap, "-q", "-n", "-d", "tcp.port==$LoginPort,http", "-z", "follow,tcp,ascii,$loginStream")) -join "`n"
    if ($loginText -notmatch '"code"\s*:\s*(-?\d+)') { throw "The login reply is not in the capture" }
    $loginCode = [int]$Matches[1]
    if ($loginCode -ne 0) { throw "The login server refused this login with code $loginCode" }
    if ($loginText -notmatch '"ip"\s*:\s*"([^"]+)"') { throw "The login reply has no gate address" }
    $gateIp = $Matches[1]
    if ($loginText -notmatch '"port"\s*:\s*(\d+)') { throw "The login reply has no gate port" }
    $gatePort = [int]$Matches[1]
    Write-Host "Gate from login reply: ${gateIp}:$gatePort"

    $gateFilter = "ip.addr==$gateIp and tcp.port==$gatePort"
    $streams = Invoke-TShark @("-r", $pcap, "-n", "-Y", "$gateFilter and tcp.flags.syn==1 and tcp.flags.ack==0", "-T", "fields", "-e", "tcp.stream") |
        Where-Object { $_ } | Select-Object -Unique
    if (-not $streams) {
        $streams = Invoke-TShark @("-r", $pcap, "-n", "-Y", $gateFilter, "-T", "fields", "-e", "tcp.stream") | Where-Object { $_ } | Select-Object -Unique
        if (-not $streams) { throw "No traffic to the gate ${gateIp}:$gatePort in the capture; check the capture filter" }
        Write-Warning "The gate connection's start (SYN) is missing; decoding may fail. Start capturing before pressing login."
    }
    $streams = @($streams)

    $index = 0
    foreach ($stream in $streams) {
        $index++
        $suffix = ""
        if ($streams.Count -gt 1) { $suffix = "-$index" }
        $raw = Invoke-TShark @("-r", $pcap, "-q", "-n", "-z", "follow,tcp,raw,$stream")
        $parts = Split-RawStream -Lines $raw -GatePort $gatePort
        $clientFile = Join-Path $OutDir "client$suffix.bin"
        $serverFile = Join-Path $OutDir "server$suffix.bin"
        [IO.File]::WriteAllBytes($clientFile, $parts[0])
        [IO.File]::WriteAllBytes($serverFile, $parts[1])
        Write-Host ("Connection {0}: client {1:N0} bytes, server {2:N0} bytes -> {3}" -f $index, $parts[0].Length, $parts[1].Length, (Split-Path $clientFile -Leaf))

        if (-not $NoDecode) {
            $decoded = Join-Path $OutDir "decoded$suffix.txt"
            $project = Join-Path $PSScriptRoot "pgr-proto"
            $decoderExit = Invoke-Decoder @("run", "--project", $project, "-v", "q", "--", $clientFile, $serverFile, "--out", $decoded, "--key", (Join-Path $project "haru.key"))
            if ($decoderExit -eq 1) {
                Write-Warning "Part of connection $index could not be decoded (see the skipped regions above); the capture probably dropped packets."
            }
            if (Test-Path $decoded) {
                $names = Get-Content $decoded -Encoding UTF8 | Where-Object { $_ -match "^\[client[^\]]*\] #\d+ .* Request Id=\d+ (\S+)$" } | ForEach-Object { $_ -replace "^.* Request Id=\d+ ", "" } |
                    Where-Object { $_ -ne "HeartbeatRequest" } | Select-Object -Unique
                Write-Host "Requests sent by the game: $($names -join ', ')"
            }
        }
    }

    if ($WriteConfig) {
        $decodedForConfig = $null
        if (-not $NoDecode) { $decodedForConfig = Join-Path $OutDir "decoded.txt"; if ($streams.Count -gt 1) { $decodedForConfig = Join-Path $OutDir "decoded-1.txt" } }
        $saved = Save-Config -Login $login -LoginHost $loginHost -Decoded $decodedForConfig
        $shown = ($saved.Keys | Where-Object { $_ -notin @("SdkToken", "UserId", "DeviceId") } | ForEach-Object { "$_=$($saved[$_])" }) -join ", "
        Write-Host "Updated $ConfigPath ($shown; account values not shown)"
    }

    Write-Host "Done. $OutDir holds this account's login token: keep it private."
}
finally {
    [Console]::OutputEncoding = $previousOutputEncoding
}
