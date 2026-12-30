using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;
using ScumWarden.Server.Configuration;

namespace ScumWarden.Server.Services;

internal sealed partial class StoreHost
{
    private static string One(JsonElement obj,params string[] names)
    {
        var values = names.Select(k => Text(obj,k)).Where(s => s != "").Distinct().ToArray();
        Require(values.Length <= 1);
        return values.FirstOrDefault() ?? "";
    }
    private static bool Contains(string value,string part) => part != "" && value.Contains(part,StringComparison.OrdinalIgnoreCase);
    private static bool Match(JsonElement r,bool gs,string order,string product,string title,string hint)
    {
        if (gs)
        {
            var id = One(r,"MatchBucketId","MatchId");
            var sku = One(r,"MatchProductId","MatchItemId","MatchObjectId");
            if (id != "" || sku != "") return (id == "" || order == id) &&
                (sku == "" || product.Equals(sku,StringComparison.OrdinalIgnoreCase));
            return Contains(title,Text(r,"MatchTitleContains")) || Contains(hint,Text(r,"MatchCommandContains"));
        }
        return product != "" && product == Text(r,"MatchOfferId") ||
               hint != "" && hint.Equals(Text(r,"MatchItemId","MatchObjectId"),StringComparison.OrdinalIgnoreCase) ||
               Contains(title,Text(r,"MatchTitleContains"));
    }

    private static string Fingerprint(Settings s,string order,string steam,string product,string mode,
                                      int quantity,int? amount,string? items,string? vehicle,int? days,string? tier,string? reward)
    {
        // Keep this byte-for-byte identical to settlement._key (including Python's JSON separators).
        if (s.GS)
        {
            string value = string.Join("\n","gamestores-v1",s.Project,s.Server,order,steam,product,
                mode,amount?.ToString(CultureInfo.InvariantCulture) ?? "",items ?? "",vehicle ?? "");
            if (mode == "vip") value += "\n"+days!.Value.ToString(CultureInfo.InvariantCulture)+"\n"+tier;
            if (reward != null) value += "\n"+reward;
            return Hash(value);
        }
        var fields = new SortedDictionary<string,object?>(StringComparer.Ordinal)
        {
            ["operationId"]=order,["steamId"]=steam,["offerId"]=product,["mode"]=mode,["quantity"]=quantity,
            ["amount"]=amount,["vehicleId"]=vehicle,["itemsSpec"]=items,["claim"]=Flag(s.Config,"UseClaimInsteadOfSuccess")
        };
        if (mode == "vip") { fields["durationDays"]=days; fields["tier"]=tier; }
        if (reward != null) fields["reward"]=reward;
        return Hash("{"+string.Join(", ",fields.Select(p => "\""+p.Key+"\": "+JsonSerializer.Serialize(p.Value)))+"}");
    }

    // Character changes can be sent only through the game's fixed reward
    // dispatcher. A transport receipt is never evidence of their final effect.
    private static string? CharacterReward(JsonElement rule,string mode)
    {
        static int Value(JsonElement r,string name,int min,int max) =>
            Field(r,name).ValueKind == JsonValueKind.Number && Field(r,name).TryGetInt32(out int n) &&
            n >= min && n <= max ? n : -1;
        if (mode == "cargodropplayer") return "cargodropplayer|1";
        if (mode is "fame" or "setfame")
        {
            int amount = Value(rule,"Amount",1,int.MaxValue);
            return amount < 0 ? null : mode+"|"+amount.ToString(CultureInfo.InvariantCulture);
        }
        if (mode == "attributes")
        {
            int[] stats = [Value(rule,"Strength",1,8),Value(rule,"Constitution",1,5),
                           Value(rule,"Dexterity",1,5),Value(rule,"Intelligence",1,5)];
            return stats.Contains(-1) ? null : mode+"|"+string.Join("|",stats);
        }
        int level = Value(rule,"SkillLevel",1,4), xp = Value(rule,"SkillExperience",0,int.MaxValue);
        if (level < 0 || xp < 0) return null;
        var values = FormattableString.Invariant($"|{level}|{xp}");
        if (mode == "allskills") return mode+values;
        if (mode != "skill" || Field(rule,"SkillName").ValueKind != JsonValueKind.String) return null;
        var skill = Str(rule,"SkillName");
        if (skill.Equals("melee weapons",StringComparison.OrdinalIgnoreCase)) skill = "meleeweapons";
        if (!Regex.IsMatch(skill,@"\A[A-Za-z][A-Za-z0-9_]{0,47}\z")) return null;
        return "skill|"+skill.ToLowerInvariant()+values;
    }

