using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;
using ScumWarden.Server.Configuration;

namespace ScumWarden.Server.Services;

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
                catch (Exception) { Console.Error.WriteLine("Store log unavailable."); }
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
