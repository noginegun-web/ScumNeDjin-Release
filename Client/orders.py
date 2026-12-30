"""WarGM v1.1 on the operator's PC. Reading never delivers or confirms an order."""
from collections import Counter
from datetime import datetime, timezone
from http.client import HTTPSConnection
import json
import math
import re
import socket
import ssl
import threading
import time
from urllib.parse import quote, urlencode

_HOST = "api.wargm.ru"
_LIMIT = 4 * 1024 * 1024
_TIMEOUT = 20
_BUSY = threading.Lock()
_GS_BUSY = threading.BoundedSemaphore(8)
_ERROR = "Не удалось проверить заказы WarGM. Очередь не изменена."
_CONFIG = "Проверьте настройки магазина WarGM."
_UNCONFIRMED = "Нет подтверждения от WarGM. Проверьте статус заказа до дальнейших действий."
_STEAM = re.compile(r"\b[0-9]{17}\b")
_BUYER = re.compile(r"7656119[0-9]{10}")
_ID = re.compile(r"[1-9][0-9]{0,29}")
_COUNT = ("quantity", "qty", "count", "buy_count", "set_count")
_OPERATION = ("operation_id", "id", "operationid")
_OFFER = ("offer_id", "goods_id", "product_id", "offerid", "productid")
_USER = ("steam_id", "steamid", "steam64", "steam_id64", "steamid64")


def _require(ok):
    if not ok:
        raise ValueError(_ERROR)


def _read(response, sock, deadline):
    _require(response.status == 200 and
             response.getheader("Content-Encoding", "identity").lower() == "identity")
    length = response.getheader("Content-Length")
    transfer = response.getheader("Transfer-Encoding")
    if transfer is not None:
        _require(transfer.lower() == "chunked" and length is None)
    if length is not None:
        _require(re.fullmatch(r"[0-9]{1,10}", length) and int(length) <= _LIMIT)
    body = bytearray()
    while True:
        remaining = deadline - time.monotonic()
        _require(remaining > 0)
        if sock.fileno() >= 0:
            sock.settimeout(remaining)
        piece = response.read1(min(65536, _LIMIT + 1 - len(body)))
        if not piece:
            break
        body.extend(piece)
        _require(len(body) <= _LIMIT)
    _require(length is None or len(body) == int(length))
    return bytes(body)


def _download(query, endpoint="operations", *, timeout=None):
    # http.client connects directly. No URL handlers, proxy discovery,
    # redirects, cookie jar, retries or request logging. Do not enable a TLS
    # key log via an environment variable on the operator's machine.
    _require(endpoint in ("operations", "operation_success", "operation_claim", "gs_items", "gs_given"))
    gs = endpoint in ("gs_items", "gs_given")
    if gs:
        expected = {"shop_id","secret","server"} | ({"items","steam_id"} if endpoint=="gs_items" else {"gived","id"})
        _require(set(query)==expected and query.get("items" if endpoint=="gs_items" else "gived")=="true")
    slots = _GS_BUSY if gs else _BUSY
    seconds = _TIMEOUT if timeout is None else min(timeout, _TIMEOUT)
    _require(0 < seconds <= _TIMEOUT)
    deadline = time.monotonic() + seconds
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.load_default_certs()
    conn = HTTPSConnection("gamestores.app" if gs else _HOST, context=context, timeout=seconds)
    conn.set_debuglevel(0)
    result = []
    done = threading.Event()

    def worker():
        try:
            conn.connect()
            sock = conn.sock
            remaining = deadline - time.monotonic()
            _require(remaining > 0)
            sock.settimeout(remaining)
            headers = {"Accept": "application/json", "Accept-Encoding": "identity"}
            if endpoint != "operations":
                headers["Cache-Control"] = "no-cache, no-store"
            path = "/api/?" if gs else "/v1.1/shop/" + endpoint + "?"
            conn.request("GET", path + urlencode(query, quote_via=quote), headers=headers)
            with conn.getresponse() as response:
                body = _read(response, sock, deadline)
            result.append(body)
        except Exception:
            # HTTP errors and underlying exceptions can contain the API key.
            pass
        finally:
            try:
                conn.close()
            except Exception:
                pass
            slots.release()
            done.set()

    # Socket timeouts alone cannot bound DNS or a slow stream of headers.
    # Bound workers independently, including resolvers still finishing after a timeout.
    _require(slots.acquire(blocking=False))
    try:
        threading.Thread(target=worker, daemon=True).start()
    except Exception:
        slots.release()
        raise
    if not done.wait(max(0, deadline - time.monotonic())):
        if conn.sock is not None:
            conn.sock.shutdown(socket.SHUT_RDWR)
        raise ValueError(_ERROR)
    _require(result and time.monotonic() <= deadline)
    return result[0]


