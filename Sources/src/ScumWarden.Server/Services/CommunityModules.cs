using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using J = System.Text.Json.JsonElement;

namespace ScumWarden.Server.Services;

// The same registry supplies module descriptors and disabled first-install files.
// A config read does not prove that the SCUM component has loaded the settings.
internal static partial class CommunityModules
{
    private static readonly J Registry = JsonDocument.Parse("""{"vehicle-tax":{"name":"Налог на транспорт и базы","category":"economy","description":"Ставки, льготы и график начисления. Для списаний требуется обработчик налога.","config":{"Schema":"midway.vehicle-tax.v1","Enabled":false,"Currency":"Normal","FreeVehicles":2,"Rate":100,"Tiers":[],"ExcludedAssets":[],"PeriodDays":1,"Hour":4,"TimezoneMinutes":240,"Payer":"leader_then_member","RetryMinutes":15,"BatchSize":2,"PeriodMode":"days","Weekday":0,"MonthDay":1,"Minute":0,"VehiclesEnabled":true,"BaseTax":{"Enabled":false,"FreeElements":100,"StepSize":5,"Rate":100,"Scope":"per_base"}}},"virtual-garage":{"name":"Виртуальный гараж","category":"players","description":"Хранение транспорта у флага, интервал и плата за постановку.","config":{"Enabled":false,"CooldownSeconds":0,"FeeEnabled":false,"FeeCurrency":"mwcoin","FeeAmount":1,"AllowVehicleLookup":true}},"animal-hunt":{"name":"Охота на животных","category":"events","description":"Расписание, цели охоты, награды и оповещения игроков.","config":{"Enabled":false,"Version":4,"Events":[]}},"dlc":{"name":"DLC","category":"players","description":"Список команд, задержка между командами и лимит выдачи.","config":{"Enabled":false,"CommandsAuthoritative":true,"Commands":[],"Versions":[],"MaxCommands":64,"CommandDelayMs":1200}},"midway-menu":{"name":"Меню игроков","category":"integrations","description":"Разделы, игровые команды, ссылки и описания для клиентского меню.","config":{"Enabled":false,"SchemaVersion":1,"Title":"SCUM","Nodes":[]}},"bridge-safety":{"name":"Совместимость игрового моста","category":"integrations","description":"Ограничения доставки и длина сообщения в чате.","config":{"Enabled":false,"MaxChatMessageBytes":220,"EnableDirectTeleport":false,"FastItemDeliveryEnabled":false,"ConcurrentPlayerDeliveriesEnabled":false,"FastLootMetadataEnabled":false,"FastDlcDeliveryEnabled":false}},"point-item-spawn":{"name":"Спавн предметов по точкам","category":"events","description":"Правила появления предметов по координатам и количеству игроков.","config":{"Enabled":false,"Rules":[]}}}""").RootElement;

    internal static readonly ModuleDescriptor[] Descriptors = Registry.EnumerateObject().Select(row =>
        new ModuleDescriptor(row.Name, Text(row.Value, "name"), Text(row.Value, "category"),
            Text(row.Value, "description"))).ToArray();

    internal static bool Contains(string key) => Registry.TryGetProperty(key, out _);
    internal static bool InPanel(string key) =>
        ModuleCatalog.All.Any(row => string.Equals(row.Key, key, StringComparison.OrdinalIgnoreCase));

    internal static J Default(string key) => Registry.GetProperty(key).GetProperty("config");

