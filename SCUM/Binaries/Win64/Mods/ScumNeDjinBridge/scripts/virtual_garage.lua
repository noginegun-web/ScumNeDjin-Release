-- One ledger per server save. A parking number is never an entity ID.
return function(api, json, vehicles, native, storage, settings, payment)
  local M={}
  local rows,requests,byEntity={},{},{}
  local active,byPlayer={},{}
  local stored,returnedForCheck={},{}
  local lateChecks={}
  local latest,quotes={},{}
  local units={mwcoin="MWCoin",cash="наличными",gold="золота"}
  local changed="Условия изменились. Проверьте стоимость и подтвердите заново."
  local function remaining(s,c)
    if not latest[s] then return 0 end
    return math.max(0,c.CooldownSeconds-math.max(0,os.time()-latest[s]))
  end
  local sequence,nextId,busy=0,0,nil
  local unavailable="Гараж временно недоступен. Машину не трогали."
  local review="Результат не подтверждён. Нужна проверка администратора. Не повторяйте команду."
  local disabled="Гараж отключён. Просмотр сохранённых машин доступен."
  local usage="/garage — список транспорта. /garage help — как убрать и вернуть."
  local function atFlag()
    return settings.read().AllowFlagOwnerWithoutSquad==true and "У своего флага или флага отряда" or "В зоне флага отряда"
  end
  local function takeCommand(id) return "/garage take "..id end
  local function model(r)
    -- The exact class remains part of the lock/vehicle proof and the panel's artwork lookup.
    return vehicles.displayName and vehicles.displayName(r.name) or "Транспорт"
  end
  local function reply(info,lines,fallback)
    if api.sendTargetMessageLines(info,lines,"garage")==false then
      return api.targetMessageResolved(info,fallback or "Чат перегружен. Повторите /garage чуть позже.")
    end
  end
  local function number(s)
    return type(s)=="string" and s:match("^[1-9]%d*$") and #s<=19 and math.type(tonumber(s))=="integer"
  end
  local function steam(s) return number(s) and #s==17 end
  local function trace(op,phase)
    pcall(api.appendLog,"garage-v1 "..op.." "..phase.." seq="..sequence)
  end
  local edges={
    billing={paid=true,cancelled=true,review=true},
    paid={storing=true,refunding=true,review=true},
    refunding={cancelled=true,review=true},
    storing={stored=true,review=true,cancelled=true,refunding=true},
    stored={taking=true,review=true},taking={stored=true,returned=true,review=true},
    returned={storing=true,billing=true},cancelled={storing=true,billing=true}
  }
  local function lockProof(r)
    if r.lockHp~=nil and (type(r.lockHp)~="number" or not (r.lockHp>0 and r.lockHp<math.huge)) then return false end
    if r.lockId~=nil then return number(r.lockId) and r.lockSlot==nil end
    return r.lockSlot==1 and r.lockHp~=nil
  end
  local function sameLock(a,b)
    if a.lock~=b.lock or a.lockId~=b.lockId or a.lockSlot~=b.lockSlot or a.bcuProfile~=b.bcuProfile then return false end
    return a.lockHp==b.lockHp or (a.lockHp and b.lockHp and math.abs(a.lockHp-b.lockHp)<0.001)
  end
  -- Only an explicitly journalled taking -> review can be reconciled.
  -- Never treat an interrupted, unjournalled or financial step as a return.
  local function sameRecord(a,b)
    for k,v in pairs(a) do
      if k~="seq" and k~="status" and type(v)~="table" and b[k]~=v then return false end
    end
    return json.encode(a.fee or {})==json.encode(b.fee or {})
  end
  local function valid(r)
    if type(r)~="table" or r.seq~=sequence+1 or not number(r.id) or not steam(r.steam)
      or not number(r.owner) or not number(r.entityId) or not number(r.containerId)
      or not lockProof(r) or type(r.lock)~="string" or r.lock=="" or type(r.name)~="string"
      or type(r.request)~="string" or type(r.storedAt)~="number" or type(r.x)~="number"
      or type(r.y)~="number" or type(r.z)~="number" or r.address~=nil then return false end
    local prev=rows[r.id]
    local prior=rows[byEntity[r.entityId]]
    if prior and prior.id~=r.id and (prev or (prior.status~="returned" and prior.status~="cancelled")
      or prior.name~=r.name or prior.containerId~=r.containerId) then return false end
    if not prev then return (r.status=="storing" or r.status=="billing") and tonumber(r.id)==nextId+1 end
    -- A territory reassignment is a new revision of a held record. It does
    -- not switch the hold, move the vehicle or change its physical lock.
    if r.status=="stored" and prev.status=="stored" then
      if r.reassignedFrom~=prev.seq or not number(r.flagId) or r.flagId==prev.flagId or
        not number(r.baseId) or not number(r.flagOwner) or
        not (number(r.squad) or (r.squad=="0" and prev.squad=="0" and r.flagOwner==prev.owner)) or
        type(r.flagX)~="number" or type(r.flagY)~="number" or
        r.lockOwner~=(prev.lockOwner or prev.owner) or not sameLock(prev,r) then return false end
      if (r.steam~=prev.steam or r.owner~=prev.owner) and r.squad==prev.squad then return false end
      for _,k in ipairs({"name","containerId","entityId","x","y","z","storedAt","hp","fuel","battery","request"}) do
        if prev[k]~=r[k] then return false end
      end
      return true
    end
    if prev.status=="review" then
      return r.status=="returned" and returnedForCheck[r.id]==prev.seq
        and sameRecord(prev,r) and sameRecord(r,prev)
    end
    if not (edges[prev.status] or {})[r.status] then return false end
    for _,k in ipairs({"steam","owner","name","containerId","entityId"}) do
      if prev[k]~=r[k] then return false end
    end
    if prev.status=="returned" or prev.status=="cancelled" then return true end
    for _,k in ipairs({"baseId","flagId","flagX","flagY","squad","flagOwner","lockOwner","reassignedFrom"}) do
      if prev[k]~=r[k] then return false end
    end
    return sameLock(prev,r)
  end
  local function apply(r)
    assert(valid(r))
    local prev=rows[r.id]
    returnedForCheck[r.id]=r.status=="review" and prev and prev.status=="taking"
      and sameRecord(prev,r) and sameRecord(r,prev) and r.seq or nil
    lateChecks[r.id]=nil
    if native.receipt and returnedForCheck[r.id] then
      lateChecks[r.id]={seq=r.seq,attempts=0,due=os.time()+2}
    end
    local old=active[r.id]
    stored[r.id]=r.status=="stored" and r or nil
    if old then
      local personal=byPlayer[old.steam]
      personal[r.id]=nil
      if not next(personal) then byPlayer[old.steam]=nil end
      active[r.id]=nil
    end
    if r.status~="returned" and r.status~="cancelled" then
      local personal=byPlayer[r.steam] or {}
      byPlayer[r.steam]=personal
      personal[r.id],active[r.id]=r,r
    end
    rows[r.id]=r
    sequence=r.seq
    nextId=math.max(nextId,tonumber(r.id))
    byEntity[r.entityId]=r.id
    if r.status=="stored" and not r.reassignedFrom then latest[r.steam]=math.max(latest[r.steam] or 0,r.storedAt) end
    if r.request~="" then requests[r.request]=true end
  end
  local healthy=pcall(function()
    storage.replay(function(line) apply(json.decode(line,8192)) end)
    -- An interrupted call never proves either outcome. No automatic replay.
    for _,r in pairs(rows) do
      if r.status~="stored" and r.status~="returned" and r.status~="cancelled" then r.status="review" end
    end
  end)
  -- Replay can precede world startup. No scans or journal writes at boot.
  for _,pending in pairs(lateChecks) do pending.due=os.time()+65 end
  trace("return14",healthy and "ready" or "unavailable")
  trace("parking17",healthy and "ready" or "unavailable")
  local function save(previous,status,request)
    local r={}
    for k,v in pairs(previous) do if k~="address" then r[k]=v end end
    r.seq=sequence+1
    r.status=status
    r.request=request or r.request
    assert(healthy and valid(r))
    local raw=json.encode(r)
    assert(#raw<=8192)
    if not select(1,pcall(function() assert(storage.append(raw)) end)) then
      healthy=false
      error("ledger_failed")
    end
    apply(r)
    trace("record",status)
    return r
  end
  local function enabled()
    return healthy and settings.read().Enabled and native.ready()==true
  end
  local function owned(r,s)
    return r.steam==s and r.status~="returned" and r.status~="cancelled"
  end
  local function list(s,reserved)
    local items,ordered={},{}
    for _,r in pairs(reserved and active or byPlayer[s] or {}) do ordered[#ordered+1]=r end
    table.sort(ordered,function(a,b) return tonumber(a.id)<tonumber(b.id) end)
    for _,r in ipairs(ordered) do
      local status=({billing="storing",paid="storing",refunding="storing"})[r.status] or r.status
      items[#items+1]=reserved and r.entityId or {id=r.id,name=r.name,lock=r.lock,status=status,
        entityId=r.entityId,storedAt=r.storedAt}
    end
    return items
  end
  local function rented(id)
    if not api.rentalLedgerReady() then return true end
    local ledger=api.rentalLedgerView()
    for _,v in ipairs(ledger.latestRows) do
      if api.rentalExactEntityIdFromObject(v)==id and not ledger.decoded[v].closed then return true end
    end
    return false
  end
  local function inside(row,flag,params)
    return api.baseLootPointInFlagZone(row.x,row.y,flag,params)
  end
  local function belongs(flag,profile,cfg)
    if not flag or flag.playerSquadId~=flag.ownerSquadId then return false end
    if flag.accessReason=="squad" then return number(flag.playerSquadId) end
    if flag.accessReason~="owner" or flag.ownerProfileId~=profile then return false end
    if flag.playerSquadId=="0" then
      return cfg.AllowFlagOwnerWithoutSquad==true
    end
    return number(flag.playerSquadId)
  end
  local function originalSite(row,flag,params)
    if row.baseId~=tostring(flag.baseId) or row.flagId~=tostring(flag.elementId) then return false end
    -- Older records contain IDs and the parking point but no flag coordinates.
    if row.flagX~=nil or row.flagY~=nil then
      if type(flag.x)~="number" or type(flag.y)~="number" or
        math.abs(row.flagX-flag.x)>1 or math.abs(row.flagY-flag.y)>1 then return false end
    end
    return inside(row,flag,params)
  end
  local oldSite="Вернитесь в зону прежнего флага. Если его уже нет, машина останется в гараже. Обратитесь к администратору."
  -- Context failures can be transport, identity or permission errors.
  -- Keep only known result codes in the log. Never echo native payloads.
  local reasons={}
  for reason in ([[
    identity_unavailable coordinates_unavailable geometry_invalid flag_identity_invalid
    invalid_receipt invalid_envelope ambiguous_envelope invalid_schema unknown_field
    unverified_source read_unavailable request_mismatch access_denied invalid_identity
    owner_unverified squad_unverified flag_changed flag_geometry_invalid outside_flag_zone
    context_expired native_unavailable queue_unavailable target_unavailable target_changed
    owner_mismatch squad_mismatch not_squad_member invalid_owner invalid_geometry invalid_decision
  ]]):gmatch("%S+") do reasons[reason]=true end
  local function refusal(code,problem)
    if not reasons[code] then code="unknown" end
    local detail="flag_"..code
    if not problem and code=="outside_flag_zone" then
      return "Вы за границей зоны. Подойдите ближе к своему флагу.",detail
    elseif not problem and (code=="access_denied" or code=="not_squad_member") then
      return "Сервер не нашёл здесь флаг вашего отряда. Проверьте отряд и границы базы.",detail
    elseif code=="target_changed" or code=="target_unavailable" or code=="identity_unavailable" or code=="coordinates_unavailable" then
      return "Сервер пока не видит вашего персонажа или его позицию. Подождите несколько секунд.",detail
    elseif code=="flag_changed" then
      return "Флаг изменился. Вернитесь к тому флагу, где начали парковку.",detail
    end
    return "Сервер не смог проверить флаг. Повторите команду через несколько секунд.",detail
  end
  local function sameState(a,b)
    for _,k in ipairs({"hp","fuel","battery"}) do
      if a[k]~=b[k] and (not a[k] or not b[k] or math.abs(a[k]-b[k])>0.01) then return false end
    end
    return (a.x-b.x)^2+(a.y-b.y)^2+(a.z-b.z)^2<=200^2
  end
  -- One writer for the shared native hold map and the append-only ledger.
  -- Waiting tickets are transient, never replayed and never billed.
  local queue,scheduled={},nil
  local begin
  local expired="Время ожидания в гараже истекло. Заявка отменена без оплаты."
  local function nowMs()
    return api.monotonicMilliseconds and api.monotonicMilliseconds() or os.time()*1000
  end
  local function notify(job,message)
    local ok,live=pcall(api.revalidateOperationTargetTuple,job.tuple,{requirePawn=true})
    if ok and live then pcall(api.targetMessageResolved,live,message) end
  end
  local function prune()
    local now=nowMs()
    for i=#queue,1,-1 do
      local job=queue[i]
      if now>=job.deadline or (job.quote and os.time()>=job.quote.expires) then
        table.remove(queue,i)
        trace(job.action,"expired")
        notify(job,expired)
      end
    end
    if #queue==0 then scheduled=nil end
  end
  local function dispatch()
    if busy or scheduled or #queue==0 then return end
    local token={}
    scheduled=token
    local function reject()
      -- The timer may reject off the game thread. Do not touch UE here.
      if scheduled==token then scheduled=nil end
    end
    local function run()
      if scheduled~=token then return end
      scheduled=nil
      if busy then return end
      prune()
      local job=table.remove(queue,1)
      if not job then return end
      local function start()
        local live=api.revalidateOperationTargetTuple(job.tuple,{requirePawn=true})
        if not live then return false,unavailable end
        return begin(job.steam,job.action,job.ref,job.request,job.profile,job.chat and live or nil,job.quote,job)
      end
      local ok,accepted,message,replied=pcall(start)
      if not ok then notify(job,unavailable)
      elseif not accepted and not replied then notify(job,message) end
      dispatch()
    end
    local ok,queued=pcall(api.deferGameStrictDelayedQueue,run,"garage-next",reject,1)
    if not ok or not queued then reject() end
  end
  local function duplicate(ticket,s,request)
    return ticket and (ticket.steam==s or (request~="" and ticket.request==request))
  end
  local function inFlight(s,request)
    if duplicate(busy,s,request) then return true end
    for _,job in ipairs(queue) do if duplicate(job,s,request) then return true end end
    return false
  end
  begin=function(s,action,ref,request,profile,source,quote,job)
    if busy and busy.rejected and (not api.IsInGameThread or api.IsInGameThread()) then
      busy.rejected()
    end
    local cfg,revision=settings.read()
    if not enabled() then return false,disabled end
    if not job then
      prune()
      dispatch()
    end
    if inFlight(s,request) then return false,"Заявка уже принята. Дождитесь ответа гаража." end
    if not job and #queue>=8 then return false,"В очереди уже 8 игроков. Попробуйте через несколько секунд." end
    if requests[request] then return false,"Эта заявка уже обработана." end
    local checking=action=="check" and source~=nil
    if action~="store" and action~="take" and not checking then return false,usage end
    if action=="store" and remaining(s,cfg)>0 then
      return false,"До следующей постановки осталось "..remaining(s,cfg).." с."
    end
    if quote and (quote.revision~=revision or quote.config~=json.encode(cfg) or os.time()>=quote.expires) then return false,changed end
    if not steam(s) or not (number(ref) or (source and action=="store" and ref=="")) then
      return false,usage
    end
    local info=api.resolveLivePlayerInfoForPanel(s,"","",source,"garage",{requirePawn=true,requireSteam=true})
    local params=info and api.homeSetFlagParams(info)
    local tuple=info and api.operationTargetTupleFromInfo(info,{requireSteam=true,requireRuntime=true})
    local check=info and api.baseLootContextRequest(info,params)
    if not tuple or not check or check.steamId~=s or
      (profile and profile~=tostring(check.profileId)) or
      (source and (source.runtimeKey~=tuple.runtimeKey or api.profileKeyForPlayer(source)~=tostring(check.profileId))) then
      return false,"Зайдите в игру на нужном сервере и дождитесь загрузки персонажа."
    end
    local old=(action=="take" or checking) and rows[ref] or nil
    if checking and (not old or old.status~="review" or returnedForCheck[ref]~=old.seq
      or old.steam~=s or old.owner~=tostring(check.profileId)) then
      return false,"Нет выдачи для сверки. Посмотрите список в /garage."
    end
    if action=="take" and (not old or not owned(old,s) or old.owner~=tostring(check.profileId) or old.status~="stored") then
      return false,"Указанная машина недоступна для выдачи."
    end
    if job then
      if nowMs()>=job.deadline then return false,expired end
      if job.tuple.runtimeKey~=tuple.runtimeKey or job.revision~=revision or job.config~=json.encode(cfg) then
        return false,changed
      end
      if (job.x-check.x)^2+(job.y-check.y)^2>200^2 then
        return false,"Пока вы ждали, вы отошли от места заявки. Повторите команду."
      end
    elseif busy or #queue>0 then
      if checking then return false,"Гараж занят. Повторите сверку через несколько секунд." end
      -- A short /garage store must not pick a different car after waiting.
      local binding
      if action=="store" and ref=="" then
        local row,why=vehicles.inspect(info,ref)
        if not row then return false,why end
        if not lockProof(row) or row.owner~=tostring(check.profileId) then return false,changed end
        ref=row.entityId
        binding={containerId=row.containerId,name=row.name,lock=row.lock,lockId=row.lockId,bcuProfile=row.bcuProfile,
          lockSlot=row.lockSlot,lockHp=row.lockHp}
      end
      queue[#queue+1]={tuple=tuple,steam=s,action=action,ref=ref,request=request,profile=tostring(check.profileId),
        chat=source~=nil,quote=quote,binding=binding,revision=revision,config=json.encode(cfg),
        x=check.x,y=check.y,deadline=nowMs()+15000}
      -- A payment may take much longer than a waiting ticket. Its watchdog
      -- remains separate, even when the waiting ticket has already expired.
      local ok,timer=pcall(api.deferGameStrictDelayedQueue,prune,"garage-expire",nil,15050)
      if not ok or not timer then table.remove(queue);return false,unavailable end
      trace(action,"waiting")
      return true,"Ваш номер в очереди гаража — "..#queue..". Оставайтесь на месте до 15 секунд.",false,true
    end
    local ticket={steam=s,request=request}
    busy=ticket
    trace(action,"queued")
    local pending,refund,paid,refunding,delivered
    local function finish(message,code)
      if busy~=ticket then return end
      if paid and refund then
        if pcall(refund) or busy~=ticket then return end
        message,code=review,"refund_error"
      end
      if pending then
        trace(action,"unconfirmed_"..code)
        local saved,row=pcall(save,pending,"review")
        message,code=review,"review"
        if saved and lateChecks[row.id] then
          message="Проверяем возврат №"..row.id..". Повторно вызывать транспорт не нужно. Статус — /garage"
        end
      end
      trace(action,code)
      busy=nil
      dispatch()
      local ok,live=pcall(api.revalidateOperationTargetTuple,tuple,{requirePawn=true})
      if ok and live then
        if type(message)=="table" then
          delivered=table.concat(message," ")
          pcall(reply,live,message,"Проверьте статус в /garage")
        else
          delivered=message
          pcall(api.targetMessageResolved,live,message)
        end
      end
    end
    local function protect(fn)
      return function(...)
        if busy~=ticket then return end
        local ok=pcall(fn,...)
        if not ok then finish(unavailable,"failed") end
      end
    end
    local function timeout() ticket.rejected=nil;finish(unavailable,"timeout") end
    local function later(delay,fn)
      local called,queued=pcall(api.deferGameStrictDelayedQueue,protect(fn),"garage-check",function()
        if busy~=ticket then return end
        ticket.rejected=timeout
        if api.deferGameStrictQueue then pcall(api.deferGameStrictQueue,timeout,"garage-timeout") end
      end,delay)
      if not called or not queued then timeout() end
    end
    local function complete(status,msg)
      save(pending,status)
      pending=nil
      finish(msg,status)
    end
    local function once(fn)
      local done=false
      return protect(function(...)
        if done then return end
        done=true
        return fn(...)
      end)
    end
    local formerMember,rechecked=false,false
    local fee={currency=cfg.FeeCurrency,amount=cfg.FeeAmount}
    local paidStore=action=="store" and cfg.FeeEnabled
    -- The base record can be unowned while its flag has a verified owner.
    -- Nearest only selects an element. The scoped native receipt authorizes it.
    local function context(target,expected,callback)
      local done=once(callback)
      local function authorize(candidate)
        local req,reason=api.baseLootContextRequest(target,params,candidate)
        if not req or req.steamId~=check.steamId or req.profileId~=check.profileId then
          return done(nil,reason or "identity_unavailable",true)
        end
        local accepted=api.homeSetNativeAccessAsync(target,candidate,once(function(ok,why,failed,raw)
          if failed or (not ok and not old) then return done(nil,why,failed) end
          -- homeSetNativeAccessAsync already checked the complete envelope,
          -- request ID, profile, point, element, owner and access policy.
          local page=api.baseLootDecodeNativePage(raw)
          local fields=page and page.data and page.data.fields
          if not fields or fields.ownershipSource~="flag-element"
              or fields.baseId~=req.expectedBaseId or fields.elementId~=req.expectedElementId
              or fields.profileId~=req.profileId or fields.steamId~=req.steamId
              or fields.shape~=req.shape or fields.extentCm~=req.extentCm
              or fields.queryX~=req.x or fields.queryY~=req.y
              or not api.baseLootPointInFlagZone(req.x,req.y,candidate,params) then
            return done(nil,"request_mismatch",true)
          end
          if not ok or fields.allowed~=true then
            -- A former member can recover their own held vehicle, never store.
            -- Require a successful DB read, the exact old flag and a positive
            -- attribution of that flag to the original squad. No DB fallback.
            if not old or ok or fields.allowed~=false or fields.reason~=why or
              why~="not_squad_member" or
              fields.dbAvailable~=true or fields.readStatus~="ready" or
              not number(old.squad) or fields.ownerSquadId~=old.squad or
              fields.playerSquadId==old.squad or (fields.playerSquadId~="0" and not number(fields.playerSquadId)) or
              not number(tostring(fields.ownerProfileId)) or
              type(fields.flagX)~="number" or type(fields.flagY)~="number" then
              return done(nil,why,false)
            end
            candidate.x,candidate.y=fields.flagX,fields.flagY
            candidate.ownerProfileId=fields.ownerProfileId
            if not originalSite(old,candidate,params) or not inside(req,candidate,params) then
              return done(nil,"flag_changed",false)
            end
            formerMember=true
          end
          candidate.playerSquadId=fields.playerSquadId
          candidate.ownerSquadId=fields.ownerSquadId
          candidate.accessReason=fields.reason
          done(candidate,why,false)
        end))
        if not accepted then done(nil,"queue_unavailable",true) end
        return accepted
      end
      if expected then return authorize(expected) end
      return api.baseLootCurrentFlagAsync(target,params,once(function(candidate,why,failed)
        if failed then return done(nil,"native_unavailable",true) end
        if not candidate then
          if why=="player coordinates missing" then return done(nil,"coordinates_unavailable",true) end
          return done(nil,"outside_flag_zone",false)
        end
        authorize(candidate)
      end))
    end
    local function gate(flag,code,problem)
      if refunding then return end
      if not flag or problem then
        if old and not problem then return finish(oldSite,"parking_unavailable") end
        return finish(refusal(code,problem))
      end
      if not (old and formerMember) and not belongs(flag,check.profileId,cfg) then
        if flag.accessReason=="owner" and flag.ownerProfileId==check.profileId
            and flag.playerSquadId=="0" and flag.ownerSquadId=="0" then
          return finish("Флаг ваш. Для доступа к гаражу создайте отряд, затем повторите команду.","flag_solo")
        end
        return finish("Сервер не подтвердил, что флаг принадлежит вашему отряду.","flag_squad_mismatch")
      end
      local live,freshCode=api.baseLootContextFreshLive(tuple,params,check,flag)
      if not live then return finish(refusal(freshCode,false)) end
      if not enabled() then return finish(unavailable,"not_ready") end
      local currentCfg,currentRevision=settings.read()
      if currentRevision~=revision or json.encode(currentCfg)~=json.encode(cfg) then
        return finish(changed,"config_changed")
      end
      local ptr
      if old then
        if not originalSite(old,flag,params) or (old.squad~=flag.playerSquadId and
            not formerMember and flag.ownerProfileId~=check.profileId) then
          return finish(oldSite,"parking_outside")
        end
        if checking then
          -- Receipt only. This branch cannot clear space, load, bill or unload.
          local actual=native.call(4,old,live)==1 and vehicles.verify(live,old.entityId,old)
          if not actual or not inside(actual,flag,params) or not sameState(old,actual) then
            return finish("Возврат пока не подтверждён. Повторной выдачи не было. Обратитесь к администратору.","unconfirmed")
          end
          save(old,"returned")
          return finish("Возврат подтверждён. Транспорт уже находится в мире. ID "..old.entityId..".","returned")
        end
        local held=native.call(3,old,live)
        if held==nil then return finish(unavailable,"receipt_unavailable") end
        if held~=1 then
          save(old,"review")
          return finish(review,"missing_hold")
        end
        local clear,reason=native.clear(live,old)
        if clear~=true then
          local retry=takeCommand(old.id)
          if reason=="self" then
            return finish({"Отойдите от парковки на 5–10 м в зоне флага.",retry},"clearance_self")
          elseif reason=="player" then
            return finish({"На парковке другой игрок. Дождитесь, пока он отойдёт.",retry},"clearance_player")
          elseif reason=="vehicle" then
            return finish({"Место занято транспортом. Освободите парковку.",retry},"clearance_vehicle")
          elseif reason=="far" then
            return finish({"Подойдите на 5–10 м к прежнему месту парковки.",retry},"clearance_far")
          elseif reason=="unavailable" and not rechecked then
            -- One new read before taking. Never retain a pawn, reopen a ticket or replay a load.
            rechecked=true
            trace(action,"clearance_recheck")
            return later(400,once(function()
              if pending or rows[ref]~=old or old.status~="stored" then return finish(changed,"slot_changed") end
              local target=api.revalidateOperationTargetTuple(tuple,{requirePawn=true})
              if not target then return finish(unavailable,"clearance_offline") end
              formerMember=false
              if not context(target,nil,gate) then finish(unavailable,"clearance_context") end
            end))
          end
          local slow=reason=="budget"
          return finish({slow and "Сервер не успел проверить парковку." or "Не все данные о парковке доступны.",
            "Транспорт остался в гараже. Повторите позже.",retry},slow and "clearance_busy" or "clearance_unavailable")
        end
        pending=save(old,"taking",request)
      else
        local row,why=vehicles.inspect(live,ref)
        if not row then
          local slot=stored[ref]
          if source and slot and slot.steam==s and slot.owner==tostring(check.profileId) then
            return finish({"Команда store ставит транспорт в гараж.",
              "Чтобы забрать №"..slot.id.." "..model(slot)..", введите",takeCommand(slot.id)},"inspection")
          end
          return finish(why,"inspection")
        end
        if not lockProof(row) then return finish("Сервер не подтвердил состояние замка.","lock_proof") end
        if job and job.binding and (row.containerId~=job.binding.containerId or row.name~=job.binding.name
          or not sameLock(job.binding,row)) then return finish(changed,"queue_changed") end
        if row.owner~=tostring(check.profileId) or (ref~="" and row.entityId~=ref) then
          return finish("Проверьте ID транспорта и установите свой замок.","wrong_vehicle")
        end
        if not inside(row,flag,params) then
          return finish("Вы в зоне флага, а транспорт за границей. Переставьте его ближе к флагу.","outside")
        end
        if rented(row.entityId) then return finish("Арендованный транспорт поставить нельзя.","rental") end
        local prior=rows[byEntity[row.entityId]]
        -- Re-parking an already returned vehicle can also close a missed
        -- receipt. Prove the same physical asset independently of its use
        -- since the return. Never restore an old snapshot or edit the lock.
        if prior and prior.status=="review" and returnedForCheck[prior.id]==prior.seq
            and prior.steam==s and prior.owner==row.owner and prior.name==row.name
            and prior.containerId==row.containerId and sameLock(prior,row)
            and (not prior.lockOwner or prior.lockOwner==row.owner)
            and native.call(4,prior,live)==1 and native.call(5,prior,live,row.address)==1 then
          prior=save(prior,"returned")
          trace("check","repark")
        end
        if prior and prior~=pending and (owned(prior,prior.steam)
          or prior.name~=row.name or prior.containerId~=row.containerId) then
          return finish("Машина уже учтена. Проверьте гараж.","duplicate")
        end
        -- A new personal lock after a confirmed return starts a different owner's history.
        if prior and prior~=pending and (prior.steam~=s or prior.owner~=row.owner) then prior=nil end
        row.id=prior and prior.id or tostring(nextId+1)
        row.steam=s
        row.storedAt=os.time()
        row.flagId=tostring(flag.elementId)
        row.baseId=tostring(flag.baseId)
        row.squad=flag.playerSquadId
        row.flagX,row.flagY=flag.x,flag.y
        row.flagOwner=tostring(flag.ownerProfileId)
        ptr=row.address
        -- Check the native manager before creating any hold, including a free
        -- store. A missing manager is not an ambiguous transfer.
        if not paid and native.call(5,row,live,ptr)~=1 then
          return finish("Сервер пока не подтвердил готовность транспорта. Машина осталась на месте.","preflight_failed")
        end
        if paidStore then
          if source and not quote then
            local now=os.time()
            local token=tostring((now+tonumber(row.entityId)+sequence)%900000+100000)
            quotes[s]={revision=revision,config=json.encode(cfg),ref=row.entityId,lock=row.lock,lockId=row.lockId,lockSlot=row.lockSlot,bcuProfile=row.bcuProfile,
              lockHp=row.lockHp,container=row.containerId,baseId=row.baseId,flagId=row.flagId,
              flagX=row.flagX,flagY=row.flagY,flagOwner=row.flagOwner,squad=row.squad,
              expires=now+60,runtime=tuple.runtimeKey,token=token}
            local method=fee.currency=="gold" and " Списание со счёта." or " Возьмите в руки одну стопку без сдачи."
            return finish(model(row).." ID "..row.entityId..". Стоимость постановки "..fee.amount.." "..units[fee.currency]..
              "."..method.." Подтвердите в течение минуты командой /garage confirm "..token,"quoted")
          end
          if quote and (quote.ref~=row.entityId or not sameLock(quote,row) or quote.container~=row.containerId
              or quote.baseId~=row.baseId or quote.flagId~=row.flagId or quote.flagOwner~=row.flagOwner
              or quote.flagX~=row.flagX or quote.flagY~=row.flagY or quote.squad~=row.squad) then
            return finish(changed,"quote_changed")
          end
          if not paid then
            if quote and os.time()>=quote.expires then return finish(changed,"quote_expired") end
            row.fee=fee
            row.operation="garage-"..tostring(sequence+1).."-"..row.id
            pending=save(row,"billing",request)
            assert(storage.sync())
            refund=function()
              paid=false
              refunding=true
              local target=api.revalidateOperationTargetTuple(tuple,{requirePawn=true})
              if not target then return finish(review,"refund_offline") end
              pending=save(pending,"refunding")
              assert(storage.sync())
              later(75000,timeout)
              if busy~=ticket then return end
              payment.refund(target,fee,pending.operation.."-r",once(function(status)
                if status~="ok" then return finish(review,"refund_pending") end
                complete("cancelled","Машина осталась на месте. Плата возвращена.")
              end))
            end
            local expected={baseId=flag.baseId,elementId=flag.elementId}
            payment.charge(live,fee,pending.operation,once(function(status,msg)
              if status=="rejected" then return complete("cancelled",msg or "Оплата отклонена.") end
              if status~="ok" then return finish(review,"payment_review") end
              pending=save(pending,"paid")
              paid=true
              local target=api.revalidateOperationTargetTuple(tuple,{requirePawn=true})
              if not target then return finish(review,"offline_after_charge") end
              local queued=context(target,expected,gate)
              if not queued then finish(review,"recheck_failed") end
            end))
            return
          end
          if prior~=pending or not sameLock(row,pending) or
              row.squad~=pending.squad or row.name~=pending.name or row.containerId~=pending.containerId or
              row.flagId~=pending.flagId or row.baseId~=pending.baseId or row.flagOwner~=pending.flagOwner or
              row.flagX~=pending.flagX or row.flagY~=pending.flagY then return finish(changed,"after_payment") end
          row.operation=pending.operation
          row.fee=fee
        end
        pending=save(row,"storing",request)
      end
      -- No automatic credit once the game may have executed the move.
      paid=false
      local result=native.call(old and 2 or 1,pending,live,ptr)
      if result==0 then
        if paidStore then return refund() end
        return complete(old and "stored" or "cancelled","Сервер отклонил операцию. Состояние машины не изменилось.")
      end
      if result~=1 then return finish(review,"unknown") end
      local tries,checks=0,0
      local function confirm()
        tries=tries+1
        local current=api.baseLootContextFreshLive(tuple,params,check,flag)
        if not current then return finish(review,"offline") end
        local ok=native.call(old and 4 or 3,pending,current)
        if ok~=1 then
          if tries<12 then return later(600,confirm) end
          return finish(review,"no_receipt")
        end
        if old then
          checks=checks+1
          local actual=vehicles.verify(current,old.entityId,old)
          -- Physics and parts can still be settling when the manager has
          -- already completed its load. Retry reads only, never the action.
          if not actual and checks<3 then return later(600,confirm) end
          if not actual then return finish(review,"verification") end
          if not inside(actual,flag,params) then return finish(review,"position") end
          if not sameState(old,actual) then return finish(review,"mismatch") end
          return complete("returned","Машина №"..old.id.." вернулась на место парковки. ID "..actual.entityId..".")
        end
        return complete("stored",{"В гараже №"..pending.id.." · "..model(pending),
          "Для возврата отойдите от парковки на 5–10 м в зоне этого флага.",takeCommand(pending.id)})
      end
      later(old and 1000 or 300,confirm)
    end
    later(paidStore and 150000 or 16000,timeout)
    if busy~=ticket then return false,unavailable end
    local called,started=pcall(context,info,nil,gate)
    if not called or not started then
      -- A synchronous rejection may already have delivered a precise reply.
      if busy==ticket then finish(unavailable,"context_rejected") end
      return false,delivered or unavailable,delivered~=nil
    end
    return true,"Заявка принята. Результат придёт в игровой чат."
  end

  -- The only writer outside begin(). Two independent worker snapshots must
  -- agree on a single replacement territory while the original is absent.
  local observations,cursor={},nil
  local function reconcile(row,params)
    if row.status~="stored" or not number(row.flagId) or not number(row.baseId) or
        not (row.squad=="0" or number(row.squad)) or
        (row.lock=="BCULock_Item" and not number(row.bcuProfile)) then return end
    local f=native.territory(row,params)
    local previous=observations[row.id]
    observations[row.id]=nil
    if not f or not number(f.elementId) or not number(f.baseId) or f.elementId==row.flagId or
      not number(f.owner) or not (number(f.squad) or f.squad=="0") or not number(f.leader) or not steam(f.steam) or
      type(f.stamp)~="number" or type(f.x)~="number" or type(f.y)~="number" or
      not inside(row,f,params) then return end
    if f.squad=="0" and (row.squad~="0" or row.owner~=f.owner or row.owner~=f.leader or
        row.steam~=f.steam or settings.read().AllowFlagOwnerWithoutSquad~=true) then return end
    local same=previous and previous.seq==row.seq
    for _,k in ipairs({"baseId","elementId","owner","squad","leader","steam","x","y"}) do
      same=same and f[k]==previous[k]
    end
    if not same or (not f.paired and f.stamp-previous.stamp>300000) then
      f.seq=row.seq
      observations[row.id]=f
      return
    end
    if f.stamp-previous.stamp<15000 then observations[row.id]=previous;return end
    if not healthy or busy or rows[row.id]~=row or not enabled() then return end
    local nextRow={}
    for key,v in pairs(row) do nextRow[key]=v end
    nextRow.reassignedFrom=row.seq
    nextRow.flagId,nextRow.baseId,nextRow.flagX,nextRow.flagY=f.elementId,f.baseId,f.x,f.y
    nextRow.flagOwner,nextRow.squad=f.owner,f.squad
    nextRow.lockOwner=row.lockOwner or row.owner
    local transfer=f.squad~=row.squad
    if transfer then nextRow.steam,nextRow.owner=f.steam,f.leader end
    if not pcall(function() save(nextRow,"stored");assert(storage.sync()) end) then
      healthy=false
      trace("territory","review")
      return
    end
    trace("territory",transfer and "transferred" or "rebound")
    return true
  end
  -- Settle one delayed receipt when the writer is idle. No mutation of the
  -- game, no user handles, no payment, no more than six reads per return.
  local function lateReceipt(params)
    local now=os.time()
    for id,job in pairs(lateChecks) do
      if now>=job.due then
        job.attempts=job.attempts+1
        job.due=now+math.min(32,2^job.attempts)
        if job.attempts>=6 then lateChecks[id]=nil end
        local row=rows[id]
        if not row or returnedForCheck[id]~=job.seq or row.seq~=job.seq or row.status~="review" then
          lateChecks[id]=nil
          return
        end
        local actual=native.receipt(row)
        if not actual or not sameState(row,actual) or not sameLock(row,actual)
          or row.entityId~=actual.entityId or row.containerId~=actual.containerId or row.name~=actual.name
          or row.owner~=actual.owner or row.lockOwner~=actual.lockOwner
          or not inside(actual,{x=row.flagX,y=row.flagY},params) then return end
        if not healthy or busy or #queue>0 or rows[id]~=row or not enabled() then return end
        save(row,"returned")
        trace("check","confirmed")
        return
      end
    end
  end
  local function poll()
    if not healthy or busy or #queue>0 or not enabled() then return end
    local params=api.homeSetFlagParams({})
    if next(lateChecks) then
      if not pcall(lateReceipt,params) then trace("check","unavailable") end
    end
    if not next(stored) or not healthy then return end
    if cursor and not stored[cursor] then cursor=nil end
    local start=os.clock()
    for _=1,32 do
      cursor=next(stored,cursor)
      if not cursor then return end
      if reconcile(stored[cursor],params) or os.clock()-start>0.002 then return end
    end
  end
  local armed=false
  local function schedule()
    if armed or not native.territory or not api.deferGameStrictDelayedQueue or not healthy then return end
    armed=true
    local ok,queued=pcall(api.deferGameStrictDelayedQueue,function()
      armed=false
      if not pcall(poll) then trace("territory","unavailable") end
      if next(stored) or next(lateChecks) or busy or #queue>0 then schedule() end
    end,"garage-territory",function() armed=false end,2000)
    if not ok or not queued then armed=false end
  end
  if next(stored) or next(lateChecks) then schedule() end

  function M.panel(text,transport)
    if next(stored) or next(lateChecks) then schedule() end
    local command="virtual_garage"
    local function fail(msg) return api.fail(command,msg,transport) end
    if not healthy then return fail(review) end
    local action=api.extractString(text,"action")
    local s=api.extractString(text,"steamId")
    local request=api.extractString(text,"garageRequestId")
    local reserved=action=="reserved"
    local admin=action=="settings" or action=="configure"
    if not request or #request>64 or not request:match("^[%w_%-]+$") or (not reserved and not admin and not steam(s)) then
      return fail("Неверная заявка.")
    end
    if admin then
      if s and s~="" then return fail("Недопустимый профиль.") end
      local ok,cfg,revision=pcall(action=="settings" and settings.read or settings.update,text)
      if not ok or not revision then return fail("Не удалось подтвердить настройки. Обновите страницу.") end
      local public={}
      for _,k in ipairs({"Enabled","CooldownSeconds","FeeEnabled","FeeCurrency","FeeAmount","AllowVehicleLookup"}) do
        public[k]=cfg[k]
      end
      return api.ok(command,"Гараж",json.encode({requestId=request,enabled=enabled(),config=public,revision=revision}),transport)
    end
    local data={requestId=request,enabled=enabled()}
    if not reserved then
      data.steamId=s
      local cfg=settings.read()
      data.cooldownRemaining=remaining(s,cfg)
      data.cooldownSeconds=cfg.CooldownSeconds
      data.feeEnabled=cfg.FeeEnabled
      data.feeAmount=cfg.FeeAmount
      data.feeCurrency=cfg.FeeCurrency
      if action=="store" and not settings.matches(text,cfg) then
        data.queued=false
        data.message=changed
        return api.ok(command,changed,json.encode(data),transport)
      end
    end
    if action=="list" or reserved then
      local items=list(s,reserved)
      local key=reserved and "entityIds" or "garage"
      local output=json.encode(data):sub(1,-2)..',"'..key..'":'..(#items==0 and "[]" or json.encode(items)).."}"
      return api.ok(command,"Гараж",output,transport)
    end
    local profile=api.extractString(text,"profileId")
    if action=="store" and not number(profile) then return fail("Не удалось подтвердить профиль.") end
    local accepted,message=begin(s,action,api.extractString(text,"vehicleRef"),request,profile)
    if accepted then schedule() end
    data.queued=accepted
    data.message=message
    return api.ok(command,message,json.encode(data),transport)
  end

  local lockNames={Lock_Item_Basic="простой замок",Lock_Item_Medium="средний замок",
    Lock_Item_Advanced="продвинутый замок",DialLock_Item="кодовый замок",BCULock_Item="замок BCU"}
  local labels={stored="в гараже",taking="выдача",storing="сохранение",review="на проверке"}
  local function chatPage(info,s,page,mode)
    local items=list(s,false)
    local total=math.max(1,math.ceil(#items/5))
    if not page or page%1~=0 or page<1 or page>total then
      return api.targetMessageResolved(info,"Откройте список командой /garage")
    end
    local lines={}
    local ready=enabled()
    local owner=api.profileKeyForPlayer(info)
    local function add(line) lines[#lines+1]=line end
    if mode=="help" then
      add("1. "..atFlag().." установите на транспорт свой замок.")
      add("2. Заглушите двигатель. Все должны выйти.")
      add("3. Встаньте рядом (до 8 м) и введите /garage store")
      add("Если рядом несколько машин, после store укажите ID транспорта.")
      add("4. В /garage найдите номер места и команду возврата.")
      add("5. У того же флага отойдите на 5–10 м от места парковки.")
      add("Сменили отряд? Заберите транспорт у старого флага.")
      add("Если место занял флаг другого отряда, вызвать транспорт сможет его лидер. Замок и вещи сохранятся.")
      -- Do not append a full page here. The dispatcher rejects oversized batches as a whole.
      if not ready then
        add(settings.read().Enabled and unavailable or disabled)
      elseif #items==1 and items[1].status=="stored" and rows[items[1].id].owner==owner then
        add("№"..items[1].id.." "..model(items[1]))
        add(takeCommand(items[1].id))
      elseif #items>0 then
        add("Команды для вашего транспорта — /garage")
      end
      return reply(info,lines)
    end
    add(#items==0 and "Гараж пуст." or ("Гараж "..page.."/"..total))
    local canTake=false
    for i=5*page-4,math.min(5*page,#items) do
      local r=items[i]
      local row=rows[r.id]
      local mine=ready and row.owner==owner
      local line="№"..r.id.." "..model(r).." · "..(lockNames[r.lock] or "замок")
      if row.lockOwner and row.lockOwner~=row.owner then line=line.." прежнего владельца" end
      if mine and r.status=="stored" then
        canTake=true
        add(line)
        add(takeCommand(r.id))
      else
        add(line.." · "..(row.owner~=owner and "другой персонаж" or labels[r.status]))
        if mine and returnedForCheck[r.id] then
          add("Если машина уже на месте, проверьте возврат.")
          add("/garage check "..r.id)
        end
      end
    end
    if canTake then add("У того же флага отойдите от парковки на 5–10 м.") end
    if page<total then add("/garage list "..(page+1)) end
    local cfg=settings.read()
    if cfg.FeeEnabled then add("Постановка — "..cfg.FeeAmount.." "..units[cfg.FeeCurrency]..". Возврат бесплатный.") end
    if remaining(s,cfg)>0 then add("До следующей постановки "..remaining(s,cfg).." с.") end
    if not ready then
      add(cfg.Enabled and unavailable or disabled)
    else
      if #items==0 then
        add(atFlag().." установите свой замок и заглушите двигатель.")
        add("Выйдите, встаньте рядом (до 8 м) и введите /garage store")
      end
      add("/garage help — пошаговая инструкция.")
    end
    return reply(info,lines)
  end

  function M.chat(info,words)
    if next(stored) or next(lateChecks) then schedule() end
    local s=info.steam or info.steamId
    local function say(msg) api.targetMessageResolved(info,msg) end
    if not healthy or not steam(s) then return say(review) end
    local cmd=(words[2] or "list"):lower()
    if cmd=="list" then return chatPage(info,s,tonumber(words[3] or "1"),cmd) end
    if cmd=="help" or words[4] then return chatPage(info,s,1,"help") end
    local ref,quote=words[3] or "",nil
    if cmd=="take" then
      local row=stored[ref]
      if not number(ref) or not row or row.steam~=s or row.owner~=api.profileKeyForPlayer(info) then
        return chatPage(info,s,1,"take")
      end
    end
    if cmd=="store" and ref~="" and not number(ref) then
      return say("Введите /garage store без скобок и ID. Если машин несколько, добавьте числовой ID транспорта.")
    end
    if cmd=="confirm" then
      quote=quotes[s]
      if not quote or quote.token~=ref or quote.runtime~=info.runtimeKey or quote.expires<=os.time() then
        return say("Подтверждение устарело. Повторите /garage store.")
      end
      cmd,ref="store",quote.ref
    end
    local accepted,msg,replied,waiting=begin(s,cmd,ref,"",nil,info,quote)
    if accepted then schedule() end
    if accepted and quote then quotes[s]=nil end
    if waiting or (not accepted and not replied) then say(msg) end
  end
  return M
end
