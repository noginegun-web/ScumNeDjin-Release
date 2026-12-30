using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

// One instance is colocated with one SCUM installation. Only loopback HTTP
// is used. Managed hosts can expose the file interface over FTPS or SFTP.
internal sealed class CommunityHost : IDisposable
{
    private readonly string _directory;
    private readonly string _access;
    private readonly FileStream _lease;
    private readonly CancellationTokenSource _stop = new();
    private Task? _poll;
    private const int RequestLimit = 2 * 1024 * 1024;
    private const int ReplyLimit = 8 * 1024 * 1024;
    private static readonly Regex Id = new("^[a-f0-9]{32}$", RegexOptions.CultureInvariant);
    private static readonly Regex Route = new(@"^/api/[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*(?:\?[^\s#\\]*)?$",
        RegexOptions.CultureInvariant);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly UTF8Encoding Utf8 = new(false, true);

    private static void Ordinary(string path)
    {
        for (string? p = Path.GetFullPath(path); p != null; p = Path.GetDirectoryName(p))
            if ((Directory.Exists(p) || File.Exists(p)) && File.GetAttributes(p).HasFlag(FileAttributes.ReparsePoint))
                throw new IOException("Unexpected link in the installation path.");
    }

    private static void Create(string file, byte[] bytes)
    {
        var temp = file + "." + Guid.NewGuid().ToString("N") + ".part";
        try
        {
            using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                stream.Write(bytes);
                stream.Flush(true);
            }
            File.Move(temp, file, false);
        }
        finally { File.Delete(temp); }
    }

    private CommunityHost(string root)
    {
        var scum = new DirectoryInfo(root);
        string win = Path.Combine(root, "Binaries", "Win64");
        string saved = Path.Combine(root, "Saved");
        string state = Path.Combine(saved, "ScumNeDjin");
        string bridge = Path.Combine(win, "nedjin_bridge");
        _directory = Path.Combine(state, "panel-link");
        if (!scum.Name.Equals("SCUM", StringComparison.OrdinalIgnoreCase) || scum.Parent == null ||
            !File.Exists(Path.Combine(win, "SCUMServer.exe")) || !Directory.Exists(saved))
            throw new InvalidOperationException("Run the panel from SCUM/ScumNeDjin next to Binaries and Saved.");
        foreach (var path in new[] { win, _directory, bridge, Path.Combine(state,"configs"),
                     Path.Combine(state,"state","configs"), Path.Combine(saved,"SaveFiles","SCUM.db") }) Ordinary(path);
        Directory.CreateDirectory(_directory);
        Directory.CreateDirectory(bridge);
        string lease = Path.Combine(_directory, "instance.lock");
        Ordinary(lease);
        _lease = new FileStream(lease, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        string keyFile = Path.Combine(_directory, "access.key");
        Ordinary(keyFile);
        if (!File.Exists(keyFile)) Create(keyFile, Utf8.GetBytes(Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant()));
        if (new FileInfo(keyFile).Length != 64) throw new InvalidDataException("Invalid local key file.");
        _access = File.ReadAllText(keyFile, Utf8);
        if (!Regex.IsMatch(_access, "^[0-9a-f]{64}$")) throw new InvalidDataException("Invalid local key format.");
        // Embedding the defaults in the host keeps installation separate from
        // live state and avoids copying a settings directory over a server.
        var catalog = Path.Combine(AppContext.BaseDirectory, "modules.json");
        using var defaults = JsonDocument.Parse(File.ReadAllBytes(catalog));
        Directory.CreateDirectory(Path.Combine(state, "configs"));
        foreach (var entry in defaults.RootElement.EnumerateObject())
        {
            if (!Regex.IsMatch(entry.Name, "^[a-z0-9-]+$")) throw new InvalidDataException("Unexpected module ID.");
            string name = entry.Name + ".json";
            var dest = Path.Combine(state, "configs", name);
            foreach (var candidate in new[] {dest, Path.Combine(state,"state","configs",name),
                Path.Combine(win,"ScumNeDjin","configs",name), Path.Combine(win,"ScumNeDjin","state","configs",name)})
            {
                Ordinary(candidate);
                if (File.Exists(candidate + ".live"))
                    throw new InvalidOperationException("Conflicting active settings for " + entry.Name + ". Review before setup.");
            }
            if (!File.Exists(dest)) Create(dest, Utf8.GetBytes(entry.Value.GetProperty("config").GetRawText() + "\n"));
        }
        void Opt(string name, string value) => Environment.SetEnvironmentVariable("Warden__" + name, value);
        Opt("ApiKey", _access);
        Opt("ServerRoot", scum.Parent.FullName);
        Opt("BridgePath", bridge);
        Opt("RuntimeDataRoot", state);
        Opt("DatabasePath", Path.Combine(saved, "SaveFiles", "SCUM.db"));
        Opt("LogDirectory", Path.Combine(saved, "Logs"));
        Opt("SaveFilesLogDirectory", Path.Combine(saved, "SaveFiles", "Logs"));
        Opt("RuntimeLogPath", Path.Combine(state, "logs", "nedjin.log"));
        Opt("ServerName", "SCUM");
        Environment.SetEnvironmentVariable("ASPNETCORE_URLS", "http://127.0.0.1:0");
        Environment.SetEnvironmentVariable("ASPNETCORE_ENVIRONMENT", "Production");
        Directory.SetCurrentDirectory(AppContext.BaseDirectory);
    }

    public static CommunityHost Configure() => new(new DirectoryInfo(AppContext.BaseDirectory).Parent!.FullName);

    public void Start(WebApplication app, bool open)
    {
        app.Lifetime.ApplicationStarted.Register(() =>
        {
            var endpoint = new Uri(app.Urls.Single());
            if (endpoint.Host != "127.0.0.1" || endpoint.Port <= 0) throw new InvalidOperationException("Expected a loopback listener.");
            _poll = Task.Run(() => Serve(endpoint, _stop.Token));
            Console.WriteLine("ScumNeDjin ready on " + endpoint.GetLeftPart(UriPartial.Authority));
            if (open)
            {
                try { Process.Start(new ProcessStartInfo(endpoint.ToString()) { UseShellExecute = true }); }
                catch { Console.WriteLine("Open the local address above."); }
            }
        });
        app.Lifetime.ApplicationStopping.Register(_stop.Cancel);
    }

    private byte[] Tag(string value) => HMACSHA256.HashData(Convert.FromHexString(_access), Utf8.GetBytes(value));

    private async Task Serve(Uri endpoint, CancellationToken stop)
    {
        using var http = new HttpClient(new HttpClientHandler
            { AllowAutoRedirect = false, UseCookies = false, UseProxy = false })
            { BaseAddress = endpoint, Timeout = TimeSpan.FromSeconds(45), MaxResponseContentBufferSize = ReplyLimit };
        http.DefaultRequestHeaders.Add("X-API-KEY", _access);
        var nextCleanup = DateTime.UtcNow;
        while (!stop.IsCancellationRequested)
        {
            try
            {
                if (DateTime.UtcNow >= nextCleanup)
                {
                    Cleanup();
                    nextCleanup = DateTime.UtcNow.AddMinutes(1);
                }
                var files = Directory.EnumerateFiles(_directory, "*.request").Take(32).ToArray();
                await Parallel.ForEachAsync(files, new ParallelOptions { CancellationToken = stop, MaxDegreeOfParallelism = 4 },
                    async (file, ct) =>
                    {
                        try { await Dispatch(file, http, ct); }
                        catch (Exception e) when (e is IOException or UnauthorizedAccessException or
                            FormatException or ArgumentException or JsonException or InvalidOperationException or
                            HttpRequestException or TaskCanceledException)
                        {
                            Console.Error.WriteLine("File request not confirmed. Inspect the panel before retrying.");
                        }
                    });
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                Console.Error.WriteLine("Panel link directory unavailable.");
            }
            await Task.Delay(250, stop);
        }
    }

    private sealed record Packet(string Id, string Method, string Path, string Body, long Issued, string Mac);

    private async Task Dispatch(string file, HttpClient http, CancellationToken stop)
    {
        var id = Path.GetFileNameWithoutExtension(file);
        if (!Id.IsMatch(id)) return;
        string stem = Path.Combine(_directory, id);
        Ordinary(file);
        if (File.Exists(stem + ".running") || File.Exists(stem + ".response")) return;
        // A claimed request is never replayed, even after a crash between
        // applying an operation and delivering its result to the client.
        File.Move(file, stem + ".running", false);
        var claimed = stem + ".running";
        File.SetLastWriteTimeUtc(claimed, DateTime.UtcNow);
        Packet? packet;
        using (var input = new FileStream(claimed, FileMode.Open, FileAccess.Read, FileShare.None))
        {
            if (input.Length > RequestLimit) return;
            packet = await JsonSerializer.DeserializeAsync<Packet>(input, Json, stop);
        }
        long now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        if (packet == null || packet.Id != id || packet.Method is not ("GET" or "POST" or "DELETE") ||
            packet.Path is not { Length: > 4 and <= 8192 } || !Route.IsMatch(packet.Path) ||
            packet.Path.Any(char.IsControl) || packet.Body == null || packet.Mac is not { Length: 64 } ||
            (packet.Method == "GET" && packet.Body.Length != 0) ||
            packet.Issued < now - 120 || packet.Issued > now + 120) return;
        string signed = $"{id}\n{packet.Issued}\n{packet.Method}\n{packet.Path}\n{packet.Body}";
        if (!CryptographicOperations.FixedTimeEquals(Tag(signed), Convert.FromHexString(packet.Mac))) return;
        using var request = new HttpRequestMessage(new HttpMethod(packet.Method), packet.Path);
        request.Headers.Add("X-Request-ID", id);
        if (packet.Body.Length > 0) request.Content = new StringContent(packet.Body, Encoding.UTF8, "application/json");
        using var response = await http.SendAsync(request, stop);
        var status = (int)response.StatusCode;
        var contentType = response.Content.Headers.ContentType?.ToString() ?? "application/octet-stream";
        var base64 = Convert.ToBase64String(await response.Content.ReadAsByteArrayAsync(stop));
        var mac = Convert.ToHexString(Tag($"{id}\n{status}\n{contentType}\n{base64}")).ToLowerInvariant();
        Create(stem + ".response", JsonSerializer.SerializeToUtf8Bytes(new { id, status, contentType, base64, mac }, Json));
    }

    private void Cleanup()
    {
        var cutoff = DateTime.UtcNow.AddMinutes(-10);
        foreach (var f in new DirectoryInfo(_directory).EnumerateFiles())
        {
            if (f.Extension is not (".running" or ".response") || !Id.IsMatch(Path.GetFileNameWithoutExtension(f.Name))) continue;
            if (f.LastWriteTimeUtc < cutoff && !f.Attributes.HasFlag(FileAttributes.ReparsePoint)) f.Delete();
        }
    }

    public void Dispose()
    {
        _stop.Cancel();
        try { _poll?.GetAwaiter().GetResult(); }
        catch (OperationCanceledException) { }
        _stop.Dispose();
        _lease.Dispose();
    }
}
