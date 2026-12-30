using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using static ScumNeDjin.Host.Services.StoreHost;

namespace ScumNeDjin.Host.Services;

// Accounting is read-only. Orders and delivery receipts are owned by StoreHost.
internal sealed class WarGMFinance(PluginConfigStore store, IHttpClientFactory clients) : BackgroundService
{
    private const int Interval = 120, Cooldown = 60, Day = 86400;
    private const string StateName = "wargm-finance-v1";
    private readonly object sync = new();
    private readonly IHttpClientFactory http = clients;
    private sealed record Scope(string Shop, string Server, int Offset);
    private sealed class Binding(Scope scope, string key, string revision)
    {
        internal readonly Scope Scope = scope;
        internal readonly string Key = key, Revision = revision;
    }

    private Binding? Settings()
    {
        try
        {
            var cfg = store.GetConfigStrict("wargm-shop");
            if (cfg.ConfigRead.ReadStatus != "ready" || string.IsNullOrEmpty(cfg.ConfigRead.SourceRevision)
                || cfg.Config is not JsonElement raw || raw.ValueKind != JsonValueKind.Object) return null;
            var c = Parse(JsonSerializer.SerializeToUtf8Bytes(raw));
            if (Field(c, "Enabled").ValueKind != JsonValueKind.True) return null;
            var shop = Text(c, "ProjectId");
            var server = Text(c, "WargmServerId");
            var key = Field(c, "ApiKey").GetString();
            if (!Regex.IsMatch(shop, @"\A[1-9][0-9]{0,19}\z") ||
                !Regex.IsMatch(server, @"\A(?:0|[1-9][0-9]{0,19})\z") ||
                key is null or "" or "[REDACTED]" || key.Length > 1024 ||
                key.Any(c => char.IsControl(c) || char.IsWhiteSpace(c))) return null;
            var zone = Field(c, "FinanceUtcOffsetHours");
            int offset = zone.ValueKind == JsonValueKind.Number && zone.TryGetInt32(out int n)
                && n is >= -12 and <= 14 ? n : 3;
            return new(new(shop, server, offset), key, cfg.ConfigRead.SourceRevision);
        }
        catch (Exception) { return null; }
    }

    // Keep only the fields used for accounting. In particular neither raw API
    // replies nor player identities belong in the persisted or HTTP projection.
    private sealed record Money(long? rub,
        [property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] long? usd);
    private sealed record Balance(long at, Money balancesMinor,
        [property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] Money? holdMinor,
        [property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] Money? inProcessMinor);
    private sealed record Item(string id, string serverId, string offerId, string status, string type,
        string currency, int quantity, long amountMinor, string title);
    private sealed record Report(string date, long at, bool complete, bool rowLimitReached, int invalidRows, Item[] orders);
    private sealed record History(int schema, string shopId, string serverId, int utcOffsetHours,
        long attemptAt, long completedAt, long nextAt, bool collecting, bool balanceError,
        Balance? balance, Balance[] snapshots, Report[] days, string[] failedDates)
    {
        public int intervalSeconds => Interval;
        public int refreshCooldownSeconds => Cooldown;
        public string source => "wargm-api-shared";
        public object commission => new { status = "unverified" };
        public bool refreshRequested { get; init; }
        public bool titlesShortened { get; init; }
        public bool compactHistory { get; init; }
        public string status => completedAt > 0 ? "ready" : "waiting";
        internal bool Matches(Scope scope) => schema == 1 && shopId == scope.Shop &&
            serverId == scope.Server && utcOffsetHours == scope.Offset;
    }

    internal static long Minor(string amount)
    {
        Require(Regex.IsMatch(amount, @"\A[0-9]{1,10}(?:\.[0-9]{1,2})?\z"));
        var parts = amount.Split('.');
        return long.Parse(parts[0], CultureInfo.InvariantCulture) * 100 +
            (parts.Length == 1 ? 0 : int.Parse(parts[1].PadRight(2, '0'), CultureInfo.InvariantCulture));
    }

    private static Money Amounts(JsonElement value)
    {
        if (value.ValueKind is JsonValueKind.Number or JsonValueKind.String && value.ToString() is "0" or "0.00")
            return new(0, 0);
        Require(value.ValueKind == JsonValueKind.Object);
        long? Currency(string name) => value.TryGetProperty(name, out var item) ? Minor(item.ToString()) : null;
        return new(Currency("rub"), Currency("usd"));
    }

