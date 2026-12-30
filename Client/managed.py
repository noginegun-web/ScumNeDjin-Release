"""Strict player operations on the host's existing managed mailbox."""
from datetime import datetime, timezone
import json
import math
import re
import time
import uuid


_PATHS = {
    "player/grant-item": "item", "player/equip-item": "equip",
    "player/item-batch": "batch", "items/prewarm": "prewarm",
    "player/spawn-vehicle": "vehicle", "vehicle-rental/cleanup": "cleanup",
    "vehicle-rental/rent": "rent", "welcome-pack/claim": "welcomepack",
    "home/set": "sethome", "home/teleport": "home", "fast-travel/go": "travel",
    "player/kick": "kick",
}
_COMMANDS = {
    "item": "deliver_items", "equip": "equip_item", "batch": "deliver_items_batch",
    "vehicle": "spawn_vehicle", "prewarm": "prewarm_items", "kick": "panel_kick",
    "cleanup": "cleanup_rentals",
}
_SERVICES = {"rent", "welcomepack", "sethome", "home", "travel"}
_PLUGIN = {"deliver_items_batch": "batch", "panel_kick": "kick"}
_PROFILES = ("profileId", "userProfileId", "serverUserProfileId")
_TARGET = {"steamId", "name", "runtimeKey", *_PROFILES}
_ITEM = re.compile(r"(?=.*[A-Za-z])[A-Za-z0-9_:/.-]{1,192}")
_VEHICLE = re.compile(r"(?:Vehicle:)?[A-Za-z0-9_]{1,96}")
_LABEL = re.compile(r"[\w.-]+(?: [\w.-]+)*")


def handles(method, path):
    return method == "POST" and (path in _PATHS or path == "plugin-command")


def _check(ok):
    if not ok:
        raise ValueError("Invalid operation")


def _number(value, maximum):
    _check(type(value) is int and 1 <= value <= maximum)
    return value


def _text(value, size, empty=False):
    _check(isinstance(value, str) and (empty or value.strip()) and len(value.encode()) <= size
           and not re.search(r'["\\\x00-\x1f\x7f-\x9f\u2028\u2029]', value))
    return value


def _item(value, quantity, maximum=100, stack=None):
    _check(isinstance(value, str) and _ITEM.fullmatch(value) and ".." not in value)
    row = dict(itemId=value, quantity=_number(quantity, maximum))
    if stack is not None:
        row["stack"] = _number(stack, 2147483647)
    return row


def _arguments(path, body):
    _check(type(body) is dict)
    plugin = path == "plugin-command"
    if plugin:
        _check(set(body) == {"command", "args"} and type(body["args"]) is dict)
        action = _PLUGIN[body["command"]]
        body = body["args"]
    else:
        action = _PATHS[path]
    out = {"action": action}
    extra = set(body)
    if action not in ("prewarm", "cleanup"):
        steam = body["steamId"]
        _check(isinstance(steam, str) and re.fullmatch(r"765611[0-9]{11}", steam))
        out.update(steamId=steam, runtimeKey=_text(body["runtimeKey"], 512))
        profiles = {str(body[k]) for k in _PROFILES if body.get(k) not in ("", None)}
        if profiles:
            _check(len(profiles) == 1)
            profile = profiles.pop()
            _check(re.fullmatch(r"[1-9][0-9]{0,18}", profile))
            out["profileId"] = profile
        # A display name is never used to re-resolve an account.
        extra -= _TARGET
    if action in ("item", "equip", "prewarm"):
        _check(extra <= {"itemId", "quantity"} or
               (action == "equip" and extra == {"itemId", "quantity", "equip"} and body["equip"] is True))
        out.update(_item(body["itemId"], body["quantity"], 10 if action == "equip" else 100))
    elif action == "batch":
        if plugin:
            # Only the single-stack button uses this API. Never forward a free-form spec.
            _check(extra == {"itemsSpec"} and isinstance(body["itemsSpec"], str))
            item, qty, count = body["itemsSpec"].split("|")
            _check(re.fullmatch("[1-9][0-9]{0,2}", qty) and re.fullmatch("[1-9][0-9]{0,9}", count))
            out["items"] = [_item(item, int(qty), stack=int(count))]
        else:
            _check(extra == {"Items"} and type(body["Items"]) is list and 1 <= len(body["Items"]) <= 100)
            out["items"] = []
            for entry in body["Items"]:
                _check(type(entry) is dict and set(entry) == {"ItemId", "Quantity"})
                out["items"].append(_item(entry["ItemId"], entry["Quantity"]))
    elif action in ("vehicle", "rent"):
        asset = body["vehicleId"]
        _check(isinstance(asset, str) and _VEHICLE.fullmatch(asset))
        out["vehicleId"] = asset
        if action == "vehicle":
            _check(extra <= {"vehicleId", "minutes"} and type(body.get("minutes", 0)) is int
                   and body.get("minutes", 0) == 0)
        else:
            _check(extra <= {"vehicleId", "minutes", "alias"})
            out["minutes"] = _number(body["minutes"], 525600)
            if body.get("alias") != "" and "alias" in body:
                out["alias"] = _text(body["alias"], 96)
                _check(_LABEL.fullmatch(out["alias"]) and " " not in out["alias"])
    elif action == "kick":
        _check(extra <= {"reason"})
        out["reason"] = _text(body.get("reason", ""), 960, True)
        _check(len(out["reason"]) <= 240)
    elif action in ("home", "sethome", "travel"):
        # Coordinates and prices in the UI are a preview. Neither is sent to the game.
        field = "alias" if action == "travel" else "label"
        preview = {"x", "y", "z"} if action != "sethome" else set()
        if action == "travel":
            preview.update(("amount", "fare"))
        _check(extra <= {field} | preview)
        for key in preview & extra:
            _check(type(body[key]) in (int, float) and math.isfinite(body[key]))
        value = _text(body[field], 96)
        _check(_LABEL.fullmatch(value) and (action != "travel" or " " not in value))
        out[field] = value
    else:
        _check(not extra and action in ("cleanup", "welcomepack"))
    return out


