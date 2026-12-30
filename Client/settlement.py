"""Reconcile pending WarGM orders against the game host's durable receipts."""
from hashlib import sha256
import json
import re
import time
import uuid

from hosting import Problem
import managed
import orders


def _key(cfg, row):
    if row.get("provider")=="gamestores":
        project,server=str(cfg["ShopId"]),str(cfg["ServerId"])
        fields=("gamestores-v1",project,server,row["operationId"],row["steamId"],row["productId"],
                row["mode"],str(row.get("amount","")),row.get("itemsSpec",""),row.get("vehicleId",""))
        if row["mode"]=="vip":
            fields+=(str(row["durationDays"]),row["tier"])
        elif row["mode"] in orders.REVIEW_MODES:
            fields+=(row["reward"],)
        return dict(provider="gamestores",order=row["operationId"],project=project,server=server,
                    mode=row["mode"],steamId=row["steamId"],spec=sha256("\n".join(fields).encode()).hexdigest())
    fields = ("operationId","steamId","offerId","mode","vehicleId","amount","itemsSpec","quantity")
    spec = {name: row.get(name) for name in fields}
    if row["mode"]=="vip":
        spec.update(durationDays=row["durationDays"],tier=row["tier"])
    elif row["mode"] in orders.REVIEW_MODES:
        spec.update(amount=None,reward=row["reward"])
    spec["claim"] = cfg.get("UseClaimInsteadOfSuccess",False)
    if type(spec["claim"]) is not bool:
        raise Problem(400, "Проверьте способ подтверждения WarGM.")
    return dict(order=row["operationId"], project=str(cfg["ProjectId"]), server=str(cfg["WargmServerId"]),
                mode=row["mode"], steamId=row["steamId"],
                spec=sha256(json.dumps(spec,sort_keys=True,allow_nan=False).encode()).hexdigest())


def _step(link, key, action, **args):
    rec = link.command("shop_journal",dict(key,action=action,**args))
    if (not isinstance(rec, dict) or rec.get("provider")!=key.get("provider")
            or rec.get("order")!=key["order"] or rec.get("spec")!=key["spec"]
            or type(rec.get("changed")) is not bool or type(rec.get("needsReview")) is not bool
            or rec.get("stage") not in ("new","reserved","issued","confirming","confirmed")
            or rec["stage"]!="new" and (not isinstance(rec.get("ticket"),str)
                                       or not re.fullmatch("[a-f0-9]{32}",rec["ticket"]))
            or rec["changed"] and (action=="status" or rec["ticket"]!=args["ticket"])):
        raise Problem(502, "Не удалось сверить журнал покупки. Проверьте её до дальнейших действий.")
    return rec


def _target(snapshot,row,cfg):
    matches = [p for p in snapshot["players"] if p.get("steamId")==row["steamId"]]
    if len(matches)!=1:
        return None
    player=matches[0]
    if cfg.get("RequireRecipientName",False) and (
            not row["recipientName"] or player.get("name") != row["recipientName"]):
        return None
    if (not isinstance(player.get("runtimeKey"),str) or not player["runtimeKey"].strip()
            or not isinstance(player.get("profileId"),str)
            or not re.fullmatch("[1-9][0-9]{0,18}",player["profileId"])):
        return None
    return dict(steamId=row["steamId"],runtimeKey=player["runtimeKey"],profileId=player["profileId"])


def _deliver(link, key, cfg, row, expected_target=None):
    snapshot=link.command("players_snapshot",{})
    link.check_snapshot(snapshot)
    target=_target(snapshot,row,cfg)
    if target is None or expected_target is not None and target!=expected_target:
        return "offline"
    mode=key["mode"]
    ticket=uuid.uuid4().hex
    fields=dict(ticket=ticket,runtimeKey=target["runtimeKey"],profileId=target["profileId"])
    if mode=="item":
        path="player/item-batch"
        parts=[s.split("|") for s in row["itemsSpec"].split(";")]
        target["Items"]=[dict(ItemId=item,Quantity=int(n)) for item,n in parts]
        fields.update(lines=len(parts),quantity=sum(p["Quantity"] for p in target["Items"]))
    elif mode=="vehicle":
        path="player/spawn-vehicle"
        target["vehicleId"]=fields["vehicleId"]=row["vehicleId"]
    elif mode in ("money","gold"):
        path=None
        fields["amount"]=row["amount"]
    elif mode=="vip":
        path=None
        fields.update(durationDays=row["durationDays"],tier=row["tier"])
    elif mode in orders.REVIEW_MODES:
        path=None
        fields.update(reward=row["reward"])
    else:
        return "unsupported"
    if path:
        # Validate even before acquiring the durable reservation.
        checked=managed._arguments(path,target)
        fingerprint=json.dumps(checked,sort_keys=True,ensure_ascii=False)
        if getattr(link,"managed_pending",{}).get(fingerprint,(0,))[0]>time.monotonic():
            return "waiting"
    receipt=_step(link,key,"begin",**fields)
    if not receipt["changed"]:
        return receipt["stage"]
    if not path:
        _verify_reward(key,receipt,row)
        _verify_vip(key,receipt,row)
        # A late credit callback persists its own receipt. A second grant is never needed.
        return receipt["stage"]
    if receipt["stage"]!="reserved":
        raise Problem(409,"Заказ уже обрабатывается.")
    managed.route(link,"POST",path,target,ticket=ticket)
    return _step(link,key,"receipt",ticket=ticket)["stage"]


