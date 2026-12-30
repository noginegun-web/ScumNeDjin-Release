-- Animal hunt policy. No engine access, timers or I/O in this module.
local M={species={'Bear','Bird','Boar','Chicken','Cow','Crow','Deer','Donkey','Goat','Horse','Pig','Rabbit','Seagull','Sheep','Wolf'}}
M.names={'Медведь','Птица','Кабан','Курица','Корова','Ворона','Олень','Осёл','Коза','Лошадь','Свинья','Кролик','Чайка','Овца','Волк'}
-- species indexes are native EAnimalSpecies IDs: never remove or reorder them.
-- The hunt catalog is separate from the engine enum, which also has unused entries.
M.available_species={'Bear','Boar','Chicken','Crow','Deer','Donkey','Goat','Horse','Rabbit','Seagull','Wolf'}
function M.is_available(animal)
 for _,name in ipairs(M.available_species)do if name==animal then return true end end
 return false
end
local function integer(v,a,b,label)
 assert(type(v)=='number' and v==v and v%1==0 and v>=a and v<=b,label);return v
end
local function time(s)
 assert(type(s)=='string','Время должно быть в формате ЧЧ:ММ')
 local h,m=s:match('^(%d%d):(%d%d)$');h,m=tonumber(h),tonumber(m)
 assert(h and m and h<24 and m<60,'Время должно быть в формате ЧЧ:ММ');return h*60+m
