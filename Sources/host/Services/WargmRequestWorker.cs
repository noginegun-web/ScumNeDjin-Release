using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;
using ScumNeDjin.Host.Configuration;

namespace ScumNeDjin.Host.Services;

internal sealed class MissingStoreReceipt : Exception { }

internal interface IStoreBridge
{
    Task<JsonElement> SendAsync(string command, object arguments, CancellationToken token, string? ticket = null);
    Task<IAsyncDisposable?> LeaseAsync(CancellationToken token);
}

internal sealed class StoreBridge(IOptions<PanelOptions> options) : IStoreBridge
{
    private readonly string path = options.Value.BridgePath;

    public Task<IAsyncDisposable?> LeaseAsync(CancellationToken token) =>
        FileBridgeExecutor.StoreLeaseAsync(path,token);

    private JsonElement Read(string file, int maximum)
    {
        var source = Path.Combine(path,file);
        if (!File.Exists(source)) return default;
        StoreHost.Require(!File.GetAttributes(source).HasFlag(FileAttributes.ReparsePoint));
        using var stream = new FileStream(source,FileMode.Open,FileAccess.Read,FileShare.ReadWrite | FileShare.Delete);
        StoreHost.Require(stream.Length > 0 && stream.Length <= maximum);
        var raw = new byte[stream.Length];
        stream.ReadExactly(raw);
        return StoreHost.Parse(raw);
    }

    public async Task<JsonElement> SendAsync(string command,object arguments,CancellationToken token,string? ticket = null)
    {
        bool managed = ticket != null;
        StoreHost.Require(managed ? command == "community_action" : command is "players_snapshot" or "shop_journal");
        var heartbeat = Read("heartbeat.json",2048);
        var age = DateTimeOffset.UtcNow - StoreHost.Field(heartbeat,"utc").GetDateTimeOffset();
        StoreHost.Require(StoreHost.Text(heartbeat,"bridge") == "ScumNeDjinBridge" && age.TotalSeconds is >= -3 and <= 12);
        var id = ticket ?? Guid.NewGuid().ToString("N");
        int timeoutMs = managed ? 30000 : 15000;
        var packet = JsonSerializer.SerializeToUtf8Bytes(new {id,command,args=arguments,createdUtc=DateTimeOffset.UtcNow,timeoutMs});
        StoreHost.Require(packet.Length <= 65536 && Regex.IsMatch(id,@"\A[a-f0-9]{32}\z"));
        var dest = Path.Combine(path,managed ? "managed-command.json" : "command.json");
        var tmp = Path.Combine(path,id + ".tmp");
        bool Ready() => !File.Exists(dest) && (managed || !File.Exists(Path.Combine(path,"claimed.json")));
        StoreHost.Require(Ready());
        using (var stream = new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None))
        {
            stream.Write(packet);
            stream.Flush(true);
        }
        try
        {
            token.ThrowIfCancellationRequested();
            StoreHost.Require(Ready());
            File.Move(tmp,dest,false);
        }
        finally { File.Delete(tmp); }
        var watch = Stopwatch.StartNew();
        while (watch.ElapsedMilliseconds <= timeoutMs + 1000)
        {
            await Task.Delay(100,token);
            JsonElement reply;
            try { reply = Read(managed ? "managed-result.json" : "result.json",2097152); }
            catch (Exception e) when (e is IOException or JsonException) { continue; }
            if (StoreHost.Text(reply,"id") != id) continue;
            if (command == "shop_journal" && StoreHost.Text(reply,"command") == command &&
                StoreHost.Field(reply,"ok").ValueKind == JsonValueKind.False &&
                StoreHost.Text(reply,"outcome") == "review") throw new MissingStoreReceipt();
            var expected = managed ? (StoreHost.Text(JsonSerializer.SerializeToElement(arguments),"action") == "batch"
                                         ? "deliver_items_batch" : "spawn_vehicle") : command;
            StoreHost.Require(StoreHost.Text(reply,"command") == expected &&
                StoreHost.Field(reply,"ok").ValueKind == JsonValueKind.True &&
                (!managed || StoreHost.Text(reply,"source") == "ue4ss"));
            // Never remove managed-result.json here. The game must read and bind it itself.
            return StoreHost.Field(reply,"data");
        }
        throw new TimeoutException();
    }
}

internal sealed partial class StoreHost
{
    private async Task<JsonElement[]> Players(CancellationToken token)
    {
        var snapshot = await bridge.SendAsync("players_snapshot",new {},token);
        var players = Field(snapshot,"players").EnumerateArray().ToArray();
        Require(Text(snapshot,"source") == "ue4ss-live" && Flag(snapshot,"runtimeReady") &&
            Flag(snapshot,"runtimeConfirmed") && Number(snapshot,"count",-1,512) == players.Length &&
            (players.Length > 0 || Flag(snapshot,"safeZeroPlayersProof")));
        var ids = new HashSet<string>();
        foreach (var p in players) Require(Steam(Str(p,"steamId")) && ids.Add(Str(p,"steamId")));
        return players;
    }

