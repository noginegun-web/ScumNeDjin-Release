-- One local reader per SCUM server. The game alone applies a currency change.
-- Never resend a debit, even if the answer or game-thread callback goes missing.
return function(api,codec)
  local request=api.STATE_DIR.."\\balance-request.txt"
  local answer=api.STATE_DIR.."\\balance-answer.txt"
  local active,quoted,started=nil,nil,false
  local sequence=0
  local accepted,total={},0
  local service={}
  local function now() return os.time() end
  local function matches(v,re) return type(v)=="string" and v:match(re)~=nil end
  local function integer(v)
    local n=tonumber(v)
    return math.type(n)=="integer" and n>=-2147483648 and n<=2147483647 and n or nil
  end
  local function identity(v)
    if type(v)~="table" or not matches(v.steamId,"^7656119%d+$") or #v.steamId~=17 then return end
    if type(api.IsInGameThread)=="function" and not api.IsInGameThread() then return end
    local live=api.resolveLivePlayerInfoForPanel(v.steamId,"",v.runtimeKey or "",nil,"balance",
      {requirePawn=true,requireSteam=true})
    if not live or tostring(live.steam)~=v.steamId then return end
    local profile=api.profileKeyForPlayer(live)
    if not matches(profile,"^[1-9]%d*$") or #profile>19 then return end
    if v.runtimeKey and v.runtimeKey~="" and not api.runtimeKeyMatches(live,v.runtimeKey) then return end
    return profile
  end
  local function nextRead(job)
    sequence=sequence+1
    -- The request ID discriminates local reads. It is not a credential.
    local id=string.format("%08x%08x%08x%08x",now()&0xffffffff,sequence&0xffffffff,
      math.random(0,0x7ffffffe),math.random(0,0x7ffffffe))
    local raw=id.." "..job.data.steamId.." "..job.profile.."\n"
    if not api.writeAll(request,raw) or api.readAll(request)~=raw then return false end
    job.nonce=id
    return true
  end
  local function parse(job,line)
    if type(line)~="string" or #line>512 or line:sub(1,33)~=job.nonce.." " then return nil end
    local sid,profile,account,normal,gold,wallet,tail=line:match(
      "^%x+ (%d+) (%d+) ([1-9]%d*) (%-?%d+) (%-?%d+) (%-?%d+)([ %.%d%-]*)\n$")
    if not sid or sid~=job.data.steamId or profile~=job.profile or #account>19 then return false end
    normal,gold,wallet=integer(normal),integer(gold),integer(wallet)
    if not normal or not gold or not wallet then return false end
    local fame
    if tail~="" then
      if not (tail:match("^ %-?%d+%.%d+$") or tail:match("^ %-?%d+$")) then return false end
      fame=tonumber(tail)
      if not fame or math.abs(fame)==math.huge then return false end
    end
    return {steamId=sid,profileId=profile,accountId=account,normalBalance=normal,
      goldBalance=gold,moneyBalance=wallet,famePoints=fame,decimalFame=fame and tail:sub(2) or nil}
  end
  local function finish(job,result)
    if active~=job then return end
    job.finishing=true
    if job.verify then quoted=nil end
    local function run()
      if job.ended or active~=job then return end
      active=nil
      job.ended=true
      local ok,profile=pcall(identity,job.data)
      if not ok or profile~=job.profile or now()>job.untilTime or now()<job.start then result=nil end
      local approved=result~=nil
      if approved and job.flow and not job.verify then
        quoted={flow=job.flow,profile=profile,account=result.accountId,steam=result.steamId,runtimeKey=job.data.runtimeKey,
          currency=job.data.currency,before=result,start=now(),untilTime=job.untilTime}
      end
      result=result or {}
      result.id=job.id
      result.ok=approved
      result.verified=approved and job.verify
      result.uncertain=not approved and job.verify
      result.commandAccepted=job.verify
      local message=approved and "Снимок счёта подтверждён." or
        (job.verify and "Изменение не подтверждено. Не повторяйте списание." or "Не удалось подтвердить счёт.")
      -- Some original consumers support only fixed decimal notation.
      local decimal=result.decimalFame
      result.decimalFame=nil
      local encoded=codec.encode(result)
      if decimal then
        encoded=encoded:gsub('("famePoints":)[%d%.eE%+%-]+',function(key) return key..decimal end,1)
      end
      job.callback(approved,message,encoded)
    end
    local ok,scheduled=pcall(api.executeInGameThreadPreferred,run)
    if not ok or not scheduled then
      if active==job then active=nil end
      if api.appendLog then api.appendLog("balance callback unavailable") end
    end
  end
  function service.tick()
    local job=active
    if not job then return end
    if job.finishing then
      if now()>job.untilTime+5 then active=nil end
      return
    end
    if now()>job.untilTime or now()<job.start then return finish(job,nil) end
    job.start=now()
    local f=io.open(answer,"rb")
    if not f then return end
    local line=f:read(513)
    f:close()
    local r=parse(job,line)
    if r==nil then return end
    if not r then return finish(job,nil) end
    if not job.verify then return finish(job,r) end
    local q=job.quote
    if r.accountId~=q.account then return finish(job,nil) end
    local key=q.currency=="Gold" and "goldBalance" or "normalBalance"
    local other=q.currency=="Gold" and "normalBalance" or "goldBalance"
    local delta=r[key]-q.before[key]
    local walletDelta=r.moneyBalance-q.before.moneyBalance
    if r[other]~=q.before[other] or (delta~=0 and delta~=q.amount)
      or (walletDelta~=0 and (q.currency~="Normal" or walletDelta~=q.amount)) then return finish(job,nil) end
    if delta==q.amount or walletDelta==q.amount then return finish(job,r) end
    -- A database save can lag behind a successful command. Retry only the read.
    if not nextRead(job) then return finish(job,nil) end
  end
  function service.authorize(flow,live,currency,amount)
    local q=quoted
    if not q or q.used or q.flow~=flow or now()<q.start or now()>q.untilTime or not live or q.steam~=tostring(live.steam)
      or (q.runtimeKey and q.runtimeKey~="" and not api.runtimeKeyMatches(live,q.runtimeKey))
      or q.profile~=api.profileKeyForPlayer(live) or q.currency~=currency
      or math.type(amount)~="integer" or not integer(amount) or amount==0 then return false end
    local before=q.before[currency=="Gold" and "goldBalance" or "normalBalance"]
    if not integer(before+amount) or before+amount<0 then return false end
    local ok,profile=pcall(identity,{steamId=q.steam,runtimeKey=q.runtimeKey})
    if not ok or profile~=q.profile or accepted[flow] or total>=65536 then return false end
    -- Original garage, shop and tax journals own durable reservations. Also
    -- reject resubmission of an authorized flow by a second local callback.
    accepted[flow]=true
    total=total+1
    q.used=true
    q.start=now()
    q.amount=amount
    q.untilTime=now()+30
    return true
  end
  -- A panel inspection must never claim a payment flow, displace a pending
  -- quote, or start a read between an authorized debit and its verification.
  function service.wallet(target,id,callback)
    if active or (quoted and now()<=quoted.untilTime) then return false end
    if not matches(id,"^[0-9a-f]+$") or #id~=32 or type(target)~="table"
        or type(target.runtimeKey)~="string" or target.runtimeKey=="" then return false end
    return service.submit("money_snapshot",codec.encode({steamId=target.steamId,
      runtimeKey=target.runtimeKey,currency="Normal"}),7000,id,callback)
  end
  function service.submit(command,payload,timeout,id,callback)
    if active or type(callback)~="function" then return false,"Проверка счёта занята." end
    local verify=command=="verify_money_delta"
    if not verify and command~="money_snapshot" then return false,"Нужна операция чтения." end
    local ok,v=pcall(codec.decode,payload,65536)
    if not ok or type(v)~="table" or (v.currency~="Gold" and v.currency~="Normal") then
      return false,"Неизвестная валюта."
    end
    local resolved,profile=pcall(identity,v)
    if not resolved or not profile then return false,"Профиль не подтверждён." end
    local flow=type(id)=="string" and id:match(verify and "^(.+)%-verify$" or "^(.+)%-snapshot$")
    local job={verify=verify,callback=callback,id=id or "",flow=flow,profile=profile,data=v,start=now()}
    job.untilTime=job.start+math.min(verify and 30 or 15,math.max(1,math.floor((tonumber(timeout) or 15000)/1000)))
    if verify then
      local q=quoted
      if not q or not flow or not q.used or q.flow~=flow or q.profile~=profile or q.steam~=v.steamId
        or (q.runtimeKey or "")~=(v.runtimeKey or "")
        or q.currency~=v.currency or now()<q.start or now()>q.untilTime or q.amount~=v.amount or v.commandAccepted~=true
        or v.beforeWalletBalance~=q.before.moneyBalance
        or v.beforeBalance~=q.before[q.currency=="Gold" and "goldBalance" or "normalBalance"] then
        return false,"Не удалось связать проверку с исходной операцией."
      end
      job.quote=q
      quoted=nil
    elseif flow then
      if accepted[flow] or total>=65536 then return false,"Эта операция уже отправлена или требуется сверка." end
      quoted=nil
    end
    if not started then
      local loaded=pcall(function()
        local init=assert(package.loadlib(api.COMMUNITY_MOD.."native/balance-stock.dll","balance_start"))
        init()
      end)
      if not loaded then return false,"Модуль чтения баланса недоступен." end
      started=true
    end
    if not nextRead(job) then return false,"Не удалось отправить запрос баланса." end
    active=job
    return true,job.id
  end
  return service
end