    private static Order? Project(Settings s,JsonElement item,string buyer,string name,HashSet<string> ids)
    {
        Require(item.ValueKind == JsonValueKind.Object);
        var order = s.GS ? One(item,"id","bucket_id","bucketId") : One(item,"operation_id","id","operationId");
        Require(Digits(order) && ids.Count < 499 && ids.Add(order));
        string product, title, hint;
        int quantity = 1;
        bool eligible = true;
        if (s.GS)
        {
            Context(item,s,buyer);
            Require(No(Field(item,"gived")) && No(Field(item,"delivered")));
            product = One(item,"item_id","itemId","product_id","productId");
            Require(product == "" || Regex.IsMatch(product,@"\A[A-Za-z0-9_.:-]{1,128}\z"));
            title = One(item,"name","title");
            hint = One(item,"command","commands");
            if (hint == "") hint = One(Field(item,"data"),"command","commands");
        }
        else
        {
            var offer = Field(item,"offer");
            var user = Field(item,"user");
            product = One(item,"offer_id","goods_id","product_id","offerId","productId");
            if (product == "") product = One(offer,"id","offer_id","offerId");
            title = Text(item,"title","name","offer_title","product_name","goods_name","offerTitle","productName");
            if (title == "") title = Text(offer,"title","name");
            hint = Text(item,"item","item_id","itemId","asset","asset_id","assetId");
            if (hint == "") hint = Text(offer,"item","item_id","itemId","asset","asset_id","assetId");
            name = Text(item,"recipient","recipientName","target","player","nickname","player_name","playerName","username");
            if (name == "") name = Text(user,"name","nickname","username","display_name","displayName");
            string[] identity = ["steam_id","steamId","steam64","steam_id64","steamId64","user_steam_id","userSteamId"];
            buyer = One(item,identity);
            if (buyer == "") buyer = One(user,identity);
            var count = One(item,"quantity","qty","count","buy_count","set_count");
            if (count != "") quantity = Positive(count);
            var filter = Text(s.Config,"DeliveryFilter").ToLowerInvariant();
            eligible = s.Server != "0" && Steam(buyer) && Digits(product) &&
                Same(item,order,"id","operation_id","operationId") && Same(item,buyer,identity) && Same(user,buyer,identity) &&
                Text(item,"server_id") == s.Server && Same(item,s.Server,"serverId") &&
                Same(item,s.Project,"project_id","projectId","shop_id","shopId") &&
                Same(item,product,"offer_id","goods_id","product_id","offerId","productId") &&
                Same(offer,product,"id","offer_id","offerId") && offer.ValueKind is JsonValueKind.Object or JsonValueKind.Undefined &&
                Same(item,quantity.ToString(CultureInfo.InvariantCulture),"quantity","qty","count","buy_count","set_count") &&
                Text(item,"status") == "pending" && Text(item,"type") == "shop" &&
                Field(item,"claimed").ValueKind is JsonValueKind.False or JsonValueKind.Number or JsonValueKind.String &&
                No(Field(item,"claimed")) && Field(item,"claimed").ToString() != "" && No(Field(item,"delivered")) &&
                (filter is not ("api" or "online" or "admin") || Text(item,"delivery").ToLowerInvariant() == filter) &&
                !Regex.Matches(name,@"\b[0-9]{17}\b").Any(m => m.Value != buyer);
        }
        var rules = Field(s.Config,"Rules").EnumerateArray().Where(r => Flag(r,"Enabled",true) &&
            Match(r,s.GS,order,product,title,hint)).ToList();
        if (s.GS && rules.Count == 0 && Flag(s.Config,"AllowDirectItemIdDelivery"))
        {
            var n = One(item,"amount","quantity","count");
            rules.Add(JsonSerializer.SerializeToElement(new {DeliveryMode="item",ItemId=product,
                Quantity=n == "" ? 1 : Positive(n,100)}));
        }
        if (rules.Count != 1) return null;
        var rule = rules[0];
        if (!s.GS && Text(rule,"MatchOfferId") != product) eligible = false;
        int? amount = null, days = null;
        string? items = null, vehicle = null, tier = null, reward = null;
        var mode = (s.GS ? One(rule,"DeliveryMode","Mode") : Text(rule,"DeliveryMode")).ToLowerInvariant();
        mode = mode switch {
            "famepoint" or "famepoints" or "changefame" or "changefamepoints" => "fame",
            "setfamepoints" => "setfame",
            "setskill" => "skill",
            "allskill" or "skills" or "skillpack" or "skillspack" => "allskills",
            "attribute" or "stats" => "attributes",
            "cargodrop" or "airdrop" or "scheduledcargodrop" => "cargodropplayer",
            _ => mode
        };
        if (s.GS && mode is "currency" or "balance") mode = "money";
        if (s.GS && mode == "spawnvehicle") mode = "vehicle";
        if (mode is "fame" or "setfame" or "skill" or "allskills" or "attributes" or "cargodropplayer")
        {
            if (quantity != 1 || Has(rule,"CommandTemplate") && Str(rule,"CommandTemplate") != "" ||
                (reward = CharacterReward(rule,mode)) == null) return null;
        }
        else if (mode is "vip" or "vipprivilege" or "vipprivileges" or "subscription")
        {
            mode = "vip";
            if (quantity != 1 || Field(rule,"Tier").ValueKind != JsonValueKind.String ||
                Field(rule,"DurationDays").ValueKind != JsonValueKind.Number ||
                !Field(rule,"DurationDays").TryGetInt32(out int period) || period is <1 or >3650) return null;
            tier = Str(rule,"Tier");
            if (tier.Contains("..") || !Regex.IsMatch(tier,@"\A[A-Za-z0-9_.-]{1,48}\z")) return null;
            days = period;
        }
        else if (mode is "money" or "gold")
        {
            amount = Number(rule,"Amount");
            if (amount <= 0 || quantity != 1) return null;
        }
        else if (mode == "vehicle")
        {
            var raw = s.GS ? One(rule,"VehicleAsset","VehicleId") : Text(rule,"VehicleAsset");
            if (!Regex.IsMatch(raw,@"\A(?:Vehicle:)?[A-Za-z0-9_]{1,96}\z") || quantity != 1) return null;
            vehicle = VehicleCatalog.NormalizeVehicleId(raw);
            if (!Regex.IsMatch(vehicle,@"\A[A-Za-z0-9_]{1,96}\z")) return null;
        }
        else if (mode is "item" or "items" or "spawnitem")
        {
            mode = "item";
            var entries = Has(rule,"Items") ? Field(rule,"Items").EnumerateArray().ToArray() : [];
            if (entries.Length > 100 || quantity > 100 || quantity != 1 && (entries.Length != 0 || Has(rule,"Quantity"))) return null;
            if (entries.Length == 0) entries = [JsonSerializer.SerializeToElement(new {
                ItemId = Str(rule,"ItemId"), Quantity = Number(rule,"Quantity",quantity,100) })];
            var parts = new List<string>();
            foreach (var part in entries)
            {
                var id = Str(part,"ItemId");
                if (part.EnumerateObject().Count() != 2 || id.Contains("..") ||
                    !Regex.IsMatch(id,@"\A(?=.*[A-Za-z])[A-Za-z0-9_.-]{1,192}\z")) return null;
                int n = Positive(Text(part,"Quantity"),100);
                if (s.GS && Field(part,"Quantity").ValueKind != JsonValueKind.Number) return null;
                if (parts.Count == 0) quantity = n;
                parts.Add($"{id}|{n}");
            }
            items = string.Join(";",parts);
        }
        else return null;
        string spec = Fingerprint(s,order,buyer,product,mode,quantity,amount,items,vehicle,days,tier,reward);
        return new(order,buyer,product,title,name,mode,quantity,amount,items,vehicle,days,tier,reward,eligible,spec);
    }

