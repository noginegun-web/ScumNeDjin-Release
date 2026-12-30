-- Reward plans use only configured grants and an exact live Steam target.
local function looksLikeSteamId(s)
  return type(s)=="string" and #s==17 and s:match("^7656119[0-9]+$")~=nil
end
local function trimText(s) return (tostring(s):gsub("^%s+",""):gsub("%s+$","")) end


local function ueString(text)
  local value = tostring(text or "")
  if type(FString) == "function" then
    local ok, fstr = pcall(function() return FString(value) end)
    if ok and fstr ~= nil then return fstr end
  end
  return value
end

local function itemAdminCommandId(itemId)
  local raw = tostring(itemId or ""):gsub("^%s+", ""):gsub("%s+$", ""):gsub("^Item:", "")
  if raw:sub(1, 6) == "/Game/" then
    local objectName = raw:match("%.([^%.\\/]+)$") or raw:match("([^/\\]+)$") or raw
    raw = objectName:gsub("_C$", "")
  end
  return raw:gsub("[^%w_:/%.%-]", "")
end

local function itemStackCountOption(value)
  if value == nil or value == "" then return nil end
  if type(value) ~= "number" and type(value) ~= "string" then return nil, "invalid StackCount" end
  local number = tonumber(value)
  if number == nil or number ~= number or number < 0 or number > 2147483647 or number ~= math.floor(number) then
    return nil, "StackCount must be an integer from 0 to 2147483647"
  end
  if number == 0 then return nil end
  return number
end

local function adminSpawnItemCommandForInfo(info, itemId, quantity, options)
  local safeItem = itemAdminCommandId(itemId)
  quantity = math.max(1, math.min(tonumber(quantity) or 1, 100))
  if safeItem == "" then return nil, safeItem, "unsafe item id" end
  options = options or {}
  local modifiers = {}
  local value = options.StackCount
  if value == nil then value = options.stackCount end
  local stack, stackError = itemStackCountOption(value)
  if stackError then return nil, safeItem, stackError end
  local function appendNumberArg(name, value)
    local number = tonumber(value or 0) or 0
    if number > 0 then table.insert(modifiers, tostring(name) .. " " .. tostring(number)) end
  end
  local function appendTextArg(name, value)
    local text = trimText(value or "")
    if text ~= "" then table.insert(modifiers, tostring(name) .. " " .. text:gsub("[^%w_%-]", "")) end
  end
  appendNumberArg("weight", options.weight or options.Weight)
  appendNumberArg("health", options.health or options.Health)
  appendNumberArg("uses", options.uses or options.Uses)
  appendNumberArg("dirtiness", options.dirtiness or options.Dirtiness)
  appendNumberArg("ammocount", options.ammoCount or options.AmmoCount)
  appendNumberArg("cashvalue", options.cashValue or options.CashValue)
  if stack then table.insert(modifiers, "StackCount " .. string.format("%.0f", stack)) end
  appendTextArg("keycardsector", options.keyCardSector or options.KeyCardSector)
  local commandText = "SpawnItem " .. safeItem .. " " .. tostring(quantity)
  local targetSteam = tostring((info or {}).steam or "")
  if looksLikeSteamId(targetSteam) then commandText = commandText .. " Location " .. targetSteam end
  if #modifiers > 0 then commandText = commandText .. " " .. table.concat(modifiers, " ") end
  return commandText, safeItem, ""
end

local function dailyRewardsTodayKey()
  return os.date("!%Y-%m-%d", os.time())
end


local keys={starter="welcome-pack",daily="daily-pack",bp="battlepass"}
local aliases={starter={"WelcomePack","starter","welcomepack"},
               daily={"DailyPack","daily","dailypack","daily-pack"},
               bp={"Battlepass","battlepass","bp"}}