def _verify_vip(key,rec,row):
    if key["mode"]=="vip" and rec["stage"] not in ("new","reserved"):
        if (rec.get("tier")!=row["tier"] or type(rec.get("durationDays")) is not int
                or rec["durationDays"]!=row["durationDays"] or type(rec.get("expiresAt")) is not int
                or rec["expiresAt"]<=0):
            raise Problem(409,"Журнал не подтвердил уровень или срок VIP.")


def _verify_reward(key,rec,row):
    if key["mode"] in orders.REVIEW_MODES and rec["stage"]!="new":
        if (rec.get("reward")!=row["reward"] or rec["stage"]!="reserved" and not rec["needsReview"]):
            raise Problem(409,"Журнал не подтвердил состав награды.")


def _review(key,rec,row):
    payload={"items":row["itemsSpec"]} if key["mode"]=="item" else {"reward":row["reward"]}
    return dict(order=key["order"],ticket=rec["ticket"],steamId=key["steamId"],**payload)


def _confirm(link,key,cfg,receipt,review):
    token=receipt["ticket"]
    number=key["order"]
    manual=key["mode"]=="item" or key["mode"] in orders.REVIEW_MODES
    if manual and (not receipt["needsReview"] or
            review!={"reviewed":number,"ticket":token}):
        return "review"
    if review and (not manual or review["reviewed"]!=number):
        return "issued"
    state=_step(link,key,"confirm",ticket=token,reviewed=review.get("reviewed",""))
    if key["mode"] in orders.REVIEW_MODES and (
            state.get("reward")!=receipt["reward"] or not state["needsReview"]):
        raise Problem(409,"Состав награды изменился до подтверждения.")
    if not state["changed"] or state["stage"]!="confirming":
        return state["stage"]
    gs=key.get("provider")=="gamestores"
    label="GameStores" if gs else "WarGM"
    try:
        if gs:
            import gamestores
            accepted=gamestores.confirm(dict(cfg,SecretKey=link.gamestores_key),number,key["steamId"])
        else:
            accepted=orders.confirm(dict(cfg,ApiKey=link.wargm_key),number)
        if accepted is not True:
            raise ValueError()
    except Exception:
        raise Problem(502,f"Статус покупки в {label} неизвестен. Сверьте номер в магазине. Повтора не будет.") from None
    final=_step(link,key,"complete",ticket=token)
    if final["stage"]!="confirmed":
        raise Problem(502,f"{label} принял подтверждение. Проверьте журнал на сервере.")
    return "confirmed"


def run(link,confirm,body,*,stop=None,expected=None,claim=None):
    from commerce import _settings, _read
    if (body and (not confirm or set(body)!={"reviewed","ticket"}
            or not isinstance(body["reviewed"],str) or not re.fullmatch("[1-9][0-9]{0,29}",body["reviewed"])
            or not isinstance(body["ticket"],str) or not re.fullmatch("[a-f0-9]{32}",body["ticket"]))):
        raise Problem(400,"Проверьте номер покупки и её квитанцию.")
    cfg,rev=_settings(link)
    if expected is not None and expected!=rev:
        raise Problem(409,"Настройки магазина изменились. Автовыдача остановлена.")
    previous=getattr(link,"shop_queue",None)
    if not previous or previous[0]!=rev or not getattr(link,"wargm_key",""):
        raise Problem(409,"Сначала обновите очередь WarGM с текущим ключом и настройками.")
    if not confirm and cfg.get("AutoDeliverPending") is not True:
        raise Problem(409,"В настройках магазина выключена выдача очереди.")
    limit=cfg.get("AutoDeliveryMaxPerRun",5)
    if claim is not None:
        limit=cfg.get("ManualClaimMaxPerRun",limit)
    if type(limit) is not int or not 1<=limit<=100:
        raise Problem(400,"Укажите от 1 до 100 заказов за проход.")
    approved={r["operationId"]:_key(cfg,r) for r in previous[1]["pending"] if r.get("deliveryEligible") is True
              and (claim is None or r["steamId"]==claim["steamId"])}
    if not approved:
        raise Problem(409,"Нет проверенных заказов. Сверьте ID товара, получателя, правило и сервер.")
    _read(link,True)
    if link.shop_queue[0]!=rev:
        raise Problem(409,"Настройки магазина изменились.")
    results=[]
    reviews=[]
    count=0
    started=time.monotonic()
    for row in link.shop_queue[1]["pending"]:
        if count>=limit or time.monotonic()-started>25 or stop is not None and stop.is_set():
            break
        number=row["operationId"]
        if row.get("deliveryEligible") is not True or body and body["reviewed"]!=number:
            continue
        key=_key(cfg,row)
        if key!=approved.get(number):
            continue
        current=_step(link,key,"status")
        _verify_vip(key,current,row)
        _verify_reward(key,current,row)
        status=current["stage"]
        if status=="reserved" and key["mode"] in ("item","vehicle"):
            try:
                current=_step(link,key,"receipt",ticket=current["ticket"])
            except Problem as exc:
                if exc.status!=422:
                    raise
            status=current["stage"]
        if not confirm and status=="new":
            status=_deliver(link,key,cfg,row,expected_target=claim)
            if status not in ("offline","waiting"):
                count+=1
        elif confirm and status=="issued":
            status=_confirm(link,key,cfg,current,body)
            if status=="review":
                reviews.append(_review(key,current,row))
            else:
                count+=1
        results.append(dict(operationId=number,status=status))
        if status=="reserved" and current["stage"]=="new":
            # Reconcile a deferred credit on a later pass.
            break
    if body and not results:
        raise Problem(409,"Покупка больше не соответствует проверенной очереди.")
    return dict(results=results,review=reviews,processed=count,
                message="Сверьте статусы заказов. Отправка команды не подтверждает получение предметов.")


