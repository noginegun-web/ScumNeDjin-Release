-- Pure transaction policy. No game calls, disk access or timers here.
local M={}
local function int(n,lo,hi) return type(n)=='number' and n==math.floor(n) and n>=lo and n<=hi end
local function text(s,limit) return type(s)=='string' and #s<=limit and not s:find('[%z\1-\31]') end
local function array(t,limit)
 if type(t)~='table' or #t>limit then return false end
 local count=0;for k in pairs(t) do if not int(k,1,#t) then return false end;count=count+1 end
 return count==#t
end
local reserved={}
for name in ('buy botshop help info stats bot hello lang language sethome home homes delhome pm reply r pmhistory scan travel loot collectloot sortloot rent starter welcomepack daily dailypack daily-pack battlepass bp dlc dls pay gamestores gs sendmoney send upgrade up quest quests allert1 allert2 allert3 streak bounty huntertop wargm invdel deleteitem discordtest vip armory armoryback ed menu'):gmatch('%S+') do reserved[name]=true end
local function alias(s) return type(s)=='string' and #s<=32 and s:match('^[a-z][a-z0-9_-]*$') end
function M.available(c,p)
 if not p or not p.Enabled then return false end
 if not p.Section or p.Section=='' then return true end
 for _,s in ipairs(c.Sections or {}) do if s.Alias==p.Section then return s.Enabled end end
 return false
end
function M.validate(c)
 assert(type(c)=='table' and c.SchemaVersion==1 and type(c.Enabled)=='boolean','Версия схемы или Enabled')
 assert(int(c.CooldownSeconds,10,3600),'Пауза между покупками: 10–3600 секунд')
 assert(array(c.Packages,200),'Не более 200 пакетов')
 assert(array(c.Reconciliations or {},100),'Не более 100 отметок сверки')
 for _,r in ipairs(c.Reconciliations or {}) do
  assert(type(r)=='table' and text(r.OrderId,100) and #r.OrderId>0 and type(r.SteamId)=='string' and r.SteamId:match('^%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d$') and text(r.Note,400) and #r.Note>0,'Сверка: номер заказа, SteamID и пояснение обязательны')
 end
 assert(array(c.Sections or {},40),'Не более 40 разделов')
 local sections,commands={},{}
 for _,s in ipairs(c.Sections or {}) do
  assert(type(s)=='table' and alias(s.Alias) and not reserved[s.Alias] and not commands[s.Alias],'Команда раздела занята или некорректна')
  assert(type(s.Enabled)=='boolean' and text(s.Name,100) and #s.Name>0,'Название и доступность раздела')
  sections[s.Alias]=s;commands[s.Alias]=true
 end
 local aliases={}
 for _,p in ipairs(c.Packages) do
  assert(type(p)=='table' and type(p.Alias)=='string' and #p.Alias<=32 and p.Alias:match('^[a-z][a-z0-9_-]*$') and not aliases[p.Alias],'Уникальное короткое имя: a-z, 0-9, _ и -')
  aliases[p.Alias]=p
  assert(not sections[p.Alias],'Имя товара совпадает с командой раздела')
  assert(p.Section==nil or p.Section=='' or (type(p.Section)=='string' and sections[p.Section]),'Раздел товара не найден')
  assert(p.Command==nil or p.Command=='' or (alias(p.Command) and not reserved[p.Command] and not commands[p.Command]),'Команда покупки занята или некорректна')
  if p.Command and p.Command~='' then commands[p.Command]=true end
  assert(type(p.Enabled)=='boolean' and text(p.Name,100) and #p.Name>0 and text(p.Description or '',400),'Название/описание пакета')
  assert(int(p.Price,1,100000000),'Цена: целое число от 1 до 100000000')
  assert(array(p.Items,20) and #p.Items>0,'В пакете должно быть 1–20 строк предметов')
  local total=0
  for _,item in ipairs(p.Items) do
   assert(type(item)=='table' and type(item.ItemId)=='string' and #item.ItemId<=100 and item.ItemId:match('^[A-Za-z0-9][A-Za-z0-9_]*$'),'Нужен короткий ID предмета SCUM, без команд')
   assert(int(item.Quantity,1,20) and int(item.AmmoCount or 0,0,1000),'Количество 1–20; патроны 0–1000')
   assert(item.StackCount==nil or int(item.StackCount,0,2147483647),'Единиц в стопке: 0–2147483647')
   assert(not item.StackCount or item.StackCount==0 or (item.AmmoCount or 0)==0,'Укажи либо размер стопки, либо число патронов')
   assert((item.AmmoCount or 0)==0 or item.ItemId:lower():match('^magazine_'),'Патроны задаются только для Magazine_*')
   total=total+item.Quantity
  end
  assert(total<=50,'Не более 50 предметов за покупку')
 end
 for _,p in ipairs(c.Packages) do
  assert(not p.Command or not aliases[p.Command] or aliases[p.Command]==p,'Команда покупки совпадает с именем другого товара')
 end
 return aliases
end
local terminal={dispatched=true,declined=true,cancelled=true,refunded=true,reconciled=true}
function M.new(api,rows)
 local self={latest={},active={},broken=false,seq=0}
 for _,r in ipairs(rows or {}) do
  assert(type(r)=='table' and type(r.id)=='string' and type(r.steam)=='string' and r.steam:match('^%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d$') and type(r.status)=='string' and type(r.at)=='number','bad journal')
  self.latest[r.steam]=r;self.seq=self.seq+1
 end
 local function save(r,status,reason)
  r.status=status;r.reason=reason or '';r.updated=api.now()
  if not api.append(r) then self.broken=true;return false end
  self.latest[r.steam]=r;return true
 end
 function self.reconcile(entry)
  local r=self.latest[entry.SteamId]
  if self.broken or not r or r.id~=entry.OrderId or self.active[r.steam] or terminal[r.status] then return false end
  -- Administrative acknowledgement only: never spawn, charge or refund here.
  return save(r,'reconciled','Администратор сверил заказ: '..entry.Note)
 end
 function self.buy(steam,alias,c,context,done)
  local aliases=M.validate(c);local p=aliases[alias]
  if self.broken then return false,'Ошибка журнала магазина. Покупки остановлены.' end
  if not c.Enabled or not M.available(c,p) then return false,'Товар недоступен. Ассортимент: /botshop' end
  assert(type(steam)=='string' and steam:match('^%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d$'),'SteamID required')
  local previous=self.latest[steam]
  if previous and not terminal[previous.status] then return false,'Предыдущая покупка требует проверки: '..previous.id..'. Повторное списание заблокировано.' end
  if previous and api.now()-previous.at<c.CooldownSeconds then return false,'Подожди '..c.CooldownSeconds..' секунд между покупками.' end
  self.seq=self.seq+1
  local r={id=api.boot..'-'..self.seq,steam=steam,alias=p.Alias,name=p.Name,price=p.Price,at=api.now(),items={},sent=0}
  for _,i in ipairs(p.Items) do r.items[#r.items+1]={ItemId=i.ItemId,Quantity=i.Quantity,AmmoCount=i.AmmoCount or 0,StackCount=i.StackCount} end
  local finished=false
  local function finish(status,message)
   if finished then return end;finished=true
   self.active[steam]=nil
   if not save(r,status,message) then message='Ошибка записи заказа '..r.id..'. Не повторяй покупку; сообщи администратору.' end
   api.reply(steam,message);if done then done(status) end
  end
  if not save(r,'payment_pending') then return false,'Журнал недоступен. Деньги не списаны.' end
  self.active[steam]=true
  local paymentHandled=false
  api.debit(context,r,function(result)
   if paymentHandled or finished then return end;paymentHandled=true
   if result=='insufficient' then finish('declined','Недостаточно денег на банковском счёте. Цена пакета '..r.alias..': '..r.price..'. Нужно не менее '..r.price..'. Ничего не списано и не выдано.');return end
   if result=='declined' then finish('declined','Оплата не выполнена. Проверь банковский счёт.');return end
   if result~='verified' then finish('payment_uncertain','Оплата требует проверки: '..r.id..'. Не повторяй покупку.');return end
   if not save(r,'paid') then finish('storage_error','Ошибка журнала после оплаты: '..r.id);return end
   local index=1
   local function nextItem()
    if finished then return end
    local item=r.items[index]
    if not item then finish('dispatched','Заказ '..r.alias..': списано '..r.price..'. Команды выдачи отправлены. Забери предметы рядом с собой. Если комплект неполный, сообщи номер '..r.id);return end
    -- Persist intent BEFORE any possibly irreversible spawn. Never replay it on restart.
    r.index=index
    if not save(r,'delivery_pending') then finish('storage_error','Ошибка журнала выдачи: '..r.id);return end
    local handled=false
    api.deliver(context,r,item,function(result)
     if handled or finished then return end;handled=true
     if result~='dispatched' then
      if result=='not_sent' and r.sent==0 then
       if not save(r,'refund_pending') then finish('storage_error','Требуется сверка возврата: '..r.id);return end
       local refunded=false
       api.refund(context,r,function(ok)
        if refunded or finished then return end;refunded=true
        finish(ok and 'refunded' or 'refund_uncertain',ok and 'Выдача не началась. Деньги возвращены на счёт.' or 'Возврат требует проверки: '..r.id)
       end)
      else finish('delivery_uncertain','Заказ требует проверки: '..r.id..'. Повторная выдача и списание остановлены.') end
      return
     end
     r.sent=r.sent+1
     if not save(r,'item_dispatched') then finish('storage_error','Ошибка журнала: '..r.id);return end
     index=index+1;api.schedule(nextItem,function() finish('delivery_uncertain','Продолжение заказа требует проверки: '..r.id) end)
    end)
   end
   nextItem()
  end)
  return true,r.id
 end
 return self
end
return M