def _receipt(row, args):
    action = args["action"]
    cmd = "player_plugin_command" if action in _SERVICES else _COMMANDS[action]
    _check(row.get("command") == cmd and row.get("ok") is True and type(row.get("data")) is dict)
    data = row["data"]
    result = dict(ok=True, requestId=row["id"], command=cmd, outcome="transport_completed",
                  gameplayOutcome="unverified", gameplayConfirmed=False,
                  message="Команда передана игре. Проверьте результат перед повтором.")
    if action in _SERVICES or action == "cleanup":
        _check(data.get("queued") is True)
        result.update(queued=True, outcome="queued", message="Заявка в очереди. Выполнение ещё не подтверждено.")
        if action != "cleanup":
            result["queueId"] = _number(data["queueId"], 2**63 - 1)
    elif action in ("item", "batch"):
        items = args["items"] if action == "batch" else [args]
        total = sum(v["quantity"] for v in items)
        _check(data.get("targetSteamId") == args["steamId"] and data.get("transportDispatched") is True
               and data.get("gameplayConfirmed") is False
               and _number(data["requested"], 100) == len(items)
               and _number(data["transportDispatchedItems"], 100) == len(items)
               and _number(data["transportDispatchedQuantity"], 10000) == total)
        result.update(transportDispatched=True, targetSteamId=args["steamId"],
                      transportDispatchedItems=len(items), transportDispatchedQuantity=total,
                      message="Игра приняла команды выдачи. Получение предметов не подтверждено.")
    elif action == "vehicle":
        _check(data.get("vehicleId") == args["vehicleId"] and type(data.get("verified")) is bool
               and isinstance(data.get("runtimeRef"), str))
        result["verified"] = data["verified"]
        if data["verified"]:
            _check(re.fullmatch(r"[1-9][0-9]{0,18}", data["runtimeRef"]))
            result.update(entityId=data["runtimeRef"], message="Получен ID транспорта. Проверьте машину в игре.")
        else:
            _check(not data["runtimeRef"])
            result.update(outcome="uncertain", message="ID машины ещё не подтверждён. Не повторяйте выдачу.")
    elif action == "kick":
        _check(data.get("steamId") == args["steamId"] and data.get("status") in ("kick_accepted", "offline"))
        result.update(steamId=args["steamId"], status=data["status"],
                      message="Игрок не в сети." if data["status"] == "offline" else "SCUM принял запрос на отключение.")
    elif action == "prewarm":
        _check(data.get("count") == data.get("loaded") == 1 and data.get("failed") == 0
               and len(data["items"]) == 1 and data["items"][0].get("itemId") == args["itemId"]
               and data["items"][0].get("ok") is True)
        result.update(loaded=1, message="Класс предмета загружен.")
    elif action == "equip":
        _check(data.get("itemId") == args["itemId"] and _number(data.get("equipped"), 10) == args["quantity"])
        result.update(equipped=args["quantity"], message="Мод подтвердил экипировку.")
    return result


