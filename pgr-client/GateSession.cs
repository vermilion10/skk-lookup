using System.Collections.Concurrent;
using System.Net.Sockets;
using System.Text.Json.Nodes;
using PgrProto;

namespace PgrClient;

public sealed class GateSession : IAsyncDisposable
{
    private readonly TcpClient _tcp;
    private readonly NetworkStream _stream;
    private readonly HaruCrypt _crypt;
    private readonly TimeSpan _timeout;
    private readonly SemaphoreSlim _sendLock = new(1, 1);
    private readonly ConcurrentDictionary<int, TaskCompletionSource<GamePacket>> _pending = new();
    private readonly CancellationTokenSource _shutdown = new();
    private readonly Task _readLoop;
    private Task? _heartbeatLoop;
    private int _lastId;

    private GateSession(TcpClient tcp, HaruCrypt crypt, TimeSpan timeout)
    {
        _tcp = tcp;
        _stream = tcp.GetStream();
        _crypt = crypt;
        _timeout = timeout;
        _readLoop = Task.Run(ReadLoopAsync);
    }

    public ConcurrentDictionary<string, int> Pushes { get; } = new(StringComparer.Ordinal);

    public bool IsClosed => _readLoop.IsCompleted;

    public Action<string>? Log { get; init; }

    public static async Task<GateSession> ConnectAsync(GateTicket ticket, HaruCrypt crypt, TimeSpan timeout, Action<string>? log, CancellationToken ct)
    {
        var tcp = new TcpClient { NoDelay = true };
        using var connectTimeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        connectTimeout.CancelAfter(timeout);
        try
        {
            await tcp.ConnectAsync(ticket.Host, ticket.Port, connectTimeout.Token);
        }
        catch (Exception e) when (e is SocketException or OperationCanceledException)
        {
            tcp.Dispose();
            throw new ClientException($"Could not connect to the gate at {ticket.Host}:{ticket.Port}: {e.Message}");
        }

        return new GateSession(tcp, crypt, timeout) { Log = log };
    }

    public async Task<JsonObject> CallAsync(string name, object? content, CancellationToken ct)
    {
        var id = Interlocked.Increment(ref _lastId);
        var waiter = new TaskCompletionSource<GamePacket>(TaskCreationOptions.RunContinuationsAsynchronously);
        _pending[id] = waiter;

        var frame = Frames.Encode(
            new GamePacket(id, PacketType.Request, id, name, Frames.SerializeContent(content), null, null, true),
            _crypt);

        try
        {
            await _sendLock.WaitAsync(ct);
            try
            {
                await _stream.WriteAsync(frame, ct);
            }
            finally
            {
                _sendLock.Release();
            }

            Log?.Invoke($"-> {name} (Id={id})");
            var sent = System.Diagnostics.Stopwatch.GetTimestamp();
            var reply = await waiter.Task.WaitAsync(_timeout, ct);
            var roundTrip = System.Diagnostics.Stopwatch.GetElapsedTime(sent).TotalMilliseconds;
            if (reply.Type == PacketType.Exception)
            {
                throw new ClientException($"{name} failed: server exception {reply.Code} {reply.Message}".TrimEnd());
            }

            Log?.Invoke($"<- {reply.Name} (Id={id}) after {roundTrip:0} ms, {reply.Content?.Length ?? 0} bytes");
            return ParseContent(reply);
        }
        catch (TimeoutException)
        {
            throw new ClientException($"{name} got no reply within {_timeout.TotalSeconds:0} seconds");
        }
        catch (IOException e)
        {
            throw new ClientException($"{name} failed: {e.Message}");
        }
        finally
        {
            _pending.TryRemove(id, out _);
        }
    }

    public void StartHeartbeat(TimeSpan interval)
    {
        _heartbeatLoop ??= Task.Run(async () =>
        {
            using var timer = new PeriodicTimer(interval);
            try
            {
                while (await timer.WaitForNextTickAsync(_shutdown.Token))
                {
                    try
                    {
                        await CallAsync("HeartbeatRequest", null, _shutdown.Token);
                    }
                    catch (ClientException e)
                    {
                        Log?.Invoke($"heartbeat failed: {e.Message}");
                    }
                }
            }
            catch (OperationCanceledException)
            {
            }
        });
    }

    public static int? CodeOf(JsonObject reply) =>
        reply.TryGetPropertyValue("Code", out var code) && code is JsonValue value && value.TryGetValue<int>(out var number) ? number : null;

    private static JsonObject ParseContent(GamePacket reply)
    {
        if (reply.Content is not { Length: > 0 })
        {
            return new JsonObject();
        }

        var json = Frames.ContentToJson(reply.Content);
        return JsonNode.Parse(json) as JsonObject ?? new JsonObject { ["Value"] = JsonNode.Parse(json) };
    }

    private async Task ReadLoopAsync()
    {
        var header = new byte[4];
        try
        {
            while (!_shutdown.IsCancellationRequested)
            {
                await _stream.ReadExactlyAsync(header, _shutdown.Token);
                var body = new byte[Frames.ReadFrameLength(header)];
                await _stream.ReadExactlyAsync(body, _shutdown.Token);
                var packet = Frames.Decode(body, _crypt);
                switch (packet.Type)
                {
                    case PacketType.Response or PacketType.Exception when packet.Id is { } id && _pending.TryGetValue(id, out var waiter):
                        waiter.TrySetResult(packet);
                        break;
                    case PacketType.Push when packet.Name is not null:
                        Pushes.AddOrUpdate(packet.Name, 1, (_, count) => count + 1);
                        Log?.Invoke($"   push {packet.Name}, {body.Length} bytes");
                        break;
                    default:
                        Log?.Invoke($"ignored {packet.Type} {packet.Name} (Id={packet.Id})");
                        break;
                }
            }
        }
        catch (Exception e) when (e is OperationCanceledException or EndOfStreamException or IOException or InvalidDataException or ObjectDisposedException)
        {
            if (!_shutdown.IsCancellationRequested)
            {
                Log?.Invoke($"connection closed: {e.Message}");
            }
        }
        finally
        {
            foreach (var waiter in _pending.Values)
            {
                waiter.TrySetException(new IOException("The gate closed the connection"));
            }
        }
    }

    public async ValueTask DisposeAsync()
    {
        _shutdown.Cancel();
        _tcp.Dispose();
        await Task.WhenAll(new[] { _readLoop, _heartbeatLoop ?? Task.CompletedTask }.Select(t => t.ContinueWith(_ => { })));
        _shutdown.Dispose();
        _sendLock.Dispose();
    }
}
