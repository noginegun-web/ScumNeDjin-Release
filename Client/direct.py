"""Single operator connection to the server mod, without a second server process."""
from datetime import datetime, timezone
import hashlib
import json
import math
import re
import threading
import time
from urllib.parse import parse_qs, urlsplit
import uuid

from hosting import Problem, unique, valid_path


def dumps(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def decode(raw):
    return json.loads(raw, object_pairs_hook=unique)


def hunt_status(data):
    """Expose the version 4 view, never the winner's account, receipt or native record."""
    invalid = Problem(502, "Не удалось подтвердить актуальное состояние охоты.")
    if (not isinstance(data, dict) or data.get("module") != "animal-hunt" or data.get("version") != 4
            or type(data.get("updated")) is not int or not -3 <= time.time()-data["updated"] <= 18
            or data.get("gameplayConfirmed") is not False or type(data.get("active")) is not bool
            or data.get("status") not in ("ready", "waiting_source", "disabled", "error")
            or not isinstance(data.get("events"), list) or len(data["events"]) > 20):
        raise invalid

    def fields(row, keys):
        if not isinstance(row, dict):
            raise invalid
        out = {k: row[k] for k in keys.split() if k in row}
        if any(type(v) not in (str, bool, int) for v in out.values()):
            raise invalid
        return out

    result = fields(data, "module version updated status error active ends dropped consumed "
                          "targetCatalogVersion recipientResolverVersion gameplayConfirmed")
    result["events"] = []
    seen = set()
    for row in data["events"]:
        entry = fields(row, "id name active ends remainingSeconds targetKills leadingKills participants mode "
                            "controlToken enabled scheduled blockedReason animal animalName animalMode scheduleMode nextStart")
        key, token = entry.get("id"), entry.get("controlToken")
        if (not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", key) or key in seen
                or not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9_-]{0,64}", token)
                or type(entry.get("active")) is not bool or type(entry.get("ends")) is not int
                or entry["active"] and (not data["active"] or data["status"] != "ready"
                                        or entry["ends"] <= data["updated"])):
            raise invalid
        seen.add(key)
        if row.get("winner") is not None:
            entry["winner"] = fields(row["winner"], "name status")
        result["events"].append(entry)
    if data["active"] != any(r["active"] for r in result["events"]):
        raise invalid
    caps = data.get("capabilities")
    if isinstance(caps, list) and all(isinstance(v,str) for v in caps):
        result["capabilities"] = caps
    if data.get("lastBroadcast") is not None:
        result["lastBroadcast"] = fields(data["lastBroadcast"], "eventId kind time status attempts")
    if data.get("lastKill") is not None:
        kill = data["lastKill"]
        result["lastKill"] = fields(kill,"time animal animalName status detail")
        for key, names in (("results","eventId reason target targetName"), ("progress","eventId kills target")):
            rows = kill.get(key, [])
            if rows == {}:  # an empty Lua table may be encoded as an empty object
                rows = []
            if not isinstance(rows,list) or len(rows) > 20:
                raise invalid
            result["lastKill"][key] = [fields(row,names) for row in rows]
    return result


def switch(cfg):
    fields = [k for k in cfg if k.lower() == "enabled"] if isinstance(cfg, dict) else []
    if len(fields) != 1 or type(cfg[fields[0]]) is not bool:
        raise Problem(400, "Проверьте переключатель модуля.")
    return fields[0]


def details(row):
    raw = row["raw"]
    cfg = decode(raw)
    switch(cfg)
    return dict(key=row["key"], config=cfg, runtimeLoaded=None, configRead=dict(
        readStatus="ready", sourceKind="base" if row["writable"] else "override",
        sourceRevision=hashlib.sha256(raw.encode()).hexdigest(), writable=row["writable"] is True))


def garage_id(value):
    return (isinstance(value, str) and re.fullmatch(r"[1-9][0-9]{0,18}", value) is not None
            and int(value) < 2**63)


