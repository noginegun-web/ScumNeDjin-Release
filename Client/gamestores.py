"""GameStores shopping baskets. HTTPS is confined to the operator's process."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import re
import time
import uuid

import orders
import settlement
from hosting import Problem
from commerce import _settings


_ERROR = "GameStores не подтвердил содержимое корзин. Предыдущая очередь сохранена."
_ACK = "GameStores не подтвердил заказ. Проверьте его номер и журнал выдачи."
_CONTAINERS = ("data", "items", "response", "responce", "result")
_STEAM = ("steam_id", "steamid", "steam64", "steam_id64", "steamid64")
_ITEM = re.compile(r"(?=.*[A-Za-z])[A-Za-z0-9_.-]{1,192}")


def _check(value):
    if not value:
        raise ValueError(_ERROR)


def _field(row, names, *, default="", limit=256):
    values = set()
    for k in names:
        if k not in row:
            continue
        value = row[k]
        _check(type(value) in (str, int))
        value = str(value)
        _check(len(value)<=limit and not any(ord(c)<32 or 127<=ord(c)<160 for c in value))
        if value:
            values.add(value)
    _check(len(values)<=1)
    return next(iter(values), default)


def _integer(cfg, key, default, low, high):
    value = cfg.get(key, default)
    _check(type(value) is int and low<=value<=high)
    return value


def _credentials(cfg):
    shop = _integer(cfg, "ShopId", 0, 1, 2147483647)
    server = _integer(cfg, "ServerId", 0, 0, 2147483647)
    key = cfg.get("SecretKey")
    _check(cfg.get("Enabled") is True and isinstance(key, str) and 1<=len(key)<=1024
           and not any(c.isspace() or not c.isprintable() for c in key) and key!="[REDACTED]")
    _check(cfg.get("AllowUnsafeCommandDelivery", False) is False)
    return {"shop_id":str(shop), "secret":key, "server":str(server)}


def _context(obj, query, steam):
    for names, expected in ((("shop_id","shopid","store_id","storeid"),query["shop_id"]),
                            (("server","server_id","serverid"),query["server"]), (_STEAM,steam)):
        for key in names:
            if key in obj:
                _check(type(obj[key]) in (str,int) and str(obj[key])==expected)
    for key in ("error","errors","exception"):
        if key in obj:
            _check(obj[key] is None or obj[key] is False or obj[key]=="" or obj[key]==[])


def _decode(raw, query, steam, *, order=None):
    _check(0<len(raw)<=orders._LIMIT)
    value=json.loads(raw.decode("utf-8-sig"), object_pairs_hook=orders._pairs,
                     parse_float=orders._finite, parse_constant=orders._finite)
    for _ in range(5):
        if isinstance(value,list):
            _check(order is None and len(value)<500)
            return value
        _check(isinstance(value,dict))
        _context(value,query,steam)
        code=_field(value,("code",))
        children=[value[k] for k in _CONTAINERS if isinstance(value.get(k),(dict,list))]
        _check(len(children)<=1)
        _check(value.get("has_more",False) is False and value.get("hasmore",False) is False
               and not value.get("next") and not value.get("next_page"))
        if code=="104":
            _check(order is None and (not children or children==[[]]) and _field(value,("total",),default="0")=="0")
            return []
        status=[value[k] for k in ("status","state","result") if k in value
                and not (k=="result" and isinstance(value[k],(dict,list)))]
        _check(all(isinstance(v,str) and v.casefold() in ("ok","success") for v in status))
        for key in ("success","ok"):
            if key in value:
                _check(value[key] is True)
                status.append(True)
        _check(code in ("","100","107"))
        if order is not None:
            _check(status or code)
            for record in [value,*children]:
                _check(isinstance(record,dict))
                _context(record,query,steam)
                _check(_field(record,("id","bucket_id","bucketid"),default=order)==order)
                _check("gived" not in record or record["gived"] is True)
                if record is not value:
                    _check(not set(record).intersection({"code","status","state","success","ok","result"}))
            return True
        _check(len(children)==1)
        if "total" in value:
            _check(isinstance(children[0],list) and _field(value,("total",))==str(len(children[0])))
        value=children[0]
    raise ValueError(_ERROR)


def _matching(rules, bucket, product, title, command):
    matches=[]
    for rule in rules:
        if rule.get("enabled",True) is not True:
            continue
        row_id=_field(rule,("matchbucketid","matchid"))
        sku=_field(rule,("matchproductid","matchitemid","matchobjectid"))
        name=_field(rule,("matchtitlecontains",))
        text=_field(rule,("matchcommandcontains",))
        # A product number never doubles as the basket row number.
        if row_id or sku:
            if (not row_id or row_id==bucket) and (not sku or sku.casefold()==product.casefold()):
                matches.append(rule)
        elif (name and name.casefold() in title.casefold()) or (text and text.casefold() in command.casefold()):
            matches.append(rule)
    return matches


def _delivery(rule):
    mode=_field(rule,("deliverymode","mode")).lower()
    if mode in orders._MODES["vip"]:
        _check(orders._vip(rule))
        return dict(mode="vip",durationDays=rule["durationdays"],tier=rule["tier"])
    review=orders._review_mode(mode)
    if review:
        return dict(mode=review,reward=orders._reward(rule,review))
    if mode in ("money","balance","currency","gold"):
        return dict(mode="gold" if mode=="gold" else "money",amount=_integer(rule,"amount",0,1,2147483647))
    if mode in ("vehicle","spawnvehicle"):
        asset=_field(rule,("vehicleasset","vehicleid"))
        _check(re.fullmatch(r"(?:Vehicle:)?[A-Za-z0-9_]{1,96}",asset))
        normalized=orders._vehicle(asset)
        _check(re.fullmatch(r"[A-Za-z0-9_]{1,96}",normalized))
        return dict(mode="vehicle",vehicleId=normalized)
    _check(mode in ("spawnitem","item","items"))
    items=rule.get("items",[])
    _check(isinstance(items,list) and len(items)<=100)
    if not items:
        items=[dict(itemid=rule.get("itemid"),quantity=rule.get("quantity",1))]
    result=[]
    for item in items:
        part=orders._object(item)
        _check(set(part)=={"itemid","quantity"})
        token=part["itemid"]
        _check(isinstance(token,str) and _ITEM.fullmatch(token) and ".." not in token)
        result.append((token,_integer(part,"quantity",0,1,100)))
    return dict(mode="item",itemId=result[0][0],quantity=result[0][1],
                itemsSpec=";".join(f"{token}|{quantity}" for token,quantity in result))


def _rows(cfg, players):
    query=_credentials(cfg)
    timeout=_integer(cfg,"HttpTimeoutSeconds",20,1,20)
    workers=_integer(cfg,"SyncMaxConcurrency",4,1,8)
    rules=cfg.get("Rules")
    _check(isinstance(rules,list) and len(rules)<=500)
    rules=[orders._object(r) for r in rules]
    _check(all(type(r.get("enabled",True)) is bool for r in rules))
    _check(isinstance(players,list) and len(players)<=512)
    ids=[p["steamId"] for p in players]
    _check(len(set(ids))==len(ids) and all(orders._BUYER.fullmatch(i) for i in ids))
    deadline=time.monotonic()+timeout

    def fetch(steam):
        raw=orders._download(dict(query,items="true",steam_id=steam),"gs_items",
                             timeout=deadline-time.monotonic())
        return _decode(raw,query,steam)

    seen=set()
    skipped=[]
    pending=[]
    now=datetime.now(timezone.utc).isoformat()
    size=0
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for player,entries in zip(players,pool.map(fetch,ids)):
            steam=player["steamId"]
            for item in entries:
                _check(isinstance(item,dict))
                _context(item,query,steam)
                bucket=_field(item,("id","bucketid","bucket_id"))
                _check(orders._digits(bucket) and bucket not in seen and len(seen)<499)
                seen.add(bucket)
                product=_field(item,("item_id","itemid","product_id","productid"))
                _check(not product or re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}",product))
                title=_field(item,("name","title"))
                command=_field(item,("command","commands"),limit=4096)
                if not command and isinstance(item.get("data"),dict):
                    command=_field(item["data"],("command","commands"),limit=4096)
                matches=_matching(rules,bucket,product,title,command)
                if not matches and cfg.get("AllowDirectItemIdDelivery") is True:
                    quantity=_field(item,("amount","quantity","count"),default="1")
                    _check(orders._digits(quantity) and int(quantity)<=100)
                    matches=[dict(deliverymode="item",itemid=product,quantity=int(quantity))]
                try:
                    _check(len(matches)==1)
                    spec=_delivery(matches[0])
                except ValueError:
                    if len(skipped)<10:
                        skipped.append(dict(operationId=bucket,offerId=product,title=title,
                                            reason="Проверьте соответствие товара единственному правилу и состав выдачи."))
                    continue
                row=dict(provider="gamestores",operationId=bucket,bucketId=bucket,offerId=product,productId=product,
                         title=title,steamId=steam,recipientName=player.get("name",""),deliveryEligible=True,
                         createdAtUtc=now,key=f"gamestores:{query['shop_id']}:{query['server']}:id:{bucket}",**spec)
                size+=len(json.dumps(row,ensure_ascii=False).encode())
                _check(size<=orders._LIMIT)
                pending.append(row)
    summary=dict(synced=True,players=len(players),fetched=len(seen),pending=len(pending),
                 skipped=len(seen)-len(pending),skippedPreview=skipped)
    public=json.dumps([summary,pending],ensure_ascii=False,allow_nan=False)
    _check(json.dumps(query["secret"],ensure_ascii=False)[1:-1] not in public and len(public.encode())<=orders._LIMIT)
    return summary,pending


def sync(cfg, players):
    try:
        return _rows(cfg,players)
    except Exception:
        pass
    raise ValueError(_ERROR)


def confirm(cfg, order, steam):
    try:
        query=_credentials(cfg)
        _check(isinstance(order,str) and orders._digits(order) and orders._BUYER.fullmatch(steam))
        raw=orders._download(dict(query,gived="true",id=order),"gs_given",
                             timeout=_integer(cfg,"HttpTimeoutSeconds",20,1,20))
        return _decode(raw,query,steam,order=order)
    except Exception:
        pass
    raise ValueError(_ACK)


def _snapshot(link):
    snapshot=link.command("players_snapshot",{})
    link.check_snapshot(snapshot)
    return snapshot


def _fetch(link,cfg,revision,players):
    try:
        summary,rows=sync(dict(cfg,SecretKey=link.gamestores_key),players)
    except ValueError:
        raise Problem(502,_ERROR) from None
    if _settings(link,"gamestores")[1]!=revision:
        raise Problem(409,"За время проверки настройки GameStores изменились.")
    return summary,rows


def _sync(link,cfg,rev):
    players=_snapshot(link)["players"]
    summary,rows=_fetch(link,cfg,rev,players)
    stamp=time.monotonic()
    seen={k:t for k,t in getattr(link,"gs_first_seen",{}).items() if stamp-t<=172800}
    for row in rows:
        seen.setdefault(settlement._key(cfg,row)["spec"],stamp)
    if len(seen)>4096:
        raise Problem(409,"Очередь GameStores заполнена. Проверьте незавершённые выдачи.")
    link.gs_first_seen=seen
    now=datetime.now(timezone.utc).isoformat()
    link.gs_queue=(rev,dict(pending=rows,delivered=[],confirmed=[],attempts=[],log=[
        dict(utc=now,status="synced",fetched=summary["fetched"],pending=len(rows))],
        syncedUtc=now,previewOnly=True))
    return dict(summary,syncedUtc=now,previewOnly=True)


def _queue(link,rev):
    saved=getattr(link,"gs_queue",None)
    if not saved or saved[0]!=rev:
        raise Problem(409,"Сначала обновите очередь GameStores с текущим ключом и настройками.")
    return saved[1]


def _target(snapshot,body):
    fields={"steamId","runtimeKey","name","profileId"}
    if not body or set(body)-fields or not isinstance(body.get("steamId"),str) or not orders._BUYER.fullmatch(body["steamId"]):
        raise Problem(400,"Укажите точный Steam ID получателя GameStores.")
    exact=settlement._target(snapshot,body,{})
    if exact is None or any(k!="name" and v!=exact.get(k) for k,v in body.items()):
        raise Problem(409,"Игрок сменил персонажа, отключился или не опознан.")
    return exact


def _run(link,cfg,rev,action,body,stop=None,claim_result=None):
    manual=action=="claim"
    delivering=action in ("deliver-pending","process","claim")
    confirming=action in ("confirm-delivered","process","claim")
    if delivering and not manual and cfg.get("AutoDeliverPending",True) is not True:
        raise Problem(409,"В настройках GameStores выключена выдача очереди.")
    limit=cfg.get("ManualClaimMaxPerRun" if manual else "AutoDeliveryMaxPerRun",5)
    delay=cfg.get("DeliveryDelaySeconds",0)
    if type(limit) is not int or not 1<=limit<=100 or type(delay) is not int or not 0<=delay<=86400:
        raise Problem(400,"Проверьте размер очереди и задержку выдачи GameStores.")
    review=body if action=="confirm-delivered" else {}
    if review and (set(review)!={"reviewed","ticket"} or not isinstance(review["reviewed"],str)
                   or not orders._digits(review["reviewed"]) or not isinstance(review["ticket"],str)
                   or not re.fullmatch("[0-9a-f]{32}",review["ticket"])):
        raise Problem(400,"Сверьте номер покупки GameStores и квитанцию.")
    targets={}
    previous=None
    if manual:
        target=_target(_snapshot(link),body)
        targets[target["steamId"]]=target
        players=[target]
    elif action=="process":
        players=_snapshot(link)["players"]
    else:
        previous=_queue(link,rev)
        approved={r["operationId"]:settlement._key(cfg,r) for r in previous["pending"]}
        # A receipt can be confirmed after logout. Delivery still requires an
        # exact live target. Never substitute a different recipient or a new cart.
        players=[{"steamId":s} for s in dict.fromkeys(r["steamId"] for r in previous["pending"]
                 if not review or r["operationId"]==review["reviewed"])]
    summary,rows=_fetch(link,cfg,rev,players)
    results=[]
    reviews=[]
    count=0
    started=time.monotonic()
    first_seen=getattr(link,"gs_first_seen",{})
    link.gs_first_seen={k:t for k,t in first_seen.items() if started-t<=172800}
    for row in rows:
        if count>=limit or time.monotonic()-started>25 or stop is not None and stop.is_set():
            break
        number=row["operationId"]
        key=settlement._key(cfg,row)
        if previous is not None and approved.get(number)!=key or review and review["reviewed"]!=number:
            continue
        rec=settlement._step(link,key,"status")
        settlement._verify_vip(key,rec,row)
        settlement._verify_reward(key,rec,row)
        status=rec["stage"]
        if status=="reserved" and key["mode"] in ("item","vehicle"):
            # Recover a late result with the original ticket. No new game call.
            try:
                rec=settlement._step(link,key,"receipt",ticket=rec["ticket"])
            except Problem as exc:
                if exc.status!=422:
                    raise
            status=rec["stage"]
        acted=False
        if delivering and status=="new":
            seen=link.gs_first_seen
            if len(seen)>=4096 and key["spec"] not in seen:
                raise Problem(409,"Очередь GameStores заполнена. Проверьте незавершённые выдачи.")
            if time.monotonic()-seen.setdefault(key["spec"],started)<delay:
                status="waiting"
            else:
                if _settings(link,"gamestores")[1]!=rev:
                    raise Problem(409,"Настройки магазина изменились до выдачи.")
                status=settlement._deliver(link,key,cfg,row,expected_target=targets.get(row["steamId"]))
                acted=status not in ("waiting","offline")
                if status=="issued" and confirming:
                    rec=settlement._step(link,key,"status")
                    settlement._verify_vip(key,rec,row)
                    settlement._verify_reward(key,rec,row)
                    status=rec["stage"]
        if confirming and status=="issued" and not (stop and stop.is_set()):
            manual_review=key["mode"]=="item" or key["mode"] in orders.REVIEW_MODES
            if manual_review and not review:
                if action=="confirm-delivered":
                    if not rec["needsReview"]:
                        raise Problem(409,"Проверьте квитанцию предметов GameStores.")
                    reviews.append(settlement._review(key,rec,row))
                    status="review"
            else:
                if review and (not manual_review or review["ticket"]!=rec["ticket"]):
                    raise Problem(409,"Квитанция не соответствует заказу.")
                if _settings(link,"gamestores")[1]!=rev:
                    raise Problem(409,"Настройки магазина изменились до подтверждения.")
                status=settlement._confirm(link,key,cfg,rec,review)
                acted=True
        count+=int(acted)
        results.append(dict(operationId=number,status=status))
        if status=="reserved" or len(reviews)>=limit:
            break
    if review and (len(results)!=1 or results[0]["status"]!="confirmed"):
        raise Problem(409,"Покупка больше не соответствует проверенной очереди.")
    if previous is not None:
        previous["attempts"]=results
        previous["delivered"]=[r for r in results if r["status"] in ("issued","review","confirming","confirmed")]
        previous["confirmed"]=[r for r in results if r["status"]=="confirmed"]
    if manual and claim_result is not None:
        completed={r["operationId"] for r in results if r["status"]=="confirmed"}
        items={r["operationId"] for r in results if r["status"]=="issued"}
        if summary["fetched"]==0:
            claim_result.update(outcome="empty")
        elif len(completed)==summary["fetched"] and len(completed)<=100:
            claim_result.update(outcome="checked",receipts=[
                dict(order=r["operationId"],spec=settlement._key(cfg,r)["spec"],mode=r["mode"]) for r in rows])
        elif any(r["mode"]=="item" and r["operationId"] in items for r in rows):
            claim_result.update(outcome="items")
        elif any(r["mode"] in orders.REVIEW_MODES and r["operationId"] in items for r in rows):
            claim_result.update(outcome="reward")
        else:
            claim_result.update(outcome="pending")
    return dict(results=results,review=reviews,processed=count,
                message="Сверьте статусы заказов. Подтверждайте получение только после проверки в игре.")


def route(link,method,path,query,body):
    action=path.removeprefix("gamestores/")
    if query or (body and action not in ("claim","confirm-delivered")):
        raise Problem(400,"Проверьте параметры запроса GameStores.")
    if (method,action) not in {("GET","pending"),("POST","sync"),("POST","claim"),
                                ("POST","process"),("POST","confirm-delivered"),("POST","deliver-pending")}:
        raise Problem(404,"Неизвестная операция GameStores.")
    cfg,rev=_settings(link,"gamestores")
    if action=="pending":
        return _queue(link,rev)
    if action=="sync":
        return _sync(link,cfg,rev)
    return _run(link,cfg,rev,action,body)


def poll(link,stop,report):
    """Explicit desktop opt-in. Claims do not enable unattended delivery."""
    expected=None
    due=0
    while not stop.is_set():
        try:
            with link.lock:
                if stop.is_set():
                    return
                cfg,rev=_settings(link,"gamestores")
                if expected is not None and expected!=rev:
                    raise ValueError()
                expected=rev
                interval=_integer(cfg,"PollIntervalSeconds",0,0,86400)
                claim=dict(provider="gamestores",project=str(cfg["ShopId"]),
                           server=str(cfg["ServerId"]),claimId=uuid.uuid4().hex)
                pending=link.command("shop_journal",dict(claim,action="claim"))
                if type(pending.get("pending")) is not bool:
                    raise ValueError()
                result=None
                if pending["pending"]:
                    if pending.get("claimId")!=claim["claimId"]:
                        raise ValueError()
                    target={k:pending[k] for k in ("steamId","runtimeKey","profileId")}
                    reply=dict(claim,action="claim-result",outcome="failed")
                    try:
                        result=_run(link,cfg,rev,"claim",target,stop,reply)
                    finally:
                        if not link.broken and not stop.is_set():
                            link.command("shop_journal",reply)
                elif (interval and cfg.get("RequirePlayerClaim",True) is False
                      and cfg.get("AutoDeliverPending") is True and time.monotonic()>=due):
                    result=_run(link,cfg,rev,"process",{},stop)
                    due=time.monotonic()+max(15,interval)
                if result and result["processed"]:
                    report("Заказов GameStores обработано за проход — "+str(result["processed"])+
                           ". Проверьте получение предметов в игре и подтвердите их в магазине.")
            if stop.wait(3):
                return
        except Exception:
            report("Опрос GameStores остановлен. Сверьте ключ, настройки, соединение и квитанции.")
            return
