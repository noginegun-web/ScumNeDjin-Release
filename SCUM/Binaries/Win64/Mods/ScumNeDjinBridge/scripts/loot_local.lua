-- Only the three reviewed loot operations run on the game thread.
local service = {}
local execute
local function start()
  if not (package and package.loadlib) then return end
  local path = COMMUNITY_MOD.."native/loot-stock.dll"
  local init = package.loadlib(path,"loot_start")
  if not init then return end
  local run = package.loadlib(path,"loot_execute")
  if not run then return end
  init()
  execute = run
end
pcall(start)
function service.execute(name, payload)
  if not execute or type(payload)~="string" or
      (name~="base_loot_overlap_candidates" and name~="base_loot_target_metadata" and name~="base_loot_floor_relocate") then
    return false, "local loot service unavailable", "{}"
  end
  local ok, response = pcall(execute, name.."\n"..payload)
  if not ok or type(response)~="string" or not response:match("^[01]{.*}$") then
    return false, "local loot operation unconfirmed", "{}"
  end
  local good = response:sub(1,1)=="1"
  return good, good and "ok" or "server refused loot operation", response:sub(2)
end
return service
