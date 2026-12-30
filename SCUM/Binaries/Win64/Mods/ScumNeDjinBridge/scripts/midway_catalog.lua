-- Dynamic menu protocol. No client code execution, grants, HTTP, or UObject scans.
local M={version='1', pageSize=4}
local function esc(v) return tostring(v or ''):gsub('%%','%%25'):gsub('|','%%7C'):gsub('\r',''):gsub('\n','%%0A') end
local function ident(v) return type(v)=='string' and #v<=40 and v:match('^[%w_-]+$') end
local function digest(text)
 local h=1; for i=1,#text do h=(h*31+text:byte(i))%2147483647 end; return tostring(h)
end
local function text(v,max) assert(type(v)=='string' and #v<=max,'invalid text'); return v end
function M.validate(c)
 assert(type(c)=='table' and c.SchemaVersion==1 and type(c.Nodes)=='table' and #c.Nodes<=256,'invalid schema')
 text(c.Title or 'MIDWAY',180)
 local ids={root={Kind='category',Parent=''}}
 for _,n in ipairs(c.Nodes) do
  assert(ident(n.Id) and n.Id~='root' and not ids[n.Id],'invalid or duplicate id')
  assert(ident(n.Parent) and ({category=true,command=true,builtin=true,link=true,text=true})[n.Kind],'invalid node')
  text(n.TitleRu,180); text(n.TitleEn or '',180); text(n.DescriptionRu or '',768); text(n.DescriptionEn or '',768)
  assert(n.Permission==nil or #n.Permission<=80,'invalid permission')
  if n.Kind=='command' then assert(type(n.Command)=='string' and #n.Command<=100 and n.Command:match('^/[%w_-]+') and not n.Command:find('[\r\n%z]') and not n.Command:lower():match('^/midwayui'),'invalid command') end
  if n.Kind=='builtin' then assert(({homes=true,calendar=true,calendar_vip=true})[n.Target],'unknown builtin') end
  if n.Kind=='link' then assert(type(n.Target)=='string' and #n.Target<=180 and n.Target:match('^https://[%w.-]+[/]?') and not n.Target:find('[%s%z]'),'invalid link') end
  assert(n.Provider==nil or n.Provider=='' or (n.Kind=='category' and n.Provider=='rentals'),'invalid provider')
  assert(n.Timer==nil or n.Timer=='' or ({home=true,travel=true,rental=true})[n.Timer],'invalid timer')
  assert(n.Icon==nil or ({info=true,car=true,home=true,gift=true,crate=true,compass=true,scum_vip=true})[n.Icon],'invalid icon')
  ids[n.Id]=n
 end
 for _,n in ipairs(c.Nodes) do
  local seen={}; local p=n.Id
  while p~='root' do
   assert(ids[p] and not seen[p],'missing parent or cycle'); seen[p]=true
   local parent=ids[p].Parent; assert(ids[parent] and ids[parent].Kind=='category','parent must be category'); p=parent
  end
 end
 return ids
end
function M.new(api)
 local self={sessions={},actions={},pages={}}
 local function load(info)
  local c,raw=api.config(); local ids=M.validate(c)
  local function allowed(n)
   while n and n.Id~='root' do
    if n.Enabled==false or (n.Permission and n.Permission~='' and not api.permission(info,n.Permission)) then return false end
    n=ids[n.Parent]
   end
   return c.Enabled~=false
  end
  local rows={}; local fingerprint=raw
  for _,n in ipairs(c.Nodes) do
   if allowed(n) then
    rows[#rows+1]=n; fingerprint=fingerprint..'|'..n.Id
    local state=api.timer and api.timer(info,n)
    if state then fingerprint=fingerprint..'|'..state.kind..'|'..state.duration end
    if n.Provider=='rentals' then
     for _,v in ipairs(api.rentals(info)) do
      local id='r_'..n.Id..'_'..v.alias
      assert(ident(id) and not ids[id],'rental id collision')
      local r={Id=id,Parent=n.Id,Kind='command',TitleRu=v.title,TitleEn=v.title,
       DescriptionRu=v.description,DescriptionEn=v.descriptionEn or v.description,
       Command=v.command,Confirm=true,Icon='car',Enabled=true}
      ids[id]=r; rows[#rows+1]=r
      fingerprint=fingerprint..'|'..id..'|'..r.Command..'|'..r.TitleRu..'|'..r.DescriptionRu
     end
    end
   end
  end
  return c,ids,rows,digest(fingerprint)
 end
 function self.page(info,request,parent,offset,language,known)
  assert(ident(request) and #request<=10 and ident(parent),'invalid request')
  offset=tonumber(offset); assert(offset and offset>=0 and offset%M.pageSize==0 and offset<=4096,'invalid offset')
  local c,ids,rows,revision=load(info)
  local accessible={root=true}; for _,n in ipairs(rows) do accessible[n.Id]=true end
  if not accessible[parent] or not ids[parent] or ids[parent].Kind~='category' then parent='root'; offset=0 end
  local selected={}; for _,n in ipairs(rows) do if n.Parent==parent then selected[#selected+1]=n end end
  if offset>=#selected and offset>0 then offset=math.max(0,math.floor((#selected-1)/M.pageSize)*M.pageSize) end
  local frames={}; local prefix='MW2|g'..request..'|'
  local function push(value)
   local s=prefix..tostring(#frames+1)..'|'..value; assert(#s<=120,'frame too large'); frames[#frames+1]=s
  end
  local function chunks(slot,key,value)
   local part=''
   -- Iterate complete UTF-8 codepoints; percent escaping is also kept whole.
   for ch in tostring(value or ''):gmatch('[%z\1-\127\194-\244][\128-\191]*') do
    local e=esc(ch); if #part+#e>60 then push('F|'..slot..'|'..key..'|'..part); part='' end
    part=part..e
   end
   push('F|'..slot..'|'..key..'|'..part)
  end
  if known==revision then push('U|'..revision) else
   push('B|'..revision..'|'..parent..'|'..offset..'|'..#selected..'|'..(ids[parent].Parent or 'root'))
   chunks(0,'T',parent=='root' and (c.Title or 'MIDWAY') or (language=='en' and ids[parent].TitleEn~='' and ids[parent].TitleEn or ids[parent].TitleRu))
   for slot=1,M.pageSize do
    local n=selected[offset+slot]
    if n then
     push('N|'..slot..'|'..n.Id..'|'..n.Kind..'|'..(n.Confirm and '1' or '0')..'|'..esc(n.Icon or 'info'))
     chunks(slot,'T',language=='en' and n.TitleEn and n.TitleEn~='' and n.TitleEn or n.TitleRu)
     chunks(slot,'D',language=='en' and n.DescriptionEn and n.DescriptionEn~='' and n.DescriptionEn or n.DescriptionRu)
     if n.Kind=='builtin' or n.Kind=='link' then chunks(slot,'A',n.Target) end
    end
   end
  end
  -- Current personal timers are returned even when the menu content is unchanged.
  -- Their ticking values must not invalidate an already confirmed action revision.
  for slot=1,M.pageSize do
   local n=selected[offset+slot]
   local state=n and api.timer and api.timer(info,n)
   if state then
    push('S|'..slot..'|'..math.max(0,math.floor(state.remaining or 0))..'|'..math.max(0,math.floor(state.duration or 0))..'|'..state.kind)
   end
  end
  assert(#frames<=100,'page too large'); push('Z|'..tostring(#frames+1)); return frames
 end
 function self.execute(info,revision,id,nonce)
  assert(ident(id) and ident(nonce),'invalid action')
  local _,ids,rows,current=load(info)
  if revision~=current then return false,'Меню изменилось. Обнови страницу и подтверди действие заново.' end
  local found=false; for _,n in ipairs(rows) do if n.Id==id then found=true end end
  if not found or ids[id].Kind~='command' then return false,'Действие больше недоступно.' end
  local key=api.identity(info)..':'..revision..':'..nonce
  if self.actions[key] then return false,'Этот запрос уже передан серверу. Проверь результат в чате.' end
  self.actions[key]=api.now()
  -- All authority, price validation and permissions remain in the player command pipeline.
  api.command(info,ids[id].Command)
  return true
 end
 function self.handle(info,message)
  local id,parent,offset,lang,known=message:match('^/midwayui page (%d+) ([%w_-]+) (%d+) (ru) ([%w_-]+)$')
  if not id then id,parent,offset,lang,known=message:match('^/midwayui page (%d+) ([%w_-]+) (%d+) (en) ([%w_-]+)$') end
  local rev,node,nonce=message:match('^/midwayui act (%d+) ([%w_-]+) ([%w_-]+)$')
  if not id and not rev then return false end
  local who=api.identity(info); if who=='' then return true end
  local now=api.now(); local key=who..(id and ':page' or ':act')
  if id then
   local bucket=self.pages[who]
   if not bucket or now-bucket.at>=10 then bucket={at=now,count=0}; self.pages[who]=bucket end
   bucket.count=bucket.count+1
   if bucket.count>5 then return true end
  elseif self.sessions[key] and now-self.sessions[key]<2 then
   api.send(info,{'Подожди две секунды перед следующей командой.'}); return true
  end
  self.sessions[key]=now
  for k,t in pairs(self.sessions) do if now-t>600 then self.sessions[k]=nil end end
  for k,b in pairs(self.pages) do if now-b.at>600 then self.pages[k]=nil end end
  for k,t in pairs(self.actions) do if now-t>3600 then self.actions[k]=nil end end
  local ok,result=pcall(function()
   if id then return self.page(info,id,parent,offset,lang,known) end
   local accepted,reason=self.execute(info,rev,node,nonce); return accepted and {} or {reason}
  end)
  if not ok then api.log('catalog rejected: '..tostring(result)); result={'Конфигурация меню недоступна. Сообщи администратору.'} end
  api.send(info,result); return true
 end
 return self
end
return M
