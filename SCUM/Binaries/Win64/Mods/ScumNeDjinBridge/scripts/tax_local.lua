-- Local counterpart of commercial_control/vehicle_tax.py. A preview is always
-- read-only. Only a scheduled assessment can reserve a new payment attempt.
return function(api,json)
  local service={}
  local schema="midway.vehicle-tax.v1"
  local maxAmount,limit=2147483647,4194304
  local journal=api.STATE_DIR.."\\vehicle-tax-journal.json"
  local request=api.STATE_DIR.."\\vehicle-tax-request.txt"
  local answer=api.STATE_DIR.."\\vehicle-tax-answer.json"
  local function check(ok,code) if not ok then error(code,0) end end
  local function reason(e)
    if type(e)=="string" and e:match("^[a-z_]+$") then return e end
    return "vehicle_tax_invalid_data"
  end
  local function int(n,lo,hi) return math.type(n)=="integer" and n>=lo and n<=hi end
  local function positive(s) return type(s)=="string" and #s<=19 and s:match("^[1-9]%d*$") end
  local function text(s) return type(s)=="string" and s~="" and s or nil end
  local function object(v) return type(v)=="table" and v~=json.null end
  local function array(v,n)
    if not object(v) or #v>n then return false end
    for k in pairs(v) do if not int(k,1,#v) then return false end end
    return true
  end
  local function keys(v,fields)
    if not object(v) then return false end
    for k in pairs(v) do
      if type(k)~="string" or not k:match("^%a+$") or not (" "..fields.." "):find(" "..k.." ",1,true) then return false end
    end
    return true
  end
  local function validate(v)
    check(keys(v,"Schema Enabled Currency FreeVehicles Rate Tiers ExcludedAssets PeriodDays Hour TimezoneMinutes Payer RetryMinutes BatchSize PeriodMode Weekday MonthDay Minute VehiclesEnabled BaseTax"),"vehicle_tax_invalid_fields")
    local c={PeriodMode="days",Weekday=0,MonthDay=1,Minute=0,VehiclesEnabled=true,
      BaseTax={Enabled=false,FreeElements=100,StepSize=5,Rate=100,Scope="per_base"}}
    for k,x in pairs(v) do c[k]=x end
    check(c.Schema==schema and type(c.Enabled)=="boolean","vehicle_tax_invalid_schema")
    check(int(c.FreeVehicles,0,100000) and int(c.Rate,0,maxAmount) and int(c.PeriodDays,1,365)
      and int(c.Hour,0,23) and int(c.TimezoneMinutes,-720,840) and int(c.RetryMinutes,5,1440)
      and int(c.BatchSize,1,5) and int(c.Weekday,0,6) and int(c.MonthDay,1,31) and int(c.Minute,0,59)
      and (c.PeriodMode=="days" or c.PeriodMode=="weekly" or c.PeriodMode=="monthly")
      and type(c.VehiclesEnabled)=="boolean","vehicle_tax_invalid_schedule")
    check((c.Currency=="Normal" or c.Currency=="Gold") and
      (c.Payer=="leader_only" or c.Payer=="leader_then_member" or c.Payer=="any_member"),"vehicle_tax_invalid_policy")
    local b=c.BaseTax
    check(keys(b,"Enabled FreeElements StepSize Rate Scope") and type(b.Enabled)=="boolean"
      and int(b.FreeElements,0,10000000) and int(b.StepSize,1,1000000) and int(b.Rate,0,maxAmount)
      and (b.Scope=="per_base" or b.Scope=="per_group"),"vehicle_tax_invalid_base_settings")
    check(array(c.Tiers,100),"vehicle_tax_invalid_tiers")
    local previous=0
    for _,t in ipairs(c.Tiers) do
      check(keys(t,"From Amount") and int(t.From,previous+1,100000) and int(t.Amount,0,maxAmount),"vehicle_tax_invalid_tiers")
      previous=t.From
    end
    check(array(c.ExcludedAssets,300),"vehicle_tax_invalid_assets")
    local seen={}
    for _,s in ipairs(c.ExcludedAssets) do
      check(text(s) and #s<=158 and s:match("^Vehicle:[%w_%-]+$") and not seen[s],"vehicle_tax_invalid_assets")
      seen[s]=true
    end
    return c
  end
  function service.validate(v)
    local ok,c=pcall(validate,v)
    if not ok then return false,reason(c) end
    return true
  end
  local function monthDays(y,m)
    local feb=y%4==0 and (y%100~=0 or y%400==0) and 29 or 28
    return ({31,feb,31,30,31,30,31,31,30,31,30,31})[m]
  end
  local function nextDue(c,now)
    local adjusted=now+60*c.TimezoneMinutes
    local d=os.date("!*t",adjusted)
    local due=now-adjusted%86400+c.Hour*3600+c.Minute*60
    if c.PeriodMode=="weekly" then
      due=due+((c.Weekday-(d.wday+5)%7)%7)*86400
      if due<=now then due=due+7*86400 end
    elseif c.PeriodMode=="monthly" then
      local days=monthDays(d.year,d.month)
      local first=due-(d.day-1)*86400
      due=first+(math.min(c.MonthDay,days)-1)*86400
      if due<=now then
        local m=d.month%12+1
        local following=monthDays(d.year+(m==1 and 1 or 0),m)
        due=first+(days+math.min(c.MonthDay,following)-1)*86400
      end
    elseif due<=now then due=due+86400 end
    return due
  end
  local function advance(c,period,now)
    if c.PeriodMode~="days" then return nextDue(c,now) end
    local step=c.PeriodDays*86400
    return period+((now-period)//step+1)*step
  end
  local function price(c,count)
    local total,rate,k=0,c.Rate,1
    for i=c.FreeVehicles+1,count do
      while c.Tiers[k] and c.Tiers[k].From<=i do rate=c.Tiers[k].Amount;k=k+1 end
      total=total+rate
      check(total<=maxAmount,"vehicle_tax_amount_overflow")
    end
    return total
  end
  local function basePrice(b,count)
    local excess=math.max(0,count-b.FreeElements)
    local units=(excess+b.StepSize-1)//b.StepSize
    check(b.Rate==0 or units<=maxAmount//b.Rate,"vehicle_tax_amount_overflow")
    return units*b.Rate
  end
  local function calculate(s,c)
    check(object(s) and s.schema=="midway.vehicle-tax.snapshot.v1" and s.complete==true
      and array(s.players,4096) and array(s.vehicles,4096) and int(s.unlocked,0,maxAmount)
      and int(s.unknownLocks,0,maxAmount),"vehicle_tax_snapshot_incomplete")
    local players,counts,groups,seen,excluded={},{},{},{},{}
    local out={groups={},warnings={},currency=c.Currency,enabled=c.Enabled,capturedAt=s.capturedAt,
      source="saved-world",total=0,unknownLocks=c.VehiclesEnabled and s.unknownLocks or 0,unlocked=s.unlocked}
    for _,p in ipairs(s.players) do
      local id,steam=p.profileId,p.steamId
      if positive(id) and text(steam) and #steam==17 and steam:match("^%d+$") then
        check(not players[id],"vehicle_tax_ambiguous_squad_membership")
        local squad=p.squadId
        if squad==json.null or squad=="" then squad=nil end
        check(squad==nil or positive(squad),"vehicle_tax_invalid_squad")
        local key=squad and ("squad:"..squad) or ("player:"..id)
        local g=groups[key] or {group=key,name=text(p.squadName) or text(p.name) or key,
          members={},vehicles={},bases={},payers={},currency=c.Currency}
        groups[key]=g
        players[id]=g
        counts[steam]=(counts[steam] or 0)+1
        table.insert(g.members,{profileId=id,steamId=steam,name=text(p.name) or "",group=key,
          rank=p.rank~=json.null and p.rank or 0})
      end
    end
    for _,asset in ipairs(c.ExcludedAssets) do excluded[asset]=true end
    if c.VehiclesEnabled then
      for _,v in ipairs(s.vehicles) do
        local id=v.entityId
        check(positive(id) and not seen[id],"vehicle_tax_duplicate_or_invalid_vehicle")
        seen[id]=true
        check(text(v.assetId) and v.assetId:match("^Vehicle:.+"),"vehicle_tax_ownership_incomplete")
        if not excluded[v.assetId] then
          check(positive(v.ownerProfileId) and int(v.lockCount,1,maxAmount),"vehicle_tax_lock_unproven")
          local g=players[v.ownerProfileId]
          if g then table.insert(g.vehicles,{entityId=id,assetId=v.assetId,ownerProfileId=v.ownerProfileId})
          else table.insert(out.warnings,{reason="unresolved_owner",entityId=id}) end
        end
      end
    end
    local b=c.BaseTax
    if b.Enabled then
      check(s.basesComplete==true and array(s.bases,4096),"base_tax_snapshot_unavailable")
      seen={}
      for _,row in ipairs(s.bases) do
        local id=row.baseId
        check(positive(id) and not seen[id] and int(row.elementCount,0,10000000),"base_tax_invalid_snapshot")
        seen[id]=true
        local g=players[row.ownerProfileId]
        if row.ownershipVerified~=true or row.overtakePending~=false then
          table.insert(out.warnings,{reason="base_owner_unconfirmed",baseId=id})
        elseif not g then table.insert(out.warnings,{reason="base_owner_missing",baseId=id})
        else table.insert(g.bases,{baseId=id,flagId=row.flagId or json.null,
          name=text(row.name) or id,elementCount=row.elementCount}) end
      end
    end
    for key,g in pairs(groups) do
      if #g.vehicles+#g.bases>0 then
        local solo=key:sub(1,7)=="player:"
        local ambiguous=false
        for _,p in ipairs(g.members) do
          if counts[p.steamId]~=1 then ambiguous=true end
          if solo or c.Payer~="leader_only" or p.rank==4 then table.insert(g.payers,p) end
        end
        if ambiguous or (c.Payer=="leader_only" and #g.payers~=1) then g.payers={} end
        table.sort(g.payers,function(a,z)
          if c.Payer=="leader_then_member" and (a.rank==4)~=(z.rank==4) then return a.rank==4 end
          return a.steamId<z.steamId
        end)
        g.blocked=ambiguous and "ambiguous_player_profile" or (#g.payers==0 and "payer_missing" or "")
        g.count=#g.vehicles
        g.free=math.min(g.count,c.FreeVehicles)
        g.taxable=g.count-g.free
        g.vehicleAmount,g.baseAmount,g.elementCount=price(c,g.count),0,0
        for _,base in ipairs(g.bases) do
          g.elementCount=g.elementCount+base.elementCount
          if b.Scope=="per_base" then g.baseAmount=g.baseAmount+basePrice(b,base.elementCount) end
        end
        if b.Scope=="per_group" then g.baseAmount=basePrice(b,g.elementCount) end
        g.amount=g.vehicleAmount+g.baseAmount
        check(g.amount<=maxAmount,"vehicle_tax_amount_overflow")
        out.total=out.total+g.amount
        table.insert(out.groups,g)
      end
    end
    table.sort(out.groups,function(a,z)
      if a.amount~=z.amount then return a.amount>z.amount end
      return a.group<z.group
    end)
    return out
  end

  local function read(path)
    local f,_,code=io.open(path,"rb")
    if not f then check(code==2,"vehicle_tax_read_failed");return nil end
    local raw=f:read(limit+1)
    check(f:close() and type(raw)=="string" and #raw<=limit,"vehicle_tax_read_failed")
    return raw
  end
  local function decode(raw)
    local spans={}
    local root=json.decode(raw,limit,spans)
    -- The stock codec maps [] and {} to identical empty tables.
    for _,k in ipairs({"players","vehicles","bases","Tiers","ExcludedAssets"}) do
      local span=spans[root[k]]
      if span then check(raw:sub(span[1],span[1])=="[","vehicle_tax_invalid_array") end
    end
    return root
  end
  local function settings()
    local raw=api.configText("vehicle-tax")
    return validate(decode(raw)),raw
  end
  local job,started,sequence=nil,false,0
  local function submit(c,callback)
    check(not job,"vehicle_tax_busy")
    if not started then
      local init=package.loadlib(api.COMMUNITY_MOD.."native/balance-stock.dll","balance_start")
      check(type(init)=="function","vehicle_tax_reader_unavailable")
      init()
      started=true
    end
    sequence=sequence+1
    local now=os.time()
    local id=string.format("%08x%08x%08x%08x",now&0xffffffff,sequence&0xffffffff,
      math.random(0,0x7ffffffe),math.random(0,0x7ffffffe))
    local raw=id.." snapshot\n"
    check(api.writeAll(request,raw) and read(request)==raw,"vehicle_tax_request_failed")
    job={id=id,start=now,c=c,callback=callback}
  end
  local function poll()
    local now=os.time()
    check(now>=job.start and now<=job.start+10,"vehicle_tax_snapshot_timeout")
    local raw=read(answer)
    if not raw then return end
    local data=decode(raw)
    if data.nonce~=job.id then return end
    check(data.complete==true,"vehicle_tax_snapshot_incomplete")
    check(int(data.capturedAt,job.start-2,now+2),"vehicle_tax_snapshot_stale")
    return calculate(data,job.c)
  end
  local function asList(t,empty) if #t==0 then return empty end;return t end
  function service.preview(config,callback,empty)
    local ok,msg=pcall(function()
      check(type(callback)=="function","vehicle_tax_callback_missing")
      local c=validate(config)
      submit(c,function(good,result)
        if not good then return callback(false,result) end
        result.previewOnly=true
        result.nextDue=nextDue(c,os.time())
        empty=empty or {}
        for _,g in ipairs(result.groups) do
          g.members,g.vehicles=nil,nil
          for i,p in ipairs(g.payers) do g.payers[i]={name=p.name} end
          for i=1,#g.bases do g.bases[i]=true end
          g.payers,g.bases=asList(g.payers,empty),asList(g.bases,empty)
        end
        for i,w in ipairs(result.warnings) do result.warnings[i]={reason=w.reason} end
        result.groups,result.warnings=asList(result.groups,empty),asList(result.warnings,empty)
        callback(true,result)
      end)
    end)
    if not ok then return false,reason(msg) end
    return true
  end

  -- The local ledger owns the due period and the reservation together. A lost
  -- acknowledgement leaves an unconfirmed invoice, never a new debit.
  local health,scanAt={state="waiting"},0
  local function load()
    check(not read(journal..".nedjin-rollback"),"vehicle_tax_journal_review")
    local raw=read(journal)
    if not raw then return {schema=schema,enabled=false,period=0,nextDue=0,retryAt=0,invoices={}} end
    local b=decode(raw)
    check(b.schema==schema and type(b.enabled)=="boolean" and object(b.invoices)
      and int(b.period,0,math.maxinteger) and int(b.nextDue,0,math.maxinteger)
      and int(b.retryAt,0,math.maxinteger),"vehicle_tax_invalid_journal")
    for k,i in pairs(b.invoices) do
      check(object(i) and int(i.period,1,b.period) and k==tostring(i.period)..":"..i.group
        and int(i.seq,0,0xffffffff) and int(i.updated,1,math.maxinteger)
        and int(i.amount,0,maxAmount) and (i.currency=="Gold" or i.currency=="Normal")
        and ({pending=true,unconfirmed=true,paid=true,blocked=true,free=true})[i.state],"vehicle_tax_invalid_journal")
    end
    return b,raw
  end
  local function commit(b,old)
    local raw=json.encode(b)
    check(#raw<=limit,"vehicle_tax_journal_full")
    -- Check the codec's object and array size limits before replacing a usable journal.
    json.decode(raw,limit)
    check(not read(journal..".nedjin-rollback") and api.writeAll(journal,raw,function(displaced)
      return (displaced==nil and old==nil) or (displaced~=nil and read(displaced)==old)
    end) and read(journal)==raw,"vehicle_tax_journal_write_failed")
    return raw
  end
  local function ordered(b)
    local rows={}
    for _,v in pairs(b.invoices) do table.insert(rows,v) end
    table.sort(rows,function(a,z)
      if a.updated~=z.updated then return a.updated<z.updated end
      if a.period~=z.period then return a.period<z.period end
      return a.group<z.group
    end)
    return rows
  end
  function service.status(empty)
    local ok,b=pcall(load)
    if not ok then
      return {schema=schema,enabled=false,storage="local",invoices=empty or {},
        health={state="error",reason=reason(b)}}
    end
    local list,rows={},ordered(b)
    for j=#rows,math.max(1,#rows-99),-1 do
      local i=rows[j]
      table.insert(list,{period=i.period,group=i.group,state=i.state,name=i.name,updated=i.updated,
        amount=i.amount,currency=i.currency,baseAmount=i.baseAmount,vehicleAmount=i.vehicleAmount})
    end
    return {schema=schema,enabled=b.enabled,nextDue=b.enabled and b.nextDue or nil,storage="local",
      health=health,invoices=asList(list,empty or {})}
  end
  local function signature(g)
    local ids={}
    for _,v in ipairs(g.vehicles) do table.insert(ids,"v"..v.entityId..":"..v.ownerProfileId) end
    for _,v in ipairs(g.bases) do table.insert(ids,"b"..v.baseId..":"..v.elementCount) end
    for _,p in ipairs(g.payers) do table.insert(ids,"p"..p.profileId..":"..p.steamId) end
    table.sort(ids)
    return table.concat(ids,",")
  end
  local function attempt(i,p)
    local prefix,id=i.group:match("^(%a+):(%d+)$")
    return string.format("%016x%s%s%08x%s",i.period,prefix=="squad" and "a" or "b",
      string.rep("0",19-#id)..id,i.seq,string.rep("0",20-#p.profileId)..p.profileId)
  end
  local function receiptPath(op) return api.STATE_DIR.."\\vehicle-tax-"..op..".json" end
  local function reconcile(i,now)
    local p,op=i.payer,i.operation
    check(object(p) and text(op) and #op==64 and op:match("^[a-f0-9]+$") and op==attempt(i,p),
      "vehicle_tax_invalid_journal")
    local path=receiptPath(op)
    local raw=read(path)
    if not raw or read(path..".nedjin-rollback") then return end
    local data=decode(raw)
    local r=data.receipt
    if data.operationId~=op or data.group~=i.group or data.amount~=i.amount or data.currency~=i.currency
      or data.steamId~=p.steamId or data.profileId~=p.profileId or not object(r)
      or r.operationId~="raid-tax-"..op or r.uncertain~=false then return end
    if data.status=="paid" and r.verified==true and r.commandAccepted==true then
      i.state="paid"
    elseif data.status=="not_dispatched" and r.verified==false and r.commandAccepted==false then
      i.state="pending"
    else return end
    i.updated=now
    i.operation,i.payer=nil,nil
  end
  local function assess(b,c,out,now)
    local period=b.nextDue
    check(period>b.period,"vehicle_tax_invalid_period")
    b.period=period
    b.nextDue=advance(c,period,now)
    if advance(c,period,period)<=now then return end
    for _,g in ipairs(out.groups) do
      local k=tostring(period)..":"..g.group
      check(not b.invoices[k],"vehicle_tax_duplicate_period")
      local state=g.blocked~="" and "blocked" or (g.amount==0 and "free" or "pending")
      b.invoices[k]={state=state,group=g.group,period=period,updated=now,seq=0,
        baseAmount=g.baseAmount,vehicleAmount=g.vehicleAmount,amount=g.amount,name=g.name,
        currency=g.currency,signature=state=="pending" and signature(g) or nil}
    end
    -- Only compact settled history. Keep pending and ambiguous attempts indefinitely.
    local rows=ordered(b)
    for k=1,#rows-100 do
      local i=rows[k]
      if i.state~="pending" and i.state~="unconfirmed" then b.invoices[tostring(i.period)..":"..i.group]=nil end
    end
  end
  local function dispatch(batch,raw,config,now)
    if #batch==0 then return end
    local entered=false
    local function run()
      if entered then return end
      entered=true
      local function fresh()
        return os.time()>=now and os.time()<=now+15 and api.configText("vehicle-tax")==config
          and read(journal)==raw and not read(journal..".nedjin-rollback")
      end
      local executor=dofile(api.COMMUNITY_MOD.."scripts/vehicle_tax.lua")
      for _,v in ipairs(batch) do
        if not fresh() then return end
        local path=receiptPath(v.operationId)
        if not read(path) and not read(path..".nedjin-rollback") then
          -- Use the original player queue and verified payment helper. Never
          -- let a delayed queue item pay after the owner has changed settings.
          local sent=false
          local proxy=setmetatable({},{__index=api})
          function proxy.changeMoneyVerifiedAsync(s,name,amount,currency,key,cb,options)
            if sent or s~=v.steamId or amount~=-v.amount or currency~=v.currency
              or options.paymentOperationId~="tax-"..v.operationId or not fresh() then return false end
            sent=true
            local checkTarget=options.validateTarget
            options.singleRpc=true
            options.validateTarget=function() if fresh() then return checkTarget() end end
            return api.changeMoneyVerifiedAsync(s,name,amount,currency,key,cb,options)
          end
          local response=decode(executor(proxy)(json.encode(v),v.operationId))
          -- The original executor answers an offline lookup before reserving
          -- a receipt. Release only this explicit, matching pre-dispatch refusal.
          if not sent and response.id==v.operationId and response.command=="vehicle_tax_debit"
            and response.source=="ue4ss" and response.ok==true and object(response.data)
            and response.data.status=="not_dispatched" and response.data.reason=="player_offline"
            and not read(path) and fresh() then
            local b=decode(raw)
            for _,i in pairs(b.invoices) do
              if i.operation==v.operationId and i.state=="unconfirmed" then
                i.state,i.operation,i.payer="pending",nil,nil
                raw=commit(b,raw)
                break
              end
            end
          end
        end
      end
    end
    check(api.executeInGameThreadPreferred(run),"vehicle_tax_scheduler_unavailable")
  end
  local function settle(b,old,c,config,out)
    local now=os.time()
    check(api.configText("vehicle-tax")==config,"vehicle_tax_config_changed")
    check(out.unknownLocks==0,"vehicle_tax_ownership_incomplete")
    for _,w in ipairs(out.warnings) do check(w.reason:match("^base_"),"vehicle_tax_ownership_incomplete") end
    if b.nextDue<=now then assess(b,c,out,now) end
    local groups,batch={},{}
    for _,g in ipairs(out.groups) do groups[g.group]=g end
    for _,i in ipairs(ordered(b)) do
      if i.state=="pending" and #batch<c.BatchSize then
        local g=groups[i.group]
        -- No stored amount is ever sufficient authority. Recompute the same
        -- assessment using fresh owners, locks, payer identities and prices.
        if not g or g.blocked~="" or g.amount~=i.amount or g.currency~=i.currency or signature(g)~=i.signature then
          i.state="blocked"
        else
          local p=g.payers[i.seq%#g.payers+1]
          i.seq=i.seq+1
          local op=attempt(i,p)
          check(i.seq<=0xffffffff and #op==64,"vehicle_tax_attempt_limit")
          i.state,i.operation,i.payer="unconfirmed",op,{steamId=p.steamId,profileId=p.profileId}
          table.insert(batch,{operationId=op,group=g.group,amount=g.amount,currency=g.currency,
            steamId=p.steamId,profileId=p.profileId})
        end
        i.updated=now
      end
    end
    local raw=commit(b,old)
    dispatch(batch,raw,config,now)
    health={state="ready",checkedAt=now}
  end
  local function schedule(now)
    scanAt=now+5
    local c,config=settings()
    local b,old=load()
    if not c.Enabled then
      if b.enabled then b.enabled=false;b.nextDue=0;commit(b,old) end
      health={state="disabled"}
      return
    end
    local cadence=table.concat({c.PeriodMode,c.PeriodDays,c.Hour,c.Minute,c.Weekday,c.MonthDay,c.TimezoneMinutes},":")
    if not b.enabled or cadence~=b.cadence then
      b.enabled,b.cadence=true,cadence
      b.nextDue=nextDue(c,math.max(now,b.period))
      b.retryAt=0
      commit(b,old)
      health={state="waiting"}
      return
    end
    if now<b.retryAt then return end
    local need=b.nextDue<=now
    local checks=0
    for _,i in ipairs(ordered(b)) do
      if checks<c.BatchSize and i.state=="unconfirmed" then
        reconcile(i,now)
        i.updated=now
        checks=checks+1
      end
      if i.state=="pending" then need=true end
    end
    if not need and checks==0 then return end
    b.retryAt=now+c.RetryMinutes*60
    old=commit(b,old)
    if need then
      submit(c,function(ok,out)
        check(ok,out)
        settle(b,old,c,config,out)
      end)
    else health={state="ready",checkedAt=now} end
  end
  local function tick()
    if job then
      local ok,result=pcall(poll)
      if not ok or result then
        local callback=job.callback
        job=nil
        callback(ok,ok and result or reason(result))
      end
    elseif os.time()>=scanAt then schedule(os.time()) end
  end
  function service.tick()
    -- Same 250 ms worker, separate mailbox and queue. A disabled tax
    -- scheduler or a failed tax snapshot must not block alarms.
    local raids=api.RaidAlerts
    if type(raids)=="table" and type(raids.pollLocal)=="function" then pcall(raids.pollLocal) end
    local ok,msg=pcall(tick)
    if not ok then health={state="error",reason=reason(msg),checkedAt=os.time()} end
  end
  return service
end
