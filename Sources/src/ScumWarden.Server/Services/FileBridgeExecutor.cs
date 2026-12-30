using System.Text.Json;
using Microsoft.Extensions.Options;
using ScumWarden.Server.Configuration;

namespace ScumWarden.Server.Services;

public sealed class FileBridgeExecutor
{
    private const string CommandFileName = "managed-command.json";
    private const string ResultFileName = "managed-result.json";
    private const string HeartbeatFileName = "heartbeat.json";
    private const string DispatchLeaseFileName = "command.lock";
    private const int HeartbeatReadAttempts = 6;
    private const int HeartbeatReadRetryDelayMilliseconds = 25;
    private const int DispatchLeaseWaitMilliseconds = 1000;
    private const int StaleDispatchLeaseMilliseconds = 120000;
    private const int MinimumCommandTimeoutMilliseconds = 250;
    private const int MaximumCommandTimeoutMilliseconds = 120000;

    private readonly IOptionsMonitor<WardenOptions> _options;
    private readonly JsonSerializerOptions _json;
    private readonly SemaphoreSlim _bridgeLock = new(1, 1);

    public FileBridgeExecutor(IOptionsMonitor<WardenOptions> options, JsonSerializerOptions json)
    {
        _options = options;
        _json = json;
    }

    public async Task<BridgeStatus> GetStatusAsync()
    {
        var options = _options.CurrentValue;

        var heartbeatPath = Path.Combine(options.BridgePath, HeartbeatFileName);
        string? lastError = null;
        for (var attempt = 1; attempt <= HeartbeatReadAttempts; attempt++)
        {
            if (!File.Exists(heartbeatPath))
            {
                lastError = "Bridge heartbeat not found.";
            }
            else
            {
                try
                {
                    using var doc = JsonDocument.Parse(await File.ReadAllTextAsync(heartbeatPath));
                    var root = doc.RootElement;
                    DateTimeOffset? utc = null;
                    if (root.TryGetProperty("utc", out var utcProp) &&
                        DateTimeOffset.TryParse(utcProp.GetString(), out var parsed))
                    {
                        utc = parsed;
                    }

                    var age = utc is null ? null : (double?)(DateTimeOffset.UtcNow - utc.Value).TotalSeconds;
                    var online = age is not null && age <= 15;
                    return new BridgeStatus(online, options.BridgePath, utc, age, online ? "Bridge is fresh." : "Bridge heartbeat is stale.");
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException)
                {
                    lastError = $"Bridge heartbeat is unreadable: {ex.Message}";
                }
            }

            if (attempt < HeartbeatReadAttempts)
            {
                await Task.Delay(HeartbeatReadRetryDelayMilliseconds);
            }
        }

        return new BridgeStatus(false, options.BridgePath, null, null, lastError ?? "Bridge heartbeat is unavailable.");
    }