    private async Task<Preview> FetchAsync(Settings s,string steam,string runtime,JsonElement[]? known,CancellationToken token)
    {
        var rows = new List<Order>();
        var skipped = new List<object>();
        var ids = new HashSet<string>();
        int size = 0;
        void Add(JsonElement root,string buyer,string name)
        {
            foreach (var item in Collection(root,s.GS))
            {
                var row = Project(s,item,buyer,name,ids);
                if (steam != "" && row?.steamId != steam) continue;
                if (row is null)
                {
                    if (skipped.Count < 10)
                    {
                        var id = s.GS ? One(item,"id","bucket_id","bucketId") : One(item,"operation_id","id","operationId");
                        Require(!id.Contains(s.Secret,StringComparison.Ordinal));
                        skipped.Add(new {operationId=id,reason="Проверьте соответствие товара единственному правилу и состав выдачи."});
                    }
                    continue;
                }
                var text = JsonSerializer.Serialize(row);
                size += Encoding.UTF8.GetByteCount(text)+2;
                Require(size <= 4*1024*1024 && !text.Contains(s.Secret,StringComparison.Ordinal)
                    && !text.Contains(Uri.EscapeDataString(s.Secret),StringComparison.Ordinal));
                rows.Add(row);
            }
        }
        if (!s.GS) Add(await Request(s,"","",token),"","");
        else
        {
            var players = known ?? await Players(token);
            if (steam != "")
            {
                players = players.Where(p => Str(p,"steamId") == steam && Str(p,"runtimeKey") == runtime).ToArray();
                if (players.Length != 1) throw new Rejected("Игрок не найден в текущем сеансе.");
            }
            var max = Number(s.Config,"SyncMaxConcurrency",4,8);
            var seconds = Number(s.Config,"HttpTimeoutSeconds",20,20);
            Require(seconds > 0 && max > 0);
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
            timeout.CancelAfter(TimeSpan.FromSeconds(seconds));
            foreach (var batch in players.Chunk(max))
            {
                var loads = await Task.WhenAll(batch.Select(p => Request(s,Str(p,"steamId"),"",timeout.Token)));
                for (int i=0;i<batch.Length;i++) Add(loads[i],Str(batch[i],"steamId"),Text(batch[i],"name"));
            }
        }
        return new(s.Revision,rows,DateTimeOffset.UtcNow,ids.Count,skipped);
    }
}
