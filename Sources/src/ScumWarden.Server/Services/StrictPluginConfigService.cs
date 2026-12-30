using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace ScumWarden.Server.Services;

public sealed record PluginConfigReadInfo(string ReadStatus, string SourceKind,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.Never)] string? SourceRevision, bool Writable);

public sealed record PluginConfigSnapshot(string Key,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.Never)] JsonElement? Config,
    PluginConfigReadInfo ConfigRead,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.Never)] object? RuntimeLoaded = null);

public sealed record PluginConfigWriteReceipt(bool Saved, string Name, PluginConfigReadInfo ConfigRead,
    string Backup,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.Never)] object? RuntimeLoaded = null);

public sealed class PluginConfigException(int statusCode, string code, string message) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
    public string Code { get; } = code;
}

/// <summary>
/// Exact, passive config snapshots and guarded HTTP read-modify-write. No defaults,
/// normalization or runtime activation claims. The process gate serializes our
/// callers; precommit re-selection is NOT an OS compare-and-swap against FTP writers.
/// </summary>
public sealed class StrictPluginConfigService
{
    public const int MaximumBytes = 2 * 1024 * 1024;
    public const int MaximumDepth = 32;
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private static readonly Regex KeyPattern = new(@"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$", RegexOptions.CultureInvariant);
    private readonly string _primaryRoot;
    private readonly string? _legacyRoot;
    private readonly SemaphoreSlim _writeGate = new(1, 1);
    private readonly Action? _beforeCommit;

    // The optional seam is only used by deterministic temp-filesystem race tests.
    // Construction itself creates no directory, config, default or journal.
    public StrictPluginConfigService(string primaryRoot, string? legacyRoot = null, Action? beforeCommit = null)
    {
        _primaryRoot = Path.GetFullPath(primaryRoot);
        _legacyRoot = string.IsNullOrWhiteSpace(legacyRoot) ? null : Path.GetFullPath(legacyRoot);
        _beforeCommit = beforeCommit;
    }

    public static bool IsProtectedLegacyKey(string? key) => false;

    public static string NormalizeKey(string? key)
    {
        var value = key?.Trim() ?? "";
        if (!KeyPattern.IsMatch(value)) throw Failure(400, "invalid_key");
        if (IsProtectedLegacyKey(value)) throw Failure(400, "protected_legacy_key");
        return value.ToLowerInvariant();
    }

    public PluginConfigSnapshot Read(string key) => ReadExact(NormalizeKey(key)).Snapshot;

    public async Task<PluginConfigWriteReceipt> SaveAsync(string key, JsonElement config, string? expectedRevision,
        Action<JsonElement>? validate = null)
    {
        var normalized = NormalizeKey(key);
        RequireRevision(expectedRevision);
        if (config.ValueKind != JsonValueKind.Object) throw Failure(400, "invalid_root");
        var raw = StrictUtf8.GetBytes(config.GetRawText());
        var supplied = ParseObject(raw, out var status);
        if (supplied is null) throw Failure(400, status);
        validate?.Invoke(supplied.Value);
        await _writeGate.WaitAsync();
        try { return Commit(normalized, raw, expectedRevision!); }
        finally { _writeGate.Release(); }
    }

    public async Task<PluginConfigWriteReceipt> SetEnabledAsync(string key, bool enabled, string? expectedRevision)
    {
        var normalized = NormalizeKey(key);
        RequireRevision(expectedRevision);
        await _writeGate.WaitAsync();
        try
        {
            var before = ReadExact(normalized);
            RequireReady(before, expectedRevision!);
            var config = before.Snapshot.Config!.Value;
            var switches = config.EnumerateObject().Where(p => p.Name.Equals("Enabled", StringComparison.OrdinalIgnoreCase)).ToArray();
            if (switches.Length > 1 || (switches.Length == 1 && switches[0].Value.ValueKind is not (JsonValueKind.True or JsonValueKind.False)))
                throw Failure(400, "invalid_enabled");
            using var output = new MemoryStream();
            using (var writer = new Utf8JsonWriter(output))
            {
                writer.WriteStartObject();
                foreach (var property in config.EnumerateObject())
                {
                    if (property.Name.Equals("Enabled", StringComparison.OrdinalIgnoreCase)) writer.WriteBoolean(property.Name, enabled);
                    else property.WriteTo(writer);
                }
                if (switches.Length == 0) writer.WriteBoolean("Enabled", enabled);
                writer.WriteEndObject();
            }
            return Commit(normalized, output.ToArray(), expectedRevision!);
        }
        finally { _writeGate.Release(); }
    }