def _pairs(pairs):
    obj = {}
    for k, v in pairs:
        name = k.casefold()
        _require(name not in obj)
        obj[name] = v
    return obj


def _object(v):
    _require(isinstance(v, dict))
    return _pairs(v.items())


def _text(obj, *names):
    for name in names:
        value = obj.get(name)
        if value is not None and value != "":
            _require(type(value) in (str, int))
            s = str(value).strip()
            _require(len(s) <= 4096 and not any(ord(ch) < 32 for ch in s))
            if s:
                return s
    return ""


def _number(obj, *names, default=0):
    raw = _text(obj, *names)
    if not raw:
        return default
    _require(re.fullmatch(r"[+-]?[0-9]{1,10}", raw))
    n = int(raw)
    _require(-(2**31) <= n < 2**31)
    return n


def _digits(value):
    """Canonical positive decimal, with no signs, coercion or precision loss."""
    return type(value) in (str, int) and _ID.fullmatch(str(value)) is not None


def _scope(cfg):
    _require(cfg.get("enabled") is True and isinstance(cfg.get("apikey"), str))
    for flag in ("enableluawargmclaimfallback", "enableluaclaimfallback", "useclaiminsteadofsuccess"):
        _require(type(cfg.get(flag, False)) is bool)
    _require(not cfg.get("enableluawargmclaimfallback") and not cfg.get("enableluaclaimfallback"))
    project = cfg["projectid"]
    server = cfg.get("wargmserverid", 0)
    key = _text(cfg, "apikey")
    _require(_digits(project) and int(project) < 2**31 and key and key != "[REDACTED]")
    _require((_digits(server) or (type(server) in (str, int) and str(server) == "0")) and int(server) < 2**31)
    return str(project), str(server), key


def _settings(cfg):
    cfg = _object(cfg)
    project, server, key = _scope(cfg)
    query = dict(client=f"{project}:{key}", numeric_string="true", status="pending", claimed="0", type="shop")
    delivery = _text(cfg, "deliveryfilter").lower()
    if delivery in ("api", "admin", "online"):
        query["delivery"] = delivery
    if server != "0":
        query["server_id"] = server
    rules = []
    _require(isinstance(cfg.get("rules"), list))
    for entry in cfg["rules"]:
        rule = _object(entry)
        _require(type(rule.get("enabled", True)) is bool)
        if rule.get("enabled", True):
            rules.append((_text(rule, "matchofferid").casefold(),
                          _text(rule, "matchitemid", "matchobjectid").casefold(),
                          _text(rule, "matchtitlecontains").casefold(), rule))
    return query, rules, key


def _finite(value):
    number = float(value)
    _require(math.isfinite(number))
    return number


def _envelope(raw):
    _require(0 < len(raw) <= _LIMIT)
    root = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=_pairs,
                      parse_float=_finite, parse_constant=_finite)
    _require(isinstance(root, dict) and root.get("status") == "ok")
    reply = root["response"]
    _require(isinstance(reply, dict))
    return root, reply