def garage_price(seconds, enabled, currency, amount):
    return (type(seconds) is int and 0 <= seconds <= 2678400 and type(enabled) is bool
            and currency in ("cash", "gold", "mwcoin") and type(amount) is int and 1 <= amount <= 1000000)


def garage_config(cfg):
    fields = {"Enabled", "CooldownSeconds", "FeeEnabled", "FeeCurrency", "FeeAmount", "AllowVehicleLookup"}
    return (isinstance(cfg, dict) and set(cfg) == fields and type(cfg["Enabled"]) is bool
            and type(cfg["AllowVehicleLookup"]) is bool
            and garage_price(cfg["CooldownSeconds"], cfg["FeeEnabled"], cfg["FeeCurrency"], cfg["FeeAmount"]))


def garage_inventory(data):
    rows = data.get("garage")
    remaining = data.get("cooldownRemaining")
    if (not isinstance(rows, list) or len(rows) > 4096 or type(remaining) is not int
            or not 0 <= remaining <= 2678400 or not garage_price(data.get("cooldownSeconds"),
                data.get("feeEnabled"), data.get("feeCurrency"), data.get("feeAmount"))):
        raise Problem(502, "Не удалось проверить список транспорта в гараже.")
    slots, entities, stored = set(), set(), []
    for row in rows:
        if (not isinstance(row, dict) or not garage_id(row.get("id")) or row["id"] in slots
                or not garage_id(row.get("entityId")) or row["entityId"] in entities
                or row.get("status") not in ("stored", "storing", "taking", "review")
                or type(row.get("storedAt")) is not int or not 0 <= row["storedAt"] < 10**11
                or any(not isinstance(row.get(k), str) or not row[k].strip() for k in ("name", "lock"))):
            raise Problem(502, "Не удалось проверить запись в гараже.")
        slots.add(row["id"])
        entities.add(row["entityId"])
        stored.append(dict(garageNumber=row["id"], entityId=row["entityId"], name=row["name"],
                           model=row["name"], lock=row["lock"], storedAt=row["storedAt"],
                           status=row["status"], canTake=False))
    # The garage journal does not attest to vehicles in the world or the player's squad.
    return dict(garage=stored, garageAvailable=True, enabled=data["enabled"],
                vehicles=[], squadVehicles=[], vehiclesStale=True, squadAvailable=False,
                vehiclesUpdatedAt=None, vehiclesValidFor=0, pollAfter=30, server="SCUM", atlas="stock",
                cooldownSeconds=data["cooldownSeconds"], cooldownRemaining=remaining,
                feeEnabled=data["feeEnabled"], feeCurrency=data["feeCurrency"], feeAmount=data["feeAmount"])