end
function M.validate(c)
 assert(type(c)=='table' and type(c.Enabled)=='boolean','Некорректное включение модуля')
 local p={enabled=c.Enabled,days={},items={},animal=c.Animal}
 for i,name in ipairs(M.species)do if name==c.Animal then p.species=i;p.name=M.names[i]end end
 assert(p.species,'Выбери вид животного')
 assert(c.AnimalMode=='random'or M.is_available(c.Animal),'Этот вид недоступен для охоты. Выбери животное из списка')
 p.offset=integer(c.UtcOffsetMinutes,-720,840,'Некорректный часовой пояс')
 p.start=time(c.StartTime);p.finish=time(c.EndTime)
 assert(p.start~=p.finish,'Начало и конец должны различаться')
 assert(type(c.Days)=='table' and #c.Days>=1 and #c.Days<=7,'Выбери дни недели')
 for _,day in ipairs(c.Days)do integer(day,1,7,'Некорректный день');assert(not p.days[day],'Повтор дня');p.days[day]=true end
 p.reminder=integer(c.ReminderMinutes,0,1440,'Некорректный интервал напоминания')
 assert(type(c.AnnounceStart)=='boolean' and type(c.AnnounceEnd)=='boolean','Некорректные оповещения')
 p.announce_start=c.AnnounceStart;p.announce_end=c.AnnounceEnd
 assert(type(c.Items)=='table' and #c.Items<=100,'Максимум 100 позиций награды')
 local seen={}
 for _,item in ipairs(c.Items)do
  assert(type(item)=='table' and type(item.ItemId)=='string' and #item.ItemId<=256,'Некорректный предмет')
  -- Keep the exact token; never sanitize a command by removing characters.
  local id=item.ItemId;local simple=id:match('^[A-Za-z0-9_][A-Za-z0-9_%-]*$')
  local path=id:match('^/Game/[A-Za-z0-9_/%-]+%.[A-Za-z0-9_][A-Za-z0-9_%-]*$')or id:match('^/Game/[A-Za-z0-9_/%-]+$')
  assert(simple or (path and id:sub(-1)~='/' and not id:find('//',1,true)),'Некорректный ID предмета')
  assert(not seen[id],'Объедини одинаковые предметы');seen[id]=true
  local count=integer(item.Quantity,1,100,'Количество: от 1 до 100 на позицию')
  local stack=integer(item.StackCount==nil and 0 or item.StackCount,0,2147483647,'Единиц в стопке: целое число от 0 до 2147483647')
  local name=item.Name==nil and id or item.Name;assert(type(name)=='string' and #name<=256 and not name:find('[%z\1-\31]'),'Некорректное название');if name==''then name=id end
  p.items[#p.items+1]={id=id,quantity=count,name=name,stackCount=stack}
 end
 assert(not p.enabled or #p.items>0,'Задай награду перед включением')
 local spec={};for _,i in ipairs(p.items)do spec[#spec+1]=i.id..'|'..i.quantity..(i.stackCount>0 and ('|'..string.format('%.0f',i.stackCount))or'') end
 p.reward_spec=table.concat(spec,';');return p
end
-- Days use ISO Monday=1. A window crossing midnight belongs to its start day.
function M.window(p,utc)
 if not p.enabled then return end
 local localTime=utc+p.offset*60;local day=math.floor(localTime/86400);local second=localTime-day*86400
 local startDay=day
 if p.finish<p.start and second<p.finish*60 then startDay=day-1 end
 local begin=startDay*86400+p.start*60-p.offset*60
 local ending=startDay*86400+p.finish*60-p.offset*60+(p.finish<p.start and 86400 or 0)
 local weekday=(startDay+3)%7+1
 if p.days[weekday]and utc>=begin and utc<ending then return {id=tostring(begin),start=begin,finish=ending}end
end
function M.matches(p,event)
 return type(event)=='table' and event.confirmed==true and event.species==p.species and M.window(p,event.time)~=nil
end
function M.messages(p,kind)
 local lines={kind=='end' and ('Охота завершена: '..p.name..'.')or ('Охота: '..p.name..'. Участвуют все игроки. Награда за каждое убийство:')}
 if kind~='end'then for _,i in ipairs(p.items)do lines[#lines+1]=i.name..' × '..i.quantity..((i.stackCount or 0)>0 and (' (по '..string.format('%.0f',i.stackCount)..' в стопке)')or'') end end
 return lines
end
M.legacy_templates={StartMessage='Началась охота «{event}»! Цель: {animal}. Награда за каждое убийство: {reward}. Участвуют все игроки.',EndMessage='Охота «{event}» завершена. Цель: {animal}.',WinnerMessage='{player} получил награду за охоту «{event}»: {reward}.',ReminderMessage='Продолжается охота «{event}». Цель: {animal}. Награда: {reward}.'}
M.previous_winner_template='{player} победил в охоте «{event}»! Награда передана на выдачу: {reward}.'
M.previous_end_template='Охота «{event}» завершена. Цель: {animal} × {target}.'
M.templates={StartMessage='Началась охота «{event}»! Первый игрок, убивший {target} животных вида «{animal}», забирает единственный приз: {reward}.',EndMessage='Охота «{event}» завершена. {result} Цель: {animal} × {target}.',WinnerMessage='Охота «{event}» завершена! Победитель: {player}. Убито: {animal} × {target}. Единственный приз: {reward}. Награда отправлена победителю.',ReminderMessage='Охота «{event}»: убей {target} животных вида «{animal}» первым. Единственный приз: {reward}.'}
local fields={event=true,animal=true,player=true,reward=true,target=true,result=true}
local function clean_text(value,limit,label)
 assert(type(value)=='string'and #value>0 and #value<=limit and not value:find('[%z\1-\31\127]'),label)
 return value
end
function M.template(value)
 clean_text(value,1200,'Сообщение: от 1 до 1200 байт, без управляющих символов')
 local remainder=value:gsub('{([a-z]+)}',function(key)assert(fields[key],'Неизвестная подстановка: '..key);return ''end)
 assert(not remainder:find('[{}]'),'Проверь скобки и подстановки сообщения');return value
end
function M.validate_config(c)
 assert(type(c)=='table'and type(c.Enabled)=='boolean','Некорректное включение модуля')
 local events=c.Events
 if events==nil then events={c}else assert(c.Version==2 or c.Version==3 or c.Version==4,'Неизвестная версия настроек')end
 assert(type(events)=='table'and #events<=20,'Максимум 20 ивентов')
 assert(not c.Enabled or #events>0,'Добавь хотя бы один ивент')
 local result={enabled=c.Enabled,events={}};local seen={}
 for _,event in ipairs(events)do
  local p=M.validate(event);p.id=event.Id or 'legacy';p.title=event.Name or 'Охота на животных'
  assert(type(p.id)=='string'and #p.id<=64 and p.id:match('^[A-Za-z0-9_-]+$')and not seen[p.id],'Некорректный или повторяющийся ID ивента');seen[p.id]=true
  clean_text(p.title,160,'Название ивента: до 160 байт')
  assert(event.ScheduleEnabled==nil or type(event.ScheduleEnabled)=='boolean','Некорректное расписание')
  p.scheduled=event.ScheduleEnabled~=false;p.target=integer(event.TargetKills or 1,1,1000,'Цель: от 1 до 1000 животных');p.templates={}
  p.animal_mode=event.AnimalMode or 'fixed';p.schedule_mode=event.ScheduleMode or 'window'
  assert(p.animal_mode=='fixed'or p.animal_mode=='random','Некорректный выбор животного')
  assert(p.schedule_mode=='window'or p.schedule_mode=='interval','Некорректный режим расписания')
  p.interval=integer(event.IntervalMinutes or 30,1,1440,'Интервал запусков: 1–1440 минут')
  p.duration=integer(event.RoundMinutes or 15,1,1440,'Длительность раунда: 1–1440 минут')
  assert(p.schedule_mode~='interval'or p.duration<=p.interval,'Длительность раунда не должна превышать интервал запусков')
  for key,default in pairs(M.templates)do
   local text=event[key];if text==M.legacy_templates[key]or(key=='WinnerMessage'and text==M.previous_winner_template)or(key=='EndMessage'and text==M.previous_end_template)then text=nil end
   p.templates[key]=M.template(text or default)
  end
  assert(event.AnnounceWinner==nil or type(event.AnnounceWinner)=='boolean','Некорректное объявление награды')
  p.announce_winner=event.AnnounceWinner~=false
  if event.Control~=nil then
   local command=event.Control
   assert(type(command)=='table'and type(command.Token)=='string'and #command.Token<=64 and command.Token:match('^[A-Za-z0-9_-]+$'),'Некорректный запрос запуска')
   assert(command.Action=='start'or command.Action=='stop'or(command.Action=='repeat'and p.schedule_mode=='interval'),'Некорректная команда ивента')
   p.control={token=command.Token,action=command.Action,duration=integer(command.DurationMinutes,1,1440,'Продолжительность: 1–1440 минут')}
  end
  result.events[#result.events+1]=p
 end
 return result
end
function M.event_window(p,utc,control)
 if not p.enabled then return end
 if control and control.manual and utc>=control.manual.start and utc<control.manual.finish then return control.manual end
 local scheduled=M.scheduled_window(p,utc,control)
 if scheduled and(not control or control.suppressed~=scheduled.id)then return scheduled end
end
function M.scheduled_window(p,utc,control)
 if not p.enabled or not p.scheduled then return end
 if p.schedule_mode~='interval'then return M.window(p,utc)end
 local state=control and control.interval
 if not state or state.signature~=M.interval_signature(p)or utc<state.anchor then return end
 local slot=math.floor((utc-state.anchor)/(p.interval*60));local start=state.anchor+slot*p.interval*60
 if utc<start+p.duration*60 then return {id='interval-'..state.anchor..'-'..(state.token or '')..'-'..slot,start=start,finish=start+p.duration*60}end
end
function M.interval_signature(p)return p.interval..':'..p.duration end
function M.next_start(p,utc,control)
 local state=control and control.interval
 if p.enabled and p.scheduled and p.schedule_mode=='interval'and state then
  return state.anchor+(math.floor(math.max(0,utc-state.anchor)/(p.interval*60))+1)*p.interval*60
 end
end
function M.animal_policy(p,animal)
 local result={};for k,v in pairs(p)do result[k]=v end
 for i,name in ipairs(M.species)do if name==animal then result.animal=name;result.species=i;result.name=M.names[i];return result end end
 error('Повреждён сохранённый случайный выбор животного')
end
function M.round_key(p,window)return p.id..':'..window.id end
function M.round_signature(p)return table.concat({p.animal,p.target,p.reward_spec},'|')end
function M.event_message(p,kind,player,result)
 local reward={};for _,item in ipairs(p.items)do reward[#reward+1]=item.name..' × '..item.quantity..((item.stackCount or 0)>0 and (' (по '..string.format('%.0f',item.stackCount)..' в стопке)')or'') end
 local values={event=p.title,animal=p.name,player=tostring(player or 'Игрок'):gsub('[%z\1-\31\127]',' '),reward=table.concat(reward,'; '),target=tostring(p.target or 1)}
 values.result=tostring(result or '')
 local key=({start='StartMessage',['end']='EndMessage',winner='WinnerMessage',reminder='ReminderMessage'})[kind]
 local text=p.templates[key]:gsub('{([a-z]+)}',function(k)return values[k]end)
 -- Split on UTF-8 boundaries; every broadcast remains bounded, including sets.
 local chunks={};local chunk=''
 for _,code in utf8.codes(text)do local letter=utf8.char(code);if #chunk+#letter>220 then chunks[#chunks+1]=chunk;chunk=''end;chunk=chunk..letter end
 if chunk~=''then chunks[#chunks+1]=chunk end;return chunks
end
return M