def _collection(raw):
    root, reply = _envelope(raw)
    data = reply["data"]
    # The provider may cap a page at 500. Never replace the queue with a
    # truncated result, or treat a failed request as an empty list.
    _require(isinstance(data, (dict, list)) and len(data) < 500)
    pages = [root, reply]
    for obj in (root, reply):
        for field in ("pagination", "meta"):
            if field in obj and obj[field] is not None:
                _require(isinstance(obj[field], dict))
                pages.append(obj[field])
    for part in pages:
        for field in ("partial", "truncated", "has_more", "hasmore", "next", "next_page", "nextpage",
                      "next_cursor", "nextcursor", "has_next", "hasnext"):
            _require(part.get(field) in (None, False, "", "0", "false"))
        if "complete" in part:
            _require(part["complete"] in (True, "true", "1"))
        for field in ("pages", "total_pages", "totalpages", "page_count", "pagecount", "page"):
            if field in part:
                _require(_number(part, field, default=-1) in (0, 1))
        _require(_number(part, "offset") == 0)
        for field in ("total", "total_count", "totalcount"):
            if field in part:
                _require(_number(part, field, default=-1) == len(data))
    return data.values() if isinstance(data, dict) else data


def _operation(op, query):
    _require(isinstance(op, dict))
    identifiers = {_text(op, k) for k in _OPERATION if k in op}
    _require(len(identifiers) == 1)
    opid = identifiers.pop()
    _require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}", opid))
    _require("status" not in op or _text(op, "status").lower() == "pending")
    _require("type" not in op or _text(op, "type").lower() == "shop")
    _require(op.get("claimed", 0) in (0, "0", "false"))
    if "server_id" in query and "server_id" in op:
        _require(_text(op, "server_id") == query["server_id"])
    delivery = _text(op, "delivery")
    if delivery and "delivery" in query:
        _require(delivery.lower() == query["delivery"])
    offer, user = op.get("offer"), op.get("user")
    offer = offer if isinstance(offer, dict) else {}
    user = user if isinstance(user, dict) else {}
    offer_id = (_text(op, *_OFFER)
                or _text(offer, "id", "offer_id", "offerid"))
    title = (_text(op, "title", "name", "offer_title", "product_name", "goods_name", "offertitle", "productname")
             or _text(offer, "title", "name"))
    item_names = ("item", "item_id", "itemid", "asset", "asset_id", "assetid")
    item = _text(op, *item_names) or _text(offer, *item_names)
    _require(offer_id or title or item or _text(op, "status").lower() == "pending")
    recipient = (_text(op, "recipient", "recipientname", "target", "player", "nickname", "player_name",
                       "playername", "username") or _text(user, "name", "nickname", "username", "display_name", "displayname"))
    # A name, URL, nested bookkeeping entry or arbitrary 17-digit order id
    # never identifies the recipient. All explicit identity fields must agree.
    fields = [op[k] for k in (*_USER, "user_steam_id", "usersteamid") if k in op]
    fields.extend(user[k] for k in _USER if k in user)
    ids = {str(v) for v in fields if type(v) in (str, int) and _STEAM.fullmatch(str(v))}
    _require(len(ids) <= 1)
    steam = next(iter(ids), "")
    if not all(type(v) in (str, int) and str(v) == steam for v in fields):
        steam = ""
    quantity = max(1, _number(op, *_COUNT, default=1))
    return dict(operationId=opid, offerId=offer_id, title=title, steamId=steam,
                recipientName=recipient, delivery=delivery, quantity=quantity, delivered=False), item


