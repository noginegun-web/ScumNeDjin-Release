-- Loaded once by the existing chat pipeline; no new hooks or live object scans.
local M={}
function M.install(directory)
 local J=assert(loadfile(directory..'bot_shop_json.lua'))()
 local Core=assert(loadfile(directory..'bot_shop_core.lua'))()
 local path=STATE_DIR..'\\bot-shop-journal.jsonl'
 local rows,bytes,bad={},0,false
 local f,_,code=io.open(path,'rb')
 if f then
  bytes=f:seek('end') or 16777217;f:seek('set',0)
  if bytes>16777216 then bad=true else
   local raw=f:read('*a');if not raw or (#raw>0 and raw:sub(-1)~='\n') then bad=true else
    for line in raw:gmatch('([^\n]+)\n') do local ok,r=pcall(J.decode,line);if not ok then bad=true;break end;rows[#rows+1]=r end
   end
  end
  f:close()
 elseif code~=2 then bad=true end
 local cached,loadedAt
 local function config()
  local now=os.time()
  if cached and loadedAt==now then return cached end
  local c=J.decode(configText('bot-shop'));Core.validate(c);cached=c;loadedAt=now;return c
 end
 local function reply(info,message)
  sendTargetMessageLines(info,{message},'bot-shop',nil,{forceQueue=true})
 end
 local contexts={}
 local function current(ctx)
  if not mutationQueueOwns(ctx.owner) then return nil end
  local info=revalidateOperationTargetTuple(ctx.tuple,{requirePawn=true})
  if info and info.steam==ctx.steam then return info end
 end
 local function money(ctx,r,amount,cb)
  local live=current(ctx);if not live then cb('declined');return end
  local completed=false
  local function finish(ok,message,_,data)
   if completed then return end;completed=true
   local parsed,receipt=pcall(J.decode,data or '{}')
   if parsed and receipt.data then receipt=receipt.data end
   if ok and parsed and receipt.verified==true then cb('verified')
   elseif parsed and receipt.uncertain==false and receipt.verified~=true then
    cb(amount<0 and tostring(message):find('Недостаточно средств',1,true) and 'insufficient' or 'declined')
   else cb('uncertain') end
  end
  local accepted=changeMoneyVerifiedAsync(live.steam,live.name,amount,'Normal',live.runtimeKey,finish,
   {strictBridgePayment=true,allowDebt=false,paymentOperationId=r.id..(amount<0 and '-debit' or '-refund'),ownerItem=ctx.owner,
    validateTarget=function() return current(ctx) end})
  if not accepted and not completed then finish(false,nil,nil,'{}') end
 end
 local service=Core.new({now=os.time,boot='shop-'..os.time()..'-'..math.random(100000,999999),
  append=function(r)
   local line=J.encode(r)..'\n';if bad or bytes+#line>16777216 then return false end
   local out=io.open(path,'ab');if not out then bad=true;return false end
   local wrote=out:write(line);local flushed=out:flush();local closed=out:close()
   if not wrote or not flushed or not closed then bad=true;return false end
   bytes=bytes+#line
   pcall(appendActionEvent,'bot_shop_order',r.status=='dispatched' or r.status=='refunded' or r.status=='reconciled',
    {steam=r.steam},r.reason or r.status,J.encode({operationId=r.id,status=r.status,alias=r.alias,price=r.price,sent=r.sent,gameplayConfirmed=false}))
   return true
  end,
  reply=function(id,message) local ctx=contexts[id];local live=ctx and current(ctx);if live then reply(live,message) end end,
  debit=function(ctx,r,cb) money(ctx,r,-r.price,cb) end,
  refund=function(ctx,r,cb) money(ctx,r,r.price,function(result) cb(result=='verified') end) end,
  deliver=function(ctx,r,item,cb)
   local sent,completed=0,false
   local function finish(result) if completed then return end;completed=true;cb(result) end
   local function failed() finish(sent==0 and 'not_sent' or 'uncertain') end
   local function enqueue(delay)
    local ran=false
    local queued=deferGameStrictDelayedQueue(function()
     if completed or ran then return end;ran=true
     local live=current(ctx);if not live then failed();return end
     local command=adminSpawnItemCommandForInfo(live,item.ItemId,1,{StackCount=item.StackCount})
     if not command then failed();return end
     -- SCUM 1.2+ replaced the SpawnItem AmmoCount argument with StackCount.
     -- Keep AmmoCount in saved shop packages for compatibility with the UI.
     if not (item.StackCount and item.StackCount>0) and item.ItemId:lower():match('^magazine_') then
      command=command..' StackCount '..tostring(item.AmmoCount or 0)
     end
     -- One item per game-thread turn; a whole package never spawns in one frame.
     local ok,accepted=pcall(adminExec,command,live)
     if not ok or accepted~=true then finish('uncertain');return end
     sent=sent+1
     if sent==item.Quantity then finish('dispatched') else enqueue(250) end
    end,'bot-shop-item',failed,delay)
    if not queued then failed() end
   end
   enqueue(1)
  end,
  schedule=function(fn,fail)
   local handled=false
   local function run() if handled then return end;handled=true;fn() end
   local function failed() if handled then return end;handled=true;fail() end
   local accepted=deferGameStrictDelayedQueue(run,'bot-shop-next',failed,250)
   if not accepted then failed() end
  end
 },rows)
 service.broken=bad
 local previousHandle,previousKey=handlePlayerCommand,commandKey
 local function route(command,c)
  if command=='/buy' then return 'buy' elseif command=='/botshop' then return 'botshop' end
  if not command:match('^/[a-z][a-z0-9_-]*$') then return nil end
  local prior=previousKey(command)
  if prior and prior~='' then return nil end
  local name=command:sub(2)
  for _,s in ipairs(c.Sections or {}) do if s.Alias==name then return 'botshop',s end end
  for _,p in ipairs(c.Packages) do if p.Command==name then return 'buy',p end end
 end
 local function shortcut(name,fallback)
  local prior=previousKey('/'..name)
  return (not prior or prior=='') and '/'..name or fallback
 end
 commandKey=function(command)
  local s=tostring(command):lower();if s=='/buy' then return 'buy' elseif s=='/botshop' then return 'botshop' end
  local prior=previousKey(command);if prior and prior~='' then return prior end
  if s:match('^/[a-z][a-z0-9_-]*$') then
   local ok,c=pcall(config)
   if ok then local key=route(s,c);if key then return key end end
  end
  return prior
 end
 local function handle(info,message)
  local cmd,arg=tostring(message or ''):match('^%s*(/%S+)%s*(.-)%s*$')
  cmd=cmd and cmd:lower();if not cmd then return previousHandle(info,message) end
  local ok,c=pcall(config)
  if not ok then
   if cmd~='/buy' and cmd~='/botshop' then return previousHandle(info,message) end
   reply(info,'Магазин недоступен: ошибка настройки. Деньги не списаны.');appendLog('bot-shop invalid config: '..tostring(c));return true
  end
  local key,target=route(cmd,c)
  if not key then return previousHandle(info,message) end
  if not c.Enabled then reply(info,'Магазин сейчас выключен.');return true end
  for _,entry in ipairs(c.Reconciliations or {}) do service.reconcile(entry) end
  if key=='botshop' then
   local section=target
   local all,pageArg=false,arg
   if not section then
    local token,rest=arg:lower():match('^(%S+)%s*(.-)$')
    if token=='*' then all=true;pageArg=rest
    else for _,s in ipairs(c.Sections or {}) do if s.Alias==token then section=s;pageArg=rest;break end end end
   end
   if section and not section.Enabled then reply(info,'Этот раздел сейчас закрыт. Каталог: /botshop');return true end
   if not section and not all and arg~='' and not arg:match('^%d+$') then
    local p=Core.validate(c)[arg:lower()]
    if not p then for _,item in ipairs(c.Packages) do if item.Command==arg:lower() then p=item;break end end end
    if not Core.available(c,p) then reply(info,'Товар не найден. Каталог: /botshop');return true end
    local buy=p.Command and p.Command~='' and shortcut(p.Command,'/buy '..p.Alias) or '/buy '..p.Alias
    local lines={p.Name..' — '..p.Price..' со счёта. '..buy}
    if p.Description and p.Description~='' then lines[#lines+1]=p.Description end
    for _,item in ipairs(p.Items) do lines[#lines+1]=item.ItemId..' × '..item.Quantity..((item.StackCount or 0)>0 and ' | единиц в стопке: '..item.StackCount or ((item.AmmoCount or 0)>0 and ' | патронов в каждом: '..item.AmmoCount or '')) end
    sendTargetMessageLines(info,lines,'bot-shop',nil,{forceQueue=true});return true
   end
   if pageArg~='' and not pageArg:match('^%d+$') then reply(info,'После команды раздела укажи только номер страницы. Например: /botshop 2');return true end
   local available,base,title={},'/botshop','Магазин'
   if not section and not all and #(c.Sections or {})>0 then
    title='Разделы магазина'
    for _,s in ipairs(c.Sections) do if s.Enabled then available[#available+1]=shortcut(s.Alias,'/botshop '..s.Alias)..' — '..s.Name end end
    available[#available+1]='/botshop * — Все товары'
   else
    if section then title=section.Name;base=shortcut(section.Alias,'/botshop '..section.Alias) elseif all then base='/botshop *' end
    for _,p in ipairs(c.Packages) do
     if Core.available(c,p) and (not section or p.Section==section.Alias) then
      local buy=p.Command and p.Command~='' and shortcut(p.Command,'/buy '..p.Alias) or '/buy '..p.Alias
      available[#available+1]=buy..' — '..p.Name..' — '..p.Price
     end
    end
   end
   local pages=math.max(1,math.ceil(#available/4));local page=math.max(1,math.min(tonumber(pageArg) or 1,pages))
   local lines={title..' '..page..'/'..pages..'. Состав: /botshop <товар>'}
   for i=(page-1)*4+1,math.min(page*4,#available) do lines[#lines+1]=available[i] end
   if #available==0 then lines[#lines+1]='Ассортимент пока пуст.' elseif page<pages then lines[#lines+1]='Следующая страница: '..base..' '..(page+1) end
   sendTargetMessageLines(info,lines,'bot-shop',nil,{forceQueue=true});return true
  end
  if target then
   if arg~='' then reply(info,'Для покупки одного пакета введи только /'..target.Command..'. Состав: /botshop '..target.Alias);return true end
   arg=target.Alias
  end
  if not arg:match('^[a-zA-Z][a-zA-Z0-9_-]*$') or #arg>32 then reply(info,'Покупка одного пакета: /buy ak15. Состав и цена: /botshop ak15');return true end
  if not info or not looksLikeSteamId(tostring(info.steam or '')) then reply(info,'Не удалось определить покупателя. Деньги не списаны.');return true end
  local alias=arg:lower()
  local package=Core.validate(c)[alias]
  if not Core.available(c,package) then reply(info,'Товар недоступен. Ассортимент: /botshop');return true end
  for _,item in ipairs(package.Items) do
   local resolved=resolveItemPath(item.ItemId)
   if type(resolved)~='string' or resolved:sub(1,6)~='/Game/' or not resolved:lower():find('/items/',1,true) then
    reply(info,'Покупка отклонена: предмет '..item.ItemId..' отсутствует в каталоге сервера. Деньги не списаны.');return true
   end
  end
  local queued,reason=enqueueMutation('bot-shop-buy',info,function(owner)
   local live=owner.info;local tuple=operationTargetTupleFromInfo(live,{requireSteam=true,requireRuntime=true})
   if not tuple then reply(info,'Игрок ещё не готов. Деньги не списаны.');return end
   local ctx={owner=owner,tuple=tuple,steam=live.steam};contexts[live.steam]=ctx
   local accepted,msg=service.buy(live.steam,alias,c,ctx,function(status)
    contexts[live.steam]=nil
    finishMutationQueueAsync(owner,status=='dispatched' or status=='refunded','bot-shop: '..status)
   end)
   if not accepted then contexts[live.steam]=nil;reply(live,msg);return end
   return '__mutation_async__'
  end,{requireSteam=true,requireRuntime=true})
  if not queued then reply(info,'Покупка не начата: '..tostring(reason)) end
  return true
 end
 handlePlayerCommand=function(info,message)
  local cmd=tostring(message or ''):match('^%s*(/%S+)')
  if not cmd then return previousHandle(info,message) end
  if cmd:lower()~='/buy' and cmd:lower()~='/botshop' then
   local prior=previousKey(cmd:lower())
   if prior and prior~='' then return previousHandle(info,message) end
   if not cmd:lower():match('^/[a-z][a-z0-9_-]*$') then return previousHandle(info,message) end
   local loaded,c=pcall(config)
   if not loaded or not route(cmd:lower(),c) then return previousHandle(info,message) end
  end
  local ok,result=pcall(handle,info,message)
  if ok then return result end
  appendLog('bot-shop command failed: '..tostring(result))
  reply(info,'Ошибка магазина. Если оплата уже началась, не повторяй покупку: администратор проверит журнал.')
  return true
 end
 return service
end
return M
