-- ScumNeDjin / MOD+ / MIDWAY. Called on the game thread after target resolution.
local pending={}
local function account(id)
  return type(id)=="string" and #id==17 and id:match("^7656119%d+$")~=nil
end
-- Byte-oriented string.lower() cannot case-fold the Cyrillic chat aliases.
local function lower(text)
  assert(utf8.len(text))
  return (text:gsub(utf8.charpattern,function(s)
    local v=utf8.codepoint(s)
    if v>=65 and v<=90 or v>=1040 and v<=1071 then return utf8.char(v+32) end
    if v==1025 then return utf8.char(1105) end
    return s
  end))
end
local function plain(s,limit)
  return type(s)=="string" and #s>0 and #s<=limit and utf8.len(s)~=nil
     and not s:find("[%z\1-\31\127]") and not s:match("^%s*$")
end
local function clipped(text,max)
  if #text<=max then return text end
  return text:sub(1,utf8.offset(text,0,max-2)-1).."…"
end
local function pick(t,names,default)
  local found=nil
  for _,k in ipairs(names) do
    local v=t[k]
    if v~=nil then
      assert(found==nil or found==v)
      found=v
    end
  end
  if found~=nil then return found end
  return default
end
local function get(t,k,default)
  local value=pick(t,{k,k:sub(1,1):lower()..k:sub(2)},default)
  assert(type(value)==type(default))
  return value
end
local function num(value,lo,hi)
  assert(type(value)=="number" and value>=lo and value<=hi)
  return value
end
local function configNumber(t,names,default)
  local value=pick(t,names,default)
  if value~=nil then return num(value,0,1000000000) end
end
local function extractBoolAny(t,names,default)
  -- VIP activation follows the production table parser. A revoked flag
  -- always wins, including old rows with both Enabled and Active.
  local allowed=default
  for _,key in ipairs(names) do
    if t[key]~=nil then
      local value=tostring(t[key]):lower()
      if value~="true" and value~="1" and value~="yes" then return false end
      allowed=true
    end
  end
  return allowed
end
local function extractStringAny(t,names)
  local value=pick(t,names,"")
  assert(type(value)=="string")
  return value
end

-- Parse the panel's timestamps in UTC regardless of the hosting time zone.
local function utcValue(value)
  if value==nil then return nil end
  if type(value)=="number" then return num(value,0,253402300799) end
  assert(type(value)=="string")
  if value:match("^%d+$") then return num(tonumber(value),0,253402300799) end
  value=value:gsub("%+00:00$","Z"):gsub("%.%d+Z$","Z")
  local yr,mo,dy,hr,mi,se=value:match("^(%d%d%d%d)%-(%d%d)%-(%d%d)T(%d%d):(%d%d):(%d%d)Z$")
  local y,m,d,h,n,s=tonumber(yr),tonumber(mo),tonumber(dy),tonumber(hr),tonumber(mi),tonumber(se)
  assert(y and y>=1970 and m>=1 and m<=12 and h<24 and n<60 and s<60)
  local leap=y%4==0 and (y%100~=0 or y%400==0)
  local month={31,leap and 29 or 28,31,30,31,30,31,31,30,31,30,31}
  assert(d>=1 and d<=month[m])
  local function years(a) return a*365+a//4-a//100+a//400 end
  local days=years(y-1)-years(1969)+d-1
  for i=1,m-1 do days=days+month[i] end
  return days*86400+h*3600+n*60+s
end
local function vipEpochField(row,names)
  -- The panel edits UTC fields, retaining the original purchase timestamp.
  local utc=names[1]=="ExpiresAt" and {"ExpiresAtUtc","expiresAtUtc"} or {"StartsAtUtc","startsAtUtc"}
  local value=pick(row,utc)
  if value==nil then value=pick(row,names) end
  return utcValue(value)
end


local function vipTrim(value)
  return tostring(value or ""):gsub("^[ \t\r\n]+", ""):gsub("[ \t\r\n]+$", "")
end

local function distance2d(ax, ay, bx, by)
  local dx = (tonumber(ax) or 0) - (tonumber(bx) or 0)
  local dy = (tonumber(ay) or 0) - (tonumber(by) or 0)
  return math.sqrt(dx * dx + dy * dy)
end

