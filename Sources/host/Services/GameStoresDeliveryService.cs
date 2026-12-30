using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;
using ScumNeDjin.Host.Configuration;

namespace ScumNeDjin.Host.Services;

internal sealed partial class StoreHost(PluginConfigStore store, IStoreBridge bridge,
                                              IHttpClientFactory clients)
{
    private readonly SemaphoreSlim gate = new(1, 1);
    private readonly Dictionary<string, Preview> previews = new();
    private readonly Dictionary<string,long> firstSeen = new();
    private sealed record Settings(string Provider, string Project, string Server, string Secret,
                                   JsonElement Config, string Revision)
    {
        public bool GS => Provider == "gamestores";
        public string Name => Provider + "-shop";
    }
    private sealed record Order(string operationId, string steamId, string offerId, string title,
        string recipientName, string mode, int quantity, int? amount, string? itemsSpec,
        string? vehicleId, int? durationDays, string? tier, string? reward, bool deliveryEligible, string spec)
    {
        internal bool Manual => mode == "item" || reward != null;
    }
    private sealed record Preview(string Revision, List<Order> Rows, DateTimeOffset Stamp, int Fetched, List<object> Skipped);
    private sealed record Stage(string Status, string Ticket, bool Changed, bool Review);
    private sealed class Rejected(string message) : Exception(message);

    internal static void Require(bool ok)
    {
        if (!ok) throw new InvalidDataException("Invalid shop data.");
    }

    internal static JsonElement Parse(byte[] raw)
    {
        using var doc = JsonDocument.Parse(raw.AsMemory(raw.AsSpan().StartsWith(Encoding.UTF8.Preamble) ? 3 : 0));
        Validate(doc.RootElement);
        return doc.RootElement.Clone();
    }

    private static void Validate(JsonElement part)
    {
        if (part.ValueKind == JsonValueKind.Array)
            foreach (var child in part.EnumerateArray()) Validate(child);
        if (part.ValueKind != JsonValueKind.Object) return;
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in part.EnumerateObject())
        {
            Require(names.Add(entry.Name));
            Validate(entry.Value);
        }
    }

    internal static JsonElement Field(JsonElement obj, string key) =>
        obj.ValueKind == JsonValueKind.Object
            ? obj.EnumerateObject().FirstOrDefault(p => p.Name.Equals(key, StringComparison.OrdinalIgnoreCase)).Value
            : default;

    private static bool Has(JsonElement obj, string key) => Field(obj,key).ValueKind != JsonValueKind.Undefined;
    private static bool Flag(JsonElement obj, string key, bool fallback = false) =>
        Field(obj,key).ValueKind switch {
            JsonValueKind.True => true, JsonValueKind.False => false,
            JsonValueKind.Undefined => fallback, _ => throw new InvalidDataException()
        };
    private static int Number(JsonElement obj, string key, int fallback = 0, int max = int.MaxValue) {
        if (!Has(obj,key)) return fallback;
        var n = Field(obj,key).GetInt32();
        Require(n >= 0 && n <= max);
        return n;
    }
    internal static string Text(JsonElement obj, params string[] names)
    {
        foreach (var name in names)
        {
            var v = Field(obj,name);
            if (v.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null) continue;
            Require(v.ValueKind is JsonValueKind.String or JsonValueKind.Number);
            string s = v.ToString();
            Require(s.Length <= 4096 && !s.Any(char.IsControl));
            if (s.Length > 0) return s;
        }
        return "";
    }
    private static string Str(JsonElement obj, string name) => Field(obj,name).GetString() ?? "";
    private static bool Digits(string s) => Regex.IsMatch(s, @"\A[1-9][0-9]{0,29}\z");
    private static bool Steam(string s) => Regex.IsMatch(s, @"\A7656119[0-9]{10}\z");
    private static bool Ticket(string s) => Regex.IsMatch(s, @"\A[a-f0-9]{32}\z");
    private static string Hash(string s) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s))).ToLowerInvariant();
    private static int Positive(string s, int max = int.MaxValue)
    {
        Require(Digits(s));
        var n = int.Parse(s, CultureInfo.InvariantCulture);
        Require(n <= max);
        return n;
    }
    private Settings Read(string provider)
    {
        var cfg = store.GetConfigStrict(provider+"-shop");
        if (cfg.ConfigRead.ReadStatus != "ready" || string.IsNullOrEmpty(cfg.ConfigRead.SourceRevision)
            || cfg.Config is not JsonElement o || o.ValueKind != JsonValueKind.Object)
            throw new Rejected("Настройки магазина недоступны.");
        Validate(o);
        if (!Flag(o,"Enabled")) throw new Rejected("Магазин выключен.");
        var gs = provider == "gamestores";
        var project = Text(o,gs ? "ShopId" : "ProjectId");
        var server = Text(o,gs ? "ServerId" : "WargmServerId");
        var secret = Text(o,gs ? "SecretKey" : "ApiKey");
        if (server == "") server = "0";
        Positive(project);
        if (server != "0") Positive(server);
        if (Field(o,gs ? "SecretKey" : "ApiKey").ValueKind != JsonValueKind.String ||
            secret is "" or "[REDACTED]" || secret.Length > 1024 || secret.Any(char.IsWhiteSpace) ||
            Field(o,"Rules").ValueKind != JsonValueKind.Array || Field(o,"Rules").GetArrayLength() > 500 ||
            gs && Flag(o,"AllowUnsafeCommandDelivery") ||
            Flag(o,"EnableLuaWargmClaimFallback") || Flag(o,"EnableLuaClaimFallback"))
            throw new Rejected("Проверьте ключ, правила и резервную выдачу магазина.");
        return new(provider, project, server, secret, o, cfg.ConfigRead.SourceRevision);
    }
    private void Current(Settings s)
    {
        var current = Read(s.Provider);
        if (current.Revision != s.Revision || current.Config.GetRawText() != s.Config.GetRawText())
            throw new Rejected("Настройки изменились. Сверьте журнал и обновите очередь.");
    }

    public async Task<IResult> HandleAsync(string provider, string action, HttpRequest request, CancellationToken token)
    {
        if (!gate.Wait(0)) return Results.Conflict(ApiEnvelope.Fail("Идёт другая операция магазина."));
        try
        {
            if (request.Query.Count > 0 || request.ContentLength > 4096)
                return Results.BadRequest(ApiEnvelope.Fail("Проверьте параметры запроса."));
            var body = JsonSerializer.SerializeToElement(new {});
            if (request.Method == "POST")
            {
                var raw = new byte[4097];
                int n = await request.Body.ReadAtLeastAsync(raw, raw.Length, throwOnEndOfStream:false, cancellationToken:token);
                if (n > 4096) return Results.BadRequest(ApiEnvelope.Fail("Сократите запрос."));
                if (n != 0) body = Parse(raw[..n]);
            }
            return Results.Ok(ApiEnvelope.Ok(await RunAsync(Read(provider),action,body,token)));
        }
        catch (Rejected e) { return Results.Conflict(ApiEnvelope.Fail(e.Message)); }
        catch (Exception)
        {
            return Results.Json(ApiEnvelope.Fail(action is "sync" or "pending"
                ? "Не удалось проверить очередь. Выдача не запускалась."
                : "Результат не подтверждён. Не повторяйте действие. Сверьте журнал и покупки в магазине."),
                statusCode:502);
        }
        finally { gate.Release(); }
    }

    private async Task<object> RunAsync(Settings s, string action, JsonElement body, CancellationToken token)
    {
        Require(body.ValueKind == JsonValueKind.Object);
        var confirm = action == "confirm-delivered";
        var claim = action == "claim";
        var process = claim || action == "process";
        var review = "";
        var ticket = "";
        var steam = "";
        var runtime = "";
        var profile = "";
        JsonElement[]? claimedPlayer = null;
        if (claim)
        {
            steam = Str(body,"steamId");
            runtime = Str(body,"runtimeKey");
            if (!Steam(steam) || runtime.Length is 0 or >512 || !s.GS && !Flag(s.Config,"AutoDeliverPending"))
                throw new Rejected("Для получения покупок нужен текущий сеанс игрока.");
            claimedPlayer = (await Players(token)).Where(p => Str(p,"steamId") == steam &&
                Str(p,"runtimeKey") == runtime).ToArray();
            if (claimedPlayer.Length != 1) throw new Rejected("Игрок не найден в текущем сеансе.");
            profile = Str(claimedPlayer[0],"profileId");
            Require(Digits(profile) && profile.Length <= 19 &&
                    (!Has(body,"profileId") || Str(body,"profileId") == profile));
        }
        else if (body.EnumerateObject().Any())
        {
            if (!confirm || body.EnumerateObject().Count() != 2 || !Digits(review = Str(body,"reviewed"))
                || !Ticket(ticket = Str(body,"ticket")))
                throw new Rejected("Нужны номер покупки и её квитанция.");
        }
        previews.TryGetValue(s.Provider, out var previous);
        if (previous?.Revision != s.Revision) previous = null;
        if (action == "pending")
        {
            if (previous is null) throw new Rejected("Сначала обновите очередь магазина.");
            return new { pending = previous.Rows, syncedUtc = previous.Stamp, previewOnly = true };
        }
        if (!process && action != "sync" && previous is null)
            throw new Rejected("Сначала обновите очередь магазина с текущими настройками.");
        if (!claim && !confirm && action != "sync" && !Flag(s.Config,"AutoDeliverPending"))
            throw new Rejected("Выдача очереди выключена.");
        int delay = Number(s.Config,"DeliveryDelaySeconds",0,86400);
        var limit = Number(s.Config,"AutoDeliveryMaxPerRun",5,100);
        if (claim) limit = Number(s.Config,"ManualClaimMaxPerRun",limit,100);
        Require(limit > 0);
        var watch = Stopwatch.StartNew();
        var known = s.GS && action != "sync" && !process ? previous!.Rows
            .Where(r => review == "" || review == r.operationId).GroupBy(r => r.steamId)
            .Select(g => JsonSerializer.SerializeToElement(new { steamId=g.Key, name=g.First().recipientName })).ToArray() : null;
        var fresh = await FetchAsync(s,steam,runtime,claimedPlayer ?? known,token);
        Current(s);
        long now = Environment.TickCount64;
        if (delay > 0)
        {
            foreach (var key in firstSeen.Where(p => now - p.Value > 172800000L).Select(p => p.Key).ToArray())
                firstSeen.Remove(key);
            foreach (var r in fresh.Rows.Where(r => r.deliveryEligible))
            {
                Require(firstSeen.Count < 4096 || firstSeen.ContainsKey(r.spec));
                firstSeen.TryAdd(r.spec,now);
            }
        }
        if (action == "sync")
        {
            previews[s.Provider] = fresh;
            return new { synced = true, previewOnly = true, syncedUtc = fresh.Stamp, fetched = fresh.Fetched,
                         pending = fresh.Rows.Count, skipped = fresh.Fetched - fresh.Rows.Count, skippedPreview = fresh.Skipped };
        }
        var approved = (process ? fresh : previous!).Rows.Where(r => r.deliveryEligible).ToDictionary(r => r.operationId);
        if (!process && approved.Count == 0) throw new Rejected("Нет проверенных заказов. Сверьте правила и получателей.");
        var results = new List<object>();
        var prompts = new List<object>();
        int processed = 0;
        foreach (var row in fresh.Rows)
        {
            token.ThrowIfCancellationRequested();
            // WarGM returns the project's entire queue. A chat command never acts for another buyer.
            if (claim && row.steamId != steam) continue;
            if (processed >= limit || prompts.Count == 100 || watch.Elapsed.TotalSeconds > 25) break;
            if (!row.deliveryEligible || review != "" && row.operationId != review ||
                !approved.TryGetValue(row.operationId,out var allowed) || allowed.spec != row.spec ||
                allowed.steamId != row.steamId || allowed.recipientName != row.recipientName)
                continue;
            Current(s);
            var rec = await Step(s,row,"status",null,token);
            var status = rec.Status;
            var held = FindPayment(s,row);
            if (held != null && (held.spec != row.spec || held.ticket != rec.Ticket ||
                held.buyer != row.steamId || held.mode != row.mode || held.revision != Hash(s.Revision) ||
                !s.GS && held.recipient != Hash(row.recipientName) || status == "new" || held.blocked && !confirm))
            {
                results.Add(new { row.operationId,status="review" });
                continue;
            }
            if (status == "reserved" && row.mode is "item" or "vehicle")
            {
                // Re-read a late managed receipt with the ORIGINAL ticket. Never re-send the grant.
                try
                {
                    var late = await Step(s,row,"receipt",new {ticket=rec.Ticket},token);
                    Require(late.Ticket == rec.Ticket);
                    rec = late;
                    status = rec.Status;
                }
                catch (MissingStoreReceipt) { }
            }
            if (status == "new" && !confirm)
            {
                if (delay > 0 && now - firstSeen[row.spec] < delay * 1000L) status = "waiting";
                else if (s.GS && new GameStoresDeliveryJournal(store).Inspect(
                    $"gamestores:{s.Project}:{s.Server}:id:{row.operationId}").State != GameStoresJournalState.None)
                    status = "waiting";
                else
                {
                    rec = await Issue(s,row,runtime,profile,process,token);
                    status = rec.Status;
                    if (rec.Changed) processed++;
                }
            }
            if (status == "issued" && (confirm || process))
            {
                if (row.Manual && (review == "" || !rec.Review || ticket != rec.Ticket))
                {
                    if (confirm)
                    {
                        status = "review";
                        if (row.reward != null)
                            prompts.Add(new { order = row.operationId, ticket = rec.Ticket, row.steamId, row.reward });
                        else prompts.Add(new { order = row.operationId, ticket = rec.Ticket, row.steamId, items = row.itemsSpec });
                    }
                }
                else
                {
                    Require(review == "" || row.Manual && review == row.operationId && ticket == rec.Ticket);
                    var done = await SettleIssued(s,row,rec,review,token);
                    status = done.Status;
                    if (done.Changed && !rec.Changed) processed++;
                }
            }
            if (review != "") Require(status == "confirmed" && rec.Ticket == ticket && row.Manual);
            if (status == "confirmed" && FindPayment(s,row) is { } complete && complete.ticket == rec.Ticket)
                await ForgetPayment(s,complete);
            results.Add(new { row.operationId,status });
            if (status == "reserved" && rec.Changed) break;
        }
        if (review != "" && results.Count != 1)
            throw new Rejected("Покупка больше не соответствует проверенной очереди.");
        return new {results,review=prompts,processed,message="Сверьте статусы заказов. Отправка команды не подтверждает получение награды."};
    }

    private async Task<Stage> SettleIssued(Settings s,Order row,Stage rec,string review,CancellationToken token)
    {
        Require(rec.Status == "issued" && Ticket(rec.Ticket));
        Current(s);
        var locked = await Step(s,row,"confirm",new {ticket=rec.Ticket,reviewed=review},token);
        Require(locked.Ticket == rec.Ticket);
        if (!locked.Changed) return locked;
        // Only the transition we just acquired may contact the provider.
        // A lost response leaves "confirming" for manual reconciliation.
        Require(locked.Status == "confirming");
        Current(s);
        await ConfirmAsync(s,row,token);
        var done = await Step(s,row,"complete",new {ticket=rec.Ticket},token);
        Require(done.Ticket == rec.Ticket && done.Status == "confirmed");
        return done with { Changed=true };
    }
}