    private PluginConfigWriteReceipt Commit(string key, byte[] raw, string expectedRevision)
    {
        if (raw.Length > MaximumBytes) throw Failure(400, "too_large");
        var before = ReadExact(key);
        RequireReady(before, expectedRevision);
        if (CommunityModules.Contains(key))
        {
            using var submitted = JsonDocument.Parse(raw);
            CommunityModules.Validate(key, submitted.RootElement, before.Snapshot.Config!.Value);
        }
        string? temporary = null;
        try
        {
            var target = SelectWriteTarget(key);
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            temporary = target + ".pending-save." + Guid.NewGuid().ToString("N");
            using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                stream.Write(raw);
                stream.Flush(flushToDisk: true);
            }
            _beforeCommit?.Invoke();
            // Re-evaluate the entire priority chain: a new .live/overlay must win,
            // and therefore invalidate the caller's snapshot.
            RequireReady(ReadExact(key), expectedRevision);
            if (!string.Equals(target, SelectWriteTarget(key), StringComparison.OrdinalIgnoreCase))
                throw Failure(409, "revision_conflict");

            var backup = "";
            if (ExistsExactly(target))
            {
                backup = target + ".backup-" + DateTime.UtcNow.ToString("yyyyMMdd-HHmmss") + "-" + Guid.NewGuid().ToString("N");
                File.Replace(temporary, target, backup, ignoreMetadataErrors: false);
            }
            else File.Move(temporary, target, overwrite: false);
            temporary = null;

            // Receipt describes the bytes persisted by this call, not a later
            // external writer, nor a config loaded by the game.
            var source = CandidateForPath(key, target);
            return new(true, key, new("ready", source.Kind, Revision(key, source, raw), true),
                backup.Length == 0 ? "" : Path.GetFileName(backup));
        }
        catch (PluginConfigException) { throw; }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            throw Failure(503, "write_failed");
        }
        finally
        {
            if (temporary is not null)
            {
                try { File.Delete(temporary); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            }
        }
    }

    private ReadResult ReadExact(string key)
    {
        foreach (var group in Candidates(key))
        {
            foreach (var source in new[] { new Candidate(group.Path + ".live", group.Kind + "_live"), group })
            {
                try
                {
                    var bytes = ReadCandidate(source.Path);
                    if (bytes is null)
                    {
                        // A missing higher-priority .live with an in-flight
                        // publication must not silently fall back to its peer.
                        if (HasPendingPublication(source.Path)) return Unavailable(key, source.Kind, "read_failed");
                        continue;
                    }
                    var config = ParseObject(bytes, out var status);
                    return new(new(key, config, new(status, source.Kind,
                        config is null ? null : Revision(key, source, bytes), config is not null)));
                }
                catch (OversizedConfigException) { return Unavailable(key, source.Kind, "too_large"); }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                { return Unavailable(key, source.Kind, "read_failed"); }
            }
        }
        return Unavailable(key, "none", "missing");
    }

    private IEnumerable<Candidate> Candidates(string key)
    {
        yield return new(Path.Combine(_primaryRoot, "state", "configs", key + ".json"), "primary_overlay");
        if (_legacyRoot is not null) yield return new(Path.Combine(_legacyRoot, "state", "configs", key + ".json"), "legacy_overlay");
        yield return new(Path.Combine(_primaryRoot, "configs", key + ".json"), "primary_base");
        if (_legacyRoot is not null) yield return new(Path.Combine(_legacyRoot, "configs", key + ".json"), "legacy_base");
    }

    private string SelectWriteTarget(string key)
    {
        foreach (var group in Candidates(key).Where(c => c.Kind.EndsWith("_overlay", StringComparison.Ordinal)))
        {
            if (ExistsExactly(group.Path + ".live")) return group.Path + ".live";
            if (ExistsExactly(group.Path)) return group.Path;
        }
        return Candidates(key).First().Path;
    }

    private Candidate CandidateForPath(string key, string target)
    {
        foreach (var group in Candidates(key))
        {
            if (string.Equals(group.Path, target, StringComparison.OrdinalIgnoreCase)) return group;
            if (string.Equals(group.Path + ".live", target, StringComparison.OrdinalIgnoreCase)) return new(target, group.Kind + "_live");
        }
        throw new InvalidOperationException("Unrecognized config target.");
    }

    private static bool ExistsExactly(string path)
    {
        ValidateAncestors(path);
        try
        {
            var attributes = File.GetAttributes(path);
            if ((attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != 0)
                throw new IOException("Config path is not a regular file.");
            return true;
        }
        catch (FileNotFoundException) { return false; }
        catch (DirectoryNotFoundException) { return false; }
    }

    private static byte[]? ReadCandidate(string path)
    {
        if (!ExistsExactly(path)) return null;
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read,
            FileShare.Read | FileShare.Delete, 4096, FileOptions.SequentialScan);
        var length = stream.Length;
        if (length > MaximumBytes) throw new OversizedConfigException();
        using var output = new MemoryStream((int)length);
        var buffer = new byte[8192];
        while (true)
        {
            var count = stream.Read(buffer, 0, Math.Min(buffer.Length, MaximumBytes + 1 - (int)output.Length));
            if (count == 0) break;
            output.Write(buffer, 0, count);
            if (output.Length > MaximumBytes) throw new OversizedConfigException();
        }
        if (output.Length != length || stream.Length != length) throw new IOException("Config changed during read.");
        return output.ToArray();
    }

    private static bool HasPendingPublication(string path)
    {
        ValidateAncestors(path);
        try
        {
            var directory = Path.GetDirectoryName(path)!;
            var name = Path.GetFileName(path);
            return Directory.EnumerateFileSystemEntries(directory, name + ".tmp").Any() ||
                Directory.EnumerateFileSystemEntries(directory, name + ".tmp.*").Any();
        }
        catch (DirectoryNotFoundException) { return false; }
    }

    private static void ValidateAncestors(string path)
    {
        var parent = Path.GetDirectoryName(Path.GetFullPath(path));
        for (var depth = 0; parent is not null; depth++)
        {
            if (depth >= 128) throw new IOException("Config ancestor bound exceeded.");
            try
            {
                var attributes = File.GetAttributes(parent);
                if ((attributes & FileAttributes.Directory) == 0 || (attributes & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("Config ancestor is not a regular directory.");
            }
            catch (FileNotFoundException) { }
            catch (DirectoryNotFoundException) { }
            parent = Path.GetDirectoryName(parent);
        }
    }

    private static JsonElement? ParseObject(byte[] bytes, out string status)
    {
        if (bytes.Length > MaximumBytes) { status = "too_large"; return null; }
        try
        {
            var offset = bytes.Length >= 3 && bytes[0] == 0xef && bytes[1] == 0xbb && bytes[2] == 0xbf ? 3 : 0;
            var text = StrictUtf8.GetString(bytes, offset, bytes.Length - offset);
            if (text.Contains('\0')) throw new JsonException();
            using var document = JsonDocument.Parse(text, new JsonDocumentOptions { MaxDepth = MaximumDepth });
            ValidateValue(document.RootElement);
            if (document.RootElement.ValueKind != JsonValueKind.Object) { status = "invalid_root"; return null; }
            status = "ready";
            return document.RootElement.Clone();
        }
        catch (Exception ex) when (ex is JsonException or DecoderFallbackException or InvalidOperationException)
        { status = "invalid_json"; return null; }
    }

    private static void ValidateValue(JsonElement value)
    {
        if (value.ValueKind == JsonValueKind.Object)
        {
            var names = new HashSet<string>(StringComparer.Ordinal);
            foreach (var property in value.EnumerateObject())
            {
                if (property.Name.Contains('\0') || !names.Add(property.Name)) throw new JsonException();
                ValidateValue(property.Value);
            }
        }
        else if (value.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in value.EnumerateArray()) ValidateValue(item);
        }
        else if (value.ValueKind == JsonValueKind.String && value.GetString()!.Contains('\0')) throw new JsonException();
    }

    private static string Revision(string key, Candidate source, byte[] bytes)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        hash.AppendData(StrictUtf8.GetBytes("module-config-v1\0" + key + "\0" + source.Kind + "\0" + Path.GetFullPath(source.Path).ToLowerInvariant() + "\0"));
        hash.AppendData(bytes);
        return Convert.ToHexString(hash.GetHashAndReset()).ToLowerInvariant();
    }

    private static void RequireRevision(string? revision)
    {
        if (string.IsNullOrWhiteSpace(revision)) throw Failure(428, "revision_required");
    }

    private static void RequireReady(ReadResult read, string expected)
    {
        if (read.Snapshot.ConfigRead.ReadStatus != "ready") throw Failure(409, "recovery_required");
        if (!string.Equals(read.Snapshot.ConfigRead.SourceRevision, expected, StringComparison.Ordinal))
            throw Failure(409, "revision_conflict");
    }

    public static PluginConfigException Failure(int status, string code) => new(status, code, code switch
    {
        "revision_required" => "Сначала обнови конфиг: для сохранения нужна подтверждённая версия файла.",
        "revision_conflict" => "Конфиг изменился. Обнови данные и проверь изменения перед сохранением.",
        "recovery_required" => "Конфиг не подтверждён. Сохранение заблокировано; требуется отдельное восстановление.",
        "write_failed" => "Не удалось сохранить конфиг. Проверь состояние файла перед повторной попыткой.",
        _ => "Некорректные данные конфигурации модуля. Сохранение не выполнено."
    });

    private static ReadResult Unavailable(string key, string sourceKind, string status) =>
        new(new(key, null, new(status, sourceKind, null, false)));
    private sealed record Candidate(string Path, string Kind);
    private sealed record ReadResult(PluginConfigSnapshot Snapshot);
    private sealed class OversizedConfigException : IOException { }
}
