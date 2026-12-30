using System.Text;
using System.Text.Json;

namespace ScumWarden.Server.Services;

/// <summary>
/// A passive, bounded read of the two starter-pack journals. An unreadable or
/// incomplete journal must not turn into an empty, apparently usable cooldown.
/// This reader deliberately does not normalize, create, repair or retry writes.
/// </summary>
public static class WelcomeStateReader
{
    public const int MaximumBytes = 2 * 1024 * 1024;
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private const string Unavailable = "Не удалось прочитать журнал стартпака. Обнови статус; выдача и сброс по неподтверждённым данным недоступны.";

    public static bool Supports(string? key) => key?.Trim().ToLowerInvariant() is
        "welcome-pack" or "welcome-pack-claims" or "welcome-pack-timers";

    public static ApiEnvelope Read(string primaryPath, string? legacyPath)
    {
        try
        {
            foreach (var path in new[] { primaryPath, legacyPath })
            {
                if (path is null) continue;
                foreach (var candidate in new[] { path + ".live", path })
                {
                    var bytes = ReadCandidate(candidate);
                    if (bytes is null) continue;
                    return ApiEnvelope.Ok(ParseArray(bytes));
                }

                // Lua publishes .tmp, while the managed writer uses .tmp.*.
                // Do not fall back to legacy or an empty journal during that gap.
                if (HasPendingPublication(path) || HasPendingPublication(path + ".live"))
                    return ApiEnvelope.Fail(Unavailable);
            }

            // A genuinely absent first-use journal is still an empty history.
            // Unlike GetState(), this GET must not create the file/directories.
            return ApiEnvelope.Ok(JsonSerializer.SerializeToElement(Array.Empty<object>()));
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or
            JsonException or DecoderFallbackException or InvalidOperationException)
        {
            // Never expose a server path, record content or OS error to the page.
            return ApiEnvelope.Fail(Unavailable);
        }
    }

    private static byte[]? ReadCandidate(string path)
    {
        FileStream stream;
        try
        {
            stream = new FileStream(path, FileMode.Open, FileAccess.Read,
                FileShare.Read | FileShare.Delete, 4096, FileOptions.SequentialScan);
        }
        catch (FileNotFoundException) { return null; }
        catch (DirectoryNotFoundException) { return null; }

        using (stream)
        {
            var initialLength = stream.Length;
            if (initialLength > MaximumBytes) throw new IOException("Journal exceeds bound.");
            using var output = new MemoryStream((int)initialLength);
            var buffer = new byte[8192];
            while (true)
            {
                var count = stream.Read(buffer, 0, Math.Min(buffer.Length, MaximumBytes + 1 - (int)output.Length));
                if (count == 0) break;
                output.Write(buffer, 0, count);
                if (output.Length > MaximumBytes) throw new IOException("Journal exceeds bound.");
            }
            if (output.Length != initialLength || stream.Length != initialLength)
                throw new IOException("Journal changed during read.");
            return output.ToArray();
        }
    }

    private static bool HasPendingPublication(string path)
    {
        var directory = Path.GetDirectoryName(path);
        if (string.IsNullOrEmpty(directory)) return false;
        try
        {
            // A narrow first-match enumeration; no file bodies are read.
            if (Directory.EnumerateFileSystemEntries(directory, Path.GetFileName(path) + ".tmp").Any()) return true;
            return Directory.EnumerateFileSystemEntries(directory, Path.GetFileName(path) + ".tmp.*").Any();
        }
        catch (DirectoryNotFoundException) { return false; }
    }

    private static JsonElement ParseArray(byte[] bytes)
    {
        var offset = bytes.Length >= 3 && bytes[0] == 0xef && bytes[1] == 0xbb && bytes[2] == 0xbf ? 3 : 0;
        var text = StrictUtf8.GetString(bytes, offset, bytes.Length - offset);
        if (text.Contains('\0')) throw new JsonException("NUL is not journal text.");
        using var document = JsonDocument.Parse(text, new JsonDocumentOptions { MaxDepth = 32 });
        if (document.RootElement.ValueKind != JsonValueKind.Array) throw new JsonException("Journal must be an array.");
        ValidateValue(document.RootElement);
        return document.RootElement.Clone();
    }

    private static void ValidateValue(JsonElement value)
    {
        if (value.ValueKind == JsonValueKind.Object)
        {
            var names = new HashSet<string>(StringComparer.Ordinal);
            foreach (var property in value.EnumerateObject())
            {
                if (property.Name.Contains('\0')) throw new JsonException("NUL property name.");
                if (!names.Add(property.Name)) throw new JsonException("Duplicate journal property.");
                ValidateValue(property.Value);
            }
        }
        else if (value.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in value.EnumerateArray()) ValidateValue(item);
        }
        else if (value.ValueKind == JsonValueKind.String)
        {
            // Force JSON escape decoding, which rejects an unpaired surrogate.
            if (value.GetString()!.Contains('\0')) throw new JsonException("NUL string value.");
        }
    }
}
