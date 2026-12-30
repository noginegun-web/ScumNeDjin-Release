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
    private static bool Same(JsonElement obj,string expected,params string[] names) =>
        names.All(n => !Has(obj,n) || Text(obj,n) == expected);
    private static bool No(JsonElement item) => item.ValueKind is JsonValueKind.False or JsonValueKind.Null or JsonValueKind.Undefined ||
        item.ValueKind is JsonValueKind.String or JsonValueKind.Number && item.ToString() is "0" or "false" or "";

    private async Task<JsonElement> Request(Settings s, string steam, string order, CancellationToken token)
    {
        var query = new Dictionary<string,string>();
        string url;
        if (s.GS)
        {
            url = "https://gamestores.app/api/";
            query["shop_id"] = s.Project;
            query["secret"] = s.Secret;
            query["server"] = s.Server;
            if (order != "") { query["gived"] = "true"; query["id"] = order; }
            else { Require(Steam(steam)); query["items"] = "true"; query["steam_id"] = steam; }
        }
        else
        {
            url = "https://api.wargm.ru/v1.1/shop/";
            query["client"] = s.Project+":"+s.Secret;
            query["numeric_string"] = "true";
            if (s.Server != "0") query["server_id"] = s.Server;
            if (order != "")
            {
                Require(s.Server != "0");
                url += Flag(s.Config,"UseClaimInsteadOfSuccess") ? "operation_claim" : "operation_success";
                query["operation_id"] = order;
            }
            else
            {
                url += "operations";
                query["status"] = "pending";
                query["claimed"] = "0";
                query["type"] = "shop";
                var filter = Text(s.Config,"DeliveryFilter").ToLowerInvariant();
                if (filter is "admin" or "api" or "online") query["delivery"] = filter;
            }
        }
        using var http = clients.CreateClient("store-host");
        using var response = await http.GetAsync(url + "?" + string.Join("&",
            query.Select(p => p.Key+"="+Uri.EscapeDataString(p.Value))),token);
        Require((int)response.StatusCode == 200 && !response.Content.Headers.ContentEncoding.Any(x => x != "identity"));
        var raw = await response.Content.ReadAsByteArrayAsync(token);
        Require(raw.Length is > 0 and <= 4194304);
        var root = Parse(raw);
        if (s.GS)
        {
            CheckBasket(root,s,steam,order,0);
            return root;
        }
        Require(root.ValueKind == JsonValueKind.Object && Text(root,"status") == "ok" &&
                Field(root,"response").ValueKind == JsonValueKind.Object);
        return root;
    }

    private static void Context(JsonElement item,Settings s,string steam)
    {
        Require(item.ValueKind == JsonValueKind.Object && Same(item,s.Project,"shop_id","shopId","store_id","storeId") &&
            Same(item,s.Server,"server","server_id","serverId") &&
            Same(item,steam,"steam_id","steamId","steam64","steam_id64","steamId64"));
        foreach (var key in new[]{"error","errors","exception","failed"})
            Require(No(Field(item,key)) || Field(item,key).ValueKind == JsonValueKind.Array && Field(item,key).GetArrayLength()==0);
    }

    private static void CheckBasket(JsonElement node,Settings s,string steam,string order,int depth)
    {
        Require(depth < 5);
        if (node.ValueKind == JsonValueKind.Array) { Require(order == "" && node.GetArrayLength() < 500); return; }
        Context(node,s,steam);
        bool success = false;
        foreach (var key in new[]{"status","result","state"})
        {
            if (!Has(node,key)) continue;
            if (key == "result" && Field(node,key).ValueKind is JsonValueKind.Object or JsonValueKind.Array) continue;
            Require(Text(node,key).ToLowerInvariant() is "ok" or "success");
            success = true;
        }
        foreach (var key in new[]{"success","ok"})
            if (Has(node,key)) { Require(Flag(node,key)); success = true; }
        var code = Text(node,"code");
        var children = node.EnumerateObject().Where(p => p.Name.ToLowerInvariant() is "data" or "items" or
            "result" or "response" or "responce").Where(p => p.Value.ValueKind is JsonValueKind.Array or JsonValueKind.Object)
            .Select(p => p.Value).ToArray();
        Require(children.Length <= 1);
        if (code == "104")
        {
            Require(order == "" && (children.Length == 0 || children[0].GetArrayLength() == 0));
            Complete(node,0);
            return;
        }
        Require(code is "" or "100" or "107");
        if (order != "")
        {
            Require(code != "" || success);
            foreach (var value in children.Prepend(node))
            {
                Context(value,s,steam);
                Require(Same(value,order,"id","bucket_id","bucketId","bucket_item_id","bucketItemId") &&
                    Flag(value,"gived",true));
                if (!value.Equals(node))
                    foreach(var k in new[]{"code","success","ok","status","result","state"}) Require(!Has(value,k));
            }
            return;
        }
        Require(children.Length == 1);
        CheckBasket(children[0],s,steam,order,depth+1);
    }

    private static void Complete(JsonElement root,int count)
    {
        foreach (var page in new[]{root,Field(root,"pagination"),Field(root,"meta")})
        {
            if (page.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null) continue;
            Require(page.ValueKind == JsonValueKind.Object);
            foreach (var k in new[]{"partial","truncated","has_more","hasmore","next","next_page","nextpage",
                                    "next_cursor","nextcursor","has_next","hasnext","offset"})
                Require(No(Field(page,k)));
            foreach (var k in new[]{"pages","total_pages","totalpages","page_count","pagecount","page"})
                if (Has(page,k)) Require(Text(page,k) is "0" or "1");
            if (Has(page,"complete"))
                Require(Field(page,"complete").ValueKind == JsonValueKind.True || Text(page,"complete") is "1" or "true");
            Require(Same(page,count.ToString(CultureInfo.InvariantCulture),"total","total_count","totalcount"));
        }
    }

    private static JsonElement[] Collection(JsonElement root,bool gs)
    {
        var pages = new List<JsonElement>{root};
        JsonElement data;
        if (gs)
        {
            data = root;
            while (data.ValueKind == JsonValueKind.Object)
            {
                Require(pages.Count < 6);
                var parts = data.EnumerateObject().Where(p => p.Name.ToLowerInvariant() is "data" or "items" or "result" or "response" or "responce")
                    .Where(p => p.Value.ValueKind is JsonValueKind.Array or JsonValueKind.Object).ToArray();
                if (parts.Length == 0 && Text(root,"code") == "104") return Array.Empty<JsonElement>();
                Require(parts.Length == 1);
                data = parts[0].Value;
                if (data.ValueKind == JsonValueKind.Object) pages.Add(data);
            }
            Require(data.ValueKind == JsonValueKind.Array && (Text(root,"code") != "104" || data.GetArrayLength() == 0));
        }
        else
        {
            pages.Add(Field(root,"response"));
            data = Field(pages.Last(),"data");
        }
        var items = data.ValueKind == JsonValueKind.Array ? data.EnumerateArray().ToArray() :
                    data.EnumerateObject().Select(p => p.Value).ToArray();
        Require(items.Length < 500);
        foreach (var page in pages) Complete(page,items.Length);
        return items;
    }

    private async Task ConfirmAsync(Settings s,Order row,CancellationToken token)
    {
        var root = await Request(s,row.steamId,row.operationId,token);
        if (s.GS) return;
        bool positive = false, claim = Flag(s.Config,"UseClaimInsteadOfSuccess");
        var reply = Field(root,"response");
        foreach (var obj in new[]{root,reply})
        {
            Require(Same(obj,row.operationId,"id","operation_id","operationId") && Same(obj,s.Project,
                "project_id","projectId","shop_id","shopId") && Same(obj,s.Server,"server_id","serverId"));
            foreach (var p in obj.EnumerateObject())
            {
                var k = p.Name.ToLowerInvariant();
                if (k is "id" or "operation_id" or "operationid" or "project_id" or "projectid" or
                    "shop_id" or "shopid" or "server_id" or "serverid") continue;
                if (obj.Equals(root)) { Require(k is "status" or "response"); continue; }
                if (k == "success" || claim && k == "claimed")
                    Require(p.Value.ValueKind == JsonValueKind.True || Text(obj,k) == "1");
                else
                {
                    Require(k is "message" or "msg" or "status");
                    Require(Text(obj,k) is "ok" or "success" or "accepted" || claim && Text(obj,k) == "claimed");
                }
                positive = true;
            }
        }
        Require(positive);
    }
}