_MODES = {
    "fame": ("fame", "changefame", "famepoints", "famepoint", "changefamepoints"),
    "setfame": ("setfame", "setfamepoints"),
    "attributes": ("attributes", "attribute", "stats"),
    "skill": ("skill","setskill"),
    "allskills": ("allskills", "allskill", "skills", "skillpack", "skillspack"),
    "vip": ("vip", "vipprivilege", "vipprivileges", "subscription"),
    "cargodropplayer": ("cargodrop", "cargodropplayer", "airdrop","scheduledcargodrop"),
    "command": ("playercommand", "player-command", "servercommand", "server-command"),
}
_VEHICLES = {
    "BPC_Kinglet_Duster": ("bp_kinglet_duster", "kinglet_duster", "kingletduster"),
    "BPC_Kinglet_Mariner": ("bp_kinglet_mariner", "kinglet_mariner", "kingletmariner"),
    "BPC_Kinglet_Scout": ("bp_kinglet_scout", "kinglet_scout", "kingletscout"),
    "BPC_RIS": ("bp_quad_01_a", "ris"),
    "BPC_Cruiser": ("bp_cruiser_01", "cruiser"),
    "BPC_Tractor": ("bp_tractor_01_a", "tractor"),
    "BPC_SUP": ("bp_sup", "sup"),
    "BPC_BigRaft": ("bp_improvised_raft_big", "bigraft", "big_raft"),
    "BP_WheelBarrow_Metal": ("bp_wheelbarrow_01", "metalwheelbarrow", "metal_wheelbarrow"),
}


def _vehicle(name):
    name = re.sub(r"^vehicle:\s*|\s*_c$", "", name, flags=re.I)
    alias = re.sub(r"[\W_]+", "_", name).strip("_").lower()
    return next((k for k, values in _VEHICLES.items() if alias in values), name)


def _token(s):
    s = s.replace("|", "").replace(";", "").strip()
    return s if any(ch.isalpha() for ch in s) and all(ch.isalnum() or ch in "_-." for ch in s) else ""


def _same_ids(obj, names, expected):
    return all(_digits(obj[k]) and str(obj[k]) == expected for k in names if k in obj)


def _vip(rule):
    days, tier = rule.get("durationdays"), rule.get("tier")
    return (type(days) is int and 1 <= days <= 3650 and isinstance(tier, str)
            and re.fullmatch(r"[A-Za-z0-9_.-]{1,48}",tier) is not None and ".." not in tier)


REVIEW_MODES = ("fame","setfame","skill","allskills","attributes","cargodropplayer")


def _review_mode(name):
    return next((mode for mode in REVIEW_MODES if name in _MODES[mode]), None)


def _reward(rule, mode):
    _require(rule.get("commandtemplate","")=="")
    def integer(name, limit, low=1):
        value=rule.get(name)
        _require(type(value) is int and low<=value<=limit)
        return str(value)
    if mode in ("fame","setfame"):
        return mode+"|"+integer("amount",2147483647)
    if mode in ("skill","allskills"):
        parts=[mode]
        if mode=="skill":
            skill=rule.get("skillname")
            _require(isinstance(skill,str) and skill.isascii())
            skill=skill.lower()
            if skill=="melee weapons":
                skill="meleeweapons"
            _require(re.fullmatch("[a-z][a-z0-9_]{0,47}",skill))
            parts.append(skill)
        return "|".join([*parts,integer("skilllevel",4),integer("skillexperience",2147483647,0)])
    if mode=="attributes":
        return "|".join((mode,integer("strength",8),integer("constitution",5),
                         integer("dexterity",5),integer("intelligence",5)))
    _require(mode=="cargodropplayer")
    return "cargodropplayer|1"


