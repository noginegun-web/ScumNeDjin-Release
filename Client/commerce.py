"""Operator-initiated shop reads and manual grants for a single Direct session."""
from datetime import datetime, timezone
import json

from hosting import Problem


def _settings(link, provider="wargm"):
    from direct import details
    if provider not in ("wargm","gamestores"):
        raise Problem(400,"Неизвестный магазин.")
    label = "GameStores" if provider=="gamestores" else "WarGM"
    module = provider+"-shop"
    row = link.settings(op="read", key=module)["row"]
    if row.get("key") != module:
        raise Problem(502, "Не удалось проверить источник настроек магазина.")
    info = details(row)
    cfg = info["config"]
    if cfg.get("Enabled") is not True:
        raise Problem(409, f"Включите магазин {label} и сохраните настройки.")
    if provider=="gamestores":
        if any(k.casefold() in ("secretkey","apikey","secret") and v for k,v in cfg.items()):
            raise Problem(409, "Магазин настроен в серверном приложении. Используйте его для управления заказами.")
        if not getattr(link,"gamestores_key",""):
            raise Problem(400, "Введите ключ GameStores в мастере подключения на ПК.")
        scope=(cfg.get("ShopId"),cfg.get("ServerId"))
        if (not all(type(v) is int and 0<=v<2**31 for v in scope) or not scope[0] or
                len({k.casefold() for k in cfg})!=len(cfg) or
                any(k.casefold() in ("storeid","gamestoresserverid") for k in cfg)):
            raise Problem(400, "Проверьте ID магазина и сервера GameStores.")
        if getattr(link,"gs_scope",scope)!=scope:
            raise Problem(409, "Магазин GameStores изменился. Подключитесь с ключом этого магазина.")
        link.gs_scope=scope
    return cfg, info["configRead"]["sourceRevision"]


def _read(link, refresh):
    # Direct.call serializes requests, including config saves. An external
    # config writer may still change the rules during the HTTPS request.
    import orders
    cfg, rev = _settings(link)
    previous = getattr(link, "shop_queue", None)
    if not refresh:
        if not previous or previous[0] != rev:
            raise Problem(409, "Сначала синхронизируйте заказы с текущими настройками.")
        return previous[1]
    key = getattr(link, "wargm_key", "")
    if not key:
        raise Problem(400, "Введите ключ WarGM в мастере на ПК при подключении.")
    scope = (cfg.get("ProjectId"), cfg.get("WargmServerId", 0))
    if getattr(link, "shop_scope", scope) != scope:
        raise Problem(409, "Магазин изменился. Подключитесь снова с ключом этого проекта.")
    try:
        summary, rows = orders.sync(dict(cfg, ApiKey=key))
        if (summary.get("synced") is not True or not isinstance(rows, list)
                or summary.get("pending") != len(rows)):
            raise ValueError()
        public = json.dumps([summary, rows], ensure_ascii=False, allow_nan=False)
        if key in public or len(public.encode()) > 4 * 1024 * 1024:
            raise ValueError()
    except Exception:
        # Never pass an upstream URL, error or response body to the browser.
        raise Problem(502, "WarGM не подтвердил полный список заказов. Предыдущая очередь сохранена.") from None
    if _settings(link)[1] != rev:
        raise Problem(409, "Во время синхронизации настройки изменились. Перечитайте их.")
    link.shop_scope = scope
    stamp = datetime.now(timezone.utc).isoformat()
    event = dict(utc=stamp, status="synced", fetched=summary["fetched"],
                 pending=len(rows), skipped=summary["skipped"])
    link.shop_queue = (rev, dict(pending=rows, log=[event], syncedUtc=stamp,
                                 delivered=None, confirmed=None, previewOnly=True))
    return dict(summary, syncedUtc=stamp, previewOnly=True,
                message="Список обновлён на ПК. Выдача и подтверждение заказов не запускались.")


_TARGET = {"steamId", "runtimeKey", "name", "profileId", "userProfileId", "serverUserProfileId"}
_FORM = {"mode", "itemId", "quantity", "Items", "vehicleId", "amount", "currency", "skill",
         "skillName", "allSkills", "AllSkills", "level", "skillLevel", "experience", "skillExperience",
         "strength", "constitution", "dexterity", "intelligence", "command"}


def _manual(link, body):
    # The UI sends inactive form fields as well. Never let a manual grant
    # inherit an order id, arbitrary command or implicit confirmation.
    import managed
    if set(body) - _TARGET - _FORM or body.get("command"):
        raise Problem(400, "Проверьте форму ручной выдачи.")
    target = {k: body[k] for k in _TARGET if k in body}
    if body.get("mode") == "item":
        path = "player/item-batch"
        target["Items"] = body.get("Items")
    elif body.get("mode") == "vehicle":
        path = "player/spawn-vehicle"
        target["vehicleId"] = body.get("vehicleId")
    else:
        raise Problem(422, "В этом режиме можно вручную выдать набор предметов или транспорт.")
    result = managed.route(link, "POST", path, target)
    return dict(result, manual=True, orderConfirmed=False,
                message=result["message"] + " Статус заказа в WarGM не изменён.")


def route(link, method, path, query, body):
    if path.startswith("gamestores/"):
        import gamestores
        return gamestores.route(link,method,path,query,body)
    if query or (body and path not in ("wargm/manual-deliver", "wargm/confirm-delivered")):
        raise Problem(400, "Проверьте параметры запроса WarGM.")
    if method == "POST" and path == "wargm/manual-deliver":
        return _manual(link, body)
    if (method, path) in (("GET", "wargm/pending"), ("POST", "wargm/sync")):
        return _read(link, method == "POST")
    if method=="POST" and path in ("wargm/deliver-pending", "wargm/confirm-delivered"):
        import settlement
        return settlement.run(link, path=="wargm/confirm-delivered", body)
    raise Problem(501, "Эта операция WarGM недоступна. Заказы и их статусы не изменены.")