    private static Balance Wallet(JsonElement value, long at)
    {
        var balances = Amounts(value.GetProperty("balances"));
        Require(balances.rub != null);
        return new(at, balances, Amounts(value.GetProperty("hold")),
            value.TryGetProperty("in_process", out var pending) ? Amounts(pending) : null);
    }

    private static bool Id(string s) => Regex.IsMatch(s, @"\A[0-9]{1,20}\z");
    private static bool Valid(Item row) =>
        Id(row.id) && Id(row.serverId) && (row.offerId == "" || Id(row.offerId)) &&
        row.status is "success" or "pending" or "delivery" or "canceled" or "error" &&
        row.type is "shop" or "donate" && row.currency is "credit" or "bonus" &&
        row.quantity is >= 1 and <= 999999 && row.amountMinor is >= 0 and <= 999999999999 &&
        row.title.Length <= 1024;

    private static string Title(string title, string key)
    {
        if (title.Contains(key, StringComparison.Ordinal) ||
            title.Contains(Uri.EscapeDataString(key), StringComparison.OrdinalIgnoreCase)) return "";
        if (title.Length <= 1024) return title;
        return title[..(char.IsHighSurrogate(title[1023]) ? 1023 : 1024)];
    }

    private static Report Sales(JsonElement value, string date, long at, string key)
    {
        IEnumerable<JsonElement> rows = value.ValueKind switch
        {
            JsonValueKind.Array => value.EnumerateArray(),
            JsonValueKind.Object => value.EnumerateObject().Select(p => p.Value),
            _ => throw new InvalidDataException()
        };
        int count = 0, invalid = 0;
        var seen = new HashSet<string>();
        var orders = new List<Item>();
        foreach (var row in rows)
        {
            Require(++count <= 500);
            try
            {
                var type = Text(row, "type");
                var qty = type == "shop" && row.TryGetProperty("buy_count", out var quantity)
                    ? quantity.ToString() : "1";
                Require(Regex.IsMatch(qty, @"\A[0-9]{1,6}\z"));
                var item = new Item(Text(row, "id"), Text(row, "server_id"), Text(row, "offer_id"),
                    Text(row, "status"), type, Text(row, "cy"), int.Parse(qty, CultureInfo.InvariantCulture),
                    Minor(Text(row, "amount")), Title(Text(row, "name"), key));
                Require(Valid(item) && seen.Add(item.id));
                orders.Add(item);
            }
            catch (Exception ex) when (ex is InvalidDataException or InvalidOperationException or FormatException)
            {
                invalid++;
            }
        }
        return new(date, at, invalid == 0 && count < 500, count == 500, invalid, orders.ToArray());
    }

    private async Task<JsonElement> Fetch(Binding binding, string? date, CancellationToken token)
    {
        // The only available operations are two fixed GETs. No URI or remote
        // error text may escape this worker, including through HTTP logging.
        var endpoint = date == null ? "balance" : "operations";
        var url = "https://api.wargm.ru/v1.1/shop/" + endpoint + "?client=" +
            Uri.EscapeDataString(binding.Scope.Shop + ":" + binding.Key) + "&numeric_string=true" +
            (date == null ? "" : "&date=" + Uri.EscapeDataString(date));
        using var client = http.CreateClient("store-host");
        client.MaxResponseContentBufferSize = 4 * 1024 * 1024;
        client.Timeout = TimeSpan.FromSeconds(15);
        client.DefaultRequestHeaders.Accept.ParseAdd("application/json");
        using var result = await client.GetAsync(url, token);
        Require((int)result.StatusCode == 200 && !result.Content.Headers.ContentEncoding.Any(x => x != "identity"));
        var root = Parse(await result.Content.ReadAsByteArrayAsync(token));
        Require(root.GetProperty("status").GetString() == "ok");
        var response = root.GetProperty("response");
        if (date != null && Text(response, "msg") == "no operations")
        {
            if (response.TryGetProperty("data", out var empty))
                Require(empty.ValueKind == JsonValueKind.Null ||
                    empty.ValueKind == JsonValueKind.Array && empty.GetArrayLength() == 0 ||
                    empty.ValueKind == JsonValueKind.Object && !empty.EnumerateObject().Any());
            return JsonSerializer.SerializeToElement(Array.Empty<int>());
        }
        return response.GetProperty("data");
    }