    private async Task<Stage> Step(Settings s,Order row,string action,object? extra,CancellationToken token)
    {
        var args = new Dictionary<string,object> {
            ["order"]=row.operationId, ["project"]=s.Project, ["server"]=s.Server,
            ["mode"]=row.mode, ["steamId"]=row.steamId, ["spec"]=row.spec, ["action"]=action
        };
        if (s.GS) args.Add("provider","gamestores");
        var fields = JsonSerializer.SerializeToElement(extra);
        if (extra != null) foreach(var field in fields.EnumerateObject()) args.Add(field.Name,field.Value);
        var data = await bridge.SendAsync("shop_journal",args,token);
        Require(Str(data,"order") == row.operationId && Str(data,"spec") == row.spec &&
            (s.GS ? Str(data,"provider") == "gamestores" : !Has(data,"provider")));
        var stage = Str(data,"stage");
        var ticket = stage == "new" ? "" : Str(data,"ticket");
        bool changed = Field(data,"changed").GetBoolean(), review = Field(data,"needsReview").GetBoolean();
        Require(stage is "new" or "reserved" or "issued" or "confirming" or "confirmed");
        Require(stage == "new" || Ticket(ticket));
        if (changed) Require(action != "status" && stage != "new" && ticket == Str(fields,"ticket"));
        Require(review == (row.Manual && stage is "issued" or "confirming" or "confirmed"));
        if (row.reward != null && stage != "new")
            Require(Str(data,"reward") == row.reward);
        if (row.mode == "vip" && stage is "issued" or "confirming" or "confirmed")
            Require(Str(data,"tier") == row.tier && Field(data,"durationDays").GetInt32() == row.durationDays &&
                Field(data,"expiresAt").GetInt64() > 0);
        return new(stage,ticket,changed,review);
    }

    private async Task<Stage> Issue(Settings s,Order row,string claimedRuntime,string claimedProfile,bool process,CancellationToken token)
    {
        var player = (await Players(token)).SingleOrDefault(p => Str(p,"steamId") == row.steamId);
        if (player.ValueKind != JsonValueKind.Object ||
            Flag(s.Config,"RequireRecipientName") && (row.recipientName == "" || row.recipientName != Text(player,"name")))
            return new("offline","",false,false);
        var runtimeKey = Str(player,"runtimeKey");
        var profileId = Str(player,"profileId");
        Require(!string.IsNullOrWhiteSpace(runtimeKey) && Encoding.UTF8.GetByteCount(runtimeKey) <= 512 &&
            !runtimeKey.Any(c => c is '"' or '\\' or '\u2028' or '\u2029' || char.IsControl(c)) &&
            (claimedRuntime == "" || runtimeKey == claimedRuntime && profileId == claimedProfile) &&
            Digits(profileId) && profileId.Length <= 19);
        var ticket = Guid.NewGuid().ToString("N");
        object fields,request;
        if (row.reward != null)
        {
            Current(s);
            var result = await Step(s,row,"begin",new {ticket,profileId,runtimeKey,row.reward},token);
            if (result.Changed) Require(result.Status is "issued" or "reserved");
            return result;
        }
        if (row.mode == "vip")
        {
            Current(s);
            var vip = await Step(s,row,"begin",new {ticket,profileId,runtimeKey,row.durationDays,row.tier},token);
            if (vip.Changed) Require(vip.Status is "issued" or "reserved");
            return vip;
        }
        if (row.mode is "money" or "gold")
        {
            if (process) await WatchPayment(s,row,ticket);
            Current(s);
            var paid = await Step(s,row,"begin",new {ticket,profileId,runtimeKey,row.amount},token);
            if (paid.Changed) Require(paid.Status is "issued" or "reserved");
            return paid;
        }
        if (row.mode == "item")
        {
            var items = row.itemsSpec!.Split(';').Select(part => part.Split('|'))
                .Select(p => new {itemId=p[0],quantity=Positive(p[1],100)}).ToArray();
            fields = new {ticket,runtimeKey,profileId,lines=items.Length,quantity=items.Sum(i => i.quantity)};
            request = new {action="batch",row.steamId,runtimeKey,profileId,items};
        }
        else
        {
            Require(row.mode == "vehicle");
            fields = new {ticket,runtimeKey,profileId,row.vehicleId};
            request = new {action="vehicle",row.steamId,runtimeKey,profileId,row.vehicleId};
        }
        await using var lease = await bridge.LeaseAsync(token);
        if (lease == null) return new("waiting","",false,false);
        Current(s);
        var reserved = await Step(s,row,"begin",fields,token);
        if (!reserved.Changed) return reserved;
        Require(reserved.Status == "reserved");
        Current(s);
        await bridge.SendAsync("community_action",request,token,ticket);
        var issued = await Step(s,row,"receipt",new {ticket},token);
        Require(issued.Ticket == ticket && issued.Status == "issued");
        return issued;
    }
}
