using System.Net;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.DependencyInjection.Extensions;
using ScumNeDjin.Host.Configuration;
using ScumNeDjin.Host.Services;

namespace ScumNeDjin.Host;

// Both entry points run on dedicated loader threads. Never hook a process-wide
// signal, own the game loop, or allow a managed exception across the ABI.
public static class Bridge
{
    private static readonly object Gate = new();
    private static CancellationTokenSource? active;

    private static string DirectoryFrom(IntPtr text, int length)
    {
        if (text == IntPtr.Zero || length is < 1 or > 32767) throw new ArgumentException();
        var path = Marshal.PtrToStringUni(text, length)!;
        if (path.Contains('\0') || !Path.IsPathFullyQualified(path)) throw new ArgumentException();
        var dir = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
        if (!string.Equals(dir,Path.TrimEndingDirectorySeparator(path),StringComparison.OrdinalIgnoreCase) ||
            !Path.GetFileName(dir).Equals("ScumNeDjin",StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(dir,Path.GetDirectoryName(typeof(Bridge).Assembly.Location),StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException();
        return dir;
    }

    [UnmanagedCallersOnly]
    public static int Start(IntPtr text, int length)
    {
        try
        {
            string directory;
            try { directory = DirectoryFrom(text,length); }
            catch { return 1; }
            using var stop = new CancellationTokenSource();
            lock (Gate)
            {
                if (active != null) return 2;
                active = stop;
            }
            try
            {
                EmbeddedService.RunAsync(directory,stop.Token).GetAwaiter().GetResult();
                return 0;
            }
            catch (OperationCanceledException) when (stop.IsCancellationRequested) { return 0; }
            finally { lock (Gate) active = null; }
        }
        catch { return 2; }
    }

    [UnmanagedCallersOnly]
    public static int Stop(IntPtr text, int length)
    {
        try
        {
            try { _ = DirectoryFrom(text,length); }
            catch { return 1; }
            CancellationTokenSource? stop;
            lock (Gate) stop = active;
            if (stop == null) return 3;
            stop.Cancel();
            return 0;
        }
        catch (ObjectDisposedException) { return 3; }
        catch { return 2; }
    }
}

internal sealed class EmbeddedLifetime : IHostLifetime
{
    public Task WaitForStartAsync(CancellationToken cancellationToken) => Task.CompletedTask;
    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}

// One instance is colocated with one SCUM installation. Only loopback HTTP
// is used. Managed hosts can expose the file interface over FTPS or SFTP.
internal sealed class CommunityHost : IDisposable
{
    private readonly string _directory;
    private readonly string _access;
    private readonly FileStream _lease;
    private readonly string _ready;
    private readonly string _root;
    private readonly string _content;
    internal string AccessKey => _access;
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
        {
            try
            {
                if (File.GetAttributes(p).HasFlag(FileAttributes.ReparsePoint))
                    throw new IOException("Unexpected link in the installation path.");
            }
            catch (FileNotFoundException) { }
            catch (DirectoryNotFoundException) { }
        }
    }

    [StructLayout(LayoutKind.Explicit, Size=52)]
    private struct FileIdentity
    {
        [FieldOffset(40)] public uint NumberOfLinks;
    }

    [DllImport("kernel32.dll", ExactSpelling=true)]
    private static extern bool GetFileInformationByHandle(Microsoft.Win32.SafeHandles.SafeFileHandle handle,
        out FileIdentity info);

    // A settings write can leave a complete higher-priority .live file when
    // Lua holds the original open. Only accept the installation's own copy.
    private static void CheckOverlay(string file,bool local)
    {
        Ordinary(file);
        if (Directory.Exists(file)) throw new IOException("Unexpected settings directory.");
        if (!File.Exists(file)) return;
        if (!local) throw new InvalidOperationException("Conflicting active settings in a legacy directory.");
        using var stream = new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read);
        Ordinary(file);
        if (!GetFileInformationByHandle(stream.SafeFileHandle,out var identity) || identity.NumberOfLinks != 1
            || stream.Length is <= 0 or > StrictPluginConfigService.MaximumBytes)
            throw new InvalidDataException("Unexpected settings file.");
        using var document = JsonDocument.Parse(stream,new JsonDocumentOptions { MaxDepth=StrictPluginConfigService.MaximumDepth });
        if (document.RootElement.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException("Invalid settings object.");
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

    internal CommunityHost(string directory)
    {
        _content = directory;
        Ordinary(directory);
        Ordinary(Path.Combine(directory,"wwwroot"));
        var root = _root = Directory.GetParent(directory)!.FullName;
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
        _ready = Path.Combine(_directory,"ready.json");
        Ordinary(lease);
        _lease = new FileStream(lease, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        try
        {
            Ordinary(_ready);
            File.Delete(_ready);
            _access = Initialize(directory,state,win);
        }
        catch { _lease.Dispose(); throw; }
    }

    private string Initialize(string directory,string state,string win)
    {
        string keyFile = Path.Combine(_directory, "access.key");
        Ordinary(keyFile);
        if (!File.Exists(keyFile)) Create(keyFile, Utf8.GetBytes(Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant()));
        if (new FileInfo(keyFile).Length != 64) throw new InvalidDataException("Invalid local key file.");
        var key = File.ReadAllText(keyFile, Utf8);
        if (!Regex.IsMatch(key, @"\A[0-9a-f]{64}\z")) throw new InvalidDataException("Invalid local key format.");
        // Embedding the defaults in the host keeps installation separate from
        // live state and avoids copying a settings directory over a server.
        var catalog = Path.Combine(directory, "modules.json");
        Ordinary(catalog);
        using var defaults = JsonDocument.Parse(File.ReadAllBytes(catalog));
        Directory.CreateDirectory(Path.Combine(state, "configs"));
        foreach (var entry in defaults.RootElement.EnumerateObject())
        {
            if (!Regex.IsMatch(entry.Name, "^[a-z0-9-]+$")) throw new InvalidDataException("Unexpected module ID.");
            string name = entry.Name + ".json";
            var dest = Path.Combine(state, "configs", name);
            var overlay = Path.Combine(state,"state","configs",name);
            foreach (var candidate in new[] {dest, overlay,
                Path.Combine(win,"ScumNeDjin","configs",name), Path.Combine(win,"ScumNeDjin","state","configs",name)})
            {
                Ordinary(candidate);
                CheckOverlay(candidate + ".live",candidate == dest || candidate == overlay);
            }
            if ((File.Exists(dest+".live") || File.Exists(overlay+".live")) &&
                new StrictPluginConfigService(state).Read(entry.Name).ConfigRead.ReadStatus != "ready")
                throw new InvalidDataException("Unreadable local settings.");
            if (!File.Exists(dest)) Create(dest, Utf8.GetBytes(entry.Value.GetProperty("config").GetRawText() + "\n"));
        }
        return key;
    }

    internal void Options(PanelOptions settings)
    {
        var saved=Path.Combine(_root,"Saved");
        settings.ApiKey = _access;
        settings.ServerRoot = Directory.GetParent(_root)!.FullName;
        settings.BridgePath = Path.Combine(_root,"Binaries","Win64","nedjin_bridge");
        settings.RuntimeDataRoot = Path.Combine(saved,"ScumNeDjin");
        settings.DatabasePath = Path.Combine(saved,"SaveFiles","SCUM.db");
        settings.LogDirectory = Path.Combine(saved,"Logs");
        settings.SaveFilesLogDirectory = Path.Combine(saved,"SaveFiles","Logs");
        settings.RuntimeLogPath = Path.Combine(settings.RuntimeDataRoot,"logs","nedjin.log");
        settings.ServerName = "SCUM";
        settings.PublicPanelUrl = "";
    }

    internal async Task RunAsync(WebApplication app,CancellationToken cancel)
    {
        await app.StartAsync(cancel);
        try
        {
            var endpoint = new Uri(app.Urls.Single());
            if (endpoint.Scheme != "http" || endpoint.Host != "127.0.0.1" || endpoint.Port <= 0)
                throw new InvalidOperationException("Expected a loopback listener.");
            using var local = CancellationTokenSource.CreateLinkedTokenSource(cancel,app.Lifetime.ApplicationStopping);
            local.Token.ThrowIfCancellationRequested();
            Create(_ready,JsonSerializer.SerializeToUtf8Bytes(new {schema=1,port=endpoint.Port,status="ready"}));
            var browser = Task.Run(() => BrowserAsync(endpoint,local.Token));
            try { await Serve(endpoint,local.Token); }
            catch (OperationCanceledException) when (local.IsCancellationRequested) { }
            finally { local.Cancel(); await browser; }
            if (!cancel.IsCancellationRequested) throw new InvalidOperationException("Panel stopped unexpectedly.");
        }
        finally
        {
            try { Ordinary(_ready); File.Delete(_ready); }
            finally { await app.StopAsync(CancellationToken.None); }
        }
    }

    private byte[] Tag(string value) => HMACSHA256.HashData(Convert.FromHexString(_access), Utf8.GetBytes(value));

    // HTTPS owns only an additional listener. Its failure must not stop the
    // in-game workers, the file exchange or the original loopback Kestrel host.
    private void BrowserStatus(object value)
    {
        try
        {
            var file = Path.Combine(_directory,"https-status.json");
            Ordinary(file);
            var temp = file+"."+Guid.NewGuid().ToString("N")+".tmp";
            try
            {
                Create(temp,JsonSerializer.SerializeToUtf8Bytes(value));
                File.Move(temp,file,true);
            }
            finally { File.Delete(temp); }
        }
        catch { /* No credentials or raw exception messages in status files. */ }
    }

    private static void SavePfx(string file,byte[] content)
    {
        if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException();
        using var owner = WindowsIdentity.GetCurrent();
        var permission = new FileSecurity();
        permission.SetAccessRuleProtection(true,false);
        foreach (var sid in new[]{owner.User!,new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null),
                                  new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid,null)})
            permission.AddAccessRule(new FileSystemAccessRule(sid,FileSystemRights.FullControl,AccessControlType.Allow));
        using var stream = new FileInfo(file).Create(FileMode.CreateNew,FileSystemRights.FullControl,
            FileShare.None,4096,FileOptions.WriteThrough,permission);
        stream.Write(content);
        stream.Flush(true);
    }

    private X509Certificate2 ServerCertificate(string host)
    {
        var file=Path.Combine(_directory,"https.pfx");
        Ordinary(file);
        if (!File.Exists(file))
        {
            using var rsa=RSA.Create(3072);
            var req=new CertificateRequest("CN=ScumNeDjin",rsa,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);
            var names=new SubjectAlternativeNameBuilder();
            if (IPAddress.TryParse(host,out var ip)) names.AddIpAddress(ip);
            else names.AddDnsName(host);
            req.CertificateExtensions.Add(names.Build());
            req.CertificateExtensions.Add(new X509BasicConstraintsExtension(false,false,0,true));
            req.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension(
                new OidCollection { new Oid("1.3.6.1.5.5.7.3.1") },true));
            req.CertificateExtensions.Add(new X509KeyUsageExtension(
                X509KeyUsageFlags.DigitalSignature|X509KeyUsageFlags.KeyEncipherment,true));
            var now=DateTimeOffset.UtcNow;
            using var created=req.CreateSelfSigned(now.AddMinutes(-5),now.AddDays(365));
            var raw=created.Export(X509ContentType.Pfx);
            try { SavePfx(file,raw); }
            finally { CryptographicOperations.ZeroMemory(raw); }
        }
        if (new FileInfo(file).Length is <1 or >65536) throw new InvalidDataException();
        var cert=new X509Certificate2(file);
        if (!cert.HasPrivateKey || !cert.MatchesHostname(host,false,false) ||
            cert.NotAfter.ToUniversalTime() <= DateTime.UtcNow || cert.NotBefore.ToUniversalTime() > DateTime.UtcNow)
        {
            cert.Dispose();
            throw new InvalidDataException();
        }
        return cert;
    }

    private async Task BrowserAsync(Uri endpoint,CancellationToken cancel)
    {
        string failure="invalid-settings";
        try
        {
            var settings=Path.Combine(_directory,"https.json");
            Ordinary(settings);
            if (!File.Exists(settings))
            {
                if (File.Exists(Path.Combine(_directory,"https-status.json"))) BrowserStatus(new {status="disabled"});
                return;
            }
            if (new FileInfo(settings).Length is <1 or >4096) throw new InvalidDataException();
            using var config=JsonDocument.Parse(File.ReadAllText(settings,Utf8));
            var cfg=config.RootElement;
            var seen=new HashSet<string>();
            foreach (var entry in cfg.EnumerateObject())
                if (!seen.Add(entry.Name) || entry.Name is not ("enabled" or "host" or "listen" or "port"))
                    throw new InvalidDataException();
            if (!cfg.GetProperty("enabled").GetBoolean()) { BrowserStatus(new {status="disabled"}); return; }
            string host=cfg.GetProperty("host").GetString()!;
            var bind=cfg.GetProperty("listen").GetString();
            int port=cfg.GetProperty("port").GetInt32();
            if (host is null || host.Length is <1 or >253 || port is <1 or >65535 ||
                !IPAddress.TryParse(bind,out var listen) || host.Contains('%') ||
                Uri.CheckHostName(host) is not (UriHostNameType.Dns or UriHostNameType.IPv4 or UriHostNameType.IPv6))
                throw new InvalidDataException();
            if (IPAddress.TryParse(host,out var advertised))
            {
                if (advertised.Equals(IPAddress.Any) || advertised.Equals(IPAddress.IPv6Any))
                    throw new InvalidDataException();
                host=advertised.ToString();
            }
            else if (!Regex.IsMatch(host,@"\A[A-Za-z0-9][A-Za-z0-9.-]*\z") ||
                     host.Split('.').Any(p => p.Length is <1 or >63 || p.StartsWith('-') || p.EndsWith('-')))
                throw new InvalidDataException();
            failure="invalid-key";
            string keyPath=Path.Combine(_directory,"https.key");
            Ordinary(keyPath);
            if (!File.Exists(keyPath))
                Create(keyPath,Utf8.GetBytes(Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant()));
            if (new FileInfo(keyPath).Length is <64 or >66) throw new InvalidDataException();
            string key=File.ReadAllText(keyPath,Utf8).TrimEnd('\r','\n');
            if (!Regex.IsMatch(key,@"\A[a-f0-9]{64}\z") || key==_access) throw new InvalidDataException();
            failure="invalid-certificate";
            using var cert=ServerCertificate(host);
            var fingerprint=cert.GetCertHashString(HashAlgorithmName.SHA256);
            failure="listener-unavailable";
            var builder=WebApplication.CreateEmptyBuilder(new WebApplicationOptions
            {
                ApplicationName=typeof(Bridge).Assembly.GetName().Name!,
                ContentRootPath=_content,
                EnvironmentName=Environments.Production,
                Args=Array.Empty<string>()
            });
            builder.Configuration.Sources.Clear();
            builder.Logging.ClearProviders();
            builder.Services.RemoveAll<IHostLifetime>();
            builder.Services.AddSingleton<IHostLifetime,EmbeddedLifetime>();
            builder.Services.AddRouting();
            builder.WebHost.UseKestrelCore().UseKestrelHttpsConfiguration();
            builder.WebHost.ConfigureKestrel(options =>
            {
                options.AddServerHeader=false;
                options.Limits.MaxRequestBodySize=RequestLimit;
                options.Limits.MaxConcurrentConnections=64;
                options.Listen(listen,port,o => o.UseHttps(cert));
            });
            await using var web=builder.Build();
            using var local=new HttpClient(new HttpClientHandler
                {AllowAutoRedirect=false,UseProxy=false,UseCookies=false})
                {BaseAddress=endpoint,Timeout=TimeSpan.FromSeconds(45)};
            var guard = new BrowserAccess(new UriBuilder("https",host,port).Uri.Authority,Utf8.GetBytes(key));
            web.Run(ctx=>Forward(ctx,guard,local));
            await web.StartAsync(cancel);
            try
            {
                BrowserStatus(new {status="ready",host,port,listen=listen.ToString(),fingerprintSha256=fingerprint});
                using var lifetime=CancellationTokenSource.CreateLinkedTokenSource(cancel,web.Lifetime.ApplicationStopping);
                try { await Task.Delay(Timeout.Infinite,lifetime.Token); }
                catch (OperationCanceledException) when (lifetime.IsCancellationRequested) { }
            }
            finally { await web.StopAsync(CancellationToken.None); }
            BrowserStatus(new {status="stopped"});
        }
        catch { BrowserStatus(new {status=cancel.IsCancellationRequested?"stopped":failure}); }
    }

    private sealed class BrowserAccess(string authority,byte[] key)
    {
        private readonly Dictionary<IPAddress,(int count,long until)> _errors=new();
        public int Verify(HttpContext ctx,bool api)
        {
            var req=ctx.Request;
            if (!req.IsHttps || ctx.Connection.RemoteIpAddress is not IPAddress ip ||
                !string.Equals(req.Host.Value,authority,StringComparison.OrdinalIgnoreCase) ||
                req.Headers.Origin.Count != 0 && !string.Equals(req.Headers.Origin.ToString(),"https://"+authority,
                    StringComparison.OrdinalIgnoreCase)) return 403;
            if (!api) return 200;
            lock (_errors)
            {
                long now=Environment.TickCount64;
                var previous=_errors.GetValueOrDefault(ip);
                if (previous.until<=now) previous=(0,now+60000);
                if (previous.count>=12) return 429;
                var given=req.Headers["X-API-KEY"];
                if (given.Count==1 && given[0]?.Length==64 &&
                    CryptographicOperations.FixedTimeEquals(Utf8.GetBytes(given[0]!),key))
                    return 200;
                if (_errors.Count>=2048)
                {
                    foreach(var expired in _errors.Where(p=>p.Value.until<=now).Select(p=>p.Key).ToArray())
                        _errors.Remove(expired);
                    if (_errors.Count>=2048 && !_errors.ContainsKey(ip)) return 429;
                }
                _errors[ip]=(previous.count+1,previous.until);
                return 401;
            }
        }
    }

    private static readonly HashSet<string> PublicAssets=new(StringComparer.Ordinal)
    {
        "/",
        "/index.html",
        "/item-icons-manifest.json",
        "/panel-assets/animal-hunt.js",
        "/panel-assets/app.css",
        "/panel-assets/app.js",
        "/panel-assets/bot-shop-editor.css",
        "/panel-assets/bot-shop-editor.js",
        "/panel-assets/classic-map-profile.css",
        "/panel-assets/customer-economy.js",
        "/panel-assets/customer-features.js",
        "/panel-assets/dlc-editor.css",
        "/panel-assets/dlc-editor.js",
        "/panel-assets/economy-model.js",
        "/panel-assets/economy-workspace.css",
        "/panel-assets/game-catalog-visibility.json",
        "/panel-assets/game-catalog.css",
        "/panel-assets/game-catalog.js",
        "/panel-assets/host-start.js",
        "/panel-assets/item-icon-overrides.json",
        "/panel-assets/item-icons-manifest.json",
        "/panel-assets/item-trail.css",
        "/panel-assets/item-trail.js",
        "/panel-assets/map-squads.css",
        "/panel-assets/map-squads.js",
        "/panel-assets/midway-menu-editor.css",
        "/panel-assets/midway-menu-editor.js",
        "/panel-assets/midway-theme.css",
        "/panel-assets/midway-ui.js",
        "/panel-assets/module-fields-lazy.js",
        "/panel-assets/operator-navigation.js",
        "/panel-assets/operator-theme.css",
        "/panel-assets/operator-usability.css",
        "/panel-assets/operator-usability.js",
        "/panel-assets/operator-workspace.css",
        "/panel-assets/operator-workspace.js",
        "/panel-assets/panel-audit.css",
        "/panel-assets/panel-map-controls.css",
        "/panel-assets/panel-refresh.css",
        "/panel-assets/panel-refresh.js",
        "/panel-assets/panel-view-state.js",
        "/panel-assets/player-card.css",
        "/panel-assets/player-card.js",
        "/panel-assets/player-connections.css",
        "/panel-assets/player-connections.js",
        "/panel-assets/player-identity.css",
        "/panel-assets/player-identity.js",
        "/panel-assets/player-skills.json",
        "/panel-assets/player-tools.css",
        "/panel-assets/player-tools.js",
        "/panel-assets/point-item-spawn.css",
        "/panel-assets/point-item-spawn.js",
        "/panel-assets/portal-statistics.css",
        "/panel-assets/scumned-mark.svg",
        "/panel-assets/spawnable-items-lite.json",
        "/panel-assets/spawnable-items.json",
        "/panel-assets/spawnable-vehicles.json",
        "/panel-assets/vehicle-icons.js",
        "/panel-assets/vehicle-journal.css",
        "/panel-assets/vehicle-journal.js",
        "/panel-assets/vehicle-owner.js",
        "/panel-assets/vehicle-tax.css",
        "/panel-assets/vehicle-tax.js",
        "/panel-assets/wargm-finance.css",
        "/panel-assets/wargm-finance.js",
        "/panel-assets/workspace-statistics.js",
        "/panel-assets/workspace-v2.css",
        "/panel-assets/workspace-v2.js",
        "/spawnable-items.json",
        "/spawnable-vehicles.json"
    };

    private async Task Forward(HttpContext ctx,BrowserAccess guard,HttpClient local)
    {
        var r=ctx.Request;
        var response=ctx.Response;
        response.Headers["Cache-Control"]="no-store";
        response.Headers["Referrer-Policy"]="no-referrer";
        response.Headers["X-Content-Type-Options"]="nosniff";
        response.Headers["X-Frame-Options"]="DENY";
        response.Headers["Content-Security-Policy"]="frame-ancestors 'none'; base-uri 'none'; object-src 'none'";
        var path=r.Path.Value ?? "";
        var api=path.StartsWith("/api/",StringComparison.Ordinal);
        var code=guard.Verify(ctx,api);
        if (code!=200)
        {
            response.StatusCode=code;
            if (code==429) response.Headers["Retry-After"]="60";
            await response.WriteAsJsonAsync(new {ok=false,error=code==429?"Слишком много попыток.":"Нет доступа."});
            return;
        }
        if (api ? !Route.IsMatch(path) || path.Contains('?') || r.Method is not ("GET" or "POST" or "DELETE")
                : !PublicAssets.Contains(path) || r.Method is not ("GET" or "HEAD"))
        {
            response.StatusCode=404;
            return;
        }
        if (!api)
            Ordinary(Path.Combine(_content,"wwwroot",path=="/"?"index.html":path[1..]));
        var url=new Uri(local.BaseAddress!,path+(api?r.QueryString.ToUriComponent():""));
        if (url.Scheme!="http" || url.Authority!=local.BaseAddress!.Authority || url.AbsolutePath!=path)
        {
            response.StatusCode=400;
            return;
        }
        using var request=new HttpRequestMessage(new HttpMethod(r.Method),url);
        if (api)
        {
            request.Headers.Add("X-API-KEY",_access);
            foreach (var name in new[]{"If-Match","If-None-Match","X-Request-ID"})
                if (r.Headers.TryGetValue(name,out var values)) request.Headers.TryAddWithoutValidation(name,values.ToArray());
            if (r.Method is "POST" or "DELETE")
            {
                using var data=new MemoryStream();
                await r.Body.CopyToAsync(data,ctx.RequestAborted);
                if (data.Length>RequestLimit) {response.StatusCode=413;return;}
                request.Content=new ByteArrayContent(data.ToArray());
                if (r.ContentType is string content) request.Content.Headers.TryAddWithoutValidation("Content-Type",content);
            }
        }
        using var reply=await local.SendAsync(request,HttpCompletionOption.ResponseHeadersRead,ctx.RequestAborted);
        if ((int)reply.StatusCode is >=300 and <=399) {response.StatusCode=502;return;}
        response.StatusCode=(int)reply.StatusCode;
        response.ContentType=reply.Content.Headers.ContentType?.ToString();
        if (reply.Content.Headers.ContentDisposition is {} disposition)
            response.Headers["Content-Disposition"]=disposition.ToString();
        if (reply.Headers.ETag is {} tag) response.Headers["ETag"]=tag.ToString();
        if (r.Method!="HEAD") await reply.Content.CopyToAsync(response.Body,ctx.RequestAborted);
    }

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
                            // A claimed request is kept for reconciliation, never resubmitted.
                        }
                    });
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                // Retry polling the directory without reissuing a claimed request.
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

    public void Dispose() => _lease.Dispose();
}
