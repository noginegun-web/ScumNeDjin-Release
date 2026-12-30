-- Worker owns configuration/journals. GameThread only validates identities,
-- consumes native events and uses the existing serialized reward dispatcher.
local M={}
function M.new(api,core)
 local self={status='disabled',consumed=0,announcements={},completion={}}
 local policy,raw,activeSince,window,pending,dispatching,boot,lastReminder,lastError,workerStarted
 local function fail(reason)self.status='error';self.error=tostring(reason);if lastError~=self.error then api.log(self.error);lastError=self.error end end
 local function receipt(row,status,detail)
  row.status=status;row.detail=tostring(detail or '');row.updated=api.now()
  if not api.write_receipt(row.id,row)then fail('Не удалось сохранить журнал наград');return false end
  return true
 end
 local function announcements(kind)
  local lines=core.messages(policy,kind);local combined={};local line=''
  for _,part in ipairs(lines)do
   if #line+#part+3>220 and line~=''then combined[#combined+1]=line;line=''end
   line=line==''and part or line..'; '..part
  end
  if line~=''then combined[#combined+1]=line end
  for _,s in ipairs(combined)do self.announcements[#self.announcements+1]=s end
 end
 function self.tick()
  local now=api.now();local current=api.config()
  if current~=raw then
   local ok,result=pcall(function()return core.validate(api.decode(current))end)
   raw=current;activeSince=now;window=nil;self.announcements={};lastReminder=nil
   if not ok then policy=nil;fail(result)else policy=result;self.error=nil;lastError=nil end
  end
  -- Complete journals off GT, including partial/uncertain operations. Never replay.
  while self.completion[1]do
   local result=self.completion[1]
   if not receipt(result.row,result.status,result.detail)then return end
   table.remove(self.completion,1)
  end
  if not policy then api.status(self);return end
  if policy.enabled then workerStarted=true end
  if workerStarted then api.worker()end
  local snapshot=api.snapshot()
  local sourceReady=type(snapshot)=='table'and snapshot.protocol=='animal-hunt/1'and snapshot.ready==true and
   type(snapshot.boot)=='string'and snapshot.boot:match('^%d+%-%d+$') and math.abs(now-(snapshot.updated or 0))<=5
  self.status=not policy.enabled and 'disabled'or sourceReady and 'ready'or 'waiting_source'
  self.error=policy.enabled and not sourceReady and (snapshot and snapshot.error or 'Источник убийств ещё не готов')or nil
  self.dropped=sourceReady and snapshot.dropped or 0
  if sourceReady and self.dropped>0 then fail('Источник пропустил события; проверь журнал перед продолжением ивента');sourceReady=false end
  if sourceReady then
   if boot and boot~=snapshot.boot then fail('Изменился процесс источника');api.status(self);return end
   boot=snapshot.boot
  end
  if policy.enabled and sourceReady then
   local nextWindow=core.window(policy,now)
   if window and (not nextWindow or nextWindow.id~=window.id)and policy.announce_end then announcements('end')end
   if nextWindow and (not window or nextWindow.id~=window.id)then
    lastReminder=now;if policy.announce_start then announcements('start')end
   elseif nextWindow and policy.reminder>0 and now-(lastReminder or now)>=policy.reminder*60 then
    lastReminder=now;announcements('reminder')
   end
   window=nextWindow;self.active=window~=nil;self.ends=window and window.finish or nil
  else self.active=false;self.ends=nil;window=nil end
  if not dispatching and self.announcements[1]then
   local message=table.remove(self.announcements,1);dispatching=true
   local accepted=api.dispatch(function()local ok,why=pcall(api.announce,message);dispatching=false;if not ok then fail(why)end end)
   if not accepted then dispatching=false;fail('Не удалось поставить оповещение в очередь')end
  end
  if not sourceReady then api.status(self);return end
  if pending and pending.phase=='resolved'then
   local row=pending.row
   if not pending.recorded then
    local old,reason=api.read_receipt(row.id)
    if reason then fail(reason);api.status(self);return end
    pending.duplicate=old~=nil
    if not pending.duplicate then
     if not receipt(row,pending.info and 'reserved'or 'ignored',pending.reason)then api.status(self);return end
    end
    pending.recorded=true
   end
   pending.phase='consuming';local item=pending
   local accepted=api.dispatch(function()
    local ok,reason=pcall(function()assert(api.consume(),'Источник не подтвердил обработку события')end)
    item.phase=ok and 'consumed'or 'fault';item.reason=not ok and reason or item.reason
   end)
   if not accepted then item.phase='resolved';fail('Очередь обработки убийства недоступна')end
  elseif pending and pending.phase=='consumed'then
   local item=pending;self.consumed=item.event.sequence;pending=nil
   if item.info and not item.duplicate then
    local queued,why=api.reward(item.info,item.reward,item.row,function(ok,detail,details)
     local status='uncertain'
     if type(details)=='table'and details.uncertain~=true then
      status=ok and 'dispatch_accepted'or details.anyAccepted and 'partial'or details.requested==0 and 'not_dispatched'or 'uncertain'
     end
     self.completion[#self.completion+1]={row=item.row,status=status,detail=detail}
    end)
    if not queued then self.completion[#self.completion+1]={row=item.row,status='not_dispatched',detail=why}end
   end
  elseif pending and pending.phase=='fault'then fail(pending.reason)
  elseif not pending then
   local event
   for _,e in ipairs(snapshot.events or {})do if type(e.sequence)=='number'and e.sequence>self.consumed then event=e;break end end
   if event then
    assert(type(event.victim)=='string'and event.victim:match('^%d+:%d+$'),'Некорректный ID животного')
    local id=boot..'-'..event.victim:gsub(':','-')
    local matches=policy.enabled and event.time>=activeSince and core.matches(policy,event)
    local item={event=event,phase='resolving',row={id=id,event=event,boot=boot,animal=policy.animal},reward=policy.reward_spec}
    pending=item
    local accepted=api.dispatch(function()
     local ok,why=pcall(function()
      assert(api.ready(),'Источник события не принадлежит текущему процессу')
      local valid=api.validate() -- Also pins the FIFO head for Consume, even when the killer disconnected.
      if matches and valid then
       item.info=api.resolve(event)
       if item.info then
        item.row.steam=item.info.steam;item.row.runtimeKey=item.info.runtimeKey;item.row.reward=item.reward
       else item.reason='Точный онлайн-получатель не найден'end
      else item.reason=matches and 'Убийца вышел или сменил персонажа'or 'Убийство вне действующего правила'end
     end)
     item.phase=ok and 'resolved'or 'fault';if not ok then item.reason=why end
    end)
    if not accepted then pending=nil;fail('Не удалось проверить событие на игровом потоке')end
   end
  end
  api.status(self)
 end
 return self
end
function M.install(directory,json)
 local core=dofile(directory..'animal_hunt_core.lua')
 local base=directory..'../state/animal-hunt/';local dll=directory..'../native/ScumAnimalHunt.dll'
 local worker=assert(package.loadlib(dll,'AnimalHuntWorker'))
 local ready=assert(package.loadlib(dll,'AnimalHuntReady'))
 local validate=assert(package.loadlib(dll,'AnimalHuntValidate'))
 local consume=assert(package.loadlib(dll,'AnimalHuntConsume'))
 -- Poll the file on every pass. Only reuse an identical decoded empty FIFO.
 -- Read failures never fall back to this entry. The tick checks the age,
 -- process, dropped count and ready flag again, even on a cache hit.
 local emptyBytes,emptySnapshot
 local function read(path,limit,native)
  limit=limit or 262144
  local f,_,code=io.open(path,'rb');if not f then return nil,code~=2 and 'Ошибка чтения журнала' or nil end
  local raw=f:read(limit+1);f:close();if #raw>limit then return nil,'Файл превышает лимит'end
  if native and emptyBytes==raw then return emptySnapshot end
  local ok,data=pcall(json.decode,raw,limit)
  if native then
   emptyBytes,emptySnapshot=nil,nil
   if ok and type(data)=='table'and data.protocol=='animal-hunt/1'and type(data.events)=='table'and next(data.events)==nil then
    emptyBytes,emptySnapshot=raw,data
   end
  end
  return ok and data or nil,not ok and 'Некорректный JSON журнала' or nil
 end
 local function dispatch(fn)return deferGameStrictQueue(fn,'animal-hunt')==true end
 local api={now=os.time,config=function()return configText('animal-hunt')end,decode=json.decode,encode=json.encode,
  worker=worker,snapshot=function()return read(base..'native.json',nil,true)end,dispatch=dispatch,
  ready=function()return ready(true)==true end,validate=function()return validate(true)==true end,consume=function()return consume(true)==true end,
  log=function(message)appendLog('animal-hunt: '..message)end,announce=broadcast,
  read_receipt=function(id)
   local path=base..'receipts/'..id..'.json';local value,reason=read(path)
   if value or reason then return value,reason end
   for _,suffix in ipairs({'.nedjin-new','.nedjin-rollback'})do
    local f,_,code=io.open(path..suffix,'rb')
    if f then f:close();return nil,'Журнал требует восстановления после незавершённой записи'end
    if code~=2 then return nil,'Не удалось проверить резервную запись журнала'end
   end
   return nil
  end,
  write_receipt=function(id,row)return writeAll(base..'receipts/'..id..'.json',json.encode(row))end}
 function api.read_controls()
  local path=base..'controls.json';local value,reason=read(path,2097152)
  if value or reason then return value,reason end
  for _,suffix in ipairs({'.nedjin-new','.nedjin-rollback'})do
   local file,_,code=io.open(path..suffix,'rb')
   if file then file:close();return nil,'Журнал запусков требует восстановления'end
   if code~=2 then return nil,'Не удалось проверить журнал запусков'end
  end
 end
 function api.write_controls(value)
  local raw=json.encode(value);if #raw>2097152 then return false end
  return writeAll(base..'controls.json',raw)
 end
 function api.player_name(info)return tostring(info.name or info.playerName or 'Игрок')end
 function api.resolve(event)
  -- The periodic cache can be older than 10 seconds while its player is still
  -- online. Read the bounded PlayerArray roster on this validated GT callback;
  -- hydrate only the controller captured by the native death observer.
  local ok,rows=pcall(playerStateRosterReadOnly)
  if not ok or type(rows)~='table'then return nil,'roster_unavailable' end
  local selected,controller
  for _,row in ipairs(rows)do
   local valid,pc=pcall(function()
    if not isValidObject(row.ps)or objectKey(row.ps)~=row.key then return nil end
    local value=ownerController(row.ps)
    if isValidObject(value)and string.format('%.0f',value:GetAddress())==event.controller then return value end
   end)
   if valid and pc then
    if selected then return nil,'ambiguous_controller' end -- Never choose between ambiguous owners.
    selected,controller=row,pc
   end
  end
  if not selected then return nil,'controller_not_in_roster' end
  local function matches(info)
   return type(info)=='table'and isValidObject(info.ps)and objectKey(info.ps)==selected.key and
    info.psKey==selected.key and isValidObject(info.pc)and isValidObject(info.pawn)and
    string.format('%.0f',info.pc:GetAddress())==event.controller and string.format('%.0f',info.pawn:GetAddress())==event.pawn
  end
  local resolved,info,reason=pcall(function()
   local candidate=controllerInfo(controller,selected.ps,'animal-hunt-exact-roster')
   if not matches(candidate)then return nil,'captured_identity_changed' end
   -- Identity enrichment is a LOCAL bridge closure, not a module global.
   -- The existing tuple revalidator enriches this exact roster PlayerState.
   -- Require Steam on its result before admission; the initial lookup already
   -- pins the native-validated controller and pawn, including known profile ID.
   local tuple=operationTargetTupleFromInfo(candidate,{requireSteam=false,requireRuntime=true})
   if not tuple or tuple.runtimeKey~=selected.key then return nil,'runtime_tuple_missing' end
   local live=revalidateOperationTargetTuple(tuple,{requirePawn=true})
   if not matches(live)then return nil,'live_identity_changed' end
   local verified=operationTargetTupleFromInfo(live,{requireSteam=true,requireRuntime=true})
   if not verified or verified.runtimeKey~=selected.key then return nil,'steam_identity_missing' end
   return live
  end)
  if not resolved then return nil,'recipient_resolver_exception' end
  return info,reason
 end
 function api.reward(info,spec,row,done)
  local manifest,reason=panelQuestPrepareRewardManifest(info,json.encode({RewardItemsText=spec}))
  if not manifest then return false,reason end
  return enqueueMutation('animal-hunt-reward',info,function(owner)
   local admitted,why=grantConfiguredRewardsAsync(owner.info,nil,'animal_hunt',manifest,owner,function(ok,detail,result)
    done(ok,detail,result)
    targetMessageResolved(owner.info,ok and 'Награда за охоту отправлена к твоему персонажу.'or 'Выдача награды за охоту требует проверки администратора.')
    finishMutationQueueAsync(owner,ok,detail)
   end)
   if not admitted then done(false,why,{anyAccepted=false,requested=0});return end
   return '__mutation_async__'
  end,{strictTargetTuple=true,requireTargetPawn=true,onNotDispatched=function(_,why)done(false,why,{anyAccepted=false,requested=0})end})
 end
 local lastStatus=0
 function api.status(state)
  if os.time()-lastStatus<5 then return end;lastStatus=os.time()
  writeAll(STATE_DIR..'\\animal-hunt.json',json.encode({module='animal-hunt',updated=os.time(),status=state.status,error=state.error or '',
   version=4,targetCatalogVersion=1,recipientResolverVersion=3,capabilities={'multiple-events','manual-control','message-templates','single-winner','personal-kill-target','random-animal','interval-rounds'},events=state.events or {},lastKill=state.lastKill,lastBroadcast=state.lastBroadcast,
   active=state.active==true,ends=state.ends or 0,dropped=state.dropped or 0,consumed=state.consumed,gameplayConfirmed=false}))
 end
 local instance=dofile(directory..'animal_hunt_events.lua')(api,core)
 local lastFailure
 safeAsyncLoop('animal-hunt',100,function()
  local ok,reason=pcall(instance.tick)
  if not ok and lastFailure~=tostring(reason)then lastFailure=tostring(reason);api.log(lastFailure)elseif ok then lastFailure=nil end
  return false
 end)
 return instance
end
return M