    internal static void Install(StrictPluginConfigService store, string directory)
    {
        foreach (var descriptor in Descriptors)
        {
            var key = descriptor.Key;
            // Respect legacy roots, overlays, .live files, pending writes and unreadable files.
            if (store.Read(key).ConfigRead.ReadStatus != "missing") continue;
            var config = Default(key);
            Check(!Bool(config, "Enabled"));
            Validate(key, config, config);
            var dest = Path.Combine(directory, key + ".json");
            var staging = Path.Combine(directory, ".install-" + Guid.NewGuid().ToString("N"));
            try
            {
                using (var stream = new FileStream(staging, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    JsonSerializer.Serialize(stream, config);
                    stream.Flush(flushToDisk: true);
                }
                if (store.Read(key).ConfigRead.ReadStatus == "missing")
                {
                    try { File.Move(staging, dest, overwrite: false); }
                    catch (IOException) when (File.Exists(dest)) { }
                }
            }
            finally { File.Delete(staging); }
        }
    }

    // Both full saves and toggles pass this point inside the strict revision guard.
    internal static void Validate(string key, J value, J before)
    {
        Check(value.ValueKind == JsonValueKind.Object);
        Bool(value, "Enabled");
        switch (key)
        {
            case "vehicle-tax": Tax(value); break;
            case "virtual-garage":
                Fields(value, "Enabled CooldownSeconds FeeEnabled FeeCurrency FeeAmount AllowVehicleLookup");
                Int(value, "CooldownSeconds", 0, 2678400);
                Bool(value, "FeeEnabled");
                Choice(value, "FeeCurrency", "cash gold mwcoin");
                Int(value, "FeeAmount", 1, 1000000);
                Check(Bool(value, "AllowVehicleLookup") == Bool(before, "AllowVehicleLookup"));
                break;
            case "midway-menu": Menu(value); break;
            case "dlc": Dlc(value); break;
            case "point-item-spawn": Points(value); break;
            case "animal-hunt": Hunt(value); break;
            case "bridge-safety":
                Int(value, "MaxChatMessageBytes", 16, 220);
                foreach (var name in new[] { "EnableDirectTeleport", "FastItemDeliveryEnabled", "ConcurrentPlayerDeliveriesEnabled",
                    "FastLootMetadataEnabled", "FastDlcDeliveryEnabled" })
                    if (value.TryGetProperty(name, out _)) Bool(value, name);
                break;
            default: throw StrictPluginConfigService.Failure(400, "unknown_module");
        }
    }

    private static void Check(bool ok)
    {
        if (!ok) throw StrictPluginConfigService.Failure(400, "invalid_config");
    }

    private static J Get(J obj, string name)
    {
        if (obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(name, out var item)) return item;
        throw StrictPluginConfigService.Failure(400, "invalid_config");
    }

    private static void Fields(J obj, string required, string optional = "")
    {
        Check(obj.ValueKind == JsonValueKind.Object);
        var needed = required.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var allowed = needed.Concat(optional.Split(' ', StringSplitOptions.RemoveEmptyEntries)).ToHashSet();
        Check(obj.EnumerateObject().All(p => allowed.Contains(p.Name)));
        foreach (var name in needed) Get(obj, name);
    }

    private static string Text(J obj, string name, int bytes = int.MaxValue, bool empty = false)
    {
        var item = Get(obj, name);
        Check(item.ValueKind == JsonValueKind.String);
        var text = item.GetString()!;
        Check((empty || !string.IsNullOrWhiteSpace(text)) && Encoding.UTF8.GetByteCount(text) <= bytes);
        return text;
    }

    private static string OptionalText(J obj, string name, int bytes = int.MaxValue) =>
        obj.TryGetProperty(name, out _) ? Text(obj, name, bytes, true) : "";

    private static string Choice(J obj, string name, string choices)
    {
        var text = Text(obj, name);
        Check(choices.Split(' ').Contains(text));
        return text;
    }

    private static bool Bool(J obj, string name)
    {
        var item = Get(obj, name);
        Check(item.ValueKind is JsonValueKind.True or JsonValueKind.False);
        return item.GetBoolean();
    }

    private static long Int(J obj, string name, long low, long high)
    {
        var item = Get(obj, name);
        Check(item.ValueKind == JsonValueKind.Number);
        Check(item.TryGetInt64(out var n) && n >= low && n <= high);
        return n;
    }

    private static double Number(J obj, string name, double low, double high)
    {
        var item = Get(obj, name);
        Check(item.ValueKind == JsonValueKind.Number);
        Check(item.TryGetDouble(out var n) && n >= low && n <= high && double.IsFinite(n));
        return n;
    }

    private static J.ArrayEnumerator Rows(J obj, string name, int min, int max = int.MaxValue)
    {
        var list = Get(obj, name);
        Check(list.ValueKind == JsonValueKind.Array && list.GetArrayLength() >= min && list.GetArrayLength() <= max);
        return list.EnumerateArray();
    }

    private static string Id(J obj, int length = 64, string field = "Id")
    {
        var id = Text(obj, field, length);
        Check(Regex.IsMatch(id, @"\A[A-Za-z0-9_-]+\z"));
        return id;
    }

    private static bool Clean(string value) => !value.Any(c => c < 32 || c == 127);

    // commercial_control/vehicle_tax.py validate(), including v1 optional schedule extensions.
    private static void Tax(J c)
    {
        Fields(c, "Schema Enabled Currency FreeVehicles Rate Tiers ExcludedAssets PeriodDays Hour TimezoneMinutes Payer RetryMinutes BatchSize",
            "PeriodMode Weekday MonthDay Minute VehiclesEnabled BaseTax");
        Check(Text(c, "Schema") == "midway.vehicle-tax.v1");
        Choice(c, "Currency", "Normal Gold");
        Choice(c, "Payer", "leader_only leader_then_member any_member");
        Int(c, "FreeVehicles", 0, 100000); Int(c, "Rate", 0, int.MaxValue);
        Int(c, "PeriodDays", 1, 365); Int(c, "Hour", 0, 23);
        Int(c, "TimezoneMinutes", -720, 840); Int(c, "RetryMinutes", 5, 1440);
        Int(c, "BatchSize", 1, 5);
        if (c.TryGetProperty("PeriodMode", out _)) Choice(c, "PeriodMode", "days weekly monthly");
        if (c.TryGetProperty("VehiclesEnabled", out _)) Bool(c, "VehiclesEnabled");
        if (c.TryGetProperty("Weekday", out _)) Int(c, "Weekday", 0, 6);
        if (c.TryGetProperty("MonthDay", out _)) Int(c, "MonthDay", 1, 31);
        if (c.TryGetProperty("Minute", out _)) Int(c, "Minute", 0, 59);
        if (c.TryGetProperty("BaseTax", out var b))
        {
            Fields(b, "Enabled FreeElements StepSize Rate Scope");
            Bool(b, "Enabled"); Choice(b, "Scope", "per_base per_group");
            Int(b, "FreeElements", 0, 10000000); Int(b, "StepSize", 1, 1000000); Int(b, "Rate", 0, int.MaxValue);
        }
        long last = 0;
        foreach (var tier in Rows(c, "Tiers", 0, 100))
        {
            Fields(tier, "From Amount");
            last = Int(tier, "From", last + 1, 100000);
            Int(tier, "Amount", 0, int.MaxValue);
        }
        var unique = new HashSet<string>();
        foreach (var asset in Rows(c, "ExcludedAssets", 0, 300))
        {
            Check(asset.ValueKind == JsonValueKind.String);
            var id = asset.GetString()!;
            Check(Regex.IsMatch(id, @"\AVehicle:[\w-]{1,150}\z") && unique.Add(id));
        }
    }

    private static void Points(J c)
    {
        Fields(c, "Enabled Rules");
        var ids = new HashSet<string>();
        foreach (var r in Rows(c, "Rules", 0, 64))
        {
            Fields(r, "Id Name Enabled IntervalMinutes MinOnlinePlayers Positions Items");
            Check(ids.Add(Id(r)) && Clean(Text(r, "Name", 120)));
            Bool(r, "Enabled");
            Int(r, "IntervalMinutes", 1, 43200); Int(r, "MinOnlinePlayers", 0, 1000);
            foreach (var pos in Rows(r, "Positions", 1, 100))
            {
                Fields(pos, "X Y Z");
                foreach (var k in new[] { "X", "Y", "Z" }) Number(pos, k, -10000000, 10000000);
            }
            long total = 0;
            foreach (var item in Rows(r, "Items", 1, 30))
            {
                Fields(item, "ItemId Quantity");
                Check(Regex.IsMatch(Text(item, "ItemId", 160), @"\A[A-Za-z0-9_]+\z"));
                total += Int(item, "Quantity", 1, 100);
            }
            Check(total <= 300);
        }
    }

    private static void Dlc(J c)
    {
        var max = Int(c, "MaxCommands", 1, 128);
        Int(c, "CommandDelayMs", 0, 10000);
        var enabled = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var row in Rows(c, "Commands", 0, 128))
        {
            var command = Text(row, "Command");
            Check(command.Length <= 300 && Clean(command) && !command.Contains(';'));
            Check(Text(row, "Name", empty: true).Length <= 120);
            command = Regex.Replace(Regex.Replace(command.Trim(), @"^#\s*", ""), @"\s+", " ");
            if (Regex.IsMatch(command, @"^SetDeluxeVersion\b", RegexOptions.IgnoreCase))
                Check(Regex.IsMatch(command, @"\ASetDeluxeVersion [1-9][0-9]{0,9}\z", RegexOptions.IgnoreCase));
            if (Bool(row, "Enabled")) Check(enabled.Add(command));
        }
        Check(enabled.Count <= max);
    }

