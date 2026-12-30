using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Options;
using ScumNeDjin.Host.Configuration;

namespace ScumNeDjin.Host;

// Serve the two read-only Lua queries on the game server. No endpoint, free-form
// SQL, path, nickname lookup, directory search or write connection is exposed.
internal sealed class PlayerSnapshots(IOptions<PanelOptions> options) : BackgroundService
{
    private const string Inventory = "player_inventory_snapshot", Stats = "player_stats_snapshot";
    private static void Check(bool value)
    {
        if (!value) throw new InvalidDataException("Player snapshot unavailable.");
    }

    private static void Ordinary(string path)
    {
        for (string? p = path; p != null; p = Path.GetDirectoryName(p))
            Check((File.GetAttributes(p) & FileAttributes.ReparsePoint) == 0);
    }

    private static object[] One(SqliteConnection db, string sql, long id, CancellationToken token, string? steam=null)
    {
        token.ThrowIfCancellationRequested();
        using var q = db.CreateCommand();
        q.CommandText = sql + " LIMIT 2";
        q.Parameters.AddWithValue("@id",id);
        if (steam != null) q.Parameters.AddWithValue("@steam",steam);
        using var result = q.ExecuteReader();
        Check(result.Read());
        object[] row = new object[result.FieldCount];
        result.GetValues(row);
        Check(!result.Read());
        token.ThrowIfCancellationRequested();
        return row;
    }

    private static long Number(object value, long min = 0)
    {
        Check(value is long n && n >= min && n <= 9007199254740991L);
        return (long)value;
    }

    private static double Measure(object value)
    {
        double n = value switch { double f => f, long i => i, _ => double.NaN };
        Check(double.IsFinite(n) && n >= 0 && n <= int.MaxValue);
        return n;
    }

    private static object ReadStats(SqliteConnection db,long id,CancellationToken token)
    {
        var optional = One(db,"SELECT count(*) FROM pragma_table_info('survival_stats') WHERE name='deaths' AND @id>0",id,token);
        var r = One(db, "SELECT kills,prisoner_kills,puppets_killed,animals_killed,headshots,minutes_survived," +
            (Number(optional[0]) == 1 ? "deaths" : "NULL") + " FROM survival_stats WHERE user_profile_id=@id",id,token);
        return new { kills=Number(r[0]), prisonerKills=Number(r[1]), puppetsKilled=Number(r[2]),
            animalsKilled=Number(r[3]), headshots=Number(r[4]), minutesSurvived=Measure(r[5]),
            deaths=r[6] is DBNull ? (long?)null : Number(r[6]) };
    }

    // Same root and slot semantics as ScumDatabaseReader.ReadInventoryRows:
    // only slot 2 directly under the latest prisoner entity means "hands".
    private static object ReadHands(SqliteConnection db,long prisoner,CancellationToken token)
    {
        var actor = Number(One(db,"SELECT MAX(entity_id) FROM prisoner_entity WHERE prisoner_id=@id",prisoner,token)[0],1);
        var owner = One(db,"SELECT prisoner_id FROM prisoner_entity WHERE entity_id=@id",actor,token);
        Check(Number(owner[0],1) == prisoner);
        var inventory = Number(One(db,"SELECT id FROM entity_component WHERE entity_id=@id AND name='Inventory'",actor,token)[0],1);
        var entry = One(db,"SELECT entity_id,data FROM entity_inventory_component_entry WHERE entity_component_id=@id AND data=2",inventory,token);
        var entity = Number(entry[0],1);
        Check(Number(entry[1]) == 2 && entity != actor);
        var parent = One(db,"SELECT entity_component_id FROM entity_inventory_component_entry WHERE entity_id=@id",entity,token);
        Check(Number(parent[0],1) == inventory);
        var maxColumn = One(db,"SELECT count(*) FROM pragma_table_info('item_entity') WHERE name='max_health' AND @id>0",entity,token);
        var item = One(db,"SELECT e.class,i.health," + (Number(maxColumn[0]) == 1 ? "i.max_health" : "NULL") +
            " FROM entity e JOIN item_entity i ON i.entity_id=e.id WHERE e.id=@id",entity,token);
        var raw = (string)item[0];
        Check(raw.Length is > 0 and <= 512 && !raw.Any(c => c == '"' || char.IsControl(c)));
        var name = raw.Trim().Replace("_ES","",StringComparison.OrdinalIgnoreCase);
        name = name[(name.LastIndexOfAny(new[]{'/','\\','.'}) + 1)..];
        if (name.EndsWith("_C",StringComparison.OrdinalIgnoreCase)) name = name[..^2];
        Check(Regex.IsMatch(name,@"\A[A-Za-z0-9_-]{1,160}\z"));
        var health = Measure(item[1]);
        var max = item[2] is DBNull ? (double?)null : Measure(item[2]);
        Check(health > 0 && (health <= 100 || max is > 0) && (!max.HasValue || max >= health));
        return new { rows=new[]{new { entityId=entity, slotKind="hands", itemClass=raw, itemId=name, health, maxHealth=max }} };
    }

