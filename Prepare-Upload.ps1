# Windows PowerShell 5.1 / PowerShell 7. Offline preparation only.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$ServerExe,
    [Parameter(Mandatory=$true)][string]$Output,
    [switch]$AcceptUE4SS,
    [switch]$AcceptNative,
    [string]$PanelHost,
    [ValidateRange(1,65535)][int]$PanelPort,
    [string]$ManifestSha256,
    [string]$KitRoot = $PSScriptRoot
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (!$AcceptUE4SS -or !$AcceptNative) {
    throw 'Confirm permission for UE4SS and native server modules with -AcceptUE4SS -AcceptNative.'
}
$manifestPin = '157cff69c731a41159df8b0373add31139fb09697fba27bd5c5c30207820ecf7'
if ($manifestPin.StartsWith('__')) { $manifestPin = $ManifestSha256 }
elseif ($PSBoundParameters.ContainsKey('ManifestSha256')) { throw 'Release checksum cannot be overridden.' }
if ($manifestPin -notmatch '\A[0-9a-f]{64}\z') { throw 'Missing release SHA-256 for files.json.' }
$https = $PSBoundParameters.ContainsKey('PanelHost')
if ($https -ne $PSBoundParameters.ContainsKey('PanelPort') -or ($https -and !$PanelHost)) {
    throw 'Specify both -PanelHost and -PanelPort or neither.'
}

# Use one small in-process helper for exclusive directory creation, NTFS link
# counts, stable SHA-256 checks and a duplicate-rejecting manifest reader.
$definition = @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

public static class ScumUpload__ID__ {
    const string Win = "SCUM/Binaries/Win64/";
    const string Mods = Win + "ue4ss/Mods/";
    const string Bridge = Mods + "ScumNeDjinBridge/";
    const string Saved = "SCUM/Saved/ScumNeDjin/";
    const string Server = "fc5f704c0ebf4fcb02e186360482f7c9ed4de7c253c847c74e1e0748970d6ed5";
    const string Paths = "14c4837a3786a427013ccfeec60b26cdb70b3e13e70efcc4fc94572071ea40ba";
    const string ProxySha256 = "21fafb3e49958e2b16721d57d5c1af3efcaaae6d91a430bb6124a67e80f5fb42";
    static readonly Dictionary<string,string> Loader = new Dictionary<string,string> {
        {"dwmapi.dll", ProxySha256},
        {"ue4ss/LICENSE", "99e1d8f8b7cb68e8b2313380ae3b0c8115e39dfbc443fcf21fd67ab74ce1d57e"},
        {"ue4ss/UE4SS.dll", "3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba"},
        {"ue4ss/UE4SS-settings.ini", "12e34ca0830f42ecbb88466a6f70064109718d7b336dd2c6c02d25cfc66f505d"},
        {"ue4ss/Mods/mods.txt", "eb50a8139111d3963e56e8c661605bf7c0202db9cf4ed96ca4c31c86ac5403a1"}
    };
    [StructLayout(LayoutKind.Sequential)]
    struct Info {
        public uint attributes, creationLo, creationHi, accessLo, accessHi, writeLo, writeHi;
        public uint volume, sizeHi, sizeLo, links, indexHi, indexLo;
    }
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetFileInformationByHandle(SafeFileHandle file, out Info info);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool CreateDirectoryW(string path, IntPtr security);