    private static void Menu(J c)
    {
        Int(c, "SchemaVersion", 1, 1);
        OptionalText(c, "Title", 180);
        var nodes = new Dictionary<string, (string Kind, string Parent)>();
        foreach (var row in Rows(c, "Nodes", 0, 256))
        {
            var id = Id(row, 40);
            var kind = Choice(row, "Kind", "category command builtin link text");
            Check(id != "root" && nodes.TryAdd(id, (kind, Text(row, "Parent", 40))));
            Text(row, "TitleRu", 180); OptionalText(row, "TitleEn", 180);
            OptionalText(row, "DescriptionRu", 768); OptionalText(row, "DescriptionEn", 768);
            OptionalText(row, "Permission", 80);
            if (kind == "command")
            {
                var command = Text(row, "Command", 100);
                Check(Clean(command) && Regex.IsMatch(command, @"^/[A-Za-z0-9_-]+") &&
                      !command.StartsWith("/midwayui", StringComparison.OrdinalIgnoreCase));
            }
            if (kind == "link")
            {
                var url = Text(row, "Target", 180);
                Check(Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme == "https" &&
                    uri.UserInfo.Length == 0 && uri.Host.Length > 0);
            }
            if (kind == "builtin") Choice(row, "Target", "homes calendar calendar_vip");
            if (OptionalText(row, "Provider") != "") Check(kind == "category" && Text(row, "Provider") == "rentals");
            if (OptionalText(row, "Timer") != "") Choice(row, "Timer", "home travel rental");
            if (OptionalText(row, "Icon") != "") Choice(row, "Icon", "info car home gift crate compass scum_vip");
        }
        foreach (var id in nodes.Keys)
        {
            var seen = new HashSet<string>();
            for (var cursor = id; cursor != "root"; cursor = nodes[cursor].Parent)
            {
                Check(seen.Add(cursor) && nodes.ContainsKey(cursor));
                if (cursor != id) Check(nodes[cursor].Kind == "category");
            }
        }
    }

