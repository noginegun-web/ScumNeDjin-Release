-- Multiple independent hunts share ONE native FIFO and one write-ahead receipt
-- per victim. A reserved/partial/uncertain award is never automatically replayed.
return function(api,core)
 local self={status='disabled',consumed=0,announcements={},completion={},events={}}
 local config,raw,boot,pending,dispatching,started,controls
 local windows,since,fingerprints,reminders={},{},{},{}
 -- Only a successful control commit replaces the immutable round ledger.
 -- These are views for the status panel, never inputs to eligibility or claims.
 local latestByEvent,progressByRun,configured=nil,{},{}
 local function fail(reason)self.status='error';self.error=tostring(reason);if self.error~=self.lastError then api.log(self.error);self.lastError=self.error end end
 local function save_controls(candidate)
  if not api.write_controls(candidate)then fail('Не удалось сохранить состояние охоты');return false end
  controls=candidate;latestByEvent=nil;progressByRun={}
  return true
 end
 local function announce(p,kind,player,result)
  local lines=core.event_message(p,kind,player,result)
  if #self.announcements+#lines>2048 then fail('Переполнена очередь объявлений');return end
  for _,message in ipairs(lines)do self.announcements[#self.announcements+1]={text=message,eventId=p.id,kind=kind}end
 end
 local function write(row)
  row.updated=api.now()
  if not api.write_receipt(row.id,row)then fail('Не удалось сохранить журнал наград');return false end
  self.lastKill={time=row.event.time,animal=core.species[row.event.species],animalName=core.names[row.event.species],
   status=row.status,detail=row.detail,results=row.results or {},progress=row.progress or {}}
  return true
 end
 local function fingerprint(p)
  local days={};for n=1,7 do days[n]=p.days[n]and '1'or '0'end
  return table.concat({p.animal,p.animal_mode,p.schedule_mode,p.interval,p.duration,p.target,p.reward_spec,tostring(p.enabled),tostring(p.scheduled),p.start,p.finish,p.offset,table.concat(days),p.control and p.control.token or ''},'|')
 end
 local function round(p,window)return window and controls.runs and controls.runs[core.round_key(p,window)]end
 local function latest_round(id)
  if not latestByEvent then
   latestByEvent={}
   for _,saved in pairs(controls.runs or {})do
    local prior=latestByEvent[saved.eventId]
    if not prior or saved.start>prior.start then latestByEvent[saved.eventId]=saved end
   end
  end
  return latestByEvent[id]
 end
 local function progress(run)
  if not run then return 0,0 end
  local summary=progressByRun[run]
  if not summary then
   local leading,participants=0,0
   for _,kills in pairs(run.players)do
    participants=participants+1;leading=math.max(leading,kills)
   end
   summary={leading,participants};progressByRun[run]=summary
  end
  return summary[1],summary[2]
 end
 local function announce_end(prior,now)
  if not prior.policy.announce_end then return end
  local run=round(prior.policy,prior.window);local winner=run and run.winner
  local result=winner and 'Победитель определён. Приём убийств закрыт.'or now>=prior.window.finish and 'Время вышло. Победителя нет.'or 'Ивент остановлен. Победителя нет.'
  announce(prior.policy,'end',winner and winner.name,result)
 end
 local function count(t)local n=0;for _ in pairs(t)do n=n+1 end;return n end
 local function player_text(value)
  local out='';for _,code in utf8.codes(tostring(value or 'Игрок'):gsub('[%z\1-\31\127]',' '))do
   local letter=utf8.char(code);if #out+#letter>256 then break end;out=out..letter
  end;return out
 end
 local function effective(p,window)
  if p.animal_mode~='random'then return p end
  local run=round(p,window)
  if run and run.animal then return core.animal_policy(p,run.animal)end
 end
 local function prepare_random(p,window,now)
  if(p.animal_mode~='random'and p.schedule_mode~='interval')or not window or round(p,window)then return true end
  local candidate=api.decode(api.encode(controls),2097152);candidate.runs=candidate.runs or {}
  -- Keep current rounds; older ended rounds can never be reselected by a
  -- delayed death. Matching a random death requires its saved round below.
  while count(candidate.runs)>=128 do
   local oldest,key
   for id,run in pairs(candidate.runs)do if run.finish<=now and(not oldest or run.finish<oldest)then oldest=run.finish;key=id end end
   if not key then fail('Слишком много сохранённых запусков охоты');return false end
   candidate.runs[key]=nil
  end
  local chosen=p
  if p.animal_mode=='random'then
   local index=(api.random or math.random)(#core.available_species)
   assert(type(index)=='number'and index%1==0 and core.available_species[index],'Некорректный случайный выбор')
   chosen=core.animal_policy(p,core.available_species[index])
  end
  candidate.runs[core.round_key(p,window)]={eventId=p.id,start=window.start,finish=window.finish,target=p.target,
   animal=chosen.animal,signature=core.round_signature(chosen),players={},seen={}}
  return save_controls(candidate)
 end
 local function claim(item)
  local candidate=api.decode(api.encode(controls),2097152);candidate.runs=candidate.runs or {}
  for key,run in pairs(candidate.runs)do if run.finish<api.now()-86400 then candidate.runs[key]=nil end end
  local awards,policies,progress={},{},{}
  for index,award in ipairs(item.row.awards)do
   local p=item.policies[index];local key=p.id..':'..award.window;local run=candidate.runs[key]
   if not run then
    assert(count(candidate.runs)<128,'Слишком много сохранённых запусков охоты')
    run={eventId=p.id,start=award.windowStart,finish=award.windowEnd,target=p.target,signature=core.round_signature(p),players={},seen={}};candidate.runs[key]=run
   end
   if not run.winner and not run.seen[item.row.id]then
    assert(run.signature==core.round_signature(p),'Цель или награда изменены во время охоты: останови и запусти ивент заново')
    assert(count(run.seen)<4000,'Достигнут лимит журнала убийств охоты')
    local steam=item.info.steam
    assert(type(steam)=='string'and #steam==17 and steam:match('^7656119%d+$'),'Точный Steam победителя не подтверждён')
    assert(run.players[steam]~=nil or count(run.players)<1000,'Достигнут лимит участников охоты')
    run.seen[item.row.id]=true;run.players[steam]=(run.players[steam]or 0)+1
    progress[#progress+1]={eventId=p.id,kills=run.players[steam],target=run.target}
    if run.players[steam]>=run.target then
     run.winner={steam=steam,name=player_text(item.player),receipt=item.row.id,status='reserved'}
     awards[#awards+1]=award;policies[#policies+1]=p
    end
   end
  end
  -- One atomic durable claim closes all won rounds BEFORE native ACK or grants.
  -- A crash after this point never lets another player win the same round.
  if not save_controls(candidate)then return false end
  item.row.awards=awards;item.row.progress=progress;item.policies=policies;return true
 end
 function self.tick()
  local now=api.now()
  if not controls then
   local value,why=api.read_controls()
   if why then fail(why);api.status(self);return end
   if value~=nil and(type(value)~='table'or value.version~=2 or type(value.events)~='table')then fail('Повреждён журнал запусков');api.status(self);return end
   local ok,reason=pcall(function()
    local eventCount=0
    for id,state in pairs(value and value.events or {})do
     eventCount=eventCount+1;assert(eventCount<=1024 and type(id)=='string'and id:match('^[A-Za-z0-9_-]+$')and type(state)=='table','Повреждён журнал запусков')
     assert(state.token==nil or type(state.token)=='string','Повреждён токен запуска')
     assert(state.suppressed==nil or type(state.suppressed)=='string','Повреждено расписание остановки')
     if state.manual then
      local m=state.manual;assert(type(m)=='table'and type(m.id)=='string'and type(m.start)=='number'and type(m.finish)=='number'
       and m.start>=0 and m.finish>m.start and m.finish-m.start<=86400,'Повреждён интервал запуска')
     end
     if state.interval then
      local r=state.interval;assert(type(r)=='table'and type(r.anchor)=='number'and r.anchor%1==0 and r.anchor>=0
       and type(r.signature)=='string'and r.signature:match('^%d+:%d+$'),'Повреждён интервал повторения охоты')
      assert(r.token==nil or type(r.token)=='string'and r.token:match('^[A-Za-z0-9_-]+$'),'Повреждён токен повторения охоты')
     end
    end
    local runs=value and value.runs or {};assert(type(runs)=='table'and count(runs)<=128,'Повреждён журнал результатов охоты')
    for key,run in pairs(runs)do
     assert(type(key)=='string'and type(run)=='table'and type(run.finish)=='number'and run.finish%1==0 and run.finish>0
      and type(run.start)=='number'and run.start%1==0 and run.start>=0 and run.start<run.finish
      and type(run.eventId)=='string'and run.eventId:match('^[A-Za-z0-9_-]+$')
      and type(run.signature)=='string'and type(run.target)=='number'and run.target%1==0 and run.target>=1 and run.target<=1000
      and type(run.players)=='table'and count(run.players)<=1000 and type(run.seen)=='table'and count(run.seen)<=4000,'Повреждён результат охоты')
     if run.animal~=nil then core.animal_policy({},run.animal)end
     for steam,n in pairs(run.players)do assert(type(steam)=='string'and #steam==17 and steam:match('^7656119%d+$')and type(n)=='number'and n%1==0 and n>=1 and n<=run.target,'Повреждён личный счётчик охоты')end
     for id,seen in pairs(run.seen)do assert(type(id)=='string'and #id<=128 and seen==true,'Повреждён журнал убийств охоты')end
     if run.winner then
      local w=run.winner;assert(type(w)=='table'and type(w.steam)=='string'and run.players[w.steam]==run.target
       and type(w.name)=='string'and type(w.receipt)=='string'and run.seen[w.receipt]and type(w.status)=='string','Повреждён победитель охоты')
     end
    end
   end)
   if not ok then fail(reason);api.status(self);return end
   controls=value or {version=2,events={}}
  end
  -- Persist outcome before announcing it. No success announcement on uncertainty.
  while self.completion[1]do
   local done=self.completion[1];local award=done.row.awards[done.index]
   award.status=done.status;award.detail=tostring(done.detail or '')
   local waiting,uncertain,partial=false,false,false
   for _,a in ipairs(done.row.awards)do waiting=waiting or a.status=='reserved';uncertain=uncertain or a.status=='uncertain';partial=partial or a.status~='dispatch_accepted'end
   done.row.status=waiting and 'reserved'or uncertain and 'uncertain'or partial and 'partial'or 'dispatch_accepted'
   if not write(done.row)then api.status(self);return end
   local candidate=api.decode(api.encode(controls),2097152);local run=candidate.runs and candidate.runs[award.eventId..':'..award.window]
   if run and run.winner and run.winner.receipt==done.row.id then
    run.winner.status=done.status;if not save_controls(candidate)then api.status(self);return end
   end
   table.remove(self.completion,1)
   if done.status=='dispatch_accepted'and done.policy.announce_winner then announce(done.policy,'winner',done.player)end
  end
  local current=api.config()
  if current~=raw then
   local wasEnabled=config and config.enabled
   local ok,result=pcall(function()return core.validate_config(api.decode(current))end)
   raw=current
   if not ok then config=nil;fail(result)else
    config=result;self.error=nil;self.lastError=nil;configured={}
    for _,p in ipairs(config.events)do
     configured[p.id]=true
     local signature=fingerprint(p)
     if fingerprints[p.id]~=signature or(config.enabled and not wasEnabled)then since[p.id]=now;fingerprints[p.id]=signature end
    end
   end
  end
  if not config then self.active=false;api.status(self);return end
  -- A command token is consumed durably exactly once, independent of restarts
  -- and configuration reloads. A stop suppresses only today's current window.
  -- The durable kill ledger can be large. Copy only when a command changes it,
  -- never on the normal 100 ms polling path.
  local candidate
  local function mutable(id)
   if not candidate then candidate=api.decode(api.encode(controls),2097152)end
   candidate.events[id]=candidate.events[id]or {};return candidate.events[id]
  end
  for _,p in ipairs(config.events)do
   local state=controls.events[p.id]or {}
   if config.enabled and p.enabled and p.scheduled and p.schedule_mode=='interval'then
    if not state.interval or state.interval.signature~=core.interval_signature(p)then
     state=mutable(p.id);state.interval={anchor=now,signature=core.interval_signature(p)}
    end
   elseif state.interval then state=mutable(p.id);state.interval=nil end
   if p.control and state.token~=p.control.token then
    state=mutable(p.id)
    state.token=p.control.token;state.manual=nil
    local scheduled=core.scheduled_window(p,now,state);state.suppressed=scheduled and scheduled.id or nil
    if p.control.action=='start'and config.enabled and p.enabled then
     state.manual={id='manual-'..p.control.token,start=now,finish=now+p.control.duration*60}
    elseif p.control.action=='repeat'and config.enabled and p.enabled and p.scheduled then
     state.interval={anchor=now,signature=core.interval_signature(p),token=p.control.token};state.suppressed=nil
    end
   end
   if(not config.enabled or not p.enabled)and state.manual then state=mutable(p.id);state.manual=nil end
  end
  if candidate and not save_controls(candidate)then api.status(self);return end
  if config.enabled then started=true end
  if started then api.worker()end
  local snapshot=api.snapshot()
  local ready=type(snapshot)=='table'and snapshot.protocol=='animal-hunt/1'and snapshot.ready==true and type(snapshot.boot)=='string'
   and snapshot.boot:match('^%d+%-%d+$')and math.abs(now-(snapshot.updated or 0))<=5
  self.status=not config.enabled and 'disabled'or ready and 'ready'or 'waiting_source'
  self.error=config.enabled and not ready and(snapshot and snapshot.error or 'Источник убийств ещё не готов')or nil
  self.dropped=ready and snapshot.dropped or 0
  if ready and self.dropped>0 then fail('Источник пропустил события; проверь журнал перед продолжением ивента');ready=false end
  if ready then
   if boot and boot~=snapshot.boot then fail('Изменился процесс источника');api.status(self);return end
   boot=snapshot.boot
  end
  local nextWindows={};self.events={};self.active=false;self.ends=nil
  for _,p in ipairs(config.events)do
   local state=controls.events[p.id]or {};local window=core.event_window(p,now,state)
   if config.enabled and ready and not prepare_random(p,window,now)then api.status(self);return end
   local run=round(p,window);local selected=effective(p,window)
   if window and p.animal_mode=='random'and not selected then window=nil end
   p=selected or p
   local blocked=selected and not core.is_available(selected.animal)and 'Сохранена недоступная цель. Запусти новый раунд охоты' or nil
   local active=config.enabled and ready and window and not blocked and not(run and run.winner)and window or nil
   local prior=windows[p.id]
   if prior and(not active or active.id~=prior.window.id)then announce_end(prior,now)end
   if active then
    if not prior or active.id~=prior.window.id then reminders[p.id]=now;if p.announce_start then announce(p,'start')end
    elseif p.reminder>0 and now-(reminders[p.id]or now)>=p.reminder*60 then reminders[p.id]=now;announce(p,'reminder')end
    nextWindows[p.id]={window=active,policy=p};self.active=true;self.ends=math.max(self.ends or 0,active.finish)
   end
   local latest=run
   if not window then latest=latest_round(p.id)end
   local leading,participants=progress(latest)
   self.events[#self.events+1]={id=p.id,name=p.title,active=active~=nil,ends=active and active.finish or 0,
    remainingSeconds=active and math.max(0,active.finish-now)or 0,targetKills=latest and latest.target or p.target,
    leadingKills=leading,participants=participants,winner=latest and latest.winner or nil,
    mode=run and run.winner and 'completed'or active and(active.id:sub(1,7)=='manual-'and 'manual'or p.schedule_mode=='interval'and 'interval'or 'schedule')or 'idle',controlToken=state.token or '',
    enabled=p.enabled,scheduled=p.scheduled,blockedReason=blocked,animal=selected and selected.animal or nil,animalName=selected and selected.name or nil,
    animalMode=p.animal_mode,scheduleMode=p.schedule_mode,nextStart=core.next_start(p,now,state)}
  end
  for id,prior in pairs(windows)do
   if not configured[id]then announce_end(prior,now)end
  end
  windows=nextWindows
  for i=#self.announcements,1,-1 do
   local row=self.announcements[i]
   if(row.kind=='start'or row.kind=='reminder')and not windows[row.eventId]then table.remove(self.announcements,i)end
  end
  if not dispatching and self.announcements[1]and now>=(self.announcements[1].retryAt or 0)then
   local message=self.announcements[1];dispatching=true
   local accepted=api.dispatch(function()
    local ok,sent,why=pcall(api.announce,message.text);dispatching=false
    message.attempts=(message.attempts or 0)+1
    local success=ok and sent~=false
    self.lastBroadcast={eventId=message.eventId,kind=message.kind,time=api.now(),status=success and 'accepted'or 'failed',attempts=message.attempts}
    if success or message.attempts>=3 then
     for i,row in ipairs(self.announcements)do if row==message then table.remove(self.announcements,i);break end end
    else message.retryAt=api.now()+5 end
    if not success then api.log('Объявление охоты не отправлено: '..tostring(ok and why or sent))end
   end)
   if not accepted then dispatching=false;message.retryAt=now+5;fail('Не удалось поставить оповещение в очередь')end
  end
  if not ready then api.status(self);return end
  if pending and pending.phase=='resolved'then
   local row=pending.row
   if not pending.recorded then
    if not pending.inspected then
     local old,why=api.read_receipt(row.id)
     if why then fail(why);api.status(self);return end
     pending.duplicate=old~=nil;pending.inspected=true
    end
    if not pending.duplicate then
     if pending.info and #row.awards>0 and not pending.claimed then
      local ok,result=pcall(claim,pending)
      if not ok then fail(result);api.status(self);return end
      if not result then api.status(self);return end;pending.claimed=true
     end
     row.status=pending.info and #row.awards>0 and 'reserved'or row.progress and #row.progress>0 and 'progress'or 'ignored'
     if not write(row)then api.status(self);return end
    end
    pending.recorded=true
   end
   pending.phase='consuming';local item=pending
   if not api.dispatch(function()
    local ok,why=pcall(function()assert(api.consume(),'Источник не подтвердил обработку события')end)
    item.phase=ok and 'consumed'or 'fault';item.reason=not ok and why or item.reason
   end)then item.phase='resolved';fail('Очередь обработки убийства недоступна')end
  elseif pending and pending.phase=='consumed'then
   local item=pending;pending=nil;self.consumed=item.event.sequence
   if item.info and not item.duplicate then
    for i,award in ipairs(item.row.awards)do
     local completed=false
     local function done(ok,detail,details)
      if completed then return end;completed=true
      local status='uncertain'
      if type(details)=='table'and details.uncertain~=true then status=ok and 'dispatch_accepted'or details.anyAccepted and 'partial'or details.requested==0 and 'not_dispatched'or 'uncertain'end
      self.completion[#self.completion+1]={row=item.row,index=i,status=status,detail=detail,policy=item.policies[i],player=item.player}
     end
     local called,queued,why=pcall(api.reward,item.info,award.reward,item.row,done)
     if not called then done(false,'Ошибка вызова выдачи: '..tostring(queued),{uncertain=true})
     elseif not queued then done(false,why,{requested=0,anyAccepted=false})end
    end
   end
  elseif pending and pending.phase=='fault'then fail(pending.reason)
  elseif not pending then
   local event
   for _,e in ipairs(snapshot.events or {})do if type(e.sequence)=='number'and e.sequence>self.consumed then event=e;break end end
   if event then
    assert(type(event.victim)=='string'and event.victim:match('^%d+:%d+$'),'Некорректный ID животного')
    local id=boot..'-'..event.victim:gsub(':','-')
    if event.birdInstance~=nil then
     assert(type(event.birdInstance)=='number'and event.birdInstance%1==0 and event.birdInstance>=0 and event.birdInstance<=65535
      and(event.species==6 or event.species==13),'Некорректный ID птицы в стае')
     id=id..'-bird-'..event.birdInstance
    end
    local item={event=event,phase='resolving',row={id=id,event=event,boot=boot,version=2,awards={}},policies={}}
    item.row.results={}
     for _,p in ipairs(config.events)do
      local window=core.event_window(p,event.time,controls.events[p.id])
      local run=round(p,window)
      local selected=effective(p,window)
      local reason=not config.enabled and 'module_disabled'or not p.enabled and 'event_disabled'or event.confirmed~=true and 'unconfirmed_killer'
       or not window and 'outside_window'or not selected and 'target_not_selected'
       or not core.is_available(selected.animal)and 'target_unavailable'
       or(run and run.winner)and 'already_won'or event.time<since[p.id]and 'before_config_change'
       or event.species~=selected.species and 'wrong_animal'or 'eligible'
      item.row.results[#item.row.results+1]={eventId=p.id,reason=reason,target=selected and selected.animal,targetName=selected and selected.name}
      if reason=='eligible'then
       p=selected
       item.policies[#item.policies+1]=p
       item.row.awards[#item.row.awards+1]={eventId=p.id,name=p.title,animal=p.animal,window=window.id,windowStart=window.start,windowEnd=window.finish,reward=p.reward_spec,status='reserved'}
      end
     end
    pending=item
    if not api.dispatch(function()
     local ok,why=pcall(function()
      assert(api.ready(),'Источник события не принадлежит текущему процессу')
      local valid=api.validate() -- Pins FIFO head even if the player disconnected.
      if #item.row.awards>0 and valid then
        item.info,item.row.recipientError=api.resolve(event)
       if item.info then
        item.row.steam=item.info.steam;item.row.runtimeKey=item.info.runtimeKey
        item.player=api.player_name(item.info);item.row.player=item.player
        else
         item.row.detail='Точный онлайн-получатель не найден'
         api.log('recipient rejected: '..tostring(item.row.recipientError or 'unknown')..' receipt='..item.row.id)
        end
      else item.row.detail=#item.row.awards>0 and 'Убийца вышел или сменил персонажа'or 'Убийство вне действующего правила'end
     end)
     item.phase=ok and 'resolved'or 'fault';if not ok then item.reason=why end
    end)then pending=nil;fail('Не удалось проверить событие на игровом потоке')end
   end
  end
  api.status(self)
 end
 return self
end