def route(link, method, path, body, *, ticket=None):
    """Direct.call owns the lock. A lost acknowledgement must never cause a retry."""
    from hosting import Problem, unique
    if not handles(method, path) or (path == "plugin-command" and
            (not isinstance(body.get("command"), str) or body["command"] not in _PLUGIN)):
        raise Problem(501, "Эта операция недоступна при прямом подключении.")
    try:
        args = _arguments(path, body)
    except (ValueError, KeyError, TypeError, OverflowError):
        raise Problem(400, "Проверьте действие, параметры и актуальное подключение игрока.") from None
    if link.broken:
        raise Problem(503, "Сверьте предыдущую операцию и подключитесь заново.")
    now = time.monotonic()
    link.managed_pending = {k: v for k, v in getattr(link, "managed_pending", {}).items() if v[0] > now}
    fingerprint = json.dumps(args, sort_keys=True, ensure_ascii=False)
    if fingerprint in link.managed_pending:
        raise Problem(409, "Такая заявка уже принята. Проверьте результат.", link.managed_pending[fingerprint][1])
    link.heartbeat()
    ident = uuid.uuid4().hex if ticket is None else ticket
    if not isinstance(ident, str) or not re.fullmatch("[a-f0-9]{32}", ident):
        raise Problem(400, "Недопустимый номер запроса.")
    packet = json.dumps(dict(id=ident, command="community_action", args=args, timeoutMs=30000,
                             createdUtc=datetime.now(timezone.utc).isoformat()),
                        ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
    if len(packet) > 65536:
        raise Problem(413, "Сократите список предметов.")
    sent = False
    transport = link.transport
    command = "managed-command.json"
    tmp = ident + ".tmp"
    try:
        if transport.read(command, 65536) is not None:
            raise Problem(409, "Мост занят. Запрос не отправлен.")
        transport.put(tmp, packet)
        if transport.read(command, 65536) is not None:
            transport.delete(tmp)
            raise Problem(409, "Мост занят. Запрос не отправлен.")
        sent = True
        link.managed_pending[fingerprint] = (time.monotonic() + 90, ident)
        transport.rename(tmp, command)
        deadline = time.monotonic() + 65
        while time.monotonic() < deadline:
            time.sleep(.25)
            raw = transport.read("managed-result.json", 2 * 1024 * 1024)
            if not raw:
                continue
            row = json.loads(raw, object_pairs_hook=unique)
            if row.get("id") != ident:
                continue
            _check(row.get("source") == "ue4ss")
            if row.get("ok") is False and row.get("outcome") == "not_dispatched":
                del link.managed_pending[fingerprint]
                raise Problem(422, "Игра отклонила запрос до выполнения. Проверьте цель и настройки.", ident)
            if row.get("ok") is False and args["action"] == "prewarm" and row.get("command") == "prewarm_items":
                raise Problem(422, "Класс предмета не загрузился.", ident)
            receipt = _receipt(row, args)
            if receipt["outcome"] not in ("queued", "uncertain"):
                link.managed_pending[fingerprint] = (time.monotonic() + 5, ident)
            return receipt
    except Problem:
        raise
    except Exception:
        if not sent:
            link.broken = True
            raise Problem(503, "Связь с хостингом прервана до отправки.") from None
    link.broken = True
    raise Problem(504, "Результат не подтверждён. Не повторяйте операцию до проверки в игре.", ident)


# Runs after the existing freshness, replay and game-thread checks. No supplied
# command, item spec, coordinate, price or chat line is passed to the dispatcher.
_GUARD = r'''
  function CommunityActionPacket(text,id)
    local function fields(t,allowed)
      assert(type(t)=="table" and t~=json.null)
      for k in pairs(t) do assert(allowed[k]) end
    end
    local function number(n,limit)
      assert(math.type(n)=="integer" and n>=1 and n<=limit)
      return n
    end
    local function clean(s,limit)
      assert(type(s)=="string" and #s<=limit and not s:find('[%c"\\]'))
      return s
    end
    local function token(s)
      return clean(s,96):match("^[%w_%.%-\128-\255]+$")
    end
    local function item(t,limit)
      local key=clean(t.itemId,192)
      assert(key:match("^[%w_:/%.%-]+$") and key:find("[A-Za-z]") and not key:find("..",1,true))
      return key.."|"..tostring(number(t.quantity,limit))
    end
    local req=json.decode(text,65536)
    fields(req,{id=true,command=true,args=true,timeoutMs=true,createdUtc=true})
    assert(req.id==id and #id==32 and id:match("^[a-f0-9]+$") and req.command=="community_action")
    assert(req.timeoutMs==30000 and type(req.createdUtc)=="string")
    local a=req.args
    local op=a.action
    local allowed={action=true}
    local function only(...)
      for _,k in ipairs({...}) do allowed[k]=true end
      fields(a,allowed)
    end
    local args,command,live={}
    if op~="prewarm" and op~="cleanup" then
      allowed.steamId,allowed.runtimeKey,allowed.profileId=true,true,true
      assert(type(a.steamId)=="string" and #a.steamId==17 and a.steamId:match("^765611%d+$"))
      assert(clean(a.runtimeKey,512):find("%S"))
      args.steamId,args.runtimeKey=a.steamId,a.runtimeKey
      if op~="kick" then
        live=resolveLivePlayerInfoForPanel(a.steamId,"",a.runtimeKey,nil,"community-panel",
          {requirePawn=true,requireSteam=true})
        assert(live and live.steam==a.steamId and runtimeKeyMatches(live,a.runtimeKey))
        if a.profileId~=nil then
          assert(clean(a.profileId,19):match("^[1-9]%d*$") and profileKeyForPlayer(live)==a.profileId)
        end
      end
    end
    if op=="cleanup" then
      only()
      command="cleanup_rentals"
    elseif op=="kick" then
      only("reason")
      assert(utf8.len(clean(a.reason,960))<=240)
      for _,c in utf8.codes(a.reason) do assert((c<127 or c>159) and c~=8232 and c~=8233) end
      command,args.reason="panel_kick",a.reason
    elseif op=="item" or op=="equip" or op=="prewarm" then
      only("itemId","quantity")
      local spec=item(a,op=="equip" and 10 or 100)
      if op=="prewarm" then
        command,args.itemsSpec="prewarm_items",spec
      else
        if op=="equip" then assert(directInventorySpawnEnabled()) end
        command=op=="equip" and "equip_item" or "deliver_items"
        args.itemId,args.quantity=a.itemId,a.quantity
      end
    elseif op=="batch" then
      only("items")
      assert(type(a.items)=="table" and #a.items>=1 and #a.items<=100)
      for k in pairs(a.items) do number(k,#a.items) end
      local parts={}
      for i=1,#a.items do
        local t=a.items[i]
        fields(t,{itemId=true,quantity=true,stack=true})
        parts[i]=item(t,100)
        if t.stack~=nil then
          assert(#a.items==1)
          parts[i]=parts[i].."|"..tostring(number(t.stack,2147483647))
        end
      end
      command,args.itemsSpec="deliver_items_batch",table.concat(parts,";")
    elseif op=="vehicle" then
      only("vehicleId")
      local asset=clean(a.vehicleId,104):gsub("^Vehicle:","")
      assert(#asset<=96 and asset:match("^[%w_]+$") and canonicalVehicleId(asset)~="")
      command,args.vehicleId,args.minutes,args.requireNoDispatchReceipt="spawn_vehicle",a.vehicleId,0,true
    else
      local suffix=""
      if op=="rent" then
        only("vehicleId","minutes","alias")
        local asset=clean(a.vehicleId,104):gsub("^Vehicle:","")
        assert(#asset<=96 and asset:match("^[%w_]+$") and canonicalVehicleId(asset)~="")
        if a.alias~=nil then assert(token(a.alias)) end
        local selected
        for alias,v in pairs(availableRentalVehiclesForInfo(live)) do
          if (not a.alias or a.alias:lower()==alias:lower()) and
             canonicalVehicleId(v.asset):lower()==canonicalVehicleId(asset):lower() then
            assert(not selected and token(alias))
            selected=alias:lower()
          end
        end
        local reserved={["return"]=true,time=true,status=true,extend=true,list=true,price=true}
        assert(selected and not reserved[selected])
        suffix=" "..selected.." "..tostring(number(a.minutes,525600))
      elseif op=="travel" then
        only("alias")
        assert(token(a.alias) and configuredFastTravelRoutes()[a.alias:lower()])
        suffix=" "..a.alias:lower()
      elseif op=="home" or op=="sethome" then
        only("label")
        local label=clean(a.label,96)
        assert(label:match("^[%w_%.%- \128-\255]+$") and not label:match("^ ") and
               not label:match(" $") and not label:find("  ",1,true))
        suffix=" "..label
      elseif op=="welcomepack" then only()
      else error("unsupported action") end
      local alias=primaryPlayerCommandAlias(op)
      assert(clean(alias,96):match("^[/!]%S+$") and utf8.len(alias) and
             commandKey(alias)==op and commandKey(alias:lower())==op)
      command,args.message="player_plugin_command",alias..suffix
    end
    return json.encode({command=command,id=id,args=args})
  end
'''

_DISPATCH = '''
  if command == "community_action" then
    local checked,packet=pcall(CommunityActionPacket,text,id)
    if not checked then
      return failNotDispatched(command,"Проверьте игрока, параметры и доступность операции.",id)
    end
    return route(packet)
  end
'''


def guard(src):
    """Apply to the bridge after local_services has bound the kit's JSON codec."""
    codec = '  CommunityVehicles=dofile(COMMUNITY_MOD.."scripts/vehicles.lua")(_G,json)'
    action = '  appendLog("command " .. command .. " id=" .. id)'
    if src.count(codec) != 1 or src.count(action) != 1 or "CommunityActionPacket" in src:
        raise ValueError("Check managed bridge integration points")
    return src.replace(codec, codec + "\n" + _GUARD).replace(action, action + "\n" + _DISPATCH)
