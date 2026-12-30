-- RaidAlerts v1. Load after main.lua helpers. No production auto-enable.
if _G.RaidAlerts then return end
local directory=debug.getinfo(1,"S").source:sub(2):match("^(.*[\\/])")
local Core=assert(loadfile(directory.."raid_alerts_core.lua"))()
local Outbox=assert(loadfile(directory.."raid_alerts_outbox.lua"))()
local extended=Core.eventsVersion==2 and Outbox.eventsVersion==2
-- A missing optional codec disables only the structured kill feed.
local codecOk,codec=pcall(function() return assert(loadfile(directory.."bot_shop_json.lua"))() end)
local path=STATE_DIR.."\\raid-alerts-journal.jsonl"
local maxJournal=8*1024*1024
local minimumDamage=25
local bytes,records,storageBad=0,{},false
local input,openError,openCode=io.open(path,"rb")
if input then
  bytes=input:seek("end") or maxJournal+1; input:seek("set",0)
  if bytes>maxJournal then storageBad=true else
    local content=input:read("*a")
    if not content or (#content>0 and content:sub(-1)~="\n") then storageBad=true else
      for line in content:gmatch("([^\n]+)\n") do
        local row=baseLootDecodeNativePage(line)
        if not row then storageBad=true; break end
        records[#records+1]=row
      end
    end
  end
  input:close()
elseif openCode~=2 then storageBad=true end -- Permission/I/O error is not a new empty store.
local function append(row)
  local line='{"steamId":'..js(row.steamId)..',"expiresAt":'..row.expiresAt..
    ',"operationId":'..js(row.operationId)..',"status":'..js(row.status)..
    ',"days":'..row.days..',"price":'..row.price..',"createdAt":'..row.createdAt..
    ',"nativeOperationId":'..js(row.nativeOperationId or "")..'}\n'
  if storageBad or bytes+#line>maxJournal then return false end
  local file=io.open(path,"ab"); if not file then return false end
  local wrote=file:write(line); local flushed=file:flush(); local closed=file:close()
  if not wrote or not flushed or not closed then storageBad=true; return false end
  bytes=bytes+#line; return true
end

local function localSource()
  local f=io.open(STATE_DIR.."\\installation.id","rb")
  if not f then return "" end
  local id=f:read(33)
  if not f:close() or type(id)~="string" or #id~=32 or not id:match("^%x+$") then return "" end
  return id
end
local known,source=pcall(localSource)
local installation=known and source or ""
local function config(damageOnly)
  -- Read the overlay once per decision. Never share a snapshot across hits,
  -- requests or payments. Damage admission only needs three switches.
  local raw=configText("raid-alerts")
  local cfg={enabled=moduleEnabled("raid-alerts",false,raw),
    damageEnabled=configBool("raid-alerts",{"DamageAlertsEnabled"},true,raw),
    damageValidated=configBool("raid-alerts",{"DamageRuntimeValidated"},false,raw)}
  if damageOnly==true then return cfg end
  cfg.validated=configBool("raid-alerts",{"RuntimeValidated"},false,raw)
  cfg.prices={configNumber("raid-alerts",{"Price7Days"},25000,raw),configNumber("raid-alerts",{"Price14Days"},50000,raw),
    configNumber("raid-alerts",{"Price30Days"},80000,raw)}
  cfg.radius=configNumber("raid-alerts",{"FlagRadiusCm"},5000,raw)
  cfg.shape=configString("raid-alerts",{"FlagZoneShape"},"square",raw)
  cfg.commandCooldown=math.max(5,configNumber("raid-alerts",{"CommandCooldownSeconds"},15,raw))
  cfg.maxAge=math.max(1,math.min(30,configNumber("raid-alerts",{"EventMaxAgeSeconds"},15,raw)))
  cfg.alertCooldown=math.max(30,math.min(300,configNumber("raid-alerts",{"AlertCooldownSeconds"},30,raw)))
  cfg.externalEnabled=configBool("raid-alerts",{"ExternalNotificationsEnabled"},false,raw)
  cfg.raw=raw
  cfg.solo=configBool("raid-alerts",{"AllowFlagOwnerWithoutSquad"},false,raw)==true
  cfg.externalSource=installation
  cfg.externalEnabled=cfg.externalEnabled and installation~=""
  if configBool("raid-alerts",{"TrapRuntimeValidated"},false,raw) then cfg.trapHooks=true end
  if configBool("raid-alerts",{"ExplosionRuntimeValidated"},false,raw) then cfg.explosionHook=true end
  return cfg
end
local function live(id)
  local info=resolvePlayerInfo(id,"",nil,"")
  if info and info.steam==id and playerInfoHasLiveRuntime(info) then return info end
end
local messages={
  disabled={"[Охрана базы] Модуль выключен.","[Base alarm] Module disabled."},
  unready={"[Охрана базы] Сервис ещё не готов. Деньги не списаны.","[Base alarm] Service not ready. You have not been charged."},
  storage={"[Охрана базы] Ошибка журнала оплаты. Обратись к администратору; повторять покупку не нужно.","[Base alarm] Payment journal error. Contact an admin; do not repeat the purchase."},
  pending={"[Охрана базы] Оплата ожидает проверки. Повторное списание заблокировано; обратись к администратору.","[Base alarm] Payment awaiting reconciliation. Repeat charges blocked; contact an admin."},
  cooldown={"[Охрана базы] Подожди несколько секунд перед следующей покупкой.","[Base alarm] Please wait before purchasing again."},
  noFlag={"[Охрана базы] Нужен собственный флаг, подходящий под настройки сервера. Деньги не списаны.","[Base alarm] An owned flag matching this server's settings is required. You have not been charged."},
  declined={"[Охрана базы] Оплата не выполнена. Проверь банковский баланс и доступность сервиса.","[Base alarm] Payment not dispatched. Check your bank balance and service availability."},
  activated={"[Охрана базы] Подписка продлена на {days} дн. Списано {price}. До {untilDate} UTC.","[Base alarm] Added {days} days for {price}. Active until {untilDate} UTC."}
}
local function reply(id,key,vars)
  local info=live(id); if not info then return end
  local text=messages[key][playerLanguage(info)=="en" and 2 or 1]
  vars.untilDate=os.date("!%Y-%m-%d %H:%M",vars.expiresAt or os.time())
  text=text:gsub("{(%w+)}",function(k) return tostring(vars[k] or "") end)
  sendTargetMessageLines(info,{text},"raid-alerts",nil,{forceQueue=true})
end
local hookState={ready=false,ids={},count=0,errors=0,queue={},busy=false,missingActor=0,
  optionalErrors=0,extraCaptured=0,killsCaptured=0,contextRetries=0,
  calls=0,filtered=0,duplicates=0,bySource={},contextRequests=0,contextErrors=0,
  eligibleRecipients=0,sendAccepted=0,sendFailed=0,dispatchRejected=0,lastKind="",lastReason="",
  endCaptured=0,endSuppressed=0,endLocationRejected=0,lastSource="",
  damageReady=false,damageCalls=0,damageObserved=0,damageCaptured=0,damageRejected=0,
  damageCoalesced=0,damageGateSkipped=0,damageQueued=0,damageSendAccepted=0,
  damageSendSuppressed=0,damageBelowThreshold=0,alertSuppressed=0,damageHookError=""}
local damageIntake,alertSent={},{}
local contextSequence=0
local bootId=tostring(os.time()).."-"..tostring(math.random(100000,999999))
local externalPath=STATE_DIR.."\\raid-alerts-notifications-v1.json"
local externalCache=loadStateArrayCache(externalPath,1024*1024,false,false)
local externalHealthy=externalCache and not externalCache.readError
local outbox=Outbox.new({now=os.time,boot=bootId,quote=js,
  decode=codecOk and codec.decode,
  rows=externalHealthy and externalCache.rows or {},
  source=function() return config().externalSource end,
  cooldown=function() return config().alertCooldown end,
  write=function(rows)
    if not externalHealthy then return false end
    return writeAll(externalPath,"["..table.concat(rows,",").."]")
  end})

local requestFile=STATE_DIR.."\\raid-request.txt"
local answerFile=STATE_DIR.."\\raid-answer.txt"
local queue,started,flight,permit={},false,nil,nil
local function steamId(value)
  return type(value)=="string" and #value==17 and value:match("^7656119%d+$")
end
local function geometry(c)
  return (c.shape=="square" or c.shape=="circle") and type(c.radius)=="number"
    and c.radius>=100 and c.radius<=100000 and c.radius==math.floor(c.radius)
end
local function coordinate(n)
  return type(n)=="number" and n>=-10000000 and n<=10000000
end
local function onGameThread()
  local ok,inside=pcall(IsInGameThread)
  return ok and inside==true
end
local function exact(tuple)
  if not tuple or not onGameThread() then return nil end
  local target=revalidateOperationTargetTuple(tuple,{requirePawn=true})
  local identity=target and baseLootValidateSquadAccessRequest(target,{baseId=1})
  if not identity or identity.profileId<=0 or identity.steamId~=tuple.steam
    or target.steam~=tuple.steam or target.runtimeKey~=tuple.runtimeKey
    or tostring(identity.profileId)~=tuple.profileId then return nil end
  return target
end
local function request(ids,event,callback)
  assert(onGameThread() and type(callback)=="function" and #ids>0 and #ids<=128)
  local cfg=config()
  assert(cfg.enabled and cfg.validated and geometry(cfg))
  local seen,copy={},{}
  for i,id in ipairs(ids) do
    assert(steamId(id) and not seen[id])
    seen[id]=true;copy[i]=id
  end
  local solo=cfg.solo and "1" or "0"
  local body,tuple
  if not event then
    assert(#copy==1)
    local info=live(copy[1])
    local identity=assert(baseLootValidateSquadAccessRequest(info,{baseId=1}))
    tuple=operationTargetTupleFromInfo(info,{requireSteam=true,requireRuntime=true})
    assert(tuple and tuple.steam==copy[1] and type(tuple.profileId)=="string"
      and identity.profileId>0 and tostring(identity.profileId)==tuple.profileId and exact(tuple))
    body="buy "..solo.." "..tuple.profileId
  elseif event.kind=="mine_kill" then
    assert(#copy==1 and event.ownerSteamId==copy[1] and steamId(event.actorSteamId)
      and not seen[event.actorSteamId])
    body="kill "..solo.." "..event.actorSteamId
  else
    local actor=event.actorSteamId
    assert((actor==nil and event.kind=="base_damage") or
      (steamId(actor) and #copy>=2 and copy[#copy]==actor))
    assert(coordinate(event.x) and coordinate(event.y) and not (event.x==0 and event.y==0))
    body=string.format("zone %s %s %.17g %.17g %d %s",solo,cfg.shape,event.x,event.y,
      cfg.radius,actor or "-")
  end
  contextSequence=contextSequence+1
  local now=os.time()
  local nonce=string.format("%08x%08x%08x%08x",now&0xffffffff,contextSequence&0xffffffff,
    math.random(0,0x7ffffffe),math.random(0,0x7ffffffe))
  return {ids=copy,event=event,tuple=tuple,callback=callback,config=cfg.raw,token=nonce,
    line=nonce.." "..body.." "..table.concat(copy," ").."\n",at=now,start=monotonicSeconds()}
end
local function current(job)
  local now=os.time()
  local age=monotonicSeconds()-job.start
  if now<job.at or now-job.at>3 or not (age>=0 and age<=2.5) then return false end
  local c=config()
  return c.enabled and c.validated and c.raw==job.config and
    (not job.tuple or exact(job.tuple)~=nil)
end
local function complete(job,bits,retry)
  local event,allowed=job.event,{}
  if bits then
    for i,id in ipairs(job.ids) do
      if bits:sub(i,i)=="1" then allowed[id]=true end
    end
    if event then
      event.admitted=true
      if not allowed[event.actorSteamId] then
        for _ in pairs(allowed) do hookState.eligibleRecipients=hookState.eligibleRecipients+1 end
      end
    end
  elseif event then
    hookState.contextErrors=hookState.contextErrors+1
    -- Only a read-only event may be retried, at most once, before delivery.
    if retry and not event.retried and not event.admitted and os.time()+1<=event.at+config().maxAge
        and #hookState.queue<256 then
      event.retried=true
      hookState.contextRetries=hookState.contextRetries+1
      hookState.queue[#hookState.queue+1]=event
      if event.kind=="base_damage" then hookState.damageQueued=hookState.damageQueued+1 end
    end
  end
  if job.tuple and allowed[job.tuple.steam] then permit=job end
  local ok=pcall(job.callback,bits~=nil,allowed)
  permit=nil
  if not ok then hookState.contextErrors=hookState.contextErrors+1 end
end
local function exchange(job)
  if not current(job) then return false end
  if not job.sent then
    if not started then
      local init=assert(package.loadlib(COMMUNITY_MOD.."native/balance-stock.dll","balance_start"))
      init()
      started=true
    end
    assert(writeAll(requestFile,job.line) and readAll(requestFile)==job.line)
    job.sent=true
    return nil
  end
  local file=io.open(answerFile,"rb")
  if not file then return nil end
  local raw=file:read(4097)
  if not file:close() then return false,true end
  if not raw or raw:sub(1,33)~=job.token.." " then return nil end
  if raw==job.token.." ERROR\n" then return false,true end
  local prefix=job.line:sub(1,-2).." "
  if #raw>4096 or #raw~=#prefix+#job.ids+1 or raw:sub(1,#prefix)~=prefix
      or raw:sub(-1)~="\n" then return false end
  local bits=raw:sub(#prefix+1,-2)
  if not bits:match("^[01]+$") then return false end
  return bits
end
local function pump()
  if not onGameThread() then return end
  local job=queue[1]
  if not job then return end
  local ok,bits,retry=pcall(exchange,job)
  if ok and bits==nil then return end
  table.remove(queue,1)
  complete(job,ok and bits or nil,not ok or retry)
  -- Send the next request now. Read its reply only on a later tick.
  local nextJob=queue[1]
  if nextJob and not nextJob.sent then
    local sent,result=pcall(exchange,nextJob)
    if not sent or result~=nil then
      table.remove(queue,1)
      complete(nextJob,nil,not sent)
    end
  end
end
local function pollLocal()
  if not queue[1] then return end
  local now=os.time()
  if flight and now>=flight.at and now-flight.at<=3 then return end
  local ticket={at=now}
  flight=ticket
  local function release() if flight==ticket then flight=nil end end
  local ok,queued=pcall(deferGameStrictQueue,function()
    if flight~=ticket then return end
    release()
    pump()
  end,"raid-context",release)
  if not ok or not queued then release() end
end
local function context(ids,event,callback)
  if event then hookState.contextRequests=hookState.contextRequests+1 end
  if #queue>=8 then return false end
  local ok,job=pcall(request,ids,event,callback)
  if not ok then
    if event then hookState.contextErrors=hookState.contextErrors+1 end
    return false
  end
  queue[#queue+1]=job
  if #queue==1 then pump() end
  return true
end
local function debit(id,price,operation,callback)
  local job=permit
  permit=nil
  local function target()
    if job and job.tuple.steam==id and config().raw==job.config then return exact(job.tuple) end
  end
  local info=target()
  if not info or not current(job) then callback("not_dispatched");return false end
  local expected="raid-"..operation
  return changeMoneyVerifiedAsync(id,info.name,-price,"Normal",info.runtimeKey,
    function(ok,_,_,details)
      local row,types=baseLootDecodeNativePage(details or "{}")
      if row and types and row.route=="ue4ss-admin-rpc+native-readback" then
        local count=0
        for _ in pairs(types) do count=count+1 end
        if count==5 and row.operationId==expected and row.commandAccepted==true and
            row.verified==true and row.uncertain==false and ok==true then
          callback("verified",expected);return
        end
        if count==5 and (row.operationId==expected or row.operationId=="") and row.commandAccepted==false
            and row.verified==false and row.uncertain==false and ok==false then
          callback("not_dispatched",row.operationId);return
        end
      end
      callback("uncertain",expected)
    end,{strictBridgePayment=true,singleRpc=true,paymentOperationId=operation,
      allowDebt=false,validateTarget=target})
end
local function ready()
  local cfg=config()
  return hookState.ready and geometry(cfg)
end
local core=Core.new({now=os.time,config=config,ready=ready,
  append=append,reply=reply,context=context,debit=debit,bootId=bootId,
  externalEnabled=function()
    local cfg=config()
    return cfg.externalEnabled and externalHealthy and
      installation~="" and cfg.externalSource==installation
  end,
  externalAlert=function(id,deadline,event,paid)
    local cfg=config()
    if event.kind=="base_damage" and (not cfg.damageEnabled or not cfg.damageValidated or not hookState.damageReady) then return end
    if event.optionalHook=="explosion" and not cfg.explosionHook then return end
    if event.optionalHook=="mine" and not cfg.trapHooks then return end
    outbox.enqueue(id,deadline,event,paid)
  end,
  -- The native query may include offline subscribers. Do not refresh the
  -- PlayerArray or load a log once for each of those recipients.
  onlineAtEvent=function(id)
    if type(PLAYER_INFO_CACHE)~="table" then return live(id)~=nil end
    for _,info in ipairs(PLAYER_INFO_CACHE) do
      if info.steam==id then return true end
    end
    return false
  end,
  online=function(id) return live(id)~=nil end,
  alert=function(id,deadline,event)
    local info=live(id); if not info or os.time()>deadline then return end
    local damage=event and event.kind=="base_damage"
    local cfg=config()
    if damage then
      if not cfg.damageEnabled or not cfg.damageValidated or not hookState.damageReady then return end
    end
    -- One shared cooldown for lock and damage events, per subscriber. No
    -- delayed digest/backlog. Reserve before dispatch, including ambiguous
    -- transport failure, so parallel callbacks cannot spam private chat.
    if alertSent[id] and os.time()-alertSent[id]<cfg.alertCooldown then
      hookState.alertSuppressed=hookState.alertSuppressed+1
      if damage then hookState.damageSendSuppressed=hookState.damageSendSuppressed+1 end
      return
    end
    local english=playerLanguage(info)=="en"
    local key=damage and (english and "DamageAlertMessageEnglish" or "DamageAlertMessage") or
      (english and "AlertMessageEnglish" or "AlertMessage")
    local fallback=damage and (english and "[Base alarm] A structure in your squad's flag territory is taking damage!" or
      "[Охрана базы] Строение на территории флага твоего отряда получает урон!") or
      (english and "[Base alarm] A lock is being picked in your squad's flag territory!" or
      "[Охрана базы] На территории флага твоего отряда взламывают замок!")
    local text=configString("raid-alerts",{key},fallback)
    -- One short line, revalidated now on GameThread. No offline backlog or broadcast fallback.
    if #text>targetMessageMaxBytes() then
      text=damage and (english and "[Base alarm] Your base is taking damage!" or "[Охрана базы] Строения базы получают урон!") or
        (english and "[Base alarm] Your base is being raided!" or "[Охрана базы] На твоей базе взламывают замок!")
    end
    local sentCount=0;for _ in pairs(alertSent) do sentCount=sentCount+1 end
    if sentCount>=512 and not alertSent[id] then hookState.alertSuppressed=hookState.alertSuppressed+1;return end
    alertSent[id]=os.time()
    local sent=targetMessageResolved(info,text,"raid-alerts")
    if sent then
      hookState.sendAccepted=hookState.sendAccepted+1
      if damage then
        hookState.damageSendAccepted=hookState.damageSendAccepted+1
      end
    else hookState.sendFailed=hookState.sendFailed+1 end
  end},records)
core.broken=core.broken or storageBad
local function scalar(obj,key) return unwrapHookParam(interactionDataFieldValue(unwrapHookParam(obj),key)) end
local function point(vector)
  vector=unwrapHookParam(vector)
  local x,y=tonumber(safeGet(vector,"X")),tonumber(safeGet(vector,"Y"))
  if not x or not y or x~=x or y~=y or math.abs(x)>10000000 or math.abs(y)>10000000 then return end
  return x,y
end
local function positiveId(value)
  value=unwrapHookParam(value)
  if type(value)=="number" then
    if value~=value or value<=0 or value~=math.floor(value) then return end
    if math.type(value)=="integer" then return tostring(value) end
    if value>9007199254740991 then return end
    return string.format("%.0f",value)
  end
  if type(value)=="string" and #value<=19 and value:match("^[1-9]%d*$") and
      (#value<19 or value<="9223372036854775807") then return value end
end
local function captureDamage(baseId,elementId,vector,amount)
  hookState.damageCalls=hookState.damageCalls+1
  local base,element=positiveId(baseId),positiveId(elementId)
  local x,y=point(vector);amount=tonumber(unwrapHookParam(amount))
  if not base or not element or not x or not amount or amount~=amount or amount<=0 or amount==math.huge then
    hookState.damageRejected=hookState.damageRejected+1;return
  end
  hookState.damageObserved=hookState.damageObserved+1
  -- Per-hit threshold: decay/small hits never reserve intake or recipient cooldown.
  if amount<minimumDamage then
    hookState.damageBelowThreshold=hookState.damageBelowThreshold+1;return
  end
  local cfg=config(true)
  if not cfg.enabled or not cfg.damageEnabled or not cfg.damageValidated or not hookState.damageReady then
    hookState.damageGateSkipped=hookState.damageGateSkipped+1;return
  end
  local stamp=type(monotonicSeconds)=="function" and monotonicSeconds() or os.clock()
  for k,at in pairs(damageIntake) do if stamp-at>=2 then damageIntake[k]=nil end end
  if damageIntake[base] then hookState.damageCoalesced=hookState.damageCoalesced+1;return end
  -- One blast can affect many elements. At most 16 damage entries, leaving
  -- capacity for existing lock events; no UObject or per-hit database read.
  if hookState.damageQueued>=16 or #hookState.queue>=256 then
    hookState.damageRejected=hookState.damageRejected+1;return
  end
  local retained=0;for _ in pairs(damageIntake) do retained=retained+1 end
  if retained>=64 then hookState.damageRejected=hookState.damageRejected+1;return end
  damageIntake[base]=stamp
  hookState.queue[#hookState.queue+1]={kind="base_damage",baseId=base,elementId=element,x=x,y=y,at=os.time()}
  hookState.damageQueued=hookState.damageQueued+1
  hookState.damageCaptured=hookState.damageCaptured+1
end
local function initializeDamage()
  local path="/Script/SCUM.ConZBaseManager:NetMulticast_ApplyDamageToBaseElement"
  if hookState.ids[path] then hookState.damageReady=true;return end
  local ok,pre,post=pcall(RegisterHook,path,function(ctx,version,baseId,elementId,location,amount)
    local called=pcall(captureDamage,baseId,elementId,location,amount)
    if not called then hookState.damageRejected=hookState.damageRejected+1;hookState.damageHookError="callback_error" end
    -- Observation only: never return a value or modify engine parameters.
  end)
  if ok and type(pre)=="number" and type(post)=="number" then
    hookState.ids[path]={pre,post};hookState.damageReady=true
  else hookState.damageHookError="registration_failed" end
end
local mines={Mine_01=true,Mine_02=true,ImprovisedMine=true,Claymore=true,ImprovisedClaymore=true,PromTrap=true}
local function steam(value)
  if type(value)=="number" and math.type(value)=="integer" then value=tostring(value) end
  if type(value)=="string" and #value==17 and value:match("^7656119%d+$") then return value end
end

-- Resolve only from this actor's controller, exact profile or its current
-- runtime cache entry. A nickname, singleton or nearby player is not proof.
local function actorId(actor)
  actor=unwrapHookParam(actor)
  if not isValidObject(actor) then return end
  local pc=unwrapHookParam(safeGet(actor,"Controller"))
  if not isValidObject(pc) then pc=actor end
  local profile=objectDbId(pc,{"GetUserProfileId"},{"UserProfileId","_userProfileId"})
  local ps=safeGet(pc,"PlayerState")
  local id=steam(propText(pc,{"SteamId","SteamID"})) or steam(propText(ps,{"SteamId","SteamID","UniqueId"}))
  local function bind(candidate)
    if not candidate then return true end
    local actual=steam(candidate.steam)
    if not actual then return true end
    if id and id~=actual then return false end
    id=actual
    return true
  end
  if profile~="" and profile~="0" and PLAYER_IDENTITY_CACHE and PLAYER_IDENTITY_CACHE.byProfile then
    if not bind(PLAYER_IDENTITY_CACHE.byProfile[profile]) then return end
  end
  if profile~="" and profile~="0" and serverLogIdentityCache and serverLogIdentityCache.byProfile then
    if not bind(serverLogIdentityCache.byProfile[profile]) then return end
  end
  local key=objectKey(pc)
  if key~="" then
    for _,info in ipairs(PLAYER_INFO_CACHE or {}) do
      if info.pcKey==key or info.pawnKey==key then
        if not bind(info) then return end
      end
    end
  end
  return id
end

local function enqueueExtra(row)
  if not extended then return end
  if not row.actorSteamId then hookState.missingActor=hookState.missingActor+1;return end
  local cfg=config()
  if not cfg.enabled or not cfg.validated or not cfg.externalEnabled then return end
  if #hookState.queue>=256 then hookState.errors=hookState.errors+1;return end
  row.externalOnly=true
  hookState.queue[#hookState.queue+1]=row
  hookState.extraCaptured=hookState.extraCaptured+1
  return true
end

local function mineClass(name)
  name=name:gsub("_C_%d+$",""):gsub("_C$","")
  return mines[name]==true
end

-- Only the structured server record, never the paired text line or chat.
-- Only SCUM's attributed killer can receive a mine kill. Otherwise a death
-- explicitly marked Explosion can identify a blast in the victim's territory.
-- Never send a name, raw line, position or weapon to the notification inbox.
local function onKillLine(line)
  if not extended or not codecOk or type(line)~="string" or #line>65536 or not line:find('"Weapon"',1,true) then return end
  local cfg=config()
  if not cfg.enabled or not cfg.validated or not cfg.externalEnabled then return end
  local stamp,raw=line:match("^%s*(%d%d%d%d%.%d%d%.%d%d%-%d%d%.%d%d%.%d%d):%s*({.*})%s*$")
  if not raw then return end
  local ok,data=pcall(codec.decode,raw,65536)
  if not ok or type(data)~="table" or type(data.Weapon)~="string" or #data.Weapon>256 or
      type(data.Killer)~="table" or type(data.Victim)~="table" then return end
  local blast=data.Weapon:match("^%s*(.-)%s*%[Explosion%]%s*$")
  local token=blast or data.Weapon:match("^%s*([%w_]+)%s*$")
  if not token or not token:match("^[%w_]+$") or (not blast and not mineClass(token)) then return end
  local function participant(user)
    if user.IsInGameEvent==nil or user.IsInGameEvent==false then return steam(user.UserId) end
  end
  local owner,victim=participant(data.Killer),participant(data.Victim)
  if not owner or not victim or owner==victim then return end
  local at=isoUtcTimestamp(scumChatTimestampUtc(stamp))
  if not at or os.date("!%Y.%m.%d-%H.%M.%S",at)~=stamp or os.time()-at>30 or at>os.time()+1 then return end
  local mine=mineClass(token)
  if mine and enqueueExtra({kind="mine_kill",actorSteamId=victim,ownerSteamId=owner,at=at}) then
    hookState.killsCaptured=hookState.killsCaptured+1
  end
  -- The base owner may be different from the mine owner. Only a hostile
  -- action in the flag area qualifies for this separate territory alarm.
  if blast then
    local pos=data.Victim.ServerLocation
    if type(pos)~="table" or type(pos.X)~="number" or type(pos.Y)~="number" or
        math.abs(pos.X)>10000000 or math.abs(pos.Y)>10000000 or (pos.X==0 and pos.Y==0) then return end
    return enqueueExtra({kind=mine and "mine" or "explosion",actorSteamId=owner,x=pos.X,y=pos.Y,at=at})
  end
end

local function observeTrap(kind,trap,actor,optional)
  trap=unwrapHookParam(trap)
  if not isValidObject(trap) or trap:HasAuthority()~=true or not trap:IsA("/Script/SCUM.TrapItem") then return end
  if not mineClass(trap:GetClass():GetFName():ToString()) then return end
  if kind=="defusal" and trap:IsArmed()~=true then return end
  local x,y=point(trap:K2_GetActorLocation())
  if not x or (x==0 and y==0) then return end
  enqueueExtra({kind=kind,actorSteamId=actorId(actor),x=x,y=y,at=os.time(),optionalHook=optional})
end

-- These optional observers are independent of startup,
-- existing locks and purchases. Do not register an unvalidated build.
local function optionalHook(path,fn)
  if hookState.ids[path] then return true end
  local object=StaticFindObject(path)
  if not isValidObject(object) then return false end
  local pre,post=RegisterHook(path,function(...)
    if not pcall(fn,...) then hookState.optionalErrors=hookState.optionalErrors+1 end
  end)
  if type(pre)~="number" or type(post)~="number" then return false end
  hookState.ids[path]={pre,post}
  return true
end
local function optionalObservers()
  if not extended then return end
  local cfg=config()
  if not cfg.enabled or not cfg.validated or not cfg.externalEnabled then return end
  if cfg.trapHooks then
    local ok,ready=pcall(optionalHook,"/Script/SCUM.TrapItem:NetMulticast_TriggerTrap",function(ctx,params)
      observeTrap("mine",ctx,scalar(params,"TriggeredActor"),"mine")
    end)
    hookState.mineReady=ok and ready==true
  end
  if cfg.explosionHook then
    local ok,ready=pcall(optionalHook,"/Script/SCUM.DamageStatics:BlueprintExplosionDamageEvent",
      function(_,causer,instigator,location,_,_,damage,_,_,isEvent)
        if unwrapHookParam(isEvent)~=false or not (tonumber(unwrapHookParam(damage))>0) then return end
        causer=unwrapHookParam(causer)
        if not isValidObject(causer) or causer:HasAuthority()~=true or causer:IsA("/Script/SCUM.TrapItem") then return end
        local x,y=point(location)
        if not x or (x==0 and y==0) then return end
        enqueueExtra({kind="explosion",actorSteamId=actorId(instigator),x=x,y=y,at=os.time(),optionalHook="explosion"})
      end)
    hookState.explosionReady=ok and ready==true
  end
end
local lockpickValue,disarmValue,armValue
local recent={}
local starts={}
local function capture(source,actor,interaction,vector,ended,target)
  hookState.calls=hookState.calls+1
  hookState.bySource[source]=(hookState.bySource[source] or 0)+1
  hookState.lastSource=source
  local rawKind=unwrapHookParam(interaction)
  hookState.lastKind=tostring(rawKind):sub(1,80)
  if target and armValue and (tonumber(rawKind)==armValue or rawKind=="ArmTrap" or
      rawKind=="EInteractionType::ArmTrap") then
    if config().enabled then observeTrap("mine",target,actor) end
    return
  end
  if target and disarmValue and (tonumber(rawKind)==disarmValue or rawKind=="DisarmTrap" or
      rawKind=="EInteractionType::DisarmTrap") then
    if config().enabled then observeTrap("defusal",target,actor) end
    return
  end
  local namedKind=type(rawKind)=="string" and (rawKind=="Lockpick" or rawKind=="EInteractionType::Lockpick")
  if not ended and (lockpickValue==nil or (tonumber(rawKind)~=lockpickValue and not namedKind)) then
    hookState.filtered=hookState.filtered+1; return
  end
  if not config().enabled or not hookState.ready then return end
  local x,y=point(vector)
  if not x or (x==0 and y==0) then
    if ended then
      hookState.endLocationRejected=hookState.endLocationRejected+1
      hookState.lastReason="end_target_location_unavailable"
    else hookState.errors=hookState.errors+1 end
    return
  end
  -- Server RPCs expose either a prisoner or its controller. Normalize to the
  -- controller while still on the game thread; never retain the UObject.
  actor=unwrapHookParam(actor)
  local controller=unwrapHookParam(safeGet(actor,"Controller"))
  local actorKey=objectFullName(controller)
  if actorKey=="" then actorKey=objectFullName(actor) end
  if actorKey=="" then hookState.errors=hookState.errors+1; return end
  local key=actorKey..":"..tostring(x)..":"..tostring(y)
  local stamp=type(monotonicSeconds)=="function" and monotonicSeconds() or os.clock()
  -- A completion is a fallback for a client-local start, not a second alarm.
  -- Retain primitive values only; at most one active start per controller.
  local started=starts[actorKey]
  if ended then
    starts[actorKey]=nil
    if started and stamp-started.at>=0 and stamp-started.at<=120 and
        math.abs(started.x-x)<=300 and math.abs(started.y-y)<=300 then
      hookState.endSuppressed=hookState.endSuppressed+1; return
    end
  end
  local retained=0
  for k,row in pairs(starts) do
    if stamp-row.at>120 then starts[k]=nil else retained=retained+1 end
  end
  for k,row in pairs(recent) do if stamp-row.at>2 then recent[k]=nil end end
  local previous=recent[key]
  if previous and not previous.sources[source] and stamp-previous.at>=0 and stamp-previous.at<0.5 then
    previous.sources[source]=true; hookState.duplicates=hookState.duplicates+1; return
  end
  recent[key]={sources={[source]=true},at=stamp}
  if #hookState.queue>=256 then hookState.errors=hookState.errors+1; return end
  local id=actorId(actor)
  if not id then hookState.missingActor=hookState.missingActor+1;return end
  hookState.queue[#hookState.queue+1]={kind="lockpick",actorSteamId=id,x=x,y=y,at=os.time()}
  hookState.count=hookState.count+1
  if ended then hookState.endCaptured=hookState.endCaptured+1
  elseif retained<256 or started then starts[actorKey]={x=x,y=y,at=stamp} end
  hookState.lastReason="captured:"..source
end
local function componentOwner(ctx)
  local component=unwrapHookParam(ctx)
  if not isValidObject(component) then return end
  local ok,owner=pcall(function() return component:GetOwner() end)
  if ok and isValidObject(owner) then return owner end
end
local function lockEnded(ctx,target,identifier)
  -- CL149664: the dedicated server receives this RPC for either outcome.
  -- Base-door identifiers carry the WORLD position. For an ordinary actor,
  -- read its actual location; never substitute the attacker's position or 0,0.
  local baseId=tonumber(scalar(identifier,"BaseId"))
  local elementId=tonumber(scalar(identifier,"ElementID"))
  local location
  if baseId and baseId>0 and elementId and elementId>0 then
    location=scalar(identifier,"Location")
  else
    target=unwrapHookParam(target)
    if isValidObject(target) then
      local ok,value=pcall(function() return target:K2_GetActorLocation() end)
      if ok then location=value end
    end
  end
  capture("lockEnded",ctx,"lockpickingEnded",location,true)
end
local function initialize()
  local enum=StaticFindObject("/Script/SCUM.EInteractionType")
  if not enum or not enum:IsValid() then return false end
  enum:ForEachName(function(name,value)
    local token=tostring(name:ToString())
    if token:match("Lockpick$") then lockpickValue=tonumber(value) end
    if token:match("DisarmTrap$") then disarmValue=tonumber(value) end
    if token:match("::ArmTrap$") or token=="ArmTrap" then armValue=tonumber(value) end
  end)
  if not lockpickValue then return false end
  -- Client_Interact is an outbound client RPC; registering its native exec hook
  -- on a dedicated server does not observe the client's lockpicking action.
  -- Observe the two authoritative inbound RPCs from the current SCUM UHT dump.
  local callbacks={
    {"/Script/SCUM.Prisoner:InteractWithObjectOnServer",function(ctx,target,kind,data)
      capture("prisoner",ctx,kind,scalar(data,"InteractionLocation"),false,target)
    end},
    {"/Script/SCUM.PlayerRpcChannel:InteractWithObjectOnServer",function(ctx,target,controller,kind,data)
      capture("rpc",controller,kind,scalar(data,"InteractionLocation"),false,target)
    end},
    {"/Script/SCUM.ConZBaseManager:NetMulticast_InteractWithElement",function(ctx,version,kind,base,element,user)
      capture("base",user,kind,scalar(element,"BaseElementLocation"))
    end},
    {"/Script/SCUM.InteractionComponent:Server_InteractWithBaseElement",function(ctx,kind,base,element)
      capture("baseServer",componentOwner(ctx),kind,scalar(element,"BaseElementLocation"))
    end},
    {"/Script/SCUM.Prisoner:Server_lockpickingEnded",function(ctx,target,succeeded,identifier)
      lockEnded(ctx,target,identifier)
    end}
  }
  for _,entry in ipairs(callbacks) do
    if not hookState.ids[entry[1]] then
      local ok,pre,post=pcall(RegisterHook,entry[1],function(...)
        local ok=pcall(entry[2],...)
        if not ok then hookState.errors=hookState.errors+1 end
      end)
      if not ok or type(pre)~="number" or type(post)~="number" then return false end
      hookState.ids[entry[1]]={pre,post}
    end
  end
  hookState.ready=true; appendLog("raid-alerts hooks registered; gameplay validation remains an explicit config gate")
  return true
end
local initialized=false
local function tick()
  if not initialized then
    initialized=true
    local ok=pcall(initialize); if not ok then hookState.ready=false end
    -- Failure of this optional hook never disables the existing lock module.
    local damageOk=pcall(initializeDamage)
    if not damageOk then hookState.damageHookError="initialization_error" end
    if not pcall(optionalObservers) then hookState.optionalErrors=hookState.optionalErrors+1 end
  end
  -- Bounded work, no asynchronous UObject retention or global object scan.
  if not config().enabled then hookState.queue={};hookState.damageQueued=0; return end
  for key,row in pairs(recent) do
    local stamp=type(monotonicSeconds)=="function" and monotonicSeconds() or os.clock()
    if stamp-row.at>2 then recent[key]=nil end
  end
  -- At most four read-only context queries per tick; never fill the shared
  -- bridge queue with alarms while another subsystem is busy.
  for _=1,math.min(4,#hookState.queue) do
    if #(NATIVE_HTTP_ASYNC_QUEUE or {})>=8 or NATIVE_HTTP_SYNC_ACTIVE or RENTAL_CLEANUP_NATIVE_PENDING then break end
    local event=table.remove(hookState.queue,1); if not event then break end
    if event.kind=="base_damage" then hookState.damageQueued=math.max(0,hookState.damageQueued-1) end
    local accepted,reason=core.event(event)
    hookState.lastReason=tostring(reason or (accepted and "dispatched" or "dispatch_failed"))
    if not accepted then hookState.dispatchRejected=hookState.dispatchRejected+1 end
  end
end
RaidAlerts={pollLocal=pollLocal,core=core,hooks=hookState,outbox=outbox,version="1.3.0-cabinet",onKillLine=onKillLine}
safeAsyncLoop("raid-alerts-dispatch",1000,function()
  outbox.flush()
  local cfg=config()
  if not cfg.enabled then hookState.queue={};hookState.damageQueued=0; return end
  for id,at in pairs(alertSent) do if os.time()-at>=300 then alertSent[id]=nil end end
  writeAll(STATE_DIR.."\\raid-alerts-health.json",'{"version":"1.3.0-cabinet","utc":'..js(nowUtc())..
    ',"missingActor":'..hookState.missingActor..',"optionalErrors":'..hookState.optionalErrors..
    ',"mineReady":'..tostring(armValue~=nil)..',"trapHookReady":'..tostring(hookState.mineReady==true)..
    ',"explosionHookReady":'..tostring(hookState.explosionReady==true)..
    ',"defusalReady":'..tostring(disarmValue~=nil)..',"killCodecReady":'..tostring(codecOk)..
    ',"extraCaptured":'..hookState.extraCaptured..',"killsCaptured":'..hookState.killsCaptured..
    ',"extendedReady":'..tostring(extended)..',"contextRetries":'..hookState.contextRetries..
    ',"externalSuppressed":'..(outbox.suppressed or 0)..
    ',"externalEnabled":'..tostring(cfg.externalEnabled)..',"externalSourceId":'..js(cfg.externalSource)..
    ',"externalQueued":'..outbox.queued..',"externalWritten":'..outbox.written..
    ',"externalRejected":'..outbox.rejected..',"externalWriteErrors":'..outbox.writeErrors..',"externalEvicted":'..outbox.evicted..
    ',"hooksReady":'..tostring(hookState.ready)..',"runtimeValidated":'..tostring(cfg.validated)..
    ',"captured":'..hookState.count..',"captureErrors":'..hookState.errors..
    ',"queued":'..#hookState.queue..',"journalHealthy":'..tostring(not core.broken)..
    ',"hookCalls":'..hookState.calls..',"prisonerCalls":'..(hookState.bySource.prisoner or 0)..
    ',"rpcCalls":'..(hookState.bySource.rpc or 0)..',"baseCalls":'..(hookState.bySource.base or 0)..
    ',"baseServerCalls":'..(hookState.bySource.baseServer or 0)..',"lockEndedCalls":'..(hookState.bySource.lockEnded or 0)..
    ',"endCaptured":'..hookState.endCaptured..',"endSuppressed":'..hookState.endSuppressed..
    ',"endLocationRejected":'..hookState.endLocationRejected..',"lastSource":'..js(hookState.lastSource)..
    ',"damageHooksReady":'..tostring(hookState.damageReady)..',"damageRuntimeValidated":'..tostring(cfg.damageValidated)..
    ',"damageCalls":'..hookState.damageCalls..',"damageObserved":'..hookState.damageObserved..
    ',"damageCaptured":'..hookState.damageCaptured..',"damageRejected":'..hookState.damageRejected..
    ',"minimumDamage":'..minimumDamage..',"damageBelowThreshold":'..hookState.damageBelowThreshold..
    ',"damageCoalesced":'..hookState.damageCoalesced..',"damageGateSkipped":'..hookState.damageGateSkipped..
    ',"damageQueued":'..hookState.damageQueued..',"damageSendAccepted":'..hookState.damageSendAccepted..
    ',"damageSendSuppressed":'..hookState.damageSendSuppressed..',"damageHookError":'..js(hookState.damageHookError)..
    ',"alertSuppressed":'..hookState.alertSuppressed..',"alertCooldownSeconds":'..cfg.alertCooldown..
    ',"filtered":'..hookState.filtered..',"duplicates":'..hookState.duplicates..
    ',"contextRequests":'..hookState.contextRequests..',"contextErrors":'..hookState.contextErrors..
    ',"eligibleRecipients":'..hookState.eligibleRecipients..',"sendAccepted":'..hookState.sendAccepted..
    ',"sendFailed":'..hookState.sendFailed..',"dispatchRejected":'..hookState.dispatchRejected..
    ',"lockpickValue":'..tostring(lockpickValue or -1)..',"lastKind":'..js(hookState.lastKind)..
    ',"lastReason":'..js(hookState.lastReason)..'}')
  if initialized and #hookState.queue==0 then return end
  if hookState.busy then return end
  hookState.busy=true
  local queued=deferGameStrictQueue(function()
    local ok,err=pcall(tick); hookState.busy=false
    if not ok then appendLog("raid-alerts tick failed: "..tostring(err)) end
  end,"raid-alerts",function() hookState.busy=false end)
  if not queued then hookState.busy=false end
end)
appendLog("raid-alerts module loaded; state rows="..#records.." journalValid="..tostring(not core.broken))