    private static void Hunt(J c)
    {
        if (!c.TryGetProperty("Events", out _)) { HuntEvent(c, false); return; }
        Int(c, "Version", 2, 4);
        var ids = new HashSet<string>();
        foreach (var e in Rows(c, "Events", Bool(c, "Enabled") ? 1 : 0, 20))
        {
            Check(ids.Add(Id(e)));
            HuntEvent(e, true);
        }
    }

    private static void HuntEvent(J e, bool multiple)
    {
        var animal = Text(e, "Animal");
        var mode = OptionalText(e, "AnimalMode");
        Check("Bear Boar Chicken Crow Deer Donkey Goat Horse Rabbit Seagull Wolf".Split(' ').Contains(animal) ||
            (mode == "random" && animal is "Bird" or "Cow" or "Pig" or "Sheep"));
        Int(e, "UtcOffsetMinutes", -720, 840); Int(e, "ReminderMinutes", 0, 1440);
        var start = Text(e, "StartTime"); var end = Text(e, "EndTime");
        const string clock = @"\A(?:[01][0-9]|2[0-3]):[0-5][0-9]\z";
        Check(start != end && Regex.IsMatch(start, clock) && Regex.IsMatch(end, clock));
        var days = new HashSet<int>();
        foreach (var day in Rows(e, "Days", 1, 7))
            Check(day.ValueKind == JsonValueKind.Number && day.TryGetInt32(out int n) && n >= 1 && n <= 7 && days.Add(n));
        Bool(e, "AnnounceStart"); Bool(e, "AnnounceEnd");
        var ids = new HashSet<string>();
        foreach (var item in Rows(e, "Items", Bool(e, "Enabled") ? 1 : 0, 100))
        {
            var key = Text(item, "ItemId", 256);
            Check(ids.Add(key) && Regex.IsMatch(key, @"\A(?:[A-Za-z0-9_][A-Za-z0-9_-]*|/Game/[A-Za-z0-9_/-]+(?:\.[A-Za-z0-9_][A-Za-z0-9_-]*)?)\z") &&
                  !key.EndsWith('/') && !key.Contains("//"));
            Int(item, "Quantity", 1, 100);
            if (item.TryGetProperty("StackCount", out _)) Int(item, "StackCount", 0, int.MaxValue);
            Check(Clean(OptionalText(item, "Name", 256)));
        }
        if (!multiple) return;
        Check(Clean(Text(e, "Name", 160)));
        Bool(e, "ScheduleEnabled"); Bool(e, "AnnounceWinner");
        if (e.TryGetProperty("TargetKills", out _)) Int(e, "TargetKills", 1, 1000);
        var schedule = OptionalText(e, "ScheduleMode");
        Check(mode is "" or "fixed" or "random");
        Check(schedule is "" or "window" or "interval");
        var interval = e.TryGetProperty("IntervalMinutes", out _) ? Int(e, "IntervalMinutes", 1, 1440) : 30;
        var duration = e.TryGetProperty("RoundMinutes", out _) ? Int(e, "RoundMinutes", 1, 1440) : 15;
        if (schedule == "interval") Check(duration <= interval);
        foreach (var field in new[] {"StartMessage", "EndMessage", "WinnerMessage", "ReminderMessage"})
        {
            var text = Text(e, field, 1200);
            var rest = Regex.Replace(text, @"\{(?:event|animal|player|reward|target|result)\}", "");
            Check(Clean(text) && !rest.Contains('{') && !rest.Contains('}'));
        }
        if (e.TryGetProperty("Control", out var control) && control.ValueKind != JsonValueKind.Null)
        {
            Id(control, 64, "Token");
            var action = Choice(control, "Action", "start stop repeat");
            Check(action != "repeat" || schedule == "interval");
            Int(control, "DurationMinutes", 1, 1440);
        }
    }
}