    static void Check(bool ok, string issue) {
        if (!ok) throw new InvalidDataException(issue);
    }
    static string Hex(byte[] data) {
        return BitConverter.ToString(data).Replace("-", "").ToLowerInvariant();
    }
    static string Hash(byte[] data) {
        using (var h = SHA256.Create()) return Hex(h.ComputeHash(data));
    }
    static void Plain(string path, bool directory) {
        var attr = File.GetAttributes(path);
        Check((attr & FileAttributes.ReparsePoint) == 0 &&
              ((attr & FileAttributes.Directory) != 0) == directory, "Unexpected link or file type.");
    }
    static string Local(string raw, bool create) {
        Check(raw != null && Regex.IsMatch(raw, @"\A[A-Za-z]:[\\/]") && raw.Length < 248,
              "Use short absolute paths on a local NTFS drive.");
        raw = raw.Replace('/', '\\');
        foreach (var part in raw.Substring(3).Split('\\')) {
            Check(part.Length > 0 && !part.EndsWith(".") && !part.EndsWith(" ") &&
                  part.IndexOfAny(Path.GetInvalidFileNameChars()) < 0 &&
                  !Regex.IsMatch(part, @"(?i)^(con|prn|aux|nul|com\d|lpt\d)(\.|$)"), "Invalid path component.");
        }
        var path = Path.GetFullPath(raw);
        Check(path == raw, "Non-canonical path.");
        var drive = new DriveInfo(path.Substring(0,3));
        Check((drive.DriveType == DriveType.Fixed || drive.DriveType == DriveType.Removable)
              && drive.DriveFormat == "NTFS", "A local NTFS drive is required.");
        for (var dir = Directory.GetParent(path); dir != null; dir = dir.Parent)
            Plain(dir.FullName, true);
        if (create) Check(!Directory.Exists(path) && !File.Exists(path), "Output already exists.");
        return path;
    }
    static FileStream Open(string path) {
        Plain(path, false);
        var stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read);
        Info info;
        if (GetFileInformationByHandle(stream.SafeFileHandle, out info) && info.links == 1 &&
            (info.attributes & (uint)FileAttributes.ReparsePoint) == 0) return stream;
        stream.Dispose();
        throw new InvalidDataException("A linked or unreadable file was found.");
    }
    static void Verify(string path, string expected, string name, long size = -1) {
        using (var input = Open(path))
        using (var sha = SHA256.Create()) {
            Check((size < 0 || input.Length == size) && Hex(sha.ComputeHash(input)) == expected,
                  "Size or SHA-256 mismatch: " + name);
        }
    }
    static Dictionary<string,string> Manifest(string path, string pin) {
        byte[] bytes;
        using (var input = Open(path))
        using (var reader = new BinaryReader(input)) {
            Check(input.Length > 0 && input.Length <= 2097152, "Invalid manifest length.");
            bytes = reader.ReadBytes((int)input.Length);
        }
        Check(Hash(bytes) == pin.ToLowerInvariant(), "files.json does not match the release.");
        var text = new UTF8Encoding(false, true).GetString(bytes).Trim(' ', '\t', '\n', '\r');
        Check(text.Length >= 2 && text[0] == '{', "Invalid manifest.");
        var rows = new Dictionary<string,string>(StringComparer.Ordinal);
        var fields = new Regex("\\G[ \\r\\n\\t]*\"(SCUM/[A-Za-z0-9._/-]{1,235})\"[ \\r\\n\\t]*:[ \\r\\n\\t]*\"([a-fA-F0-9]{64})\"[ \\r\\n\\t]*([,}])");
        int pos = 1;
        while (true) {
            var match = fields.Match(text, pos);
            Check(match.Success && rows.Count < 4096, "Invalid files.json record.");
            string name = match.Groups[1].Value;
            Check(!name.Contains("..") && !name.Contains("//") && !rows.ContainsKey(name), "Ambiguous manifest path.");
            rows.Add(name, match.Groups[2].Value.ToLowerInvariant());
            pos += match.Length;
            if (match.Groups[3].Value == "}") break;
        }
        Check(pos == text.Length, "Trailing manifest data.");
        var names = new List<string>(rows.Keys);
        names.Sort(StringComparer.Ordinal);
        Check(Hash(Encoding.ASCII.GetBytes(String.Join("\n", names))) == Paths,
              "Unexpected release file set.");
        return rows;
    }
    static string Join(string folder, string rel) {
        string path = Path.Combine(folder, rel.Replace('/', '\\'));
        Check(path.Length < 259, "Use a shorter path.");
        return path;
    }
    static void Walk(string folder, string rel, HashSet<string> dirs, Dictionary<string,string> pending) {
        string here = Join(folder, rel);
        Plain(here, true);
        foreach (string path in Directory.GetFileSystemEntries(here)) {
            var name = rel + "/" + Path.GetFileName(path);
            if (dirs.Contains(name)) Walk(folder, name, dirs, pending);
            else {
                Check(pending.ContainsKey(name), "Unexpected file or directory in package.");
                Verify(path, pending[name], name);
                pending.Remove(name);
            }
        }
    }
    static HashSet<string> Parents(IEnumerable<string> names) {
        var dirs = new HashSet<string>(StringComparer.Ordinal);
        foreach (string name in names) {
            for (int i = name.IndexOf('/'); i >= 0; i = name.IndexOf('/', i+1))
                dirs.Add(name.Substring(0,i));
        }
        return dirs;
    }
    static void Inspect(string folder, string rel, Dictionary<string,string> files, HashSet<string> dirs) {
        var remaining = new Dictionary<string,string>(files);
        Walk(folder, rel, dirs, remaining);
        Check(remaining.Count == 0, "Incomplete package.");
    }
    static void Create(string path) {
        Check(path.Length < 248 && CreateDirectoryW(path, IntPtr.Zero), "Cannot create a new folder. Check permissions, name and path length.");
        Plain(path, true);
    }
    static void Save(string root, string name, string input, byte[] payload, string sha) {
        string path = Join(root,name);
        for (var parent = Directory.GetParent(path); parent != null; parent = parent.Parent)
            Plain(parent.FullName, true);
        using (var output = File.Open(path, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
            if (input == null) output.Write(payload,0,payload.Length);
            else using (var source = Open(input)) source.CopyTo(output);
        }
        Verify(path,sha,name);
    }
    public static void Prepare(string kit, string server, string output, string pin, string host, int port) {
        string root = Local(kit,false);
        Plain(root,true);
        server = Local(server,false);
        output = Local(output,true);
        Check(!output.StartsWith(root+"\\", StringComparison.OrdinalIgnoreCase), "Choose an output outside the kit.");
        Check(String.Equals(Path.GetFileName(server),"SCUMServer.exe",StringComparison.OrdinalIgnoreCase), "Choose SCUMServer.exe.");
        var generated = new Dictionary<string,string>();
        if (port != 0) {
            Check(host != null && host.Length <= 253 && Regex.IsMatch(host, @"\A[A-Za-z0-9.:-]+\z") &&
                  Uri.CheckHostName(host) != UriHostNameType.Unknown, "Provide an IP or DNS name without scheme or port.");
            IPAddress address;
            if (IPAddress.TryParse(host,out address)) {
                Check(!address.Equals(IPAddress.Any) && !address.Equals(IPAddress.IPv6Any),
                      "Use a reachable address for -PanelHost.");
                host = address.ToString();
            } else {
                foreach (var label in host.Split('.'))
                    Check(Regex.IsMatch(label, @"\A[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\z"),
                          "Invalid DNS name.");
            }
            generated.Add(Saved+"panel-link/https.json", "{\"enabled\":true,\"host\":\""+host+
                "\",\"port\":"+port.ToString(CultureInfo.InvariantCulture)+",\"listen\":\"0.0.0.0\"}\n");
        }
        Verify(server,Server,"SCUMServer.exe",130812416);
        var entries = Manifest(Join(root,"files.json"),pin);
        Inspect(root,"SCUM",entries,Parents(entries.Keys));
        string loader = Join(root,"Optional/UE4SS-4.0.0");
        Plain(Join(root,"Optional"),true);
        Plain(loader,true);
        var deps = new Dictionary<string,string>();
        foreach (var pair in Loader) deps.Add("UE4SS-4.0.0/"+pair.Key,pair.Value);
        Inspect(Join(root,"Optional"),"UE4SS-4.0.0",deps,Parents(deps.Keys));
        var sources = new Dictionary<string,string>();
        var hashes = new Dictionary<string,string>();
        foreach (var pair in entries) {
            string target = pair.Key.StartsWith(Win+"Mods/",StringComparison.Ordinal)
                ? Mods + pair.Key.Substring((Win+"Mods/").Length) : pair.Key;
            sources.Add(target,Join(root,pair.Key));
            hashes.Add(target,pair.Value);
        }
        foreach (var pair in Loader) {
            sources.Add(Win+pair.Key,Join(loader,pair.Key));
            hashes.Add(Win+pair.Key,pair.Value);
        }
        long now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        Check(now >= 1798063080L && now <= 4102444800L, "Check the system clock.");
        var id = new byte[16];
        using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(id);
        generated.Add(Saved+"state/installation.id", Hex(id));
        generated.Add(Mods+"MidwayVehicleRecovery/config.txt", "ENABLE_VEHICLE_RECOVERY=1\n");
        generated.Add(Bridge+"native/garage.enabled", "GARAGE-STOCK-1\n");
        generated.Add(Mods+"MidwayVehicleContainer/guard.flag",
            "I_ACCEPT_CONTAINER_GUARD_STOCK_FC5F704C "+now.ToString(CultureInfo.InvariantCulture)+"\n");
        generated.Add(Mods+"MidwayVehicleContainer/enabled.txt", "");
        foreach (var pair in generated) hashes.Add(pair.Key,Hash(Encoding.ASCII.GetBytes(pair.Value)));
        var dirs = Parents(hashes.Keys);
        foreach (string name in new[]{Saved+"state/configs",Saved+"lang",Saved+"logs",
                Bridge+"state",Bridge+"state/animal-hunt",Bridge+"state/animal-hunt/receipts"}) dirs.Add(name);
        foreach (string name in dirs) Check(Join(output,name).Length < 248, "Use a shorter output path.");
        foreach (string name in hashes.Keys) Join(output,name);

        Create(output);
        var ordered = new List<string>(dirs);
        ordered.Sort(StringComparer.Ordinal);
        foreach (string name in ordered) Create(Join(output,name));
        const string activate = Bridge+"enabled.txt";
        const string proxy = Win+"dwmapi.dll";
        foreach (var pair in sources)
            if (pair.Key != activate && pair.Key != proxy)
                Save(output,pair.Key,pair.Value,null,hashes[pair.Key]);
        foreach (var pair in generated)
            Save(output,pair.Key,null,Encoding.ASCII.GetBytes(pair.Value),hashes[pair.Key]);
        foreach (string name in new[]{activate,proxy}) Save(output,name,sources[name],null,hashes[name]);
        Inspect(output,"SCUM",hashes,dirs);
        foreach (string name in dirs) Plain(Join(output,name),true);
    }
}
'@
$typeName = [Guid]::NewGuid().ToString('N')
$type = Add-Type -TypeDefinition ($definition.Replace('__ID__',$typeName)) -Language CSharp -PassThru |
    Where-Object { $_.Name -eq "ScumUpload$typeName" }
if (!$type) { throw 'Cannot load preparation helper.' }
$type::Prepare($KitRoot, $ServerExe, $Output, $manifestPin, $PanelHost, $PanelPort)
Write-Output "Verified for manual upload: $Output\SCUM"
Write-Output 'Keep the server stopped. Transfer all subfolders, including empty ones, in binary mode.'
Write-Output 'Upload Binaries\Win64\dwmapi.dll last. Wait at least one full second before startup.'