def _eligible(op, query, row, rule):
    """Keep the upstream preview, but never authorize a repaired or inferred grant."""
    project = query["client"].split(":", 1)[0]
    server = query.get("server_id")
    if not (server and _BUYER.fullmatch(row["steamId"]) and _ID.fullmatch(row["operationId"])
            and _same_ids(op, _OPERATION, row["operationId"])
            and "server_id" in op and _same_ids(op, ("server_id", "serverid"), server)
            and _same_ids(op, ("project_id", "projectid", "shop_id", "shopid"), project)
            and op.get("status") == "pending" and op.get("type") == "shop"
            and type(op.get("claimed")) in (int, str, bool) and op["claimed"] in (0, "0", "false")
            and op.get("delivered", False) in (False, "0", "false")
            and (not query.get("delivery") or row["delivery"].lower() == query["delivery"])):
        return False
    if any(v != row["steamId"] for v in _STEAM.findall(row["recipientName"])):
        return False
    offer = op.get("offer", {})
    if not (_digits(rule.get("matchofferid")) and str(rule["matchofferid"]) == row["offerId"]
            and _same_ids(op, _OFFER, row["offerId"]) and isinstance(offer, dict)
            and _same_ids(offer, ("id", "offer_id", "offerid"), row["offerId"])):
        return False
    quantity = row["quantity"]
    if not _same_ids(op, _COUNT, str(quantity)):
        return False
    mode = rule.get("deliverymode")
    if not isinstance(mode, str):
        return False
    mode = mode.lower()
    if mode in _MODES["vip"]:
        return quantity == 1 and _vip(rule)
    review=_review_mode(mode)
    if review:
        try:
            row["reward"]=_reward(rule,review)
            return quantity==1
        except ValueError:
            return False
    if mode in ("money", "gold"):
        return quantity == 1 and type(rule.get("amount")) is int and 0 < rule["amount"] < 2**31
    if mode == "vehicle":
        asset = rule.get("vehicleasset")
        return (quantity == 1 and isinstance(asset, str)
                and re.fullmatch(r"(?:Vehicle:)?[A-Za-z0-9_]{1,96}", asset) is not None)
    if mode not in ("spawnitem", "item", "items") or quantity > 100:
        return False
    items = rule.get("items")
    # Fixed packs do not multiply their contents by buy_count. Only a
    # single configured token without a fixed count can use that count.
    if quantity != 1 and (items or "quantity" in rule):
        return False
    if items:
        if len(items) > 100:
            return False
        parts = [_object(entry) for entry in items]
    else:
        parts = [dict(itemid=rule.get("itemid"), quantity=rule.get("quantity", quantity))]
    for part in parts:
        token, qty = part.get("itemid"), part.get("quantity")
        if not (set(part) == {"itemid", "quantity"} and isinstance(token, str)
                and re.fullmatch(r"(?=.*[A-Za-z])[A-Za-z0-9_.-]{1,192}", token) and ".." not in token
                and _digits(qty) and int(qty) <= 100):
            return False
    return True


def _apply(row, item, rule):
    name = _text(rule, "deliverymode").lower()
    mode = next((k for k, values in _MODES.items() if name in values), name)
    row["mode"] = mode
    if mode in ("money", "gold", "fame", "setfame"):
        amount = _number(rule, "amount")
        row["amount"] = amount if amount > 0 else row["quantity"]
    elif mode == "vehicle":
        row["vehicleId"] = _vehicle(_text(rule, "vehicleasset"))
        return bool(row["vehicleId"])
    elif mode == "attributes":
        for field in ("strength", "constitution", "dexterity", "intelligence"):
            row[field] = _number(rule, field)
    elif mode in ("skill", "allskills"):
        row["experience"] = _number(rule, "skillexperience")
        if mode == "allskills":
            row["level"] = max(1, _number(rule, "skilllevel", default=4))
        else:
            row.update(skill=_text(rule, "skillname"), level=_number(rule, "skilllevel"))
            return bool(row["skill"])
    elif mode == "vip":
        row.update(durationDays=_number(rule, "durationdays"), tier=_text(rule, "tier"))
    elif mode == "command":
        # Descriptive data from the operator's own rule only. Never run it.
        row["command"] = _text(rule, "commandtemplate")
        return bool(row["command"])
    elif mode != "cargodropplayer":
        _require(isinstance(rule.get("items", []), list))
        parts = []
        for entry in rule.get("items", []):
            part = _object(entry)
            token = _token(_text(part, "itemid"))
            if token:
                parts.append((token, max(1, _number(part, "quantity", default=1))))
        if not parts:
            token = _token(_text(rule, "itemid")) or _token(item)
            if not token:
                return False
            qty = _number(rule, "quantity")
            parts.append((token, min(1000, qty if qty > 0 else row["quantity"])))
        row.update(mode="item", itemId=parts[0][0], quantity=parts[0][1],
                   itemsSpec=";".join(f"{token}|{qty}" for token, qty in parts))
    return True