    private static object ReadDb(string path,string command,string steam,long profile,CancellationToken token)
    {
        Ordinary(path);
        using var db = new SqliteConnection(new SqliteConnectionStringBuilder {
            DataSource=path, Mode=SqliteOpenMode.ReadOnly, Cache=SqliteCacheMode.Private, Pooling=false, DefaultTimeout=1
        }.ToString());
        db.Open();
        using var cancel = token.Register(() => SQLitePCL.raw.sqlite3_interrupt(db.Handle!));
        using var setup = db.CreateCommand();
        setup.CommandText = "PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; BEGIN DEFERRED;";
        setup.ExecuteNonQuery();
        try
        {
            // Reject ambiguous profiles, including IDs resolved by a stale session.
            var who = One(db, "SELECT id,user_id," + (command == Inventory ? "prisoner_id" : "NULL") +
                " FROM user_profile WHERE id=@id OR user_id=@steam",profile,token,steam);
            Check(who[0] is long id && id == profile && who[1] is string user && user == steam);
            if (command == Stats) return ReadStats(db,profile,token);
            var prisoner = Number(who[2],1);
            var binding = One(db,"SELECT id FROM user_profile WHERE prisoner_id=@id",prisoner,token);
            Check(binding[0] is long owner && owner == profile);
            return ReadHands(db,prisoner,token);
        }
        finally
        {
            setup.CommandText = "ROLLBACK";
            setup.ExecuteNonQuery();
        }
    }

    private static string Field(JsonElement obj,string key) => obj.GetProperty(key).GetString() ?? "";
    private static byte[] ReadRequest(string path)
    {
        Ordinary(path);
        using var input = new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete);
        Check(input.Length is > 0 and <= 1024);
        var bytes = new byte[(int)input.Length];
        input.ReadExactly(bytes);
        Check(input.ReadByte() == -1);
        return bytes;
    }

    private string? previous;
    private (DateTime modified,long size) last;
    private void Poll(CancellationToken stopping)
    {
        var settings = options.Value;
        var state = Path.Combine(settings.RuntimeDataRoot,"state");
        var request = Path.Combine(state,"native-http-command.json");
        var result = Path.Combine(state,"native-http-result.json");
        var source = new FileInfo(request);
        if (!source.Exists) { last = default; return; }
        var stamp = (source.LastWriteTimeUtc,source.Length);
        if (stamp == last || File.Exists(result)) return;
        var payload = ReadRequest(request);
        last = stamp;
        using var doc = JsonDocument.Parse(payload,new JsonDocumentOptions { MaxDepth=3 });
        var root = doc.RootElement;
        var id = Field(root,"id");
        var command = Field(root,"command");
        if (command is not Inventory and not Stats || id == previous ||
            !Regex.IsMatch(id,@"\Aplayerdb-[0-9]{10}-[0-9]{1,20}-[0-9]{1,16}\z")) return;
        previous = id;
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        if (now-long.Parse(id.AsSpan(9,10),CultureInfo.InvariantCulture) is < 0 or > 12) return;
        var success = false;
        string steam = "", profile = "";
        object? data = null;
        try
        {
            Check(root.EnumerateObject().Count()==3);
            var body = root.GetProperty("payload");
            Check(body.EnumerateObject().Count()==2);
            steam = Field(body,"steamId");
            profile = Field(body,"profileId");
            Check(Regex.IsMatch(steam,@"\A7656119[0-9]{10}\z") && Regex.IsMatch(profile,@"\A[1-9][0-9]{0,18}\z"));
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stopping);
            timeout.CancelAfter(850);
            data = ReadDb(settings.DatabasePath,command,steam,long.Parse(profile,CultureInfo.InvariantCulture),timeout.Token);
            timeout.Token.ThrowIfCancellationRequested();
            success = true;
        }
        catch (Exception) { data = null; }
        stopping.ThrowIfCancellationRequested();
        var reply = success
            ? JsonSerializer.SerializeToUtf8Bytes(new { id, command, ok=true, steamId=steam, profileId=profile, data })
            : JsonSerializer.SerializeToUtf8Bytes(new { id, command, ok=false, message="Player snapshot unavailable." });
        var tmp = Path.Combine(state,"playerdb-"+Guid.NewGuid().ToString("N")+".tmp");
        var file = new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None);
        try
        {
            using (file) file.Write(reply);
            if (payload.AsSpan().SequenceEqual(ReadRequest(request)) && !stopping.IsCancellationRequested)
                File.Move(tmp,result,false);
        }
        finally { File.Delete(tmp); }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            await Task.Delay(100,stoppingToken);
            try { Poll(stoppingToken); }
            catch (Exception) { /* Busy, malformed or superseded request. Lua has its own deadline. */ }
        }
    }
}