    public async Task<CommandResult> ExecuteAsync(string command, object? args = null, int? timeoutMs = null)
    {
        var options = _options.CurrentValue;

        var requestId = Guid.NewGuid().ToString("N");
        if (string.IsNullOrWhiteSpace(options.BridgePath))
        {
            return new CommandResult(
                false,
                command,
                "bridge",
                "Bridge path is not configured; command was not dispatched.",
                Outcome: "not_dispatched",
                OperationId: requestId,
                GameplayOutcome: "not_attempted");
        }

        Directory.CreateDirectory(options.BridgePath);
        var status = await GetStatusAsync();
        if (!status.Online)
        {
            return new CommandResult(
                false,
                command,
                "bridge",
                status.Message,
                Outcome: "not_dispatched",
                OperationId: requestId,
                GameplayOutcome: "not_attempted");
        }

        var commandPath = Path.Combine(options.BridgePath, CommandFileName);
        var resultPath = Path.Combine(options.BridgePath, ResultFileName);
        var effectiveTimeout = Math.Clamp(
            timeoutMs.GetValueOrDefault(options.BridgeTimeoutMs),
            MinimumCommandTimeoutMilliseconds,
            MaximumCommandTimeoutMilliseconds);
        var commandMayHaveBeenDispatched = false;
        var lockAcquired = false;

        try
        {
            // A previous request can be stuck on a slow filesystem or a
            // misbehaving bridge. Do not let later HTTP requests wait
            // indefinitely behind that request: the file lease below already
            // uses the same bounded lane policy across processes.
            lockAcquired = await _bridgeLock.WaitAsync(DispatchLeaseWaitMilliseconds);
            if (!lockAcquired)
            {
                return new CommandResult(
                    false,
                    command,
                    "bridge",
                    "Bridge занят другой операцией. Ожидание serial-lane истекло; новая команда не отправлена.",
                    Outcome: "not_dispatched",
                    OperationId: requestId,
                    GameplayOutcome: "not_attempted");
            }

            await using var dispatchLease = await TryAcquireDispatchLeaseAsync(options.BridgePath, cancellationToken: CancellationToken.None);
            if (dispatchLease is null)
            {
                return new CommandResult(
                    false,
                    command,
                    "bridge",
                    "Bridge занят другой операцией. Новая команда не отправлена; автоповтор и смена транспорта не выполнялись.",
                    Outcome: "not_dispatched",
                    OperationId: requestId,
                    GameplayOutcome: "not_attempted");
            }

            TryDelete(resultPath);
            var request = new
            {
                id = requestId,
                command,
                args = args ?? new { },
                createdUtc = DateTimeOffset.UtcNow,
                timeoutMs = effectiveTimeout
            };

            var tempPath = commandPath + "." + requestId + ".tmp";
            await File.WriteAllTextAsync(tempPath, JsonSerializer.Serialize(request, _json));
            File.Move(tempPath, commandPath, true);
            commandMayHaveBeenDispatched = true;

            var started = DateTimeOffset.UtcNow;
            while ((DateTimeOffset.UtcNow - started).TotalMilliseconds < effectiveTimeout)
            {
                if (File.Exists(resultPath))
                {
                    var text = await ReadResultWhenReadyAsync(resultPath);
                    TryDelete(resultPath);
                    var result = ParseResult(command, text, requestId);
                    if (result is null)
                    {
                        continue;
                    }

                    return result;
                }

                await Task.Delay(15);
            }

            TryDelete(commandPath);
            return new CommandResult(
                false,
                command,
                "bridge",
                $"Bridge timeout after {effectiveTimeout} ms. Команда могла быть передана; автоповтор и смена транспорта заблокированы.",
                Outcome: commandMayHaveBeenDispatched ? "uncertain" : "not_dispatched",
                OperationId: requestId,
                GameplayOutcome: commandMayHaveBeenDispatched ? "unverified" : "not_attempted");
        }
        catch (Exception ex)
        {
            return new CommandResult(
                false,
                command,
                "bridge",
                ex.Message,
                Outcome: commandMayHaveBeenDispatched ? "uncertain" : "not_dispatched",
                OperationId: requestId,
                GameplayOutcome: commandMayHaveBeenDispatched ? "unverified" : "not_attempted");
        }
        finally
        {
            if (lockAcquired)
            {
                _bridgeLock.Release();
            }
        }
    }