local function route(ctx,word)
  if not word or not word:match("^[/!]") then return nil end
  local cfg=ctx.config("command-aliases")
  if cfg.Enabled~=true then cfg={} end
  if word:sub(1,1)=="!" and cfg.IncludeBangAliases==false then return nil end
  local lower=ctx.lower or string.lower
  local needle=lower(word:sub(2))
  local result
  for key,words in pairs(aliases) do
    local custom=cfg[words[1]]
    for i,w in ipairs(custom or words) do
      if (custom or i>1) and lower(w:gsub("^[/!]",""))==needle then
        assert(result==nil or result==key)
        result=key
      end
    end
  end
  return result
end

local function number(n,lo,hi)
  assert(type(n)=="number" and n>=lo and n<=hi and n==math.floor(n))
  return math.floor(n)
end
local function addItem(plan,id,quantity,options)
  assert(type(id)=="string" and #id<=512 and id:match("^[a-zA-Z0-9_:/.%-]+$"))
  id=itemAdminCommandId(id)
  assert(#id<=160 and id:match("^[a-zA-Z0-9_][a-zA-Z0-9_%-]*$") and id:find("[a-zA-Z]"))
  quantity=number(quantity,1,100)
  local args={}
  for _,name in ipairs({"StackCount","Weight","Health","Uses","Dirtiness","AmmoCount","CashValue","KeyCardSector"}) do
    local v=options and options[name]
    if options and v==nil then v=options[name:sub(1,1):lower()..name:sub(2)] end
    if v~=nil and name=="KeyCardSector" then
      assert(type(v)=="string" and #v<=32 and v:match("^[a-zA-Z0-9_%-]*$"))
    elseif v~=nil and (name=="Weight" or name=="Health" or name=="Dirtiness") then
      assert(type(v)=="number" and v>=0 and v<=2147483647)
    elseif v~=nil then v=number(v,0,2147483647) end
    args[name]=v
  end
  local command=assert(adminSpawnItemCommandForInfo({steam=plan.uid},id,quantity,args))
  plan.commands[#plan.commands+1]=command
end
local function addItems(plan,items)
  for _,item in ipairs(items or {}) do
    if item.Enabled~=false then addItem(plan,item.ItemId,item.Quantity or 1,item) end
  end
end
local function fromText(plan,text)
  if not text or trimText(text)=="" then return end
  for row in text:gmatch("[^;\r\n]+") do
    local name,count=trimText(row):match("^([^|]+)|([0-9]+)$")
    addItem(plan,name,tonumber(count))
  end
end
local function amounts(plan,cfg)
  local function add(prefix,amount)
    if amount~=nil and number(amount,0,2147483647)>0 then
      plan.commands[#plan.commands+1]=prefix..math.floor(amount).." "..plan.uid
    end
  end
  add("ChangeCurrencyBalance Normal ",cfg.MoneyAmount)
  add("ChangeCurrencyBalance Gold ",cfg.GoldAmount)
  add("ChangeFamePoints ",cfg.FameAmount)
end
local function vipAllowed(ctx,p,cfg)
  if not ctx.vip or not ctx.vip(ctx,p.steam,os.time()) then return false end
  local opts=cfg.VipSettings or {}
  return opts.Enabled~=false and ctx.permission(ctx,p,opts.RequiredPermission or "vip.active")
end
local function selectDay(rows,day)
  local match
  for _,row in ipairs(rows or {}) do
    if number(row.Day,1,365)==day then assert(not match);match=row end
  end
  return match
end
local function planFor(ctx,p,key,day)
  local cfg=ctx.config(keys[key])
  if cfg.Enabled~=true then return nil,"Набор отключён." end
  local perm=cfg.RequiredPermission or ""
  if perm~="" and not (ctx.permission and ctx.permission(ctx,p,perm)) then return nil,"Недостаточно прав." end
  local plan={uid=p.steam,commands={},day=day or 0,cooldown=0,
              delay=number(cfg.InterItemDelayMs or 1500,250,10000)}
  local vip=vipAllowed(ctx,p,cfg)
  local message=(vip and cfg.VipSettings and cfg.VipSettings.SuccessMessage) or cfg.SuccessMessage
  if key=="bp" then
    if day>number(cfg.MaxDays or 30,1,365) then return nil,"Все дни серии получены." end
    local row=(vip and selectDay(cfg.VipRewards,day)) or selectDay(cfg.Rewards,day)
    if not row or row.Enabled==false then return nil,"На этот день награда не задана." end
    if (row.Vehicles and next(row.Vehicles)) or (row.RentalVehicles and next(row.RentalVehicles)) or
       trimText(row.VehiclesText or "")~="" then return nil,"Для награды нужен обработчик транспорта." end
    if row.Items and next(row.Items) then addItems(plan,row.Items) else fromText(plan,row.ItemsText) end
    amounts(plan,row)
    if row.Message and row.Message~="" then message=row.Message end
    if message then message=message:gsub("{day}",day):gsub("{maxDays}",cfg.MaxDays or 30) end
  else
    for _,v in ipairs(cfg.RentalVehicles or {}) do
      if v.Enabled~=false then return nil,"Аренда транспорта недоступна. Предметы и деньги не выдавались." end
    end
    local hours=cfg.CooldownHours or 24
    addItems(plan,cfg.Items)
    if vip then
      local feature=ctx.feature and ctx.feature(ctx,p,aliases[key][1]) or {}
      local opts=cfg.VipSettings or {}
      addItems(plan,cfg.VipItems)
      if feature.Enabled==true then addItems(plan,feature.Items) end
      amounts(plan,opts)
      hours=opts.CooldownHours or hours
    end
    assert(type(hours)=="number" and hours>=0 and hours<=876000)
    plan.cooldown=math.ceil(hours*3600)
  end
  if #plan.commands==0 then return nil,"Состав набора пуст." end
  assert(#plan.commands<=64)
  if type(message)=="string" and #message>0 and #message<=220 and not message:find("[%z\1-\31\127]") then
    plan.message=message
  end
  return plan
end

-- One append-only file per account and module, on the serialized game thread.
-- Never treat partial/corrupt tails or ambiguous writes as missing history.
local function read(ctx,uid,key)
  assert(looksLikeSteamId(uid) and keys[key])
  local path="../../Saved/ScumNeDjin/rewards-"..key.."-"..uid..".jsonl"
  local f,_,err=io.open(path,"rb")
  if not f then assert(err==2);return nil,path end
  local size=assert(f:seek("end"))
  local offset=math.max(0,size-32768)
  assert(f:seek("set",offset))
  local raw=f:read("*a")
  assert(f:close())
  assert(raw and raw:sub(-1)=="\n")
  local line=raw:match("\n([^\n]+)\n$") or (offset==0 and raw:match("^([^\n]+)\n$"))
  assert(line)
  local row=ctx.json.decode(line,32768)
  assert(row.uid==uid and row.key==key and row.seq>=1 and row.seq%1==0 and
         row.id>=1 and row.id<=row.seq and row.id%1==0 and type(row.phase)=="string" and
         row.at>0 and type(row.plan)=="table" and row.plan.uid==uid)
  return row,path,line
end

local function append(ctx,uid,key,old,phase,plan,issuer,sent)
  assert(ctx.current() and ctx.onGameThread())
  local prior,path=read(ctx,uid,key)
  assert((not prior and not old) or (prior and old and prior.seq==old.seq and prior.id==old.id and prior.phase==old.phase))
  local seq=prior and prior.seq+1 or 1
  local id=phase=="queued" and seq or prior.id
  local row={uid=uid,key=key,seq=seq,id=id,at=os.time(),date=dailyRewardsTodayKey(),
             phase=phase,plan=plan,issuer=issuer or "",sent=sent or 0}
  local raw=ctx.json.encode(row)
  assert(#raw<30000 and not raw:find("[\r\n]"))
  local f=assert(io.open(path,"ab"))
  local ok=f:write(raw,"\n")
  local flushed=f:flush()
  local closed=f:close()
  assert(ok and flushed and closed)
  local saved,_,line=read(ctx,uid,key)
  assert(saved and line==raw)
  return saved
end
local function same(a,b)
  if not a or not b or a.uid~=b.uid or a.day~=b.day or a.cooldown~=b.cooldown or a.delay~=b.delay or
     #a.commands~=#b.commands then return false end
  for i,s in ipairs(a.commands) do if b.commands[i]~=s then return false end end
  return true
end
local function listed(uid)
  if not looksLikeSteamId(uid) then return false end
  local f=io.open("../../Saved/Config/WindowsServer/AdminUsers.ini","rb")
  if not f then return false end
  local raw=f:read(131073)
  f:close()
  if not raw or #raw>131072 then return false end
  for line in raw:gsub("^\239\187\191",""):gmatch("[^\r\n]+") do
    line=trimText(line:gsub("[;#].*$",""))
    if line==uid or line:match("^([0-9]+)%s*%[[%w_, %-]+%]$")==uid then return true end
  end
  return false
end

local function player(ctx,uid,runtime)
  local result
  for _,p in ipairs(assert(ctx.roster())) do
    if p.steam==uid then assert(not result);result=p end
  end
  assert(result and result.runtimeKey and result.runtimeKey~="" and (not runtime or result.runtimeKey==runtime))
  return result
end

local function claim(ctx,p,key)
  if ctx.config(keys[key]).Enabled~=true then return "Набор отключён." end
  if not looksLikeSteamId(p.steam) or not ctx.ready(p) then return "Персонаж ещё не готов." end
  local previous=read(ctx,p.steam,key)
  local day=key=="bp" and 1 or 0
  if previous and previous.phase=="cancelled" then
    -- Cancellation is allowed only for a reserved, never dispatched claim.
    -- A replacement retains the original day, including across UTC midnight.
    day=previous.plan.day
  elseif previous then
    if previous.phase=="queued" then return "Заявка №"..previous.id.." уже ожидает администратора." end
    if previous.phase~="received" then return "Идёт проверка выдачи. Не повторяйте команду." end
    if key=="bp" then
      if previous.date>=dailyRewardsTodayKey() then return "Сегодняшняя награда уже получена." end
      day=previous.plan.day+1
    elseif os.time()<previous.at+previous.plan.cooldown then
      return "До следующего набора "..math.ceil((previous.at+previous.plan.cooldown-os.time())/60).." мин."
    end
  end
  local plan,reason=planFor(ctx,p,key,day)
  if not plan then return reason end
  local row=append(ctx,p.steam,key,previous,"queued",plan)
  return "Заявка №"..row.id.." ожидает администратора. Выдачи пока не было."
end

local views,active,seen={},nil,{}
local function admin(ctx,uid,runtime,rpcKey)
  assert(ctx.current() and ctx.onGameThread() and listed(uid))
  local live=player(ctx,uid,runtime)
  assert(live.rpcKey==rpcKey and rpcKey and rpcKey~="" and ctx.valid(live.rpc) and
         ctx.objectKey(live.rpc)==rpcKey and ctx.ready(live))
  return live
end

-- Never put a UObject in a delayed closure. Authorize the issuer and exact
-- recipient again and compare the complete immutable plan before each row.
local function stage(ctx,job)
  assert(ctx.current() and ctx.onGameThread() and active==job and os.time()<=job.limit)
  local actor=admin(ctx,job.issuer,job.runtime,job.rpcKey)
  local target=player(ctx,job.uid,job.target)
  assert(ctx.ready(target))
  local row=assert(read(ctx,job.uid,job.key))
  assert(row.id==job.id and row.phase=="sending" and row.sent==job.sent)
  assert(same(row.plan,job.plan) and same(row.plan,planFor(ctx,target,job.key,row.plan.day)))
  local nextIndex=job.sent+1
  local command=row.plan.commands[nextIndex]
  assert(command and type(command)=="string")
  -- One approved admin RPC. Its return is transport evidence only.
  local answer=actor.rpc:Chat_Server_ProcessAdminCommand(ueString(command))
  assert(answer~=false)
  local last=nextIndex==#row.plan.commands
  append(ctx,row.uid,row.key,row,last and "review" or "sending",row.plan,job.issuer,nextIndex)
  job.sent=nextIndex
  if last then active=nil;return end
  local scheduled=false
  local result=ExecuteWithDelay(row.plan.delay,function()
    if not ctx.current() or active~=job or scheduled then return end
    scheduled=true
    local ok,accepted=pcall(ExecuteInGameThread,function()
      if active~=job or job.sent~=nextIndex then return end
      if not pcall(stage,ctx,job) then active=nil end
      if ctx.release then ctx.release() end
    end)
    if not ok or accepted==false then active=nil end
  end)
  assert(result~=false)
end

local function review(ctx,p,verb,arg,direct)
  if not direct or not listed(p.steam) then return "Нужна команда администратора из игры." end
  admin(ctx,p.steam,p.runtimeKey,p.rpcKey)
  local uid,key,id=arg:match("^([0-9]+)%s+([a-z]+)%s+([0-9]+)$")
  if not uid and verb=="/packreview" then uid,key=arg:match("^([0-9]+)%s+([a-z]+)$") end
  if not looksLikeSteamId(uid) or not keys[key] then return "Формат: SteamID starter|daily|bp номер." end
  local row=read(ctx,uid,key)
  if not row then return "Заявка не найдена." end
  local now=os.time()
  if verb=="/packreview" then
    local page=number(tonumber(id) or 1,1,#row.plan.commands)
    local command=row.plan.commands[page]:gsub(" Location "..uid,""):gsub(" "..uid.."$","")
    local code=tostring(row.id)
    views[p.steam]={uid=uid,key=key,seq=row.seq,at=now,runtime=p.runtimeKey,rpc=p.rpcKey}
    return ("№%s %s %d/%d (%d): %s"):format(code,row.phase,page,#row.plan.commands,row.sent,command):sub(1,217)
  end
  local view=views[p.steam]
  if not view or view.uid~=uid or view.key~=key or view.seq~=row.seq or view.runtime~=p.runtimeKey or
     view.rpc~=p.rpcKey or now<view.at or now-view.at>120 or id~=tostring(row.id) then
    return "Проверьте актуальную заявку через /packreview и укажите её номер."
  end
  views[p.steam]=nil
  if verb=="/packconfirm" then
    if row.phase~="review" or row.sent~=#row.plan.commands then return "Выдача не завершена. Повтор запрещён." end
    append(ctx,uid,key,row,"received",row.plan,p.steam,row.sent)
    if ctx.notify and row.plan.message then
      pcall(function() ctx.notify(player(ctx,uid),row.plan.message) end)
    end
    return "Получение отмечено по ручной проверке администратора."
  end
  if row.phase~="queued" then return "Запись уже обработана или требует сверки. Повтор запрещён." end
  assert(row.sent==0)
  if verb=="/packcancel" then
    append(ctx,uid,key,row,"cancelled",row.plan,p.steam)
    if key=="bp" then seen[uid]=nil end
    return "Неотправленная заявка отменена. Выдачи не было."
  end
  if active and active.limit<now then active=nil end
  if active then return "Другая выдача ещё выполняется." end
  local target=player(ctx,uid)
  if not ctx.ready(target) then return "Персонаж получателя ещё не готов." end
  local plan=planFor(ctx,target,key,row.plan.day)
  if not same(row.plan,plan) then
    return "Настройки или права изменены. Проверьте набор. Команды не отправлены."
  end
  if #plan.commands>1 and (type(ExecuteWithDelay)~="function" or type(ExecuteInGameThread)~="function") then
    return "Нет штатного планировщика. Команды не отправлены."
  end
  local job={uid=uid,target=target.runtimeKey,issuer=p.steam,runtime=p.runtimeKey,rpcKey=p.rpcKey,
             key=key,id=row.id,plan=plan,sent=0,limit=now+math.ceil(#plan.commands*plan.delay/1000)+45}
  append(ctx,uid,key,row,"sending",plan,p.steam)
  active=job
  if not pcall(stage,ctx,job) then
    active=nil
    return "Результат не подтверждён. Повтор закрыт. Проверьте журнал выдачи."
  end
  return "Запрос №"..row.id.." передан. Сверьте все позиции до /packconfirm."
end

local function process(ctx,p,req,word,arg,direct,selected)
  if type(word)~="string" then return nil end
  assert(ctx.current() and ctx.onGameThread())
  local verb=word:lower()
  if verb=="/packreview" or verb=="/packgive" or verb=="/packconfirm" or verb=="/packcancel" then
    return review(ctx,p,verb,arg,direct)
  end
  local key=selected
  if key==nil then key=route(ctx,word) end
  if not keys[key] then return nil end
  if arg~="" then return "Укажите только команду набора." end
  if key=="bp" then
    if ctx.config("battlepass").Enabled~=true then return "Серия наград отключена." end
    local row=read(ctx,p.steam,key)
    if not row or row.phase=="cancelled" then return "Заявку подготовим после загрузки персонажа." end
    if row.phase=="received" then return "Подтверждена награда за день "..row.plan.day.."." end
    return "День "..row.plan.day..", заявка №"..row.id..". Требуется проверка администратора."
  end
  return claim(ctx,p,key)
end

local function chat(...)
  local ok,text=pcall(process,...)
  if not ok then return "Операция не подтверждена. Проверьте настройки и журнал выдачи." end
  return text
end

-- One automatic Battlepass reservation at a time; granting still requires
-- a separate, explicit action by the admin whose game channel is used.
local nextCheck,busy=0,nil
local function poll(ctx,cfg,now)
  assert(ctx.current() and ctx.onGameThread())
  local live=assert(ctx.roster())
  local found={}
  for _,p in ipairs(live) do
    if looksLikeSteamId(p.steam) then
      if found[p.steam]~=nil then found[p.steam]=false else found[p.steam]=p end
    end
  end
  local date=dailyRewardsTodayKey()
  for uid in pairs(seen) do if not found[uid] then seen[uid]=nil end end
  local reserved=false
  for uid,p in pairs(found) do
    if p and p.runtimeKey~="" and ctx.ready(p) then
      local item=seen[uid]
      if not item or item.runtime~=p.runtimeKey or item.since>now then
        item={runtime=p.runtimeKey,since=now}
        seen[uid]=item
      end
      local delay=math.max(60,number(cfg.DelayAfterJoinSeconds or 60,0,86400))
      if not reserved and item.date~=date and now>=item.since+delay then
        item.date=date
        pcall(claim,ctx,p,"bp")
        reserved=true
      end
    else seen[uid]=nil end
  end
end

local function tick(ctx)
  local now=os.time()
  if not ctx.current() or now<nextCheck or type(ExecuteInGameThread)~="function" then return end
  nextCheck=now+5
  local cfg=ctx.config("battlepass")
  if cfg.Enabled~=true then seen={};busy=nil;return end
  nextCheck=now+math.ceil(number(cfg.PollIntervalMs or 5000,1000,3600000)/1000)
  if busy and now>=busy and now<=busy+3 then return end
  busy=now
  local ok,accepted=pcall(ExecuteInGameThread,function()
    if busy~=now or not ctx.current() then return end
    busy=nil
    if os.time()>=now and os.time()<=now+3 then pcall(poll,ctx,cfg,now) end
    if ctx.release then ctx.release() end
  end)
  if not ok or accepted==false then busy=nil end
end
return {chat=chat,tick=tick,admin=admin,busy=function() return active~=nil and active.limit>=os.time() end}
