-- Executed only by the SCUM mod, with a compile-time list of module IDs.
-- All writes are serialized by the same command lane as game actions.
return function(json)
local allowed = { 
  ["welcome-pack"]=true,
  ["daily-pack"]=true,
  ["battlepass"]=true,
  ["player-stats"]=true,
  ["vip-system"]=true,
  ["character-packs"]=true,
  ["fast-travel"]=true,
  ["home-system"]=true,
  ["base-loot-collector"]=true,
  ["raid-alerts"]=true,
  ["mine-protection"]=true,
  ["player-translation"]=true,
  ["vehicle-rental"]=true,
  ["bot-shop"]=true,
  ["money-transfer"]=true,
  ["item-upgrade"]=true,
  ["wargm-shop"]=true,
  ["gamestores-shop"]=true,
  ["bounty-hunt"]=true,
  ["server-kill-feed"]=true,
  ["scheduled-events"]=true,
  ["zone-robot-schedule"]=true,
  ["panel-quests"]=true,
  ["sector-scan"]=true,
  ["private-messages"]=true,
  ["help-response"]=true,
  ["info-response"]=true,
  ["command-aliases"]=true,
  ["ai-chat-responder"]=true,
  ["discord-log"]=true,
  ["discord-relay"]=true,
  ["vehicle-tax"]=true,
  ["virtual-garage"]=true,
  ["animal-hunt"]=true,
  ["dlc"]=true,
  ["midway-menu"]=true,
  ["bridge-safety"]=true,
  ["point-item-spawn"]=true
}
local paths = {"../../Saved/ScumNeDjin/state/configs/", "ScumNeDjin/state/configs/",
               "../../Saved/ScumNeDjin/configs/", "ScumNeDjin/configs/"}
local function read(path)
  local f, _, code = io.open(path, "rb")
  if not f then return nil,code end
  local raw = f:read(65537)
  f:close()
  if not raw or #raw > 65536 or not utf8.len(raw) then return nil,-1 end
  return raw
end

local function valid(raw)
  if type(raw)~="string" or not raw:match("^%s*{") then return false end
  local ok,value = pcall(json.decode,raw,65536)
  if not ok or type(value)~="table" then return false end
  local name = value.Enabled~=nil and "Enabled" or "enabled"
  if value.Enabled~=nil and value.enabled~=nil then return false end
  if type(value[name])~="boolean" then return false end
  return name
end

local function resolve(key)
  if not allowed[key] then return nil end
  for index,dir in ipairs(paths) do
    local path=dir..key..".json"
    for _,suffix in ipairs({".live",""}) do
      local raw,code=read(path..suffix)
      if raw then
        if not valid(raw) then return nil end
        return {key=key,raw=raw,writable=index==3 and suffix==""}
      end
      if code~=2 then return nil end
    end
  end
end

local function save(key,before,after,id)
  local field=valid(before)
  if not field or field~=valid(after) then return {status=400} end
  local old=resolve(key)
  if not old or not old.writable or old.raw~=before then return {status=409} end
  local dest=paths[3]..key..".json"
  local tmp=dest.."."..id..".part"
  local backup=dest..".previous"
  local f=assert(io.open(tmp,"wb"))
  local wrote=f:write(after)
  local closed=f:close()
  if not wrote or not closed or read(tmp)~=after then os.remove(tmp); return {status=503} end
  local latest=resolve(key)
  if not latest or not latest.writable or latest.raw~=before then os.remove(tmp); return {status=409} end
  -- Keep the previous complete file on Windows, where rename may not replace.
  os.remove(backup)
  if not os.rename(dest,backup) then os.remove(tmp); return {status=503} end
  if not os.rename(tmp,dest) then
    os.rename(backup,dest)
    return {status=503}
  end
  local result=resolve(key)
  if not result or result.raw~=after then return {status=503} end
  return {status=200,row=result}
end

return function(req,reserve)
  local a=req.args
  if type(a)~="table" then return {status=400} end
  if a.op=="all" then
    local rows={}
    for key in pairs(allowed) do
      local found=resolve(key)
      if found then rows[key]=found end
    end
    return {status=200,rows=rows}
  end
  if type(a.key)~="string" or not allowed[a.key] then return {status=404} end
  if a.op=="read" then
    local found=resolve(a.key)
    if not found then return {status=404} end
    return {status=200,row=found}
  end
  if a.op=="save" and type(req.id)=="string" and #req.id==32 and req.id:match("^%x+$") then
    if not reserve(req) then return {status=409} end
    return save(a.key,a.before,a.after,req.id)
  end
  return {status=400}
end
end