    internal Func<long> Now { get; init; } = () => DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    internal Func<CancellationToken, Task> Pause { get; init; } = token => Task.Delay(1100, token);
    private History? current;
    private Scope? requested;
    private int active;

    private static string Date(long now, int offset) =>
        DateTimeOffset.FromUnixTimeSeconds(now + 3600L * offset)
            .ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static bool ValidDate(string value) =>
        DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    // Called with sync held. Never relay an arbitrary object from disk. A
    // different project, server or calendar starts a separate observation.
    private History Load(Binding b)
    {
        var s = b.Scope;
        if (current != null && current.Matches(s)) return current;
        requested = null;
        var now = Now();
        var raw = store.GetStateReadOnly(StateName);
        if (raw.ValueKind == JsonValueKind.Object)
        {
            try
            {
                var h = raw.Deserialize<History>();
                if (h != null && h.Matches(s) && h.attemptAt >= 0 && h.completedAt >= 0 &&
                    h.completedAt <= now && h.attemptAt <= now &&
                    h.days.Length <= 30 && h.days.DistinctBy(d => d.date).Count() == h.days.Length &&
                    h.days.All(d => ValidDate(d.date) && d.at >= 0 && d.at <= now &&
                        d.invalidRows is >= 0 and <= 500 && d.orders.Length <= 500 &&
                        (!d.complete || !d.rowLimitReached && d.invalidRows == 0 && d.orders.Length < 500) &&
                        d.orders.All(o => Valid(o) && Title(o.title, b.Key) == o.title)) &&
                    h.failedDates.Length <= 30 && h.failedDates.All(ValidDate) &&
                    h.snapshots.Length <= 30000 && h.snapshots.All(p => p.at >= 0 && p.at <= now &&
                        p.balancesMinor.rub is >= 0 and <= 999999999999) &&
                    (h.balance == null || h.balance.at >= 0 && h.balance.at <= now &&
                        h.balance.balancesMinor.rub is >= 0 and <= 999999999999))
                    return current = Bounded(h with { collecting = false, refreshRequested = false,
                        nextAt = h.collecting ? 0 : Math.Min(h.nextAt, now + Interval) });
            }
            catch (Exception) { /* Ignore malformed snapshots without echoing their contents. */ }
        }
        return current = new(1, s.Shop, s.Server, s.Offset, 0, 0, 0, false, false, null, [], [], []);
    }

    // The local signed file channel has an 8 MiB reply limit. Keep every
    // amount and operation ID even when a shop uses unusually long titles.
    private static History Bounded(History h)
    {
        const int limit = 7 * 1024 * 1024;
        int size = JsonSerializer.SerializeToUtf8Bytes(h with { days = [] }).Length;
        foreach (var day in h.days)
        {
            size += JsonSerializer.SerializeToUtf8Bytes(day).Length + 1;
            if (size <= limit) continue;
            if (!h.compactHistory)
                return Bounded(h with { compactHistory = true, snapshots = h.snapshots.Select(
                    b => new Balance(b.at,new(b.balancesMinor.rub,null),null,null)).ToArray() });
            var compact = h with {
                titlesShortened = true,
                days = h.days.Select(d => d with {
                    orders = d.orders.Select(o => o.title.Length <= 12 ? o : o with { title = "" }).ToArray()
                }).ToArray()
            };
            Require(JsonSerializer.SerializeToUtf8Bytes(compact).Length <= limit);
            return compact;
        }
        return h;
    }

    public ApiEnvelope Read()
    {
        try
        {
            var b = Settings();
            if (b == null) return ApiEnvelope.Ok(new { schema = 1, status = "waiting", intervalSeconds = Interval });
            lock (sync) return ApiEnvelope.Ok(Load(b) with { refreshRequested = requested == b.Scope });
        }
        catch (Exception) { return ApiEnvelope.Fail("Не удалось прочитать историю WarGM."); }
    }

    public ApiEnvelope Refresh()
    {
        try
        {
            var b = Settings();
            if (b == null) return ApiEnvelope.Fail("Включите магазин WarGM и проверьте настройки.");
            lock (sync)
            {
                var state = Load(b);
                requested = b.Scope;
                return ApiEnvelope.Ok(new { queued = true, state.attemptAt, requestedAt = Now(),
                    cooldownSeconds = Cooldown });
            }
        }
        catch (Exception) { return ApiEnvelope.Fail("Не удалось запланировать обновление WarGM."); }
    }