def _claim(link,cfg,rev,stop):
    from commerce import _read
    packet=dict(project=str(cfg["ProjectId"]),server=str(cfg["WargmServerId"]),claimId=uuid.uuid4().hex)
    pending=link.command("shop_journal",dict(packet,action="claim"))
    if pending.get("pending") is False:
        return False
    if pending.get("pending") is not True or pending.get("claimId")!=packet["claimId"]:
        raise ValueError()
    target={k:pending[k] for k in ("steamId","runtimeKey","profileId")}
    reply=dict(packet,action="claim-result",outcome="failed")
    previous=getattr(link,"shop_queue",None)
    try:
        snapshot=link.command("players_snapshot",{})
        link.check_snapshot(snapshot)
        if _target(snapshot,target,{})!=target:
            return True
        summary=_read(link,True)
        if link.shop_queue[0]!=rev:
            raise ValueError()
        rows=[r for r in link.shop_queue[1]["pending"] if r["steamId"]==target["steamId"]]
        approved={r["operationId"]:_key(cfg,r) for r in rows if r.get("deliveryEligible") is True}
        if not rows and not summary["skipped"]:
            reply.update(outcome="empty")
        elif approved:
            issued=run(link,False,{},stop=stop,expected=rev,claim=target)
            states={r["operationId"]:r["status"] for r in issued["results"]}
            # Only settle rows in the original player request, never a new
            # addition to the queue that arrived during the two reads.
            if any(v=="issued" and approved[k]["mode"] in ("vip","vehicle","money","gold") for k,v in states.items()):
                link.shop_queue=(rev,dict(pending=rows))
                settled=run(link,True,{},stop=stop,expected=rev,claim=target)
                states.update({r["operationId"]:r["status"] for r in settled["results"]})
            if len(rows)==len(approved)==len(states)<=100 and all(v=="confirmed" for v in states.values()):
                reply.update(outcome="checked",receipts=[{k:key[k] for k in ("order","spec","mode")}
                             for key in approved.values()])
            elif any(v in ("issued","review") and approved[k]["mode"]=="item" for k,v in states.items()):
                reply.update(outcome="items")
            elif any(v in ("issued","review") and approved[k]["mode"] in orders.REVIEW_MODES for k,v in states.items()):
                reply.update(outcome="reward")
            else:
                reply.update(outcome="pending")
    finally:
        link.shop_queue=previous
        if not link.broken and not stop.is_set():
            link.command("shop_journal",reply)
    return True


def poll(link,stop,report,*,player_requests=False):
    """Explicit session opt-in only. Never use a changed ruleset without reconnecting."""
    from commerce import _settings, _read
    expected=None
    due=0
    while not stop.is_set():
        try:
            with link.lock:
                if stop.is_set():
                    return
                cfg,rev=_settings(link)
                interval=cfg.get("PollIntervalSeconds")
                if (cfg.get("AutoDeliverPending") is not True or type(interval) is not int
                        or not (0 if player_requests else 1)<=interval<=86400 or expected is not None and expected!=rev):
                    report("Автовыдача остановлена. Проверьте правила, переключатель и интервал WarGM.")
                    return
                expected=rev
                claimed=player_requests and _claim(link,cfg,rev,stop)
                if claimed:
                    report("Проверена заявка /wargm. Сверьте предметы в игре перед подтверждением.")
                elif interval and time.monotonic()>=due:
                    _read(link,True)
                    if link.shop_queue[0]!=expected:
                        raise ValueError()
                    if not stop.is_set() and any(r.get("deliveryEligible") is True
                                                 for r in link.shop_queue[1]["pending"]):
                        result=run(link,False,{},stop=stop,expected=expected)
                        if result["processed"]:
                            report("Обработано заказов WarGM за проход — "+str(result["processed"])+
                                   ". Проверьте выдачу и подтвердите заказы в магазине.")
                    due=time.monotonic()+max(interval,15)
            if stop.wait(3 if player_requests else max(interval,15)):
                return
        except Exception:
            report("Автовыдача остановлена. Проверьте настройки, соединение и журнал WarGM перед подключением.")
            return