    private CommandResult? ParseResult(string command, string text, string requestId)
    {
        try
        {
            using var doc = JsonDocument.Parse(text);
            var root = doc.RootElement.Clone();
            if (root.ValueKind != JsonValueKind.Object)
            {
                throw new JsonException("Receipt root must be an object.");
            }

            var fields = new HashSet<string>(StringComparer.Ordinal);
            foreach (var field in root.EnumerateObject())
            {
                if (!fields.Add(field.Name))
                {
                    throw new JsonException("Receipt contains duplicate root fields.");
                }
            }

            if (!root.TryGetProperty("id", out var idProp) ||
                idProp.ValueKind != JsonValueKind.String ||
                string.IsNullOrWhiteSpace(idProp.GetString()))
            {
                throw new JsonException("Receipt must echo a non-empty request id.");
            }

            // A valid receipt for an older request is ignored, not attributed
            // to this request. Missing or ambiguous IDs cannot establish that
            // distinction and must fail closed as uncertain.
            if (!string.Equals(idProp.GetString(), requestId, StringComparison.Ordinal))
            {
                return null;
            }

            if (!root.TryGetProperty("command", out var commandProp) ||
                commandProp.ValueKind != JsonValueKind.String ||
                !string.Equals(commandProp.GetString(), command, StringComparison.Ordinal))
            {
                throw new JsonException("Receipt does not echo the requested command.");
            }

            if (!root.TryGetProperty("ok", out var okProp) ||
                okProp.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            {
                throw new JsonException("Receipt must contain a root boolean ok field.");
            }

            var ok = okProp.ValueKind == JsonValueKind.True;
            var msg = root.TryGetProperty("message", out var messageProp) ? messageProp.GetString() ?? "" : "";
            var source = root.TryGetProperty("source", out var sourceProp) ? sourceProp.GetString() ?? "bridge" : "bridge";
            var wireOutcome = root.TryGetProperty("outcome", out var outcomeProp) && outcomeProp.ValueKind == JsonValueKind.String
                ? outcomeProp.GetString()
                : null;
            var outcome = ok
                ? "transport_completed"
                : string.Equals(wireOutcome, "not_dispatched", StringComparison.OrdinalIgnoreCase)
                    ? "not_dispatched"
                    : string.Equals(wireOutcome, "uncertain", StringComparison.OrdinalIgnoreCase)
                        ? "uncertain"
                        : "remote_rejected";
            var gameplayOutcome = root.TryGetProperty("gameplayOutcome", out var gameplayOutcomeProp) && gameplayOutcomeProp.ValueKind == JsonValueKind.String
                ? gameplayOutcomeProp.GetString()
                : outcome switch
                {
                    "transport_completed" => "unverified",
                    "uncertain" => "unverified",
                    "remote_rejected" => "not_completed",
                    _ => "not_attempted"
                };
            return new CommandResult(
                ok,
                command,
                source,
                string.IsNullOrWhiteSpace(msg) ? (ok ? "ok" : "failed") : msg,
                root,
                Outcome: outcome,
                OperationId: requestId,
                GameplayOutcome: gameplayOutcome);
        }
        catch (Exception ex)
        {
            return new CommandResult(
                false,
                command,
                "bridge",
                $"Bridge returned an invalid receipt: {ex.Message}. Команда могла быть передана; автоповтор и смена транспорта заблокированы.",
                Outcome: "uncertain",
                OperationId: requestId,
                GameplayOutcome: "unverified");
        }
    }

    // Hold the existing serial lane until the game has read its own managed receipt.
    internal static async Task<IAsyncDisposable?> StoreLeaseAsync(string path, CancellationToken token) =>
        await TryAcquireDispatchLeaseAsync(path, token);

    private static async Task<DispatchLease?> TryAcquireDispatchLeaseAsync(string bridgePath, CancellationToken cancellationToken)
    {
        var leasePath = Path.Combine(bridgePath, DispatchLeaseFileName);
        var deadline = DateTimeOffset.UtcNow.AddMilliseconds(DispatchLeaseWaitMilliseconds);
        while (DateTimeOffset.UtcNow <= deadline)
        {
            try
            {
                var stream = new FileStream(leasePath, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None, 64, FileOptions.Asynchronous);
                return new DispatchLease(leasePath, stream);
            }
            catch (IOException)
            {
                TryRemoveStaleDispatchLease(leasePath);
                await Task.Delay(25, cancellationToken);
            }
        }

        return null;
    }

    private static void TryRemoveStaleDispatchLease(string leasePath)
    {
        try
        {
            var info = new FileInfo(leasePath);
            if (!info.Exists || DateTimeOffset.UtcNow - info.LastWriteTimeUtc < TimeSpan.FromMilliseconds(StaleDispatchLeaseMilliseconds))
            {
                return;
            }

            File.Delete(leasePath);
        }
        catch
        {
            // A live native bridge may own the lease. Failing closed is intentional.
        }
    }

    private sealed class DispatchLease : IAsyncDisposable
    {
        private readonly string _path;
        private FileStream? _stream;

        public DispatchLease(string path, FileStream stream)
        {
            _path = path;
            _stream = stream;
        }

        public ValueTask DisposeAsync()
        {
            var stream = Interlocked.Exchange(ref _stream, null);
            stream?.Dispose();
            try
            {
                File.Delete(_path);
            }
            catch
            {
                // A stale lease is handled conservatively on a later dispatch.
            }

            return ValueTask.CompletedTask;
        }
    }

    private static async Task<string> ReadResultWhenReadyAsync(string resultPath)
    {
        string? incompleteText = null;
        for (var i = 0; i < 20; i++)
        {
            try
            {
                var text = await File.ReadAllTextAsync(resultPath);
                if (LooksLikeCompleteJson(text))
                {
                    return text;
                }

                incompleteText = text;
            }
            catch (IOException)
            {
            }

            await Task.Delay(10);
        }

        if (incompleteText is not null)
        {
            return incompleteText;
        }

        return await File.ReadAllTextAsync(resultPath);
    }

    private static bool LooksLikeCompleteJson(string text)
    {
        var trimmed = (text ?? string.Empty).Trim();
        return trimmed.Length >= 2 &&
               ((trimmed[0] == '{' && trimmed[^1] == '}') ||
                (trimmed[0] == '[' && trimmed[^1] == ']'));
    }

    private static void TryDelete(string path)
    {
        try
        {
            if (File.Exists(path))
            {
                File.Delete(path);
            }
        }
        catch
        {
            // The next command will overwrite stale files when possible.
        }
    }
}