    private void Check(Binding b, CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        var actual = Settings();
        if (actual == null || actual.Scope != b.Scope || actual.Key != b.Key || actual.Revision != b.Revision)
            throw new InvalidOperationException();
    }

    private async Task<History> Collect(Binding b, History h, CancellationToken token)
    {
        var now = h.attemptAt;
        var samples = h.snapshots.Where(p => p.at >= now - 35 * Day && p.at <= now);
        var balance = h.balance;
        bool balanceError = false;
        Check(b, token);
        try
        {
            balance = Wallet(await Fetch(b, null, token), Now());
            samples = samples.Prepend(balance);
        }
        catch (Exception) when (!token.IsCancellationRequested) { balanceError = true; }

        var dates = Enumerable.Range(0, 30).Select(i => Date(now - i * Day, b.Scope.Offset)).ToArray();
        var days = h.days.Where(d => dates.Contains(d.date)).ToDictionary(d => d.date);
        var failed = h.failedDates.Intersect(dates).ToHashSet();
        var urgent = dates.Where(date => failed.Contains(date) || !days.TryGetValue(date, out var d) ||
            !d.complete || d.orders.Any(o => o.status is "pending" or "delivery"));
        var stale = dates.Skip(2).Where(date => days.TryGetValue(date, out var d) && now - d.at >= Day)
            .OrderBy(date => days[date].at).Take(3);
        var wanted = dates.Take(2).Concat(urgent).Concat(stale).Distinct().ToArray();
        int failures = 0;
        foreach (var date in wanted)
        {
            if (failures >= 3) { failed.Add(date); continue; }
            await Pause(token);
            Check(b, token);
            try
            {
                days[date] = Sales(await Fetch(b, date, token), date, Now(), b.Key);
                failed.Remove(date);
                failures = 0;
            }
            catch (Exception) when (!token.IsCancellationRequested)
            {
                failed.Add(date);
                failures++;
            }
        }
        var completed = Now();
        return Bounded(h with {
            balance = balance, balanceError = balanceError, compactHistory = false,
            snapshots = samples.DistinctBy(p => p.at).OrderBy(p => p.at).TakeLast(30000).ToArray(),
            days = days.Values.OrderBy(d => d.date, StringComparer.Ordinal).ToArray(),
            failedDates = failed.OrderBy(d => d, StringComparer.Ordinal).ToArray(),
            collecting = false, completedAt = completed, nextAt = completed + Interval
        });
    }

    internal async Task MaintainAsync(CancellationToken token)
    {
        if (Interlocked.Exchange(ref active, 1) != 0) return;
        History? draft = null;
        try
        {
            var b = Settings();
            if (b == null)
            {
                lock (sync) { current = null; requested = null; }
                return;
            }
            lock (sync)
            {
                var now = Now();
                var h = Load(b);
                if (now < h.nextAt && (requested != b.Scope || now - h.attemptAt < Cooldown)) return;
                requested = null;
                current = draft = h with { attemptAt = now, collecting = true, nextAt = now + Interval };
            }
            var completed = await Collect(b, draft, token);
            Check(b, token);
            // Commit the entire pass atomically. An interruption leaves the
            // previous complete snapshot in place, not a half-written batch.
            var stored = await store.SetStateAsync(StateName, completed);
            Require(stored.GetProperty("attemptAt").GetInt64() == completed.attemptAt &&
                stored.GetProperty("shopId").GetString() == b.Scope.Shop &&
                stored.GetProperty("serverId").GetString() == b.Scope.Server &&
                stored.GetProperty("utcOffsetHours").GetInt32() == b.Scope.Offset);
            lock (sync) if (ReferenceEquals(current, draft)) current = completed;
        }
        catch (Exception)
        {
            // Neither upstream errors nor authenticated URLs may be logged.
            if (draft != null)
                lock (sync) if (ReferenceEquals(current, draft))
                    current = draft with { collecting = false, balanceError = true,
                        failedDates = draft.days.Select(d => d.date).ToArray() };
        }
        finally { Interlocked.Exchange(ref active, 0); }
    }

    protected override async Task ExecuteAsync(CancellationToken token)
    {
        // Keep disk/network work off the host startup path.
        await Task.Yield();
        while (!token.IsCancellationRequested)
        {
            await MaintainAsync(token);
            await Task.Delay(TimeSpan.FromSeconds(10), token);
        }
    }
}