local function permissionMatches(granted, required)
  granted = tostring(granted or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
  required = tostring(required or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
  if required == "" then return true end
  if granted == "*" or granted == required then return true end
  if granted:sub(-2) == ".*" then
    local prefix = granted:sub(1, -3)
    return required == prefix or required:sub(1, #prefix + 1) == prefix .. "."
  end
  return false
end

local function permissionListHas(list, required)
  for _, granted in ipairs(list or {}) do
    if permissionMatches(granted, required) then return true end
  end
  return false
end

local function sectorFromCoordinates(x, y)
  local minX, maxX = -900000, 600000
  local minY, maxY = -900000, 600000
  local sectorRows = { "D", "C", "B", "A", "Z" }
  local sectorColumns = { "0", "1", "2", "3", "4" }
  local cellX = (maxX - minX) / 5
  local cellY = (maxY - minY) / 5
  local col = math.floor(((x - minX) / cellX))
  local row = math.floor(((maxY - y) / cellY))
  if col < 0 then col = 0 elseif col > 4 then col = 4 end
  if row < 0 then row = 0 elseif row > 4 then row = 4 end
  return sectorRows[row + 1] .. sectorColumns[col + 1]
end

local function normalizeSectorCode(value)
  local text = tostring(value or ""):upper():gsub("[^A-Z0-9]", "")
  if #text ~= 2 then return "" end
  local row = text:sub(1, 1)
  local col = text:sub(2, 2)
  if row ~= "D" and row ~= "C" and row ~= "B" and row ~= "A" and row ~= "Z" then return "" end
  if col ~= "4" and col ~= "3" and col ~= "2" and col ~= "1" and col ~= "0" then return "" end
  return row .. col
end

local function homeByLabel(homes, label)
  local wanted = lower(tostring(label or "")):gsub("^[ \t\r\n]+", ""):gsub("[ \t\r\n]+$", "")
  if wanted == "" then
    if #homes == 1 then return homes[1] end
    return nil
  end
  for _, home in ipairs(homes) do
    if lower(tostring(home.label)) == wanted then return home end
  end
  return nil
end

local function fastTravelFareForInfo(cfg, info, route)
  if route == nil then return 0 end
  local routeFare = tonumber(route.price)
  if routeFare ~= nil and routeFare > 0 then return math.max(0, math.floor(routeFare)) end
  local fixedFare = configNumber(cfg, { "FixedFare", "fixedFare", "TravelCost", "travelCost", "Amount", "amount" }, nil)
  if fixedFare ~= nil and tonumber(fixedFare) ~= nil and tonumber(fixedFare) > 0 then
    return math.max(0, math.floor(tonumber(fixedFare) or 0))
  end
  local rate = configNumber(cfg, { "RatePerMeter", "ratePerMeter" }, 0.5)
  local x = tonumber(info and info.x)
  local y = tonumber(info and info.y)
  if x == nil or y == nil then return 0 end
  return math.max(0, math.floor(distance2d(x, y, route.x, route.y) * rate + 0.5))
end

local function vipObjectActive(object, now)
  if object == nil then return false end
  if extractBoolAny(object, { "Enabled", "enabled", "Active", "active" }, true) == false then return false end
  local status = vipTrim(extractStringAny(object, { "Status", "status" }) or ""):lower()
  if status == "revoked" or status == "disabled" or status == "cancelled" or status == "expired" then return false end
  local startsAt = vipEpochField(object, { "StartsAt", "startsAt", "StartedAt", "startedAt", "StartsAtUtc", "startsAtUtc" }) or 0
  local expiresAt = vipEpochField(object, { "ExpiresAt", "expiresAt", "ExpiresAtUtc", "expiresAtUtc", "Until", "until" })
  if expiresAt == nil then return false end
  now = tonumber(now or os.time()) or os.time()
  return startsAt <= now and expiresAt > now
end

local routes=(function()
-- Pure configuration and destination selection. No game access or side effects.
local M = {}
local ARRAY, OBJECT, NULL = {}, {}, {}
local function finite(n) return type(n)=='number' and n==n and n~=math.huge and n~=-math.huge end

-- Strict, bounded JSON reader; patterns cannot safely read nested coordinates or
-- escaped brackets in display names. Null and objects must not become arrays.
function M.decode(text)
  if type(text)~='string' or #text>2097152 then return nil,'configuration_too_large' end
  local i,nodes=1,0
  local function ws() local _,e=text:find('^[ \t\r\n]*',i); i=(e or i-1)+1 end
  local function str()
    assert(text:sub(i,i)=='"','string_expected'); i=i+1
    local out={}
    while i<=#text do
      local c=text:sub(i,i); i=i+1
      if c=='"' then return table.concat(out) end
      assert(c:byte()>=32,'control_character')
      if c=='\\' then
        c=text:sub(i,i); i=i+1
        local escapes={['"']='"',['\\']='\\',['/']='/',b='\b',f='\f',n='\n',r='\r',t='\t'}
        if c=='u' then
          local hex=text:sub(i,i+3); assert(hex:match('^%x%x%x%x$'),'unicode_escape'); i=i+4
          local code=tonumber(hex,16)
          if code>=0xD800 and code<=0xDBFF then
            assert(text:sub(i,i+1)=='\\u','unicode_surrogate'); i=i+2
            local lowHex=text:sub(i,i+3); assert(lowHex:match('^%x%x%x%x$'),'unicode_escape'); i=i+4
            local low=tonumber(lowHex,16); assert(low>=0xDC00 and low<=0xDFFF,'unicode_surrogate')
            code=0x10000+(code-0xD800)*1024+low-0xDC00
          else assert(code<0xDC00 or code>0xDFFF,'unicode_surrogate') end
          out[#out+1]=utf8.char(code)
        else assert(escapes[c],'invalid_escape'); out[#out+1]=escapes[c] end
      else out[#out+1]=c end
    end
    error('unterminated_string')
  end
  local value
  value=function(depth)
    assert(depth<=32,'configuration_too_deep'); nodes=nodes+1; assert(nodes<=65536,'configuration_too_large'); ws()
    local c=text:sub(i,i)
    if c=='"' then return str() end
    if c=='{' or c=='[' then
      local object=c=='{'; local close=object and '}' or ']'; local out=setmetatable({},object and OBJECT or ARRAY); i=i+1; ws()
      if text:sub(i,i)==close then i=i+1; return out end
      while true do
        local key=#out+1
        if object then ws(); key=str(); ws(); assert(text:sub(i,i)==':','colon_expected'); i=i+1; assert(out[key]==nil,'duplicate_key') end
        out[key]=value(depth+1); ws(); c=text:sub(i,i); i=i+1
        if c==close then return out end
        assert(c==',','comma_expected')
      end
    end
    for literal,v in pairs({['true']=true,['false']=false,['null']=NULL}) do
      if text:sub(i,i+#literal-1)==literal then i=i+#literal; return v end
    end
    local raw=text:match('^%-?%d+%.?%d*[eE]?[+-]?%d*',i)
    assert(raw and raw~='','number_expected')
    local mantissa,exp=raw:match('^(.-)[eE](.*)$')
    if not mantissa then mantissa=raw else assert(exp:match('^[+-]?%d+$'),'invalid_exponent') end
    local integer,fraction=mantissa:match('^(%-?%d+)%.(%d+)$')
    if not integer then integer=mantissa; assert(integer:match('^%-?%d+$'),'invalid_number') end
    local unsigned=integer:gsub('^%-',''); assert(#unsigned==1 or unsigned:sub(1,1)~='0','leading_zero')
    local number=tonumber(raw); assert(finite(number),'nonfinite_number'); i=i+#raw; return number
  end
  local ok,result=pcall(function() local v=value(0); ws(); assert(i>#text,'trailing_data'); return v end)
  if not ok then return nil,'invalid_json' end
  return result
end

local function field(t,a,b) if t[a]~=nil then return t[a] end return t[b] end
local function array(t) return type(t)=='table' and getmetatable(t)==ARRAY end
local function point(p,legacy)
  if type(p)~='table' then return nil end
  local x,y,z
  if legacy then
    if not array(p) or #p~=3 then return nil end
    x,y,z=p[1],p[2],p[3]
  else
    if getmetatable(p)~=OBJECT then return nil end
    x,y,z=field(p,'X','x'),field(p,'Y','y'),field(p,'Z','z')
  end
  if not (finite(x) and finite(y) and finite(z)) then return nil end
  return {x=x,y=y,z=z}
end

function M.parse(text,defaults)
  local cfg,err=M.decode(text)
  if not cfg or getmetatable(cfg)~=OBJECT then return nil,err or 'config_object_expected' end
  local rows=field(cfg,'Outposts','outposts'); local routes={}
  if rows~=nil then
    if not array(rows) then return nil,'outposts_array_expected' end
    for _,row in ipairs(rows) do
      if type(row)~='table' or getmetatable(row)~=OBJECT then return nil,'route_object_expected' end
      local alias=field(row,'CommandAlias','commandAlias')
      if type(alias)~='string' or alias=='' or #alias>64 or alias:find('[ %z\1-\31\127]') then return nil,'invalid_alias' end
      alias=lower(alias); if routes[alias] then return nil,'duplicate_alias' end
      local name=field(row,'DisplayName','displayName') or alias
      if type(name)~='string' then return nil,'invalid_name' end
      local mode=field(row,'SelectionMode','selectionMode') or 'single'
      local route={name=name,selectionMode=mode,price=field(row,'Price','price'),positions={}}
      if route.price~=nil and (not finite(route.price) or route.price<0) then return nil,'invalid_price' end
      if mode=='random' then
        local positions=field(row,'Positions','positions')
        if not array(positions) or #positions<1 or #positions>64 then return nil,'invalid_positions' end
        for _,p in ipairs(positions) do
          local parsed=point(p,false); if not parsed then return nil,'invalid_position' end
          route.positions[#route.positions+1]=parsed
        end
      elseif mode=='single' then
        local p=point(field(row,'ArrivalPoint','arrivalPoint'),true)
        if not p then return nil,'invalid_arrival_point' end
        route.positions[1]=p
      else return nil,'invalid_selection_mode' end
      route.x,route.y,route.z=route.positions[1].x,route.positions[1].y,route.positions[1].z
      routes[alias]=route
    end
  end
  for alias,route in pairs(defaults or {}) do if routes[alias]==nil then routes[alias]=route end end
  return routes
end

function M.choose(route,random)
  if not route then return nil end
  local positions=route.positions or {{x=route.x,y=route.y,z=route.z}}
  local index=route.selectionMode=='random' and (random or math.random)(#positions) or 1
  if not finite(index) or index%1~=0 or index<1 or index>#positions then return nil end
  local p=positions[index]; if not p then return nil end
  local selected={}
  for key,v in pairs(route) do if key~='positions' then selected[key]=v end end
  selected.x,selected.y,selected.z=p.x,p.y,p.z
  selected.destinationIndex,selected.destinationCount=index,#positions
  return selected
end

return M

end)()

local function advanceSeries(cfg,killerEntry,victimEntry,broadcast)
  local victimPreviousStreak = victimEntry.current or 0
  killerEntry.kills = (killerEntry.kills or 0) + 1
  killerEntry.current = (killerEntry.current or 0) + 1
  killerEntry.best = math.max(killerEntry.best or 0, killerEntry.current)
  victimEntry.deaths = (victimEntry.deaths or 0) + 1
  victimEntry.current = 0
  local broadcastThreshold = configNumber(cfg, { "BroadcastThreshold", "broadcastThreshold" }, 3)
  local heroThreshold = configNumber(cfg, { "HeroThreshold", "heroThreshold" }, 5)
  if killerEntry.current >= broadcastThreshold then
    broadcast("[Bounty] " .. killerEntry.name .. " на серии " .. tostring(killerEntry.current) .. " убийств.")
  end
  if killerEntry.current == heroThreshold then
    broadcast("[Bounty] " .. killerEntry.name .. " стал целью сервера. Остановите его.")
  end
  if victimPreviousStreak >= broadcastThreshold then
    broadcast("[Bounty] " .. killerEntry.name .. " остановил серию " .. victimEntry.name .. " (" .. tostring(victimPreviousStreak) .. ").")
  end
end

local function renderSeries(cfg,key,stats,selfEntry)
  if key == "streak" then
    if selfEntry == nil then
      return {
        "Твоя статистика:",
        "Текущая серия: 0",
        "Лучшая серия: 0",
        "Убийств: 0",
        "Смертей: 0"
      }
    end
    return {
      "Твоя статистика:",
      "Текущая серия: " .. tostring(selfEntry.current or 0),
      "Лучшая серия: " .. tostring(selfEntry.best or 0),
      "Убийств: " .. tostring(selfEntry.kills or 0),
      "Смертей: " .. tostring(selfEntry.deaths or 0)
    }
  end

  local rows = {}
  for _, entry in pairs(stats) do
    if key == "bounty" then
      if (entry.current or 0) >= configNumber(cfg, { "BroadcastThreshold", "broadcastThreshold" }, 3) then table.insert(rows, entry) end
    else
      if (entry.best or 0) > 0 or (entry.kills or 0) > 0 then table.insert(rows, entry) end
    end
  end
  table.sort(rows, function(a, b)
    if key == "bounty" then
      if (a.current or 0) ~= (b.current or 0) then return (a.current or 0) > (b.current or 0) end
    else
      if (a.best or 0) ~= (b.best or 0) then return (a.best or 0) > (b.best or 0) end
      if (a.kills or 0) ~= (b.kills or 0) then return (a.kills or 0) > (b.kills or 0) end
    end
    return tostring(a.name or "") < tostring(b.name or "")
  end)
  local maxRows = math.max(1, configNumber(cfg, { "MaxBoardEntries", "maxBoardEntries" }, 5))
  if #rows == 0 then
    return { key == "bounty" and "Сейчас нет активных целей." or "Топ охотников пока пуст." }
  end
  local out = { key == "bounty" and "Активные цели:" or "Топ охотников:" }
  for i = 1, math.min(#rows, maxRows) do
    local entry = rows[i]
    local displayName = tostring(entry.name or "")
    if key == "bounty" then
      table.insert(out, tostring(i) .. ". " .. displayName .. " - серия: " .. tostring(entry.current or 0))
    else
      table.insert(out, tostring(i) .. ". " .. displayName ..
        " - лучшая: " .. tostring(entry.best or 0) ..
        ", убийств: " .. tostring(entry.kills or 0) ..
        ", смертей: " .. tostring(entry.deaths or 0))
    end
  end
  return out
end


local function vip(ctx,steam,now)
  if not account(steam) then return nil end
  now=now or os.time()
  local cfg=ctx.config("vip-system")
  if not get(cfg,"Enabled",false) then return nil end
  local expiry,active=0,nil
  for _,member in ipairs(get(cfg,"Members",{})) do
    if pick(member,{"SteamId","steamId","SteamID","steamID"})==steam and vipObjectActive(member,now) then
      local untilEpoch=vipEpochField(member,{"ExpiresAt","expiresAt","ExpiresAtUtc","expiresAtUtc","Until","until"})
      if untilEpoch>expiry then expiry,active=untilEpoch,member end
    end
  end
  if expiry>now then return expiry,get(get(cfg,"Features",{}),"HomeSystem",{}),active,cfg end
end

local function feature(ctx,p,key)
  local _,_,active,cfg=vip(ctx,p.steam)
  if not active then return {} end
  local options=get(get(cfg,"Features",{}),key,{})
  if get(options,"Enabled",false) then return options end
  return {}
end

local capabilities={
  ["welcome-pack.vip"]="WelcomePack",["daily-pack.vip"]="DailyPack",
  ["battlepass.vip"]="Battlepass",["vehicle-rental.vip"]="VehicleRental",
  ["sethome.vip"]="HomeSystem",["sector-scan.vip"]="SectorScan",
}
local function permission(ctx,p,required)
  if type(required)~="string" then return false end
  required=vipTrim(required):lower()
  if required=="" then return true end
  local _,_,active,cfg=vip(ctx,p.steam)
  if not active then return false end
  if permissionListHas(get(active,"Permissions",{}),required)
     or permissionListHas(get(cfg,"BasePermissions",{}),required) then return true end
  local tier=vipTrim(get(active,"Tier",get(cfg,"DefaultTier","vip")))
  local byTier=get(cfg,"TierPermissions",{})
  local grants=byTier[tier] or byTier[tier:lower()] or {}
  if permissionListHas(grants.Permissions or grants.permissions or grants,required) then return true end
  local key=capabilities[required]
  return key~=nil and get(get(get(cfg,"Features",{}),key,{}),"Enabled",false)
end

local function position(x,y,z)
  num(x,-768000,768000)
  num(y,-768000,768000)
  num(z,0,150000)
  assert(x~=0 or y~=0 or z~=0)
end

local function validName(name)
  return type(name)=="string" and #name>0 and #name<=40 and not name:find("[%z\1-\31\127/!]")
      and utf8.len(name)~=nil
end

-- Two alternating files per record. Never truncate the last verified
-- version. Refuse an unreadable or damaged slot, including interrupted writes.
local function slots(ctx,prefix,owner,limit,state,validate)
  state.owner,state.revision=owner,0
  local function path(i) return prefix..tostring(i%2)..".json" end
  local function read(i)
    local f,_,err=io.open(path(i),"rb")
    if not f then assert(err==2);return nil end
    local raw=f:read(limit+1)
    assert(f:close() and raw and #raw<=limit)
    return raw
  end
  for i=0,1 do
    local raw=read(i)
    if raw then
      local item=ctx.json.decode(raw,limit)
      assert(item.owner==owner and math.type(item.revision)=="integer" and item.revision>0 and
             item.revision<1000000000 and item.revision%2==i)
      validate(item)
      if item.revision>state.revision then state=item end
    end
  end
  local function save()
    validate(state)
    state.revision=state.revision+1
    local raw=ctx.json.encode(state)
    assert(#raw<=limit)
    local f=assert(io.open(path(state.revision),"wb"))
    local ok=f:write(raw)
    assert(f:close() and ok and read(state.revision)==raw)
  end
  return state,save
end

local function store(ctx,steam,kind,state,validate)
  assert(account(steam) and (kind=="homes" or kind=="messages" or kind=="stats"))
  return slots(ctx,"../../Saved/ScumNeDjin/"..kind.."-"..steam.."-",steam,32768,state,validate)
end

local function record(ctx,steam)
  return store(ctx,steam,"homes",{homes={},homeAt=0,travelAt=0},function(item)
    num(item.homeAt,0,253402300799)
    num(item.travelAt,0,253402300799)
    local names={}
    assert(type(item.homes)=="table" and item.homes~=ctx.json.null and #item.homes<=100)
    for k,home in pairs(item.homes) do
      assert(math.type(k)=="integer" and k>0 and k<=#item.homes and validName(home.label))
      assert(not names[lower(home.label)])
      names[lower(home.label)]=true
      position(home.x,home.y,home.z)
    end
  end)
end

local function limited(list)
  table.sort(list)
  local line=""
  for _,label in ipairs(list) do
    if #line+#label>155 then return line.." …" end
    line=line..(line=="" and "" or ", ")..label
  end
  return line
end

-- The four trader codes are eligible for the VIP benefit. A host's custom
-- route does not inherit it and a deleted trader is never silently restored.
local traders={a0=true,b4=true,c2=true,z3=true}
local function travel(ctx,cfg,p,label,raw)
  local parsed=routes.parse(raw or ctx.json.encode(cfg))
  if not parsed then return nil,"Ошибка в настройках маршрутов. Деньги не списаны." end
  local benefits=feature(ctx,p,"FastTravel")
  local discount=num(get(benefits,"DiscountPercent",0),0,100)
  assert(math.type(discount)=="integer")
  local list,alias={},lower(label)
  local minZ=num(configNumber(cfg,{"MinArrivalZ","minArrivalZ","SafeArrivalZ","safeArrivalZ"},12000),0,150000)
  for key,route in pairs(parsed) do
    assert(plain(key,64) and not key:find("[/!]") and plain(route.name,512))
    route.price=num(route.price or 0,0,1000000000)
    local low,high=math.huge,0
    for _,point in ipairs(route.positions) do
      position(point.x,point.y,point.z)
      local fare=fastTravelFareForInfo(cfg,p,{x=point.x,y=point.y,price=route.price})
      if traders[key] and discount>0 and fare>0 then
        fare=discount==100 and 0 or math.max(1,math.floor((fare*(100.0-discount)+50)/100))
      end
      low,high=math.min(low,fare),math.max(high,fare)
    end
    local price=low==high and tostring(low) or (low.."–"..high)
    local mode=route.selectionMode=="random" and (" · случайная точка из "..#route.positions) or ""
    list[#list+1]=clipped(key.." ("..price..")"..mode.." · "..route.name,220)
  end
  if label=="" then
    table.sort(list)
    if #list==0 then return nil,"Маршруты не заданы.",true end
    if #list==1 then return nil,list[1],true end
    while #list>40 do list[#list]=nil;list[40]="Остальные маршруты не показаны." end
    return nil,list,true
  end
  local found=parsed[alias]
  if not found then return nil,"Такого маршрута нет." end
  -- A rounded zero never authorizes bypassing a charge.
  if not (traders[alias] and discount==100) and (found.price~=0 or configNumber(cfg,{"FixedFare","fixedFare","TravelCost","travelCost","Amount","amount"},0)~=0
     or configNumber(cfg,{"RatePerMeter","ratePerMeter"},0.5)~=0) then
    return nil,"Платный проезд недоступен. Деньги не списаны."
  end
  found.label,found.minZ=alias,minZ
  found.signature=ctx.json.encode(found)
  return found
end

local function move(ctx,p,req,state,save,cfg,home,dest,now)
  local safety=ctx.config("bridge-safety")
  if not get(safety,"Enabled",true) or not get(safety,"EnableDirectTeleport",false) then
    return "Телепорт отключён."
  end
  local timer=home and "homeAt" or "travelAt"
  local minutes=home and configNumber(cfg,{"TeleportCooldownMinutes","teleportCooldownMinutes","cooldownMinutes"},0)
                     or get(cfg,"TransferCooldownMinutes",60)
  local cooldown=num(minutes,0,525600)*60
  if home then
    local reduction=num(get(feature(ctx,p,"HomeSystem"),"CooldownReductionMinutes",0),0,2147483647)
    assert(math.type(reduction)=="integer")
    cooldown=math.max(0,cooldown-reduction*60)
  end
  local remaining=state[timer]+cooldown-now
  if remaining>0 then return "Подождите "..math.ceil(remaining).." сек." end
  local delay=num(get(cfg,"TeleportDelaySeconds",home and 0 or 5),0,600)
  local window=home and 30 or num(get(cfg,"TravelConfirmationSeconds",90),1,3600)
  local distance=num(get(cfg,"CancelMoveDistance",150),0,100000)
  local radius=num(get(cfg,"SuccessArrivalDistance",home and 600 or 1500),0,100000)
  local key=p.steam
  local prior=pending[key]
  for id,v in pairs(pending) do if v.untilAt<now then pending[id]=nil end end
  pending[key]=nil
  if not home then
    -- One draw per admitted request. A confirmation reuses its index, even
    -- if it arrives early. Cancel explicitly when the route has changed.
    local confirmed=prior and now<=prior.untilAt and prior.timer==timer
      and prior.runtime==p.runtimeKey and prior.label==dest.label
    if confirmed and (prior.signature~=dest.signature or prior.delay~=delay) then
      return "Маршрут изменился. Переход отменён."
    end
    dest=assert(routes.choose(dest,confirmed and function() return prior.index end or nil))
    dest.z=math.max(dest.z,dest.minZ)
    position(dest.x,dest.y,dest.z)
  end
  if delay>0 then
    if not prior or now>prior.untilAt or prior.timer~=timer or prior.runtime~=p.runtimeKey or
       prior.label~=dest.label or prior.delay~=delay or prior.x~=dest.x or prior.y~=dest.y or prior.z~=dest.z then
      pending[key]={timer=timer,runtime=p.runtimeKey,label=dest.label,index=dest.destinationIndex,
                    signature=dest.signature,delay=delay,ready=now+delay,
                    untilAt=now+delay+window,x=dest.x,y=dest.y,z=dest.z,sx=p.x,sy=p.y,sz=p.z}
      return "Стойте на месте. Повторите команду через "..math.ceil(delay).." сек."
    end
    if distance2d(prior.sx,prior.sy,p.x,p.y)^2+(prior.sz-p.z)^2>distance^2 then
      return "Вы сдвинулись. Переход отменён."
    end
    if now<prior.ready then
      pending[key]=prior
      return "Подождите "..math.ceil(prior.ready-now).." сек."
    end
  end
  -- Reserve the cooldown before dispatch. Restore it only on a definite refusal.
  local old=state[timer]
  state[timer]=now
  save()
  local ok,reply=pcall(ctx.move,{createdUtc=req.createdUtc,timeoutMs=req.timeoutMs,command="teleport_player",
    args={steamId=p.steam,runtimeKey=p.runtimeKey,profileId=ctx.profile(p),requireLocation=true,
          requireSteam=true,x=dest.x,y=dest.y,z=dest.z}})
  if ok and type(reply)=="table" then
    if reply.ok==false and reply.outcome=="not_dispatched" then
      state[timer]=old
      save()
      return "Телепорт отклонён."
    end
    local point=reply.data
    if reply.ok==true and type(point)=="table" and point.route=="pawn" and
       type(point.x)=="number" and type(point.y)=="number" and type(point.z)=="number" and
       math.abs(point.x-dest.x)<=5 and math.abs(point.y-dest.y)<=5 and
       distance2d(point.x,point.y,dest.x,dest.y)<=radius and math.abs(point.z-dest.z)<=5 then
      return "Координаты проверены: "..dest.label,true
    end
  end
  return "Прибытие не подтверждено. Проверьте позицию.",false,"uncertain"
end

-- Resolve a private address exactly. A partial name, duplicate account or
-- duplicate visible name must never pick the first connected player.
local replies,privateState={},{}
local function exactPlayer(rows,target)
  local byID=account(target)
  if not byID and target:match("^%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d$") then return nil end
  local selected,ids={},{}
  for _,row in ipairs(rows) do
    local match=byID and row.steam==target
    if not byID and row.name and lower(row.name)==lower(target) then match=true end
    if match then selected[#selected+1]=row end
    if account(row.steam) then ids[row.steam]=(ids[row.steam] or 0)+1 end
  end
  if #selected~=1 then return nil end
  local other=selected[1]
  if ids[other.steam]~=1 or not plain(other.runtimeKey,128) then return nil end
  return other
end

local function displayName(p)
  if not plain(p.name,128) then return "Игрок" end
  return clipped(p.name:gsub("[%[%]<>]",""),42)
end

local function pmRecord(ctx,steam,log)
  if not log then
    local state=privateState[steam] or {history={},lastAt=0}
    return state,function() privateState[steam]=state end
  end
  return store(ctx,steam,"messages",{history={},lastAt=0},function(state)
    num(state.lastAt,0,253402300799)
    assert(type(state.history)=="table" and state.history~=ctx.json.null and #state.history<=24)
    for i,line in pairs(state.history) do
      assert(math.type(i)=="integer" and i>=1 and i<=#state.history and plain(line,220))
    end
  end)
end

local function privateMessage(ctx,p,action,arg,now)
  local cfg=ctx.config("private-messages")
  if not get(cfg,"Enabled",false) then return "Личные сообщения отключены." end
  if get(cfg,"UsePermission",false) and not permission(ctx,p,get(cfg,"AllowPermission","pm.use")) then
    return "Нет прав на личные сообщения."
  end
  local log,history=get(cfg,"EnableLogging",true),get(cfg,"EnableHistory",true)
  local sender,saveSender=pmRecord(ctx,p.steam,log)
  if action=="PrivateMessageHistory" then
    if not history then return "История личных сообщений отключена." end
    if arg~="" and not arg:match("^%d%d?$") then return "Укажите число сообщений от 1 до 10." end
    local count=tonumber(arg) or 5
    if count<1 or count>10 then return "Укажите число сообщений от 1 до 10." end
    local lines={}
    for i=math.max(1,#sender.history-count+1),#sender.history do lines[#lines+1]=sender.history[i] end
    return #lines==0 and "История личных сообщений пуста." or lines,true
  end
  local target,body
  if action=="Reply" then
    target,body=replies[p.steam],arg
    if not target then return "Некому ответить." end
  elseif arg:sub(1,1)=='"' then target,body=arg:match('^"([^"]+)"[ \t]+(.+)$')
  else target,body=arg:match("^([^ \t]+)[ \t]+(.+)$") end
  if not plain(body,150) or not plain(target,128) then
    return "Укажите полное имя или Steam ID и текст до 150 байт. Имена с пробелами заключайте в кавычки."
  end
  local cooldown=get(cfg,"UseCooldown",true) and num(get(cfg,"CooldownTimeSeconds",3),0,86400) or 0
  local remaining=sender.lastAt+cooldown-now
  if remaining>0 then return "Подождите "..math.ceil(remaining).." сек." end
  if not ctx.rows or not ctx.deliver then return "Личный канал недоступен." end
  local other=exactPlayer(ctx.rows,target)
  if not other then return "Нет единственного адресата в сети. Проверьте Steam ID." end
  if other.steam==p.steam then return "Выберите другого игрока." end
  local incoming="[PM] "..displayName(p)..": "..body
  local echo="[PM → "..displayName(other).."] "..body
  local recipient,saveRecipient=pmRecord(ctx,other.steam,log)
  -- The only delivery attempt addresses a freshly resolved live player.
  local accepted=ctx.deliver(other,incoming)
  if type(accepted)~="table" or accepted.ok~=true then
    if type(accepted)=="table" and accepted.outcome=="not_dispatched" then return "Отправка отклонена." end
    return "Отправка не подтверждена. Не повторяйте её автоматически.",false,"uncertain"
  end
  replies[p.steam],replies[other.steam]=other.steam,p.steam
  sender.lastAt=now
  if history or log then
    local stamp=os.date("!%H:%M UTC ",now)
    local function remember(state,line)
      state.history[#state.history+1]=stamp..line
      if #state.history>24 then table.remove(state.history,1) end
    end
    remember(sender,echo)
    remember(recipient,incoming)
  end
  local savedSender=pcall(saveSender)
  local savedOther=pcall(saveRecipient)
  if not savedSender or not savedOther then
    return "Сообщение передано игре, запись истории не подтверждена. Не повторяйте отправку.",false,"uncertain"
  end
  return echo,true
end

local scanTimes={}
local function render(template,values)
  assert(plain(template,512))
  return clipped((template:gsub("{([%w_]+)}",function(key) return values[key] end)),220)
end
local function scan(ctx,p,label,now)
  local cfg=ctx.config("sector-scan")
  if not get(cfg,"Enabled",false) then return "Сканирование отключено." end
  if not permission(ctx,p,get(cfg,"RequiredPermission","")) then return "Нет прав на сканирование." end
  local benefits=feature(ctx,p,"SectorScan")
  local cooldown=num(get(benefits,"CooldownSeconds",get(cfg,"CooldownSeconds",120)),0,604800)
  local remaining=(scanTimes[p.steam] or 0)+cooldown-now
  if remaining>0 then
    return render(get(cfg,"CooldownMessage","Подождите {seconds} сек."),{seconds=math.ceil(remaining)})
  end
  local wanted=normalizeSectorCode(label)
  if label~="" and (wanted=="" or not label:match("^[a-zA-Z]%s*%-?%s*%d$")) then
    return "Укажите квадрат карты, например B2."
  end
  if not ctx.rows or #ctx.rows==0 or not ctx.location(p) and wanted=="" then
    return "Для сканирования нужен полный список игроков и координаты."
  end
  if wanted=="" then wanted=sectorFromCoordinates(p.x,p.y) end
  local cost=num(get(cfg,"ScanCost",1000),0,1000000000)
  cost=num(get(benefits,"ScanCost",get(benefits,"Price",cost)),0,1000000000)
  if cost>0 and not get(benefits,"Free",false) then
    return "Нет подтверждённого способа оплаты. Сканирование не проводилось, деньги не списаны."
  end
  local includeSelf,includeNames=get(cfg,"IncludeSelf",true),get(cfg,"IncludePlayerNames",true)
  local max=math.floor(num(get(cfg,"MaxListedNames",5),0,100))
  local count,names,seen=0,{},{}
  for _,row in ipairs(ctx.rows) do
    if not ctx.location(row) or not plain(row.runtimeKey,128) or seen[row.runtimeKey] then
      return "Не все позиции подтверждены. Сканирование отменено."
    end
    seen[row.runtimeKey]=true
    if (includeSelf or row.runtimeKey~=p.runtimeKey and row.steam~=p.steam)
       and sectorFromCoordinates(row.x,row.y)==wanted then
      count=count+1
      if includeNames and #names<max then names[#names+1]=displayName(row) end
    end
  end
  if not seen[p.runtimeKey] then return "Позиция игрока больше не подтверждена." end
  local template=count==0 and get(cfg,"EmptyMessage","Квадрат {sector} пуст.")
    or get(cfg,"SuccessMessage","Квадрат {sector}, игроков {count}. {names}")
  local line=render(template,{sector=wanted,count=count,names=limited(names),cost=0})
  scanTimes[p.steam]=now
  return line,true
end

local previous,statsTimes={},{}
local function stats(ctx,id)
  local initial={kills=0,deaths=0,zombies=0,animals=0,seconds=0,events={}}
  return store(ctx,id,"stats",initial,function(item)
    for _,field in ipairs({"kills","deaths","zombies","animals","seconds"}) do
      assert(math.type(item[field])=="integer" and item[field]>=0 and item[field]<1000000000000)
    end
    assert(type(item.events)=="table" and item.events~=ctx.json.null and #item.events<=48)
    for _,event in ipairs(item.events) do assert(plain(event,256)) end
  end)
end

local function recordKill(ctx,event)
  if not get(ctx.config("player-stats"),"Enabled",false) or type(event)~="table"
      or not plain(event.timestampUtc,48) then return false end
  local killer,victim=event.killerSteamId,event.victimSteamId
  local victimId=event.victimUserId or ""
  local kind
  if account(victim) then
    if account(killer) and killer~=victim then kind="kills" end
  elseif account(killer) and (victim==nil or victim=="") and
    (victimId=="NPC" or victimId=="0" or victimId=="") then
    local name=lower(event.victimName or "")
    for _,term in ipairs({"puppet","zombie","razor","brenner","зомби","марионет"}) do
      if name:find(term,1,true) then kind="zombies";break end
    end
    if not kind then
      for _,term in ipairs({"animal","bear","wolf","boar","deer","goat","chicken","donkey","horse",
          "cow","pig","sheep","медвед","волк","кабан","олень","коз","кур","лошад","коров","свин","овец"}) do
        if name:find(term,1,true) then kind="animals";break end
      end
    end
  end
  if not kind and not account(victim) then return false end
  -- Text and JSON describe the same player death even when the weapon name
  -- differs. Keep the final delimiter to match prior weapon-bearing records.
  local playerDeath=account(victim)
  local stamp=table.concat({event.timestampUtc,account(killer) and killer or "",
      playerDeath and victim or clipped(event.victimName or "",60),
      playerDeath and "" or clipped(event.weapon or "",60)},"|")
  if not plain(stamp,256) then return false end
  local function bump(id,key)
    local state,save=stats(ctx,id)
    for _,seen in ipairs(state.events) do
      if seen==stamp or playerDeath and seen:sub(1,#stamp)==stamp then return false end
    end
    state.events[#state.events+1]=stamp
    if #state.events>48 then table.remove(state.events,1) end
    state[key]=state[key]+1
    save()
    return true
  end
  local changed=false
  if kind then changed=bump(killer,kind) end
  if account(victim) then changed=bump(victim,"deaths") or changed end
  return changed
end

local function sample(ctx,rows,now)
  local cfg=ctx.config("player-stats")
  if not get(cfg,"Enabled",false) then previous={};return 0 end
  local gap=num(get(cfg,"MaxPlaytimeGapSeconds",180),1,86400)
  local seen={}
  for _,row in ipairs(rows) do
    if account(row.steam) and plain(row.runtimeKey,128) then
      if seen[row.steam]~=nil then seen[row.steam]=false
      else seen[row.steam]={at=now,key=row.runtimeKey} end
    end
  end
  local prior=previous
  previous=seen
  local changed=0
  for id,session in pairs(seen) do
    local old=prior[id]
    if session and old and old.key==session.key and now>old.at and now-old.at<=gap then
      local ok=pcall(function()
        local state,save=stats(ctx,id)
        state.seconds=state.seconds+(now-old.at)
        save()
      end)
      if ok then changed=changed+1 end
    end
  end
  return changed
end

local function getStats(ctx,p)
  local cfg=ctx.config("player-stats")
  if not get(cfg,"Enabled",false) then return nil end
  local state=stats(ctx,p.steam)
  return {kills=state.kills,deaths=state.deaths,zombies=state.zombies,animals=state.animals,
    seconds=state.seconds,observed=state.revision>0}
end

local function statsLines(ctx,p,now)
  local cfg=ctx.config("player-stats")
  local en=ctx.language=="en"
  if not get(cfg,"Enabled",false) then return en and "Statistics are disabled." or "Статистика отключена." end
  local remaining=(statsTimes[p.steam] or 0)+num(get(cfg,"CommandCooldownSeconds",5),0,86400)-now
  if remaining>0 then
    return en and ("Wait "..math.ceil(remaining).." sec.") or ("Подождите "..math.ceil(remaining).." сек.")
  end
  local state=getStats(ctx,p)
  if not state or not state.observed then
    return en and "No confirmed statistics yet." or "Подтверждённой статистики пока нет."
  end
  local _,_,active=vip(ctx,p.steam,now)
  local tier=active and get(active,"Tier","VIP") or (en and "none" or "нет")
  assert(plain(tier,64))
  ctx.lineDelay=math.min(1000,math.max(80,math.floor(get(cfg,"LineDelayMs",140))))
  statsTimes[p.steam]=now
  if en then
    return {"Server log. Players: "..state.kills..", zombies: "..state.zombies..
      ", animals: "..state.animals..", deaths: "..state.deaths..".",
      "Time played: "..math.floor(state.seconds/3600).." h "..math.floor(state.seconds/60%60)..
      " min. VIP: "..tier.."."},true
  end
  return {"По журналу сервера. Игроки — "..state.kills..", зомби — "..state.zombies..
      ", животные — "..state.animals..", смерти — "..state.deaths..".",
    "Время в игре — "..math.floor(state.seconds/3600).." ч "..math.floor(state.seconds/60%60)..
      " мин. VIP — "..tier.."."},true
end

-- One local transaction covers both sides of the kill. The board keeps no
-- player objects or chat input. Buckets keep each object within codec limits.
local ledger,commit
local function bountyName(name)
  if not plain(name,128) or name:find("%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d") then return "Игрок" end
  local value=displayName({name=name})
  if not plain(value,42) then return "Игрок" end
  return value
end
local function checkLedger(state,null)
  assert(type(state.players)=="table" and state.players~=null)
  for group,bucket in pairs(state.players) do
    assert(type(group)=="string" and group:match("^%d%d$") and type(bucket)=="table" and bucket~=null)
    local count=0
    for steam,row in pairs(bucket) do
      count=count+1
      assert(count<=4096 and account(steam) and steam:sub(-2)==group and row.name==bountyName(row.name))
      for _,k in ipairs({"kills","deaths","current","best","lastDeath"}) do
        assert(math.type(row[k])=="integer" and row[k]>=0 and row[k]<1000000000000)
      end
      assert(row.current<=row.best and row.best<=row.kills)
    end
  end
end
local function bountyLedger(ctx)
  if not ledger then
    local codec=ctx.json
    ledger,commit=slots({json=codec},"../../Saved/ScumNeDjin/bounty-hunt-","bounty-hunt",
                        4194304,{players={}},function(data) checkLedger(data,codec.null) end)
  end
  return ledger.players
end
local function bountySettings(ctx)
  local cfg=ctx.config("bounty-hunt")
  if not get(cfg,"Enabled",false) then return nil end
  for key,fallback in pairs({BroadcastThreshold=3,HeroThreshold=5,MaxBoardEntries=5}) do
    local n=get(cfg,key,fallback)
    assert(n%1==0 and n>=1 and n<=1000000000)
  end
  return cfg
end
local function recordBounty(ctx,event)
  local cfg=bountySettings(ctx)
  if not cfg or type(event)~="table" or not account(event.victimSteamId)
      or type(event.timestampUtc)~="string" or not event.timestampUtc:match("^%d%d%d%d%-.+Z$") then return end
  local killer,victim=event.killerSteamId,event.victimSteamId
  if killer and killer~="" and not account(killer) then return end
  if event.victimUserId and event.victimUserId~=victim then return end
  if account(killer) and event.killerUserId and event.killerUserId~=killer then return end
  local when=utcValue(event.timestampUtc)
  local players=bountyLedger(ctx)
  local function entry(id,name)
    local old=(players[id:sub(-2)] or {})[id] or {}
    return {name=bountyName(name),current=old.current or 0,best=old.best or 0,
            kills=old.kills or 0,deaths=old.deaths or 0,lastDeath=old.lastDeath or 0}
  end
  local function put(id,row)
    local group=id:sub(-2)
    players[group]=players[group] or {}
    players[group][id]=row
  end
  -- The log may contain a text and a JSON record of the same death, with
  -- different weapon labels. The victim's timestamp survives reloads.
  local target=entry(victim,event.victimName)
  if when<=target.lastDeath then return end
  target.lastDeath=when
  local notices={}
  if account(killer) and killer~=victim then
    local hunter=entry(killer,event.killerName)
    advanceSeries(cfg,hunter,target,function(text)
      if plain(text,220) then notices[#notices+1]=text end
    end)
    put(killer,hunter)
  else
    target.deaths=target.deaths+1
    target.current=0
  end
  put(victim,target)
  if not pcall(commit) then
    ledger,commit=nil,nil
    error("Unable to persist series")
  end
  return notices
end
local function bountyLines(ctx,p,action)
  local cfg=bountySettings(ctx)
  if not cfg then return "Охота на игроков отключена." end
  local players=bountyLedger(ctx)
  local own=(players[p.steam:sub(-2)] or {})[p.steam]
  local entries={}
  if action~="Streak" then
    for _,bucket in pairs(players) do
      for _,row in pairs(bucket) do entries[#entries+1]=row end
    end
  end
  local opts={BroadcastThreshold=get(cfg,"BroadcastThreshold",3),MaxBoardEntries=math.min(38,get(cfg,"MaxBoardEntries",5))}
  local lines=renderSeries(opts,action:lower(),entries,own)
  if action=="Bounty" and get(cfg,"LeaderKillRewardMode","None"):lower()~="none" then
    lines[#lines+1]="Денежные награды недоступны. Учитываются только серии."
  end
  return lines,true
end


-- Production main.lua 8db1077d, configuredRentalVehicles, vipRentalVehicleForInfo
-- and rentalTaxBreakdown. This path has no ledger, spawn or payment operations.
local function rentalCatalog(ctx,p,now,cfg)
  local _,_,member,settings=vip(ctx,p.steam,now)
  local benefit
  if member then
    benefit=pick(get(settings,"Features",{}),{"VehicleRental","vehicleRental","vehicle-rental"})
    if benefit then
      assert(type(benefit)=="table" and benefit~=(ctx.json and ctx.json.null))
      if not get(benefit,"Enabled",true) then benefit=nil end
    end
  end
  local function value(t,key,fallback)
    local v=get(t,key,fallback)
    return assert(math.tointeger(num(v,0,1000000000)))
  end
  local function minutes(t,key,fallback)
    local v=configNumber(t,{key.."Minutes",lower(key).."Minutes",
      key.."RentalMinutes",lower(key).."RentalMinutes"},fallback)
    if v then return math.max(1,math.floor(v)) end
  end
  local min=minutes(cfg,"Min",10)
  local max=math.max(min,minutes(cfg,"Max",60))
  local default=minutes(cfg,"Default",10)
  local vipDefault=benefit and minutes(benefit,"Default")
  local vipMax=benefit and minutes(benefit,"Max")
  local discount=benefit and math.min(100,num(get(benefit,"DiscountPercent",0),0,1000000000)) or 0
  local factor=(100-discount)/100
  local penalties=get(cfg,"ChargePenaltyOnMissingVehicle",true)
  local penalty=value(cfg,"DefaultMissingVehiclePenalty",
    value(cfg,"MissingVehiclePenalty",value(cfg,"SoldVehiclePenalty",0)))
  local standard=pick(cfg,{"Vehicles","vehicles"})
  local exclusive=pick(cfg,{"VipVehicles","vipVehicles","VIPVehicles"})
  -- An empty list or a VIP-only catalogue must not restore default models.
  if standard==nil and exclusive==nil then
    standard={
      {Alias="rager",DisplayName="Rager",AssetName="BPC_Rager",InitialCharge=5000,PricePer10Minutes=15000},
      {Alias="wolfswagen",DisplayName="WolfsWagen",AssetName="BPC_WolfsWagen",InitialCharge=4000,PricePer10Minutes=12000},
      {Alias="laika",DisplayName="Laika",AssetName="BPC_Laika",InitialCharge=4000,PricePer10Minutes=8000}
    }
  end
  local byName,byAsset={},{}
  local function add(rows,vipOnly)
    if rows==nil then return end
    assert(type(rows)=="table" and rows~=(ctx.json and ctx.json.null))
    for k in pairs(rows) do assert(type(k)=="number" and k>=1 and k<=#rows and k%1==0) end
    for i=1,#rows do
      local row=rows[i]
      local alias,asset=get(row,"Alias",""),get(row,"AssetName","")
      assert(plain(alias,48) and not alias:find("[ /!]") and plain(asset,256))
      alias,asset=lower(alias),lower(asset)
      local display=get(row,"DisplayName",alias)
      assert(plain(display,256))
      local first=math.max(1,value(row,"MinMinutes",min))
      local last=math.max(first,vipMax or value(row,"MaxMinutes",max))
      local initial=math.floor(value(row,"InitialCharge",0)*factor+0.5)
      -- Round the discounted ten-minute amount before truncating to a minute.
      local price=math.floor(value(row,"PricePer10Minutes",0)*factor+0.5)
      if byName[alias] then byAsset[byName[alias].asset]=nil end
      if byAsset[asset] then byName[byAsset[asset]]=nil end
      byAsset[asset]=alias
      byName[alias]={alias=alias,asset=asset,display=display,initial=initial,rate=price//10,
        min=first,max=last,default=vipDefault or value(row,"DefaultMinutes",default),
        penalty=penalties and value(row,"MissingVehiclePenalty",value(row,"SoldVehiclePenalty",penalty)) or 0,
        vip=benefit~=nil,vipOnly=vipOnly}
    end
  end
  add(standard,false)
  if benefit then add(exclusive,true) end
  return byName,discount
end

local function rental(ctx,p,arg,now)
  local en=ctx.language=="en"
  local cfg=ctx.config("vehicle-rental")
  if not get(cfg,"Enabled",false) then
    return en and "Vehicle rental is disabled." or "Аренда транспорта отключена."
  end
  local ok,vehicles,discount=pcall(rentalCatalog,ctx,p,now,cfg)
  if not ok then
    return en and "Check vehicle rental settings." or "Проверьте настройки аренды транспорта."
  end
  local notice=en and "Quote only. No vehicle or charge." or "Только расчёт. Без выдачи и списаний."
  local usage=en and "Use list or price <model> [minutes]." or "Используйте list или price <модель> [мин]."
  local words={}
  for word in lower(arg):gmatch("[^ \t]+") do words[#words+1]=word end
  local action=words[1]
  if action=="time" or action=="status" or action=="return" or action=="extend" then
    return notice.." "..usage
  end
  local function terms(v)
    local detail=("$%d + $%d"):format(v.initial,v.rate)..(en and "/min after 10 min" or "/мин после 10 мин")
    if v.penalty>0 then detail=detail..(en and " | loss $" or " | штраф $")..v.penalty end
    if v.vip then
      local tag=v.vipOnly and (en and "VIP only" or "только VIP") or "VIP"
      detail=detail.." | "..tag..(discount>0 and (" -"..discount.."%") or "")
    end
    return detail
  end
  if not action or action=="list" or (action=="price" and not words[2]) then
    local page=words[2] or "1"
    if words[3] or not page:match("^[1-9]%d*$") or #page>6 then return usage end
    page=tonumber(page)
    local rows={}
    for _,v in pairs(vehicles) do rows[#rows+1]=v end
    if #rows==0 then return en and "No vehicles available." or "Доступных моделей нет." end
    table.sort(rows,function(a,b)
      if a.display==b.display then return a.alias<b.alias end
      return a.display<b.display
    end)
    local pages=math.ceil(#rows/6)
    if page>pages then return en and "Page not found." or "Такой страницы нет." end
    local lines={notice.." "..usage.." "..page.."/"..pages..(page<pages and (" | list "..(page+1)) or "")}
    for i=6*(page-1)+1,math.min(6*page,#rows) do
      local v=rows[i]
      local tail=" ["..v.alias.."] | "..terms(v).." | "..v.min.."–"..v.max..(en and " min" or " мин")
      lines[#lines+1]=clipped(v.display,220-#tail)..tail
    end
    return lines,true
  end
  if action=="price" then table.remove(words,1) end
  local alias,duration=words[1],words[2]
  if words[3] or (duration and (#duration>10 or not duration:match("^%d+$"))) then return usage end
  local v=vehicles[alias]
  if not v and alias=="wolfswaggen" then v=vehicles.wolfswagen end
  if not v and alias=="wolfswagen" then v=vehicles.wolfswaggen end
  if not v then return en and "Unknown or unavailable model. Use list." or "Модель недоступна. Проверьте list." end
  local minutes=math.min(v.max,math.max(v.min,tonumber(duration) or v.default))
  local total=v.initial+math.max(0,minutes-10)*v.rate
  local tail=" | "..minutes..(en and " min" or " мин").." | $"..total..". "..notice
  return {clipped(v.display,220-#tail)..tail,terms(v)},true
end

local defaults={SetHome={"sethome"},Home={"home"},Homes={"homes"},DeleteHome={"delhome"},
                FastTravel={"travel"},Rent={"rent"},Vip={"vip"},PrivateMessage={"pm"},Reply={"reply","r"},
                Streak={"streak"},Bounty={"bounty"},HunterTop={"huntertop"},
                PrivateMessageHistory={"pmhistory"},SectorScan={"scan"},Stats={"stats"}}
local auxiliary={Help={"help"},Info={"info"},Hello={"hello"},Language={"lang","language"},
                 starter={"starter","welcomepack"},daily={"daily","dailypack","daily-pack"},
                 bp={"battlepass","bp"}}
local fields={
  SetHome={"SetHome","setHome","sethome"},DeleteHome={"DeleteHome","DelHome","deleteHome","delHome","delhome"},
  FastTravel={"Travel","FastTravel","travel","fastTravel"},Vip={"Vip","VIP","vip"},
  Rent={"Rent","Rental","VehicleRental","rent","rental","vehicleRental"},
  PrivateMessage={"PrivateMessage","Pm","PM","privateMessage","pm"},
  PrivateMessageHistory={"PrivateMessageHistory","PmHistory","PMHistory","privateMessageHistory","pmHistory","pmhistory"},
  SectorScan={"SectorScan","Scan","sectorScan","scan"},HunterTop={"HunterTop","hunterTop","huntertop"},
  Language={"Language","Lang","language","lang"},
  starter={"WelcomePack","Starter","welcomePack","starter"},daily={"DailyPack","Daily","dailyPack","daily"},
  bp={"Battlepass","BattlePass","Bp","BP","battlepass","battlePass","bp"}
}
local reserved={["/events"]=true,["/packreview"]=true,["/packgive"]=true,["/packconfirm"]=true,["/packcancel"]=true}
-- Resolve once per chat callback, across all command families. Never let a
-- duplicate alias turn a read-only request into a grant or a teleport.
local function resolve(cfg,word)
  if type(word)~="string" or not word:match("^[/!]") then return nil end
  local needle=lower(word)
  if reserved[needle] then return nil end
  if not get(cfg,"Enabled",false) then cfg={} end
  local bang=get(cfg,"IncludeBangAliases",true)
  local match,labels=nil,{}
  for _,group in ipairs({defaults,auxiliary}) do
    for name,words in pairs(group) do
      local function add(value)
        if type(value)~="string" then return end
        local token=value:gsub("[ \t\r\n]","")
        local prefix=token:sub(1,1)=="!" and "!" or "/"
        local body=token:gsub("^[/!]+","")
        if not plain(body,48) or body:find("[!/]") then return end
        body=lower(body)
        local direct=prefix..body
        if reserved[direct] then return end
        labels[name]=labels[name] or direct
        if direct==needle or (bang and prefix=="/" and "!"..body==needle) then
          if match and match~=name then match="Ambiguous" else match=name end
        end
      end
      for _,key in ipairs(fields[name] or {name,lower(name)}) do
        local raw=cfg[key]
        if type(raw)=="table" then
          for _,value in ipairs(raw) do add(value) end
        elseif type(raw)=="string" then
          for value in raw:gmatch("[^,; \t\r\n]+") do add(value) end
        end
      end
      if not labels[name] then for _,value in ipairs(words) do add(value) end end
    end
  end
  return match,labels
end

local function process(ctx,p,req,word,arg)
  local action=ctx.selection or resolve(ctx.config("command-aliases"),word)
  if action=="Ambiguous" then return "Это слово назначено нескольким командам. Проверьте настройки." end
  if not defaults[action] then return nil end
  local steam=p.steam
  if not account(steam)
      or type(p.runtimeKey)~="string" or p.runtimeKey=="" then return "Не подтверждён Steam ID." end
  local now=os.time()
  local label=vipTrim(arg)
  if action=="SectorScan" then return scan(ctx,p,label,now) end
  if action=="Rent" then return rental(ctx,p,label,now) end
  if action=="Stats" then return statsLines(ctx,p,now) end
  if action=="Streak" or action=="Bounty" or action=="HunterTop" then return bountyLines(ctx,p,action) end
  if action=="PrivateMessage" or action=="Reply" or action=="PrivateMessageHistory" then
    return privateMessage(ctx,p,action,label,now)
  end
  if action=="Vip" then
    if not get(ctx.config("vip-system"),"Enabled",false) then return "VIP отключён." end
    local expiry=vip(ctx,steam,now)
    return expiry and ("VIP активен. Осталось дней: "..math.ceil((expiry-now)/86400)) or "Активного VIP нет.",true
  end
  local home=action~="FastTravel"
  local cfg,raw=ctx.config(home and "home-system" or "fast-travel",not home)
  if not get(cfg,"Enabled",false) then return "Модуль отключён." end
  local state,save=record(ctx,steam)
  if action=="Homes" then
    local result={}
    for _,item in ipairs(state.homes) do result[#result+1]=item.label end
    return #result==0 and "У вас нет домов." or "Дома: "..limited(result),true
  end
  if action=="DeleteHome" then
    if not validName(label) then return "Укажите название дома." end
    for i,item in ipairs(state.homes) do
      if lower(item.label)==lower(label) then table.remove(state.homes,i);save();return "Дом удалён.",true end
    end
    return "Дом не найден."
  end
  if not ctx.location(p) then return "Позиция игрока не подтверждена." end
  local dest=homeByLabel(state.homes,label)
  if action=="SetHome" then
    if not validName(label) then return "Название дома должно занимать до 40 байт." end
    -- This build has no authoritative ownership lookup. An imported
    -- restriction must never be treated as permission to write a home.
    for _,key in ipairs({"RequireOwnSquadFlagZone","requireOwnSquadFlagZone",
                         "RequireOwnSquadFlagZoneForSetHome","requireOwnSquadFlagZoneForSetHome"}) do
      if cfg[key]~=nil and cfg[key]~=false then
        return "Не удалось подтвердить зону флага отряда. Дом не сохранён."
      end
    end
    position(p.x,p.y,p.z)
    local cap=num(get(cfg,"DefaultMaxHomes",2),0,100)
    local access=get(cfg,"VipPermission","sethome.vip")
    if access~="" and permission(ctx,p,access) then cap=num(get(cfg,"VipMaxHomes",cap),0,100) end
    local expiry,feature=vip(ctx,steam,now)
    if expiry and get(feature,"Enabled",false) then cap=num(get(feature,"MaxHomes",cap),0,100) end
    if not dest and #state.homes>=math.floor(cap) then return "Достигнут лимит домов." end
    if not dest then dest={}; state.homes[#state.homes+1]=dest end
    dest.label,dest.x,dest.y,dest.z=label,p.x,p.y,p.z
    save()
    return "Дом сохранён: "..label,true
  end
  if not home then
    local reason,listed
    dest,reason,listed=travel(ctx,cfg,p,label,raw)
    if not dest then return reason,listed end
  elseif not dest then
    return "Выберите дом из списка."
  end
  return move(ctx,p,req,state,save,cfg,home,dest,now)
end

local function invoke(...)
  local ok,text,success,outcome=pcall(process,...)
  if not ok then return "Операция не подтверждена. Проверьте настройки и файлы состояния.",false,"uncertain" end
  return text,success==true,outcome
end

local function chat(...)
  local text=invoke(...)
  return text
end

local function command(ctx,p,req)
  if req.command~="player_plugin_command" or type(req.args)~="table" or type(req.args.message)~="string" then return nil end
  if req.args.steamId~=p.steam or req.args.runtimeKey~=p.runtimeKey then return nil end
  local word,arg=req.args.message:match("^[ \t]*([^ \t]+)[ \t]*(.-)[ \t]*$")
  local text,success,outcome=invoke(ctx,p,req,word,arg)
  if text then
    return {ok=success,data={reply=text},message=type(text)=="table" and text[1] or text,gameplayOutcome="unverified",
            outcome=outcome or (success and "transport_completed" or "not_dispatched")}
  end
end

return {chat=chat,command=command,vip=vip,permission=permission,feature=feature,lower=lower,resolve=resolve,
        recordKill=recordKill,sample=sample,getStats=getStats,recordBounty=recordBounty}
