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
      if type(alias)~='string' or alias=='' or #alias>64 or alias:find('[%s%c]') then return nil,'invalid_alias' end
      alias=alias:lower(); if routes[alias] then return nil,'duplicate_alias' end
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
