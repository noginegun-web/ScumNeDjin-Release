using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;
using ScumNeDjin.Host.Configuration;

namespace ScumNeDjin.Host.Services;

internal sealed class StoreWorker(StoreHost host) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            await Task.Delay(TimeSpan.FromSeconds(1),stoppingToken);
            foreach (var provider in new[]{"gamestores","wargm"})
                await host.PollAsync(provider,stoppingToken);
        }
    }
}

internal sealed partial class StoreHost
{
    private readonly Dictionary<string,DateTimeOffset> next = new();
    // This small watch list is not proof of delivery. It can only request
    // a status check for an existing ticket, never reserve or grant anything.
    private sealed record Payment(string project,string server,string revision,string order,string buyer,
        string mode,string spec,string ticket,string recipient,long started,bool blocked=false);
    private readonly Dictionary<string,List<Payment>> watches = new();
    private readonly Dictionary<string,DateTimeOffset> due = new();
    private static string WatchName(Settings s) => s.Provider+"-payment-watch-v1";

    private List<Payment> Payments(Settings s)
    {
        if (watches.TryGetValue(s.Provider,out var entries)) return entries;
        var saved = store.GetStateReadOnly(WatchName(s));
        Require(saved.ValueKind == JsonValueKind.Array && saved.GetArrayLength() <= 128);
        Validate(saved);
        entries = saved.Deserialize<List<Payment>>()!;
        foreach (var p in entries)
        {
            Require(Digits(p.project) && (p.server == "0" || Digits(p.server)) && Digits(p.order) &&
                Steam(p.buyer) && Ticket(p.ticket) && p.mode is "money" or "gold" && p.started > 0 &&
                new[]{p.revision,p.spec,p.recipient}.All(x => Regex.IsMatch(x,@"\A[a-f0-9]{64}\z")));
        }
        Require(entries.DistinctBy(p => (p.project,p.server,p.order)).Count() == entries.Count);
        return watches[s.Provider] = entries;
    }

    private Payment? FindPayment(Settings s,Order row) => Payments(s).SingleOrDefault(p =>
        p.project == s.Project && p.server == s.Server && p.order == row.operationId);

    private async Task SavePayments(Settings s,List<Payment> entries)
    {
        Require(entries.Count <= 128);
        var stored = await store.SetStateAsync(WatchName(s),entries);
        Require(stored.Deserialize<Payment[]>()!.SequenceEqual(entries));
        watches[s.Provider] = entries;
    }

    private async Task WatchPayment(Settings s,Order row,string ticket)
    {
        // Write the original binding before begin, including the case where
        // Lua reserves the transfer but the call times out before a reply.
        Require(FindPayment(s,row) == null && row.deliveryEligible && Ticket(ticket));
        var entry = new Payment(s.Project,s.Server,Hash(s.Revision),row.operationId,row.steamId,row.mode,
            row.spec,ticket,Hash(row.recipientName),DateTimeOffset.UtcNow.ToUnixTimeSeconds());
        await SavePayments(s,[..Payments(s),entry]);
    }

    private async Task ForgetPayment(Settings s,Payment p)
    {
        await SavePayments(s,Payments(s).Where(item => item != p).ToList());
        due.Remove(p.ticket);
    }

    private async Task CheckPayments(Settings s,DateTimeOffset utc,CancellationToken token)
    {
        var entries = Payments(s);
        var pending = entries.Where(p => !p.blocked && utc >= due.GetValueOrDefault(p.ticket))
            .OrderBy(p => due.GetValueOrDefault(p.ticket)).FirstOrDefault();
        if (pending == null) return;
        var p = pending;
        due[p.ticket] = utc.AddSeconds(5);
        var age = utc.ToUnixTimeSeconds() - p.started;
        string status = "review";
        if (age is >= 0 and <= 900 && p.project == s.Project && p.server == s.Server &&
            p.revision == Hash(s.Revision))
        {
            // Only the fields used by shop_journal/status. No reward amount,
            // player session or executable action is recovered from this file.
            var lookup = new Order(p.order,p.buyer,"","","",p.mode,1,null,null,null,null,null,null,false,p.spec);
            var receipt = await Step(s,lookup,"status",null,token);
            if (receipt.Ticket == p.ticket && receipt.Status == "reserved") return;
            if (receipt.Ticket == p.ticket && receipt.Status == "confirmed") status = "confirmed";
            if (receipt.Ticket == p.ticket && receipt.Status == "issued" && !receipt.Review)
            {
                Current(s);
                // A verified payment can finish after the buyer has left.
                // Read only their basket and never run a new delivery pass.
                var buyer = JsonSerializer.SerializeToElement(new { steamId=p.buyer, name="" });
                var fresh = await FetchAsync(s,"","",s.GS ? [buyer] : null,token);
                var row = fresh.Rows.SingleOrDefault(r => r.operationId == p.order);
                if (row != null && row.deliveryEligible && row.spec == p.spec && row.mode == p.mode &&
                    row.steamId == p.buyer && (s.GS || Hash(row.recipientName) == p.recipient))
                {
                    var result = await SettleIssued(s,row,receipt,"",token);
                    status = result.Status;
                }
            }
        }
        if (status == "confirmed") await ForgetPayment(s,p);
        else
        {
            // A missing or mismatched journal must not turn a possibly paid
            // order back into a fresh grant after the next tick or restart.
            await SavePayments(s,entries.Select(item => item == p ? item with { blocked=true } : item).ToList());
            due.Remove(p.ticket);
        }
        await store.AppendStateAsync(s.Name,new {utc,action="payment-receipt",status,operationId=p.order});
    }

