local M={}
function M.install(directory)
 local Catalog=assert(loadfile(directory..'midway_catalog.lua'))()
 local previous=handlePlayerCommand
 local function parseConfig()
  local raw=configText('midway-menu')
  assert(#raw>0 and #raw<=262144,'missing or oversized midway-menu config')
  local c={SchemaVersion=extractNumber(raw,'SchemaVersion'),Enabled=extractBool(raw,'Enabled')~=false,
   Title=extractString(raw,'Title') or 'MIDWAY',Nodes={}}
  for _,row in ipairs(jsonObjectsInArrayForKey(raw,'Nodes')) do
   local n={}; for _,key in ipairs({'Id','Parent','Kind','TitleRu','TitleEn','DescriptionRu','DescriptionEn','Command','Target','Icon','Permission','Provider','Timer'}) do
    n[key]=extractString(row,key) or ''
   end
   n.Enabled=extractBool(row,'Enabled')~=false; n.Confirm=extractBool(row,'Confirm')==true
   c.Nodes[#c.Nodes+1]=n
  end
  return c,raw
 end
 local service=Catalog.new({config=parseConfig,now=os.time,
  identity=function(info) return info and info.pc and info.steam and (tostring(info.steam)..':'..tostring(info.pc)) or '' end,
  permission=function(info,p) return hasPermission(info,p) end,
  command=function(info,command) return previous(info,command) end,
  timer=function(info,node)
   local command=(node.Command or ''):lower():match('^(/[%w_-]+)')
   local kind=node.Timer
   if not kind or kind=='' then
    if command=='/home' or node.Target=='homes' then kind='home'
    elseif command=='/travel' then kind='travel'
    elseif node.Provider=='rentals' then kind='rental' end
   end
   if kind=='home' or kind=='travel' then
    local home=kind=='home'
    local seconds
    if home and homeCooldownSecondsForInfo then seconds=homeCooldownSecondsForInfo(info)
    else seconds=configNumber(home and 'home-system' or 'fast-travel',home and {'TeleportCooldownMinutes','teleportCooldownMinutes','cooldownMinutes'} or {'TransferCooldownMinutes','transferCooldownMinutes','cooldownMinutes'},home and 0 or 60)*60 end
    return {kind=kind,duration=seconds,remaining=cooldownRemaining(home and 'home-cooldowns.json' or 'fast-travel-cooldowns.json',info,seconds)}
   elseif kind=='rental' then
    local rental
    for _,row in ipairs(stateObjects('vehicle-rentals.json')) do if samePlayerRecord(info,row) then rental=row end end
    if rental and not rentalClosed(rental) then
     local expires=extractNumber(rental,'expiresAt') or 0
     return {kind=kind,duration=math.max(0,expires-(extractNumber(rental,'startedAt') or expires)),remaining=math.max(0,expires-os.time())}
    end
    return {kind=kind,duration=0,remaining=0}
   end
  end,
  log=appendLog,
  send=function(info,frames)
   if #frames>0 then sendTargetMessageLines(info,frames,'midway-menu',function() return 5 end,{forceQueue=true,delayMs=180}) end
  end,
  rentals=function(info)
   local rows={}; if not moduleEnabled('vehicle-rental',false) then return rows end
   local raw=configText('vehicle-rental')
   -- Do not show the handler's fallback catalogue when no real configuration exists.
   assert(raw:find('"Vehicles"',1,true) or raw:find('"vehicles"',1,true),'rental configuration missing')
   local allowed={}
   for _,key in ipairs({'Vehicles','vehicles','VipVehicles','vipVehicles'}) do
    for _,r in ipairs(jsonObjectsInArrayForKey(raw,key)) do
     local alias=(extractString(r,'Alias') or extractString(r,'alias') or ''):lower()
     allowed[alias]=extractBool(r,'Enabled')~=false and extractBool(r,'enabled')~=false
    end
   end
   for alias,v in pairs(availableRentalVehiclesForInfo(info)) do
    if allowed[alias] then
     v=vipRentalVehicleForInfo(info,v) or v
     local mins=math.floor(v.defaultMinutes or 10)
     rows[#rows+1]={alias=alias,title=v.display or alias,command='/rent '..alias..' '..mins,
      description=tostring(mins)..' мин. | Начальный платёж: '..tostring(v.initial or 0)..' | За 10 минут: '..tostring(v.price or 0),
      descriptionEn=tostring(mins)..' min. | Initial charge: '..tostring(v.initial or 0)..' | Per 10 minutes: '..tostring(v.price or 0)}
    end
   end
   table.sort(rows,function(a,b) return a.alias<b.alias end); return rows
  end})
 handlePlayerCommand=function(info,message)
  if service.handle(info,tostring(message or '')) then return true end
  return previous(info,message)
 end
 return service
end
return M