class Direct:
    def __init__(self, transport, metadata):
        self.transport = transport
        self.modules = decode(metadata.read_bytes())
        self.catalogs = metadata.parent / "wwwroot/panel-assets"
        self.lock = threading.Lock()
        self.rows = {}
        self.last = 0
        self.broken = False
        # UE4SS starts polling files well before SCUM begins processing game-thread work.
        # Ask the game itself once. Never resend an operation after a timeout.
        try:
            snapshot = self.command("players_snapshot", {})
        except Problem as error:
            if error.status != 422:
                raise
            raise Problem(503, "Мод уже запущен, но SCUM ещё не подтвердил список игроков. "
                          "Дождитесь загрузки мира и подключитесь снова.", error.request_id) from None
        self.check_snapshot(snapshot)
        self.population = (time.monotonic(), snapshot["count"])

    @staticmethod
    def check_snapshot(snapshot):
        if (not isinstance(snapshot, dict) or snapshot.get("source") != "ue4ss-live" or
                snapshot.get("runtimeConfirmed") is not True or snapshot.get("runtimeReady") is not True or
                not isinstance(snapshot.get("players"), list) or type(snapshot.get("count")) is not int or
                len(snapshot["players"]) != snapshot["count"] or
                not all(isinstance(p, dict) for p in snapshot["players"]) or
                (not snapshot["count"] and snapshot.get("safeZeroPlayersProof") is not True)):
            raise Problem(503, "Игра не подтвердила состав игроков. Дождитесь загрузки мира и повторите проверку.")

    def heartbeat(self):
        try:
            raw = self.transport.read("heartbeat.json", 2048)
            data = decode(raw or b"{}")
            stamp = datetime.fromisoformat(data["utc"].replace("Z", "+00:00"))
            age = (datetime.now(timezone.utc) - stamp).total_seconds()
            if data["bridge"] == "ScumNeDjinBridge" and -3 <= age <= 12:
                return data
        except (TypeError, ValueError, AttributeError, KeyError):
            pass
        raise Problem(503, "Мод SCUM не отвечает. Проверьте запуск игры, загрузку мода и время на обоих устройствах.")

    def command(self, name, args):
        if self.broken:
            raise Problem(503, "Проверьте последнюю операцию и подключитесь заново.")
        self.heartbeat()
        ident = uuid.uuid4().hex
        tmp = ident + ".tmp"
        packet = dumps(dict(id=ident, command=name, args=args, timeoutMs=15000,
                            createdUtc=datetime.now(timezone.utc).isoformat())).encode()
        if len(packet) > 65536:
            raise Problem(413, "Команда с настройками превышает 64 КиБ.")
        sent = False
        def busy():
            return any(self.transport.read(f, 65536) is not None for f in ("command.json", "claimed.json"))
        try:
            if busy():
                raise Problem(409, "Сервер уже выполняет команду. Запрос не отправлен.")
            self.transport.put(tmp, packet)
            if busy():
                self.transport.delete(tmp)
                raise Problem(409, "Другой оператор занял канал. Запрос не отправлен.")
            sent = True
            self.transport.rename(tmp, "command.json")
            deadline = time.monotonic() + 16
            while time.monotonic() < deadline:
                time.sleep(.15)
                response = decode(self.transport.read("result.json", 2 * 1024 * 1024) or b"{}")
                if response.get("id") != ident or response.get("command") != name:
                    continue
                if response.get("ok") is True:
                    return response["data"]
                if response.get("outcome") == "uncertain":
                    break
                raise Problem(422, response.get("message", "Мод отклонил запрос."), ident)
        except Problem:
            raise
        except Exception:
            self.broken = True
            if not sent:
                raise Problem(503, "Связь с хостингом прервана до отправки.") from None
        self.broken = True
        raise Problem(504, "Результат не подтверждён. Перед повтором сверьте журнал и состояние сервера.", ident)

    def settings(self, **args):
        data = self.command("panel_config", args)
        if data.get("status") != 200:
            status = data.get("status")
            if status == 409:
                raise Problem(409, "Настройки изменились. Перечитайте их перед сохранением.")
            raise Problem(status if status in (400, 404) else 503, "Мод не подтвердил операцию с настройками.")
        return data

    def plugins(self):
        rows = self.settings(op="all")["rows"]
        if set(rows) != set(self.modules):
            raise Problem(503, "Состав настроек сервера отличается от комплекта. Проверьте файлы в configs.")
        self.rows, self.last = rows, time.monotonic()
        result = []
        for key, row in rows.items():
            item = details(row)
            if key == "virtual-garage":
                # Only the garage RPC can establish the revision and native readiness.
                result.append(dict(**self.modules[key], key=key, enabled=item["config"]["Enabled"],
                                   runtimeLoaded=None))
                continue
            result.append(dict(**self.modules[key], key=key, enabled=item["config"][switch(item["config"])],
                               configRead=item["configRead"], runtimeLoaded=None))
        return sorted(result, key=lambda x: x["name"])

    def garage_rpc(self, action, **args):
        if action not in ("list", "settings", "configure"):
            raise Problem(400, "Недопустимая операция с гаражом.")
        request = uuid.uuid4().hex
        data = self.command("virtual_garage", dict(action=action, garageRequestId=request, **args))
        if (not isinstance(data, dict) or data.get("requestId") != request
                or data.get("steamId") != args.get("steamId") or type(data.get("enabled")) is not bool):
            raise Problem(502, "Ответ гаража не соответствует запросу.")
        return data

    def garage_settings(self, action, **args):
        data = self.garage_rpc(action, **args)
        rev, cfg = data.get("revision"), data.get("config")
        if (not isinstance(rev, str) or not re.fullmatch(r"0|[1-9][0-9]{0,9}", rev)
                or int(rev) > 2147483646 or not garage_config(cfg) or data["enabled"] and not cfg["Enabled"]):
            raise Problem(502, "Мод не подтвердил настройки гаража.")
        return dict(key="virtual-garage", config=cfg, runtimeLoaded=None, garageReady=data["enabled"],
                    configRead=dict(readStatus="ready", sourceKind="virtual_garage",
                                    sourceRevision=rev, writable=int(rev) < 2147483646))

    def garage_manage(self, method, path, body):
        current = self.garage_settings("settings")
        if method == "GET":
            return current
        expected = body.get("expectedRevision")
        if not current["configRead"]["writable"] or expected != current["configRead"]["sourceRevision"]:
            raise Problem(409, "Настройки гаража изменились или доступны только для чтения.")
        if path == "plugin-state":
            cfg = dict(current["config"], Enabled=body.get("enabled"))
            fields = {"key", "enabled", "expectedRevision"}
        else:
            cfg = body.get("config")
            fields = {"name", "config", "expectedRevision"}
        if (set(body) != fields or not garage_config(cfg)
                or cfg["AllowVehicleLookup"] is not current["config"]["AllowVehicleLookup"]):
            raise Problem(400, "Проверьте параметры гаража. Служебные поля менять нельзя.")
        args = {k: v for k, v in cfg.items() if k != "AllowVehicleLookup"}
        self.last = 0
        try:
            saved = self.garage_settings("configure", expectedRevision=expected, **args)
            if saved["config"] != cfg or saved["configRead"]["sourceRevision"] != str(int(expected) + 1):
                raise Problem(502, "Запись не подтверждена.")
        except Problem as error:
            if error.status == 502:
                self.broken = True
                raise Problem(502, "Запись не подтверждена. Подключитесь заново и проверьте настройки гаража.") from None
            raise
        return dict(saved=True, enabled=cfg["Enabled"], runtimeLoaded=None,
                    configRead=saved["configRead"], garageReady=saved["garageReady"])

    def player_garage(self, query):
        steam, profile = query.get("steamId", ""), query.get("profileId", "")
        if (set(query) - {"steamId", "profileId"} or not re.fullmatch(r"765611[0-9]{11}", steam)
                or "profileId" in query and not garage_id(profile)):
            raise Problem(400, "Проверьте идентификаторы игрока.")
        if profile:
            target = self.command("player_details", dict(steamId=steam, profileId=profile))
            player = target.get("player") if isinstance(target, dict) else None
            if (not isinstance(player, dict) or player.get("steamId") != steam or player.get("profileId") != profile
                    or player.get("source") != "ue4ss-live" or player.get("runtimeConfirmed") is not True
                    or player.get("runtimeReady") is not True or player.get("online") is not True):
                raise Problem(409, "Игра не подтвердила профиль игрока.")
        result = garage_inventory(self.garage_rpc("list", steamId=steam))
        return dict(result, steamId=steam, profileId=profile)

    def config(self, method, path, query, body):
        key = query.get("name") if method == "GET" else body.get("key") or body.get("name")
        if method == "POST" and body.get("name") == "virtual-garage" and key != "virtual-garage":
            raise Problem(400, "Проверьте имя модуля.")
        if not isinstance(key, str) or key not in self.modules:
            raise Problem(404, "Неизвестный модуль.")
        if key == "virtual-garage":
            return self.garage_manage(method, path, body)
        if method == "GET" and (key not in self.rows or time.monotonic() - self.last > 8):
            self.plugins()
        if method == "POST":
            self.rows[key] = self.settings(op="read", key=key)["row"]
        row = self.rows[key]
        item = details(row)
        if key in ("wargm-shop","gamestores-shop"):
            # The direct client never manages a server application's key.
            for setting in item["config"]:
                if setting.casefold() in ("apikey","secretkey","secret"):
                    item["config"][setting] = ""
        if method == "GET":
            return item
        if not row["writable"] or item["configRead"]["sourceRevision"] != body.get("expectedRevision"):
            raise Problem(409, "Настройки изменились или доступны только для чтения.")
        cfg = item["config"]
        flag = switch(cfg)
        if path == "plugin-state":
            cfg[flag] = body.get("enabled")
        else:
            cfg = body.get("config")
        if switch(cfg) != flag:
            raise Problem(400, "Проверьте регистр полей.")
        if key in ("wargm-shop","gamestores-shop"):
            credential = "ApiKey" if key=="wargm-shop" else "SecretKey"
            secret_fields = ("apikey","secretkey","secret")
            if any(k.casefold() in secret_fields and (k != credential or v != "") for k, v in cfg.items()):
                raise Problem(400, "В режиме «Только мод» введите ключ магазина в мастере подключения на ПК.")
            if any(k.casefold() in secret_fields and v for k, v in decode(row["raw"]).items()):
                raise Problem(409, "В конфигурации есть серверный ключ. Используйте приложение на сервере.")
            cfg[credential] = ""
        after = json.dumps(cfg, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
        self.last = 0
        saved = self.settings(op="save", key=key, before=row["raw"], after=after)["row"]
        if saved["raw"] != after or saved["key"] != key:
            raise Problem(503, "Контрольное чтение не совпало. Повторять запись автоматически нельзя.")
        self.rows[key] = saved
        if key == "wargm-shop":
            self.shop_queue = None
        elif key == "gamestores-shop":
            self.gs_queue = None
        return dict(saved=True, runtimeLoaded=None, configRead=details(saved)["configRead"])

    def route(self, method, path, query, body):
        if method == "GET" and path == "module-state" and query.get("key") == "animal-hunt":
            if query != {"key":"animal-hunt"} or body:
                raise Problem(400, "Недопустимые параметры проверки охоты.")
            return hunt_status(self.command("animal_hunt_status", {}))
        if method == "GET" and path == "module-state" and query == {"key":"welcome-pack-reset"}:
            return self.command("welcome_pack_reset_status", {})
        if (method == "POST" and path == "plugin-command"
                and body.get("command") in ("welcome_pack_reset_preview", "welcome_pack_reset_all")):
            cmd, args = body["command"], body.get("args")
            apply = cmd == "welcome_pack_reset_all"
            if (query or set(body) != {"command","args"} or not isinstance(args, dict)
                    or set(args) != ({"requestId","serverId","confirm"} if apply else {"requestId"})
                    or not isinstance(args.get("requestId"),str)
                    or not re.fullmatch(r"[A-Za-z0-9_-]{16,96}",args["requestId"])
                    or apply and (args["confirm"] != "RESET_WELCOME_PACK_ALL"
                                  or not isinstance(args["serverId"],str)
                                  or not re.fullmatch(r"[0-9a-f]{32}",args["serverId"]))):
                raise Problem(400, "Проверьте запрос и подтверждение сброса стартовых наборов.")
            return self.command(cmd,args)
        if path.startswith(("wargm/","gamestores/")):
            import commerce
            return commerce.route(self, method, path, query, body)
        if method == "GET" and path == "player/wallet":
            steam, runtime = query.get("steamId", ""), query.get("runtimeKey", "")
            if (set(query) - {"steamId", "name", "runtimeKey"} or not re.fullmatch(r"765611[0-9]{11}", steam)
                    or not runtime.strip() or len(runtime.encode()) > 512 or re.search(r'[\x00-\x1f\x7f]', runtime)):
                raise Problem(400, "Обновите список игроков и выберите подключённого игрока.")
            wallet = self.command("player_wallet", dict(steamId=steam, runtimeKey=runtime))
            fields = {"normalBalance", "goldBalance", "moneyBalance"}
            if (not isinstance(wallet, dict) or wallet.get("steamId") != steam
                    or any(type(wallet.get(k)) is not int or not -(2**31) <= wallet[k] < 2**31 for k in fields)
                    or "famePoints" in wallet and (type(wallet["famePoints"]) not in (int, float)
                                                   or not -1e308 <= wallet["famePoints"] <= 1e308)):
                raise Problem(502, "Не удалось подтвердить баланс игрока.")
            return {k: v for k, v in wallet.items() if k in fields or k in ("steamId", "famePoints")}
        if method == "GET" and (path == "home/list" or
                path == "module-state" and query.get("key") == "vehicle-rental"):
            homes = path == "home/list"
            if query != ({} if homes else {"key": "vehicle-rental"}):
                raise Problem(400, "Недопустимые параметры журнала.")
            kind = "homes" if homes else "rentals"
            result = self.command("home_list" if homes else "rental_history", {})
            rows = result.get(kind) if isinstance(result, dict) else None
            if (not isinstance(rows, list) or type(result.get("count")) is not int
                    or len(rows) != result["count"] or not all(isinstance(r, dict) for r in rows)):
                raise Problem(502, "Сервер не подтвердил список записей.")
            if homes and not all(type(r.get(k)) in (int, float) and math.isfinite(r[k])
                                 for r in rows for k in ("x", "y", "z")):
                raise Problem(502, "Не удалось подтвердить координаты домов.")
            return rows if homes else dict(rentals=rows)
        if method == "GET" and path == "module-state" and query.get("key") == "vehicle-tax":
            return self.command("vehicle_tax_status", {})
        if method == "POST" and path == "vehicle-tax/preview":
            if set(body) != {"config"} or not isinstance(body["config"], dict):
                raise Problem(400, "Для расчёта нужны настройки налога.")
            result = self.command("vehicle_tax_preview", {"config": body["config"]})
            if result.get("previewOnly") is not True:
                raise Problem(502, "Не получен подтверждённый предварительный расчёт.")
            return result
        if path == "plugin-config" or (method == "POST" and path == "plugin-state"):
            return self.config(method, path, query, body)
        if method == "GET":
            if path == "plugins":
                return self.plugins()
            local = {"catalog/items": ("spawnable-items", "items"),
                     "catalog/vehicles": ("spawnable-vehicles", "vehicles"),
                     "player/skill-catalog": ("player-skills", "skills")}
            if path in local:
                filename, field = local[path]
                file = self.catalogs / (filename + ".json")
                if file.is_symlink() or file.resolve() != file or file.stat().st_size > 8 * 1024 * 1024:
                    raise Problem(400, "Проверьте файл локального справочника.")
                rows = decode(file.read_bytes())[field]
                if not isinstance(rows, list):
                    raise Problem(400, "Проверьте формат локального справочника.")
                return rows
            if path in ("status", "server-info", "health-matrix", "servers"):
                beat = self.heartbeat()
                info = dict(server="SCUM", name="SCUM", mode="server", bridge=dict(online=True, **beat))
                if time.monotonic() - self.population[0] <= 12:
                    info["performance"] = dict(counters=dict(playerCount=self.population[1]))
                return [info] if path == "servers" else info
            if path == "server-control/status":
                return dict(configured=False, message="Управляйте запуском игры в панели хостинга.")
            if path == "chat-capabilities":
                self.heartbeat()
                return dict(explicitDelivery=True, schemaVersion=1, maxBytes=220,
                            maxSenderBytes=48, deliveries=["chat"])
            if path == "chat":
                import scum_logs
                limit = query.get("limit", "80")
                if not limit.isascii() or not limit.isdigit() or len(limit) > 4 or not 1 <= int(limit) <= 5000:
                    raise Problem(400, "Проверьте число сообщений в запросе.")
                rows = scum_logs.chat(self.transport, int(limit))
                for message in rows:
                    message["source"] = "scum-chat-log"
                return rows
            if path == "player-connections":
                import scum_logs
                return scum_logs.connections(self.transport, query)
            if path == "vehicle-journal":
                import scum_logs
                if not hasattr(self, "vehicle_journal"):
                    self.vehicle_journal = scum_logs.VehicleJournal()
                return self.vehicle_journal.page(self.transport, query)
            if path == "players" and (query.get("scope") == "all" or query.get("mode") == "log"):
                import scum_logs
                if query.get("scope") == "all":
                    if not hasattr(self, "player_directory"):
                        self.player_directory = scum_logs.Directory()
                    return self.player_directory.page(self.transport, query)
                return scum_logs.recent(self.transport)
            if path in ("players", "map"):
                if query.get("scope") == "all" or query.get("mode") == "log":
                    raise Problem(501, "Для карты нужны подтверждённые координаты игроков в игре.")
                data = self.command("list_players", {})
                self.check_snapshot(data)
                self.population = (time.monotonic(), data["count"])
                data["liveQueryOk"] = True
                if path == "map":
                    data.update(positionedPlayerCount=sum(
                        all(field in p for field in ("x", "y")) for p in data["players"]),
                        bounds=dict(minX=-768000, minY=-768000, maxX=768000, maxY=768000, invertX=True, invertY=True))
                return data
            if path == "player-details":
                return self.command("player_details", query)["player"]
            if path == "player-garage" and "virtual-garage" in self.modules:
                return self.player_garage(query)
            if path in ("queue", "weather"):
                return self.command("queue_status" if path == "queue" else "weather_snapshot", {})
        if method == "POST":
            if path == "chat":
                if body.get("delivery", "chat") != "chat":
                    raise Problem(422, "Для прямого подключения выберите отправку в чат.")
                result = self.command("panel_chat", body)
                return dict(**result, gameplayOutcome="unverified", message="Передано игре. Показ не подтверждён.")
            if path == "player/teleport":
                return self.command("teleport_player", body)
            if path == "scheduled-events/run":
                index = body.get("index")
                if type(index) is not int or index < 0 or query.get("index", str(index)) != str(index):
                    raise Problem(400, "Выберите задание в списке.")
                result = self.command("scheduled_events_run", {"index": index})
                return {**result, "gameplayOutcome": "unverified",
                        "message": result.get("message") or "Передано игре. Показ не подтверждён. Не повторяйте запуск."}
        import managed
        if managed.handles(method, path):
            return managed.route(self, method, path, body)
        raise Problem(501, "Эта операция пока недоступна при прямом подключении к моду.")

    def call(self, method, path, body=""):
        if method not in ("GET", "POST") or not valid_path(path) or method == "GET" and body:
            raise Problem(400, "Недопустимый запрос.")
        uri = urlsplit(path)
        fields = parse_qs(uri.query, max_num_fields=50, keep_blank_values=uri.path == "/api/player-garage")
        payload = decode(body or "{}")
        if not isinstance(payload, dict) or any(len(v) != 1 for v in fields.values()):
            raise Problem(400, "Проверьте параметры запроса.")
        with self.lock:
            try:
                data = self.route(method, uri.path[5:], {k:v[0] for k,v in fields.items()}, payload)
                return 200, "application/json; charset=utf-8", dumps(dict(ok=True, data=data)).encode()
            except Problem:
                raise
            except Exception:
                self.broken = True
                raise Problem(503, "Не удалось проверить ответ сервера. Подключитесь заново.") from None