    public async Task PollAsync(string provider,CancellationToken token)
    {
        if (!gate.Wait(0)) return;
        bool started = false;
        string buyer = "";
        long claimAt = 0;
        try
        {
            Settings s;
            try { s = Read(provider); }
            catch (Rejected) { return; }
            var interval = Number(s.Config,"PollIntervalSeconds",0,86400);
            var utc = DateTimeOffset.UtcNow;
            var input = JsonSerializer.SerializeToElement(new {});
            string action;
            if (await store.TryConsumeStateSignalJsonAsync(provider+"-claim-request") is JsonElement claim)
            {
                started = true;
                Validate(claim);
                claimAt = Field(claim,"at").GetInt64();
                Require(Str(claim,"source") == "player-command" && utc.ToUnixTimeSeconds() - claimAt is >= 0 and <= 30);
                var target = Str(claim,"steamId");
                Require(Steam(target));
                buyer = target;
                var profile = Str(claim,"profileId");
                Require(Digits(profile) && profile.Length <= 19);
                input = claim;
                action = "claim";
            }
            else
            {
                // This path is independent of automatic queue delivery and
                // of the provider polling interval (including zero).
                if (Payments(s).Count > 0)
                {
                    started = true;
                    await CheckPayments(s,utc,token);
                    started = false;
                }
                bool requested = await store.TryConsumeStateSignalAsync(provider+"-sync-request");
                bool settle = await store.TryConsumeStateSignalAsync(provider+"-confirm-request");
                if (!requested && !settle && (interval == 0 || utc < next.GetValueOrDefault(provider))) return;
                next[provider] = utc.AddSeconds(Math.Max(interval,5));
                started = true;
                bool canIssue = Flag(s.Config,"AutoDeliverPending") && (!s.GS || !Flag(s.Config,"RequirePlayerClaim",true));
                action = settle ? "confirm-delivered" : canIssue ? "process" : "sync";
                if (settle) await RunAsync(s,"sync",input,token);
            }
            var result = await RunAsync(s,action,input,token);
            if (action == "claim")
            {
                var states = JsonSerializer.SerializeToElement(result).GetProperty("results")
                    .EnumerateArray().Select(p => Str(p,"status")).ToArray();
                int issued = states.Count(v => v == "confirmed");
                int deferred = states.Length - issued;
                await ClaimResult(provider,buyer,claimAt,issued,deferred,false);
            }
            else await store.AppendStateAsync(s.Name,new {utc,action,status="worker-result",result});
        }
        catch (Exception)
        {
            if (started && !token.IsCancellationRequested)
            {
                try
                {
                    if (buyer != "") await ClaimResult(provider,buyer,claimAt,0,0,true);
                    else await store.AppendStateAsync(provider+"-shop",new {utc=DateTimeOffset.UtcNow,status="worker-check-required"});
                }
                catch (Exception) { /* Leave an unavailable log untouched. A journal entry must never be resubmitted. */ }
            }
        }
        finally { gate.Release(); }
    }

    private Task ClaimResult(string provider,string steamId,long at,int issued,int deferred,bool failed)
    {
        var utc=DateTimeOffset.UtcNow;
        var status = failed ? "claim-failed" : deferred > 0 ? "claim-pending" :
            issued > 0 ? "claim-finished" : "claim-empty";
        var message = failed ? "Результат не подтверждён. Попросите администратора проверить заказ." :
            deferred > 0 ? $"Подтверждено покупок — {issued}. Ожидают проверки — {deferred}." :
            issued > 0 ? $"Подтверждено покупок — {issued}." : "Нет доступных покупок для выдачи.";
        return store.AppendStateAsync(provider+"-shop",new {utc,at,steamId,status,issued,deferred,message});
    }
}
