-- Bounded JSON codec for shop configuration and append-only receipts.
local M={null={}}
function M.decode(s,maxBytes,spans)
 maxBytes=maxBytes or 262144
 assert(type(maxBytes)=='number' and maxBytes%1==0 and maxBytes>=1 and maxBytes<=4194304,'JSON size policy')
 assert(type(s)=='string' and #s<=maxBytes,'JSON size limit')
 assert(utf8.len(s),'invalid UTF-8')
 local p=1
 local function ws() local _,e=s:find('^[ \r\n\t]*',p); p=(e or p-1)+1 end
 local function str()
  assert(s:sub(p,p)=='"','expected string'); p=p+1; local out={}
  while p<=#s do
   local c=s:sub(p,p);p=p+1
   if c=='"' then return table.concat(out) end
   if c=='\\' then
    c=s:sub(p,p);p=p+1
    local esc={['"']='"',['\\']='\\',['/']='/',b='\b',f='\f',n='\n',r='\r',t='\t'}
    if c=='u' then
     local h=s:sub(p,p+3);assert(h:match('^%x%x%x%x$'),'unicode');p=p+4;local n=tonumber(h,16)
     if n>=0xD800 and n<=0xDBFF then
      assert(s:sub(p,p+1)=='\\u','surrogate');p=p+2;h=s:sub(p,p+3);assert(h:match('^%x%x%x%x$'),'unicode');p=p+4
      local lo=tonumber(h,16);assert(lo>=0xDC00 and lo<=0xDFFF,'surrogate');n=0x10000+(n-0xD800)*1024+lo-0xDC00
     else assert(n<0xDC00 or n>0xDFFF,'surrogate') end
     out[#out+1]=utf8.char(n)
    else assert(esc[c],'escape');out[#out+1]=esc[c] end
   else assert(c:byte()>=32,'control character');out[#out+1]=c end
  end
  error('unterminated string')
 end
 local value
 value=function(depth)
  assert(depth<=12,'depth');ws();local c=s:sub(p,p)
  if c=='"' then return str() end
  if c=='{' or c=='[' then
   -- Optional source ranges distinguish [] from {} and allow replacing
   -- just one array without re-encoding unrelated settings.
   local start=p
   p=p+1;ws();local t={};local seen={};local close=c=='{' and '}' or ']'
   if s:sub(p,p)==close then
    if spans then spans[t]={start,p} end
    p=p+1;return t
   end
   local count=0
   while true do
    count=count+1;assert(count<=4096,'entries');ws();local k=count
    if c=='{' then k=str();assert(not seen[k],'duplicate key');seen[k]=true;ws();assert(s:sub(p,p)==':','colon');p=p+1 end
    t[k]=value(depth+1);ws();local sep=s:sub(p,p);p=p+1
    if sep==close then
     if spans then spans[t]={start,p-1} end
     return t
    end
    assert(sep==',','separator')
   end
  end
  for word,v in pairs({['true']=true,['false']=false,['null']=M.null}) do
   if s:sub(p,p+#word-1)==word then p=p+#word;return v end
  end
  local start=p
  if s:sub(p,p)=='-' then p=p+1 end
  local digits=s:match('^%d+',p);assert(digits and not digits:match('^0%d'),'number');p=p+#digits
  if s:sub(p,p)=='.' then p=p+1;digits=s:match('^%d+',p);assert(digits,'fraction');p=p+#digits end
  if s:sub(p,p):match('[eE]') then
   p=p+1;if s:sub(p,p):match('[+-]') then p=p+1 end
   digits=s:match('^%d+',p);assert(digits,'exponent');p=p+#digits
  end
  local n=tonumber(s:sub(start,p-1));assert(n and n==n and math.abs(n)<math.huge,'number');return n
 end
 local v=value(0);ws();assert(p>#s,'trailing JSON');return v
end
function M.encode(v)
 local function enc(x,depth)
  assert(depth<=12,'depth')
  if x==M.emptyList then return '[]' end
  if x==M.null then return 'null' end
  if type(x)=='string' then return '"'..x:gsub('[%z\1-\31\\"]',function(c)
   if c=='"' then return '\\"' elseif c=='\\' then return '\\\\' end
   return string.format('\\u%04x',c:byte()) end)..'"' end
  if type(x)=='number' then assert(x==x and math.abs(x)<math.huge,'number');return tostring(x) end
  if type(x)=='boolean' then return tostring(x) end
  assert(type(x)=='table','JSON type');local out={}
  if #x>0 then for _,item in ipairs(x) do out[#out+1]=enc(item,depth+1) end;return '['..table.concat(out,',')..']' end
  local keys={};for k in pairs(x) do assert(type(k)=='string','object key');keys[#keys+1]=k end;table.sort(keys)
  for _,k in ipairs(keys) do out[#out+1]=enc(k,depth+1)..':'..enc(x[k],depth+1) end
  return '{'..table.concat(out,',')..'}'
 end
 return enc(v,0)
end
return M
