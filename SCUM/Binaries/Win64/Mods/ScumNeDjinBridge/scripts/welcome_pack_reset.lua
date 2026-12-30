-- Server-local administrative reset. No player lookup, item grant or journal deletion.
local M={}
function M.new(e)
 local previews={}
 local function snapshot()
  assert(not e.busy(),'Сейчас идёт выдача предметов. Дождись её завершения.')
  local raw=e.readTimers();assert(type(raw)=='string'and #raw<=4194304,'Журнал таймеров недоступен.')
  assert(raw:match('^%s*%[')and raw:match('%]%s*$'),'Неверный формат таймеров.')
  local rows=e.decodeRows(raw);local unique={};local count=0
  for _,row in ipairs(rows)do
   assert(type(row)=='table','Неверная запись таймера.')
   local key=row.steamId or row.steam or row.targetSteamId
   if type(key)~='string'or key==''then key=row.userProfileId or row.profileId or row.serverUserProfileId or row.ProfileId or row.name or row.targetName or row.playerName end
   assert((type(key)=='string'or type(key)=='number')and tostring(key)~='','Нет идентификатора записи.')
   key=tostring(key);if not unique[key]then unique[key]=true;count=count+1 end
  end
  return raw,#rows,count
 end
 local function receipt()
  local raw=e.readReceipt();if raw==nil then return nil end
  local value=e.json.decode(raw);assert(type(value)=='table'and value.module=='welcome-pack-reset','Повреждена квитанция сброса.')
  return value
 end
 local function save(value)
  local raw=e.json.encode(value);assert(e.writeReceipt(raw)and e.readReceipt()==raw,'Квитанция сброса не сохранена.')
 end
 local function command(kind,args)
  local token=args.requestId
  assert(type(token)=='string'and #token>=16 and #token<=96 and token:match('^[%w_-]+$'),'Некорректный номер операции.')
  local server=e.serverId();assert(type(server)=='string'and server~='','Сервер не идентифицирован.')
  local previous=receipt()
  if kind=='welcome_pack_reset_preview'then
   assert(not previous or previous.status=='applied','Предыдущий сброс требует сверки; новый сброс не выполнялся.')
   local raw,rows,players=snapshot()
   -- Bound memory and expire abandoned confirmations.
   local count=0;for k,p in pairs(previews)do if e.now()>p.untilAt then previews[k]=nil else count=count+1 end end
   assert(count<8,'Слишком много открытых подтверждений. Закрой лишние окна и повтори позже.')
   previews[token]={raw=raw,server=server,untilAt=e.now()+90,rows=rows,players=players}
   return {module='welcome-pack-reset',version=1,status='preview',requestId=token,serverId=server,rows=rows,players=players,includesOffline=true}
  end
  assert(kind=='welcome_pack_reset_all','Неизвестная операция.')
  assert(args.serverId==server and args.confirm=='RESET_WELCOME_PACK_ALL','Подтверждение относится к другому серверу.')
  if previous and previous.requestId==token then
   assert(previous.serverId==server and previous.status=='applied','Результат предыдущего запроса требует сверки; повтор не выполнен.')
   return previous
  end
  assert(not previous or previous.status=='applied','Предыдущий сброс требует сверки.')
  local preview=previews[token];assert(preview and preview.server==server and e.now()<=preview.untilAt,'Подтверждение устарело. Открой сброс заново.')
  local raw,rows,players=snapshot();assert(raw==preview.raw,'Список получателей изменился. Открой сброс заново.')
  local result={module='welcome-pack-reset',version=1,status='prepared',requestId=token,serverId=server,rows=rows,players=players,includesOffline=true,updated=e.now()}
  assert(e.backup(token,raw),'Резервная копия таймеров не подтверждена; сброс отменён.')
  save(result);previews={}
  -- The adapter replaces both the canonical file and its Lua cache in one GameThread callback.
  assert(e.clearTimers(),'Сброс не подтверждён. Повторять его автоматически нельзя; требуется сверка.')
  result.status='applied';result.updated=e.now();save(result)
  pcall(e.audit,result)
  return result
 end
 return {command=command}
end

function M.install(dir)
 local J=assert(loadfile(dir..'bot_shop_json.lua'))()
 local timer=STATE_DIR..'\\welcome-pack-timers.json';local record=STATE_DIR..'\\welcome-pack-reset.json'
 local function bounded(path,missing)
  local f,_,code=io.open(path,'rb');if not f then assert(missing and code==2,'Файл состояния недоступен.');return nil end
  local raw=f:read(4194305);local closed=f:close();assert(type(raw)=='string'and #raw<=4194304 and closed,'Чтение состояния не подтверждено.');return raw
 end
 local service=M.new({json=J,now=os.time,
  decodeRows=function(raw)
   local objects,err=splitStateArrayObjects(raw);assert(objects,err);local rows={}
   for _,object in ipairs(objects)do rows[#rows+1]=J.decode(object,4194304)end
   return rows
  end,
  serverId=function()
   local uuid=bounded(STATE_DIR..'/installation.id')
   assert(#uuid==32 and uuid:match('^%x+$'),'Идентификатор установки не найден.')
   return uuid
  end,
  busy=function()
   if next(welcomeClaimsInFlight or {})then return true end
   local function delivery(row)return type(row)=='table'and (row.label=='welcome-pack'or row.label=='deliver-items'or row.label=='deliver-items-batch')end
   if delivery(MUTATION_QUEUE_CURRENT)then return true end
   for _,row in pairs(MUTATION_QUEUE_ACTIVE or {})do if delivery(row)then return true end end
   for _,row in pairs(MUTATION_QUEUE or {})do if delivery(row)then return true end end
   return false
  end,
  readTimers=function()
   local cache=STATE_ARRAY_CACHE[timer]
   if cache and cache.dirty then assert(flushStateArrayCache(timer),'Таймеры ещё сохраняются.')end
   cache=loadStateArrayCache(timer,4194304,true);assert(not cache.readError,'Журнал таймеров не прошёл проверку.')
   local raw,err=readStateArrayText(timer);assert(not err,err);return raw
  end,
  readReceipt=function()return bounded(record,true)end,
  writeReceipt=function(raw)return writeAll(record,raw)end,
  backup=function(token,raw)
   local path=STATE_DIR..'\\welcome-pack-reset-'..token..'.backup.json'
   if bounded(path,true)~=nil then return false end
   return writeAll(path,raw)and bounded(path)==raw
  end,
  clearTimers=function()
   return writeStateObjects('welcome-pack-timers.json',{})and bounded(timer)=='[]'and #STATE_ARRAY_CACHE[timer].rows==0
  end,
  audit=function(result)appendActionEvent('welcome_pack_reset_all',true,{},'Стартовый набор снова доступен всем игрокам этого сервера.',J.encode(result))end
 })
 return {command=function(kind,text,id)
  local parsed=J.decode(text);local called,result=pcall(service.command,kind,parsed.args or {})
  if called then return ok(kind,result.status=='applied'and 'Стартовый набор снова доступен всем игрокам этого сервера.'or 'Проверь сервер и подтверди сброс.',J.encode(result),id)end
  if kind=='welcome_pack_reset_preview'then return failNotDispatched(kind,tostring(result),id)end
  return failWithData(kind,tostring(result),'{"outcome":"reset_not_confirmed","retrySafe":false}',id)
 end}
end
return M