def _build(raw, query, rules, key):
    pending, preview, seen = [], [], set()
    offers = Counter(o for o, _, _, _ in rules if o)
    now = datetime.now(timezone.utc).isoformat()
    size = 0
    for entry in _collection(raw):
        row, item = _operation(entry, query)
        identity = row["operationId"].casefold()
        if identity.isdecimal():
            identity = str(int(identity))
        _require(identity not in seen)
        seen.add(identity)
        offer, item_key, title = row["offerId"].casefold(), item.casefold(), row["title"].casefold()
        rule = next((r for o, i, t, r in rules if (o and o == offer) or (i and i == item_key)
                     or (t and t in title)), None)
        eligible = rule is not None and offers[offer] == 1 and _eligible(entry, query, row, rule)
        if rule is not None and _apply(row, item, rule):
            row["deliveryEligible"] = eligible
            row["createdAtUtc"] = now
            size += len(json.dumps(row, ensure_ascii=False).encode("utf-8")) + 2
            _require(size <= _LIMIT)
            pending.append(row)
        elif len(preview) < 10:
            preview.append(dict(operationId=row["operationId"], offerId=row["offerId"], title=row["title"],
                                reason="Нет подходящего правила выдачи." if rule is None else
                                "Правило не содержит выдаваемых данных."))
        for value in row.values():
            if isinstance(value, str):
                _require(key not in value and quote(key, safe="") not in value)
    return (dict(synced=True, fetched=len(seen), pending=len(pending), skipped=len(seen)-len(pending),
                 skippedPreview=preview,
                 message="Очередь WarGM обновлена. Выдача и подтверждение покупок не запускались."), pending)


def sync(cfg):
    """Return a complete replacement candidate. The caller owns persistence and readback."""
    try:
        query, rules, key = _settings(cfg)
    except Exception:
        pass
    else:
        try:
            return _build(_download(query), query, rules, key)
        except Exception:
            pass
        raise ValueError(_ERROR)
    raise ValueError(_CONFIG)


def _acknowledged(raw, project, server, operation, claim):
    # WarGM v1.1 uses root status=ok and response.msg=accepted. A pending
    # list, a generic HTTP 200 or an acknowledgement of another order cannot
    # settle this order. Fail closed on ambiguous or conflicting replies.
    root, reply = _envelope(raw)
    identities = {
        "operation_id": operation, "operationid": operation, "id": operation,
        "project_id": project, "projectid": project, "shop_id": project, "shopid": project,
        "server_id": server, "serverid": server,
    }
    _require(set(root) - identities.keys() == {"status", "response"})
    checks = {"msg", "message", "status", "success"}
    if claim:
        checks.add("claimed")
    _require(set(reply).issubset(identities.keys() | checks) and set(reply).intersection(checks))
    for obj in (root, reply):
        for field, expected in identities.items():
            _require(_same_ids(obj, (field,), expected))
    for field in checks.intersection(reply):
        value = reply[field]
        if field in ("success", "claimed"):
            _require(value is True or (type(value) in (str, int) and str(value) == "1"))
        else:
            _require(value in ("accepted", "ok", "success") or (claim and value == "claimed"))
    return True


def confirm(cfg, operation_id):
    """Make one acknowledgement attempt for a receipt reserved in the caller's journal.

    The caller must bind the receipt to this exact project, server and order
    before the call. A lost reply is unresolved, never an invitation to retry.
    """
    try:
        settings = _object(cfg)
        project, server, key = _scope(settings)
        _require(server != "0" and type(operation_id) is str and _ID.fullmatch(operation_id))
        claim = settings.get("useclaiminsteadofsuccess", False)
        endpoint = "operation_claim" if claim else "operation_success"
        query = dict(client=f"{project}:{key}", operation_id=operation_id,
                     numeric_string="true", server_id=server)
    except Exception:
        pass
    else:
        try:
            return _acknowledged(_download(query, endpoint), project, server, operation_id, claim)
        except Exception:
            pass
        raise ValueError(_UNCONFIRMED)
    raise ValueError(_CONFIG)
