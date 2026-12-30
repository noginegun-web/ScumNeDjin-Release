-- ScumNeDjin · MOD+ / MIDWAY. Local UE4SS server mod.
-- Keep runtime helpers isolated from other mods and from earlier reloads.
local env = _G
local owner = {}
local _ENV = setmetatable({}, {__index=env})
local panelScripts = "Mods/ScumNeDjinBridge/scripts/"
local check = io.open(panelScripts.."config_mailbox.lua","rb")
if check then check:close() else panelScripts = "ue4ss/"..panelScripts end
local json = dofile(panelScripts.."operator_json.lua")
json.emptyList = {}
local root = "nedjin_bridge/"
local function current() return env.ScumNeDjinLocalSession == owner end
function nowUtc()
  return os.date("!%Y-%m-%dT%H:%M:%SZ")
end

function safeGet(obj, key)
  if obj == nil then return nil end
  local ok, value = pcall(function() return obj[key] end)
  if ok then return value end
  return nil
end

function safeCall(obj, method, ...)
  if obj == nil then return false, "object missing" end
  local fn = safeGet(obj, method)
  if fn == nil then return false, method .. " missing" end
  local ok, result = pcall(function(...) return obj[method](obj, ...) end, ...)
  if ok then return true, result end
  return false, tostring(result)
end

function findFirst(names)
  for _, name in ipairs(names) do
    local ok, obj = pcall(function() return FindFirstOf(name) end)
    if ok and obj ~= nil and isValidObject(obj) then return obj, name end
  end
  return nil, nil
end

function firstProp(obj, keys)
  for _, key in ipairs(keys) do
    local value = safeGet(obj, key)
    if value ~= nil then return value end
  end
  return nil
end

isValidObject = function(obj)
  if obj == nil then return false end
  local ok, valid = pcall(function() return obj:IsValid() end)
  if ok then return valid == true end
  return false
end

function objectKey(obj)
  if obj == nil then return "" end
  local ok, addr = pcall(function() return obj:GetAddress() end)
  if ok and addr ~= nil and addr ~= 0 then return tostring(addr) end
  ok, addr = pcall(function() return tostring(obj) end)
  if ok and addr ~= nil then return tostring(addr) end
  return ""
end

function invalidRuntimeText(text)
  local okLower, lower = pcall(function() return string.lower(tostring(text or "")) end)
  if not okLower or type(lower) ~= "string" then return true end
  return lower == "" or
    lower == "unknown" or lower:match("^trivialobject:") ~= nil or
    string.find(lower, "fstring:", 1, true) ~= nil or
    string.find(lower, "uobject:", 1, true) ~= nil or
    string.find(lower, "uscriptstruct:", 1, true) ~= nil or
    string.find(lower, "userdata:", 1, true) ~= nil or
    string.find(lower, "fname:", 1, true) ~= nil or
    string.find(lower, "function:", 1, true) ~= nil
end

function looksLikeSteamId(text)
  local ok, s = pcall(function() return tostring(text or "") end)
  if not ok or type(s) ~= "string" then return false end
  return string.match(s, "^%d+$") ~= nil and #s >= 15 and #s <= 20
end

function cleanText(text)
  if text == nil then return "" end
  text = tostring(text)
  text = text:gsub("^[ \t\r\n]+", ""):gsub("[ \t\r\n]+$", "")
  if text == "" then return "" end
  if invalidRuntimeText(text) then return "" end
  if text:match("^0x[%x]+$") then return "" end
  return text
end

function ueString(text)
  local value = tostring(text or "")
  if type(FString) == "function" then
    local ok, fstr = pcall(function() return FString(value) end)
    if ok and fstr ~= nil then return fstr end
  end
  return value
end

function ueText(text)
  local value = tostring(text or "")
  if type(FText) == "function" then
    local ok, ftext = pcall(function() return FText(value) end)
    if ok and ftext ~= nil then return ftext end
  end
  return ueString(value)
end

function valueText(value)
  if value == nil then return "" end
  local kind = type(value)
  if kind == "string" or kind == "number" then return cleanText(value) end
  local ok, text = pcall(function() return tostring(value) end)
  if ok then return cleanText(text) end
  return ""
end

function paramText(param)
  if param == nil then return "" end
  local ok, value = pcall(function()
    if type(param) == "userdata" and param.get ~= nil then return param:get() end
    return param
  end)
  if not ok then value = param end
  local text = valueText(value)
  if text ~= "" then return text end
  ok, text = pcall(function() return value:ToString() end)
  if ok then return cleanText(text) end
  return ""
end

function propText(obj, keys)
  for _, key in ipairs(keys) do
    local text = valueText(safeGet(obj, key))
    if text ~= "" then return text end
  end
  return ""
end

function propNumber(obj, keys)
  for _, key in ipairs(keys) do
    local value = safeGet(obj, key)
    if type(value) == "number" then return value end
  end
  return nil
end

function propBoolean(obj, keys)
  for _, key in ipairs(keys) do
    local value = safeGet(obj, key)
    if type(value) == "boolean" then return value end
  end
  return nil
end

function dbIdText(value)
  if value == nil then return "" end
  local ok, unwrapped = pcall(function()
    if type(value) == "userdata" and value.get ~= nil then return value:get() end
    return value
  end)
  if ok then value = unwrapped end

  local direct = valueText(value)
  if direct:match("^%d+$") then return direct end

  local raw = safeGet(value, "Value") or safeGet(value, "value") or safeGet(value, "_value")
  if type(raw) == "number" then return tostring(math.floor(raw)) end
  raw = valueText(raw)
  if raw:match("^%d+$") then return raw end

  local printed = ""
  pcall(function() printed = tostring(value) end)
  local fromValue = printed:match("Value%s*=%s*(%d+)") or printed:match("Value%s*:%s*(%d+)")
  if fromValue ~= nil then return fromValue end
  return ""
end

RUNTIME_ROOT_CACHE = RUNTIME_ROOT_CACHE or {}

function cachedRuntimeRoot(key)
  local entry = RUNTIME_ROOT_CACHE[key]
  if entry == nil then return nil, nil end
  local obj = entry.object
  if obj ~= nil and isValidObject(obj) then return obj, entry.route end
  RUNTIME_ROOT_CACHE[key] = nil
  return nil, nil
end

function rememberRuntimeRoot(key, obj, route)
  if obj ~= nil and isValidObject(obj) then
    RUNTIME_ROOT_CACHE[key] = { object = obj, route = route or key }
    return obj, route
  end
  RUNTIME_ROOT_CACHE[key] = nil
  return nil, nil
end

function gameModeRoot()
  local cached, route = cachedRuntimeRoot("gameMode")
  if cached ~= nil then return cached, route end
  local gm, gmRoute = findFirst({"BP_ConZGameMode_C", "ConZGameMode", "GameMode"})
  return rememberRuntimeRoot("gameMode", gm, gmRoute)
end

function gameStateRoot()
  local cached, route = cachedRuntimeRoot("gameState")
  if cached ~= nil then return cached, route end
  local gm = gameModeRoot()
  local gs = firstProp(gm, {"GameState"})
  if gs ~= nil and isValidObject(gs) and firstProp(gs, {"PlayerArray"}) ~= nil then
    return rememberRuntimeRoot("gameState", gs, "GameMode.GameState")
  end
  local found, foundRoute = findFirst({"BP_ConZGameState_C", "ConZGameState", "GameState"})
  if found ~= nil and isValidObject(found) and firstProp(found, {"PlayerArray"}) ~= nil then
    return rememberRuntimeRoot("gameState", found, foundRoute)
  end
  return nil, foundRoute
end

function worldRoot()
  local gm = gameModeRoot()
  if gm ~= nil then return gm end
  return gameStateRoot()
end

function worldSettingsRoot()
  local cached, route = cachedRuntimeRoot("worldSettings")
  if cached ~= nil then return cached, route end
  local found, foundRoute = findFirst({ "ConZWorldSettings", "BP_ConZWorldSettings_C", "WorldSettings" })
  if found ~= nil and isValidObject(found) then
    local hasConZManagers = firstProp(found, { "WeatherController2", "RadiationManager", "GlobalEncounterManager", "HuntingManager" }) ~= nil
    if hasConZManagers or tostring(foundRoute or "") == "ConZWorldSettings" then
      return rememberRuntimeRoot("worldSettings", found, foundRoute)
    end
  end
  return nil, foundRoute
end

function weatherControllerRoot()
  local cached, route = cachedRuntimeRoot("weatherController2")
  if cached ~= nil then return cached, route end

  local worldSettings, worldSettingsRoute = worldSettingsRoot()
  local controller = firstProp(worldSettings, { "WeatherController2", "weatherController2" })
  if controller ~= nil and isValidObject(controller) then
    return rememberRuntimeRoot("weatherController2", controller, tostring(worldSettingsRoute or "ConZWorldSettings") .. ".WeatherController2")
  end

  local found, foundRoute = findFirst({ "WeatherController2", "BP_WeatherController2_C", "BP_WeatherController1_C", "BP_WeatherController1_0_C" })
  if found ~= nil and isValidObject(found) then
    return rememberRuntimeRoot("weatherController2", found, "FindFirstOf:" .. tostring(foundRoute or "WeatherController2"))
  end
  return nil, "worldSettingsRoute=" .. tostring(worldSettingsRoute or "") .. "; controller missing"
end

function vectorOf(actor)
  if actor == nil or not isValidObject(actor) then return 0, 0, 0 end
  local ok, loc = pcall(function() return actor:K2_GetActorLocation() end)
  if not ok or loc == nil then return 0, 0, 0 end
  return tonumber(loc.X or loc.x or 0) or 0, tonumber(loc.Y or loc.y or 0) or 0, tonumber(loc.Z or loc.z or 0) or 0
end

function rotationYawOf(actor)
  if actor == nil or not isValidObject(actor) then return nil end
  for _, method in ipairs({ "K2_GetActorRotation", "GetActorRotation", "GetControlRotation" }) do
    local ok, rot = safeCall(actor, method)
    if ok and rot ~= nil then
      local yaw = tonumber(rot.Yaw or rot.yaw)
      if yaw ~= nil then return yaw end
    end
  end
  return nil
end

function ownerController(ps)
  local owner = firstProp(ps, {"Owner", "PlayerController", "Controller", "OwningController"})
  if owner ~= nil and isValidObject(owner) then return owner end
  return nil
end

function pawnFor(pc, ps)
  local pawn = firstProp(pc, {"Pawn", "PawnPrivate", "AcknowledgedPawn", "Character", "Prisoner"})
  if pawn ~= nil and isValidObject(pawn) then return pawn end
  pawn = firstProp(ps, {"Pawn", "PawnPrivate", "Character", "Prisoner"})
  if pawn ~= nil and isValidObject(pawn) then return pawn end
  return nil
end

function objectDbId(obj, methods, props)
  if obj == nil then return "" end
  for _, method in ipairs(methods or {}) do
    local okCall, value = safeCall(obj, method)
    if okCall then
      local text = dbIdText(value)
      if text ~= "" and text ~= "0" then return text end
    end
  end
  for _, prop in ipairs(props or {}) do
    local text = dbIdText(safeGet(obj, prop))
    if text ~= "" and text ~= "0" then return text end
  end
  return ""
end

function controllerInfo(pc, ps, source)
  if ps == nil then ps = firstProp(pc, {"PlayerState", "PlayerStatePrivate"}) end
  local pawn = pawnFor(pc, ps)
  local rpc = playerRpcChannel(pc)
  local name = propText(ps, {"PlayerNamePrivate", "PlayerName"})
  if name == "" then name = propText(pc, {"PlayerName", "Name"}) end
  local steam = propText(ps, {"SteamId", "SteamID", "UniqueId", "UniqueNetId", "PlayerId", "OwnerSteamId"})
  if steam == "" then steam = propText(pc, {"SteamId", "SteamID", "UniqueId", "UniqueNetId", "PlayerId"}) end
  if steam ~= "" and not looksLikeSteamId(steam) then steam = "" end
  local userProfileId = objectDbId(pc, {"GetUserProfileId"}, {"UserProfileId", "ProfileId", "_userProfileId"})
  if userProfileId == "" then userProfileId = objectDbId(ps, {}, {"UserProfileId", "ProfileId", "_userProfileId", "ServerUserProfileId", "_serverUserProfileId"}) end
  if userProfileId == "" then userProfileId = objectDbId(pawn, {}, {"_userId", "UserId", "UserProfileId", "OwnerUserProfileId"}) end
  local serverUserProfileId = objectDbId(pc, {"GetServerUserProfileId"}, {"ServerUserProfileId", "_serverUserProfileId"})
  local ping = propNumber(ps, {"Ping"})
  local score = propNumber(ps, {"Score"})
  local x, y, z = vectorOf(pawn)
  local yaw = rotationYawOf(pawn) or rotationYawOf(pc)
  local pcKey = objectKey(pc)
  local psKey = objectKey(ps)
  local pawnKey = objectKey(pawn)
  local rpcKey = objectKey(rpc)
  return {
    name = name ~= "" and name or "Unknown",
    steam = steam,
    x = x,
    y = y,
    z = z,
    yaw = yaw,
    ping = ping,
    score = score,
    userProfileId = userProfileId,
    serverUserProfileId = serverUserProfileId,
    pc = pc,
    ps = ps,
    pawn = pawn,
    rpc = rpc,
    pcKey = pcKey,
    psKey = psKey,
    pawnKey = pawnKey,
    rpcKey = rpcKey,
    runtimeKey = psKey ~= "" and psKey or (pcKey ~= "" and pcKey or (pawnKey ~= "" and pawnKey or rpcKey)),
    source = source or "runtime"
  }
end

function addPlayerInfo(infos, seen, info)
  if info == nil then return end
  local hasIdentity = tostring(info.steam or "") ~= "" or
    (tostring(info.name or "") ~= "" and tostring(info.name or "") ~= "Unknown") or
    tostring(info.userProfileId or "") ~= "" or
    tostring(info.serverUserProfileId or "") ~= ""
  local hasLivePawn = tostring(info.pawnKey or "") ~= "" and info.pawn ~= nil and isValidObject(info.pawn)
  local hasLiveLocation = math.abs(tonumber(info.x) or 0) + math.abs(tonumber(info.y) or 0) + math.abs(tonumber(info.z) or 0) > 1
  if not hasIdentity and not (hasLivePawn and hasLiveLocation) then return end

  local key = info.psKey
  if key == "" then key = info.pcKey end
  if key == "" then key = info.pawnKey end
  if key == "" then key = string.lower((info.steam or "") .. "|" .. (info.name or "") .. "|" .. tostring(info.x) .. "|" .. tostring(info.y) .. "|" .. tostring(info.z)) end
  if key == "" or key == "||0|0|0" then return end
  if seen[key] then return end
  seen[key] = true
  table.insert(infos, info)
end

function chatPlayerSnapshotFiniteNumber(value)
  return type(value) == "number" and value == value and value >= 0 and value < math.huge
end

function chatPlayerSnapshotDuplicateUsable(info)
  if type(info) ~= "table" then return false end
  local hasIdentity = tostring(info.steam or "") ~= "" or
    (tostring(info.name or "") ~= "" and tostring(info.name or "") ~= "Unknown") or
    tostring(info.userProfileId or "") ~= "" or tostring(info.serverUserProfileId or "") ~= ""
  local hasLivePawn = tostring(info.pawnKey or "") ~= "" and info.pawn ~= nil and isValidObject(info.pawn)
  local hasLocation = math.abs(tonumber(info.x) or 0) + math.abs(tonumber(info.y) or 0) + math.abs(tonumber(info.z) or 0) > 1
  return hasIdentity or (hasLivePawn and hasLocation)
end

function collectPlayerArrayInfos(reason, completeOnly)
  local infos = {}
  local publicationKeys = {}
  local seen = {}
  local acceptedStates = {}
  local readComplete = false
  local gs = gameStateRoot()
  local playerArray = firstProp(gs, {"PlayerArray"})
  if playerArray ~= nil then
    local ok, num = pcall(function() return playerArray:GetArrayNum() end)
    readComplete = ok and isValidObject(gs) and chatPlayerSnapshotFiniteNumber(num) and num == math.floor(num) and num <= 512
    if completeOnly and not readComplete then return nil, false end
    if ok and tonumber(num) ~= nil then
      for i = 1, tonumber(num) do
        local ps = nil
        local okIndex = pcall(function() ps = playerArray[i] end)
        if okIndex and ps ~= nil and isValidObject(ps) then
          local info = controllerInfo(ownerController(ps), ps, reason or "post-join-cache-seed")
          publicationKeys[info] = { pc = info.pc, ps = info.ps, rpc = info.rpc,
            pcKey = info.pcKey, psKey = info.psKey, rpcKey = info.rpcKey }
          local beforeCount = #infos
          addPlayerInfo(infos, seen, info)
          if readComplete then
            local key = type(info) == "table" and tostring(info.psKey or "") or ""
            local usable = type(info) == "table" and info.pc ~= nil and isValidObject(info.pc)
            if usable and #infos == beforeCount then
              usable = key ~= "" and acceptedStates[key] == true and objectKey(ps) == key and
                chatPlayerSnapshotDuplicateUsable(info)
            end
            if not usable then
              readComplete = false
              if completeOnly then return nil, false end
            elseif key ~= "" then
              acceptedStates[key] = true
            end
          end
        else
          readComplete = false
          if completeOnly then return nil, false end
        end
      end
    end
    if readComplete then
      local okFinal, finalNum = pcall(function() return playerArray:GetArrayNum() end)
      readComplete = okFinal and type(finalNum) == "number" and finalNum == num
    end
  end
  if completeOnly and not readComplete then return nil, false end
  return infos, readComplete, readComplete and publicationKeys or nil
end

function playerHasUsableLocation(info)
  if info == nil then return false end
  local x = tonumber(info.x)
  local y = tonumber(info.y)
  local z = tonumber(info.z)
  if x == nil or y == nil or z == nil then return false end
  if x ~= x or y ~= y or z ~= z then return false end
  return math.abs(x) + math.abs(y) + math.abs(z) > 1
end

function profileKeyForPlayer(info)
  local profile = cleanText(info.userProfileId)
  if profile == "" or profile == "0" then profile = cleanText(info.serverUserProfileId) end
  if profile == "" or profile == "0" then profile = cleanText(info.profileId) end
  if profile == "0" then return "" end
  return profile
end

function objectFullName(obj)
  if obj == nil then return "" end
  local ok, name = pcall(function() return obj:GetFullName() end)
  if ok and name ~= nil then return tostring(name) end
  return tostring(obj)
end

function isLikelyPlayerControllerObject(obj)
  if obj == nil or not isValidObject(obj) then return false end
  local name = objectFullName(obj)
  if name == "" or name:find("^Function%s") ~= nil then return false end
  local className = ""
  if type(objectClassFullName) == "function" then className = objectClassFullName(obj) end
  if className:find("Function", 1, true) ~= nil then return false end
  if className:find("PlayerController", 1, true) ~= nil or className:find("ConZPlayerController", 1, true) ~= nil then return true end
  if name:find("PlayerController", 1, true) ~= nil or name:find("ConZPlayerController", 1, true) ~= nil then
    return name:find("/Script/", 1, true) == nil and name:find(":", 1, true) == nil
  end
  return false
end

function objectClassFullName(obj)
  if obj == nil then return "" end
  local ok, cls = pcall(function() return obj:GetClass() end)
  if ok and cls ~= nil then return objectFullName(cls) end
  return ""
end

function normalizeLanguage(value)
  local text = tostring(value or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
  if text == "rus" or text == "russian" or text == "ru-ru" or text == "рус" or text == "русский" then return "ru" end
  if text == "eng" or text == "english" or text == "en-us" or text == "en-gb" then return "en" end
  if SUPPORTED_LANGUAGES[text] == true then return text end
  return ""
end

function utf8PrefixEndAtOrBefore(text, maximum)
  local size = #text
  local limit = math.min(size, math.max(0, math.floor(tonumber(maximum) or 0)))
  if limit >= size then return size end
  local probe = limit
  while probe > 0 do
    local byte = string.byte(text, probe) or 0
    if byte < 0x80 then return limit end
    if byte >= 0xC0 then
      local width = byte < 0xE0 and 2 or (byte < 0xF0 and 3 or (byte < 0xF8 and 4 or 1))
      if probe + width - 1 <= limit then return limit end
      return probe - 1
    end
    probe = probe - 1
  end
  return 0
end

function unwrapHookParam(param)
  if param == nil then return nil end
  local ok, value = pcall(function()
    if type(param) == "userdata" and param.get ~= nil then return param:get() end
    return param
  end)
  if ok then return value end
  return param
end

function chatCommandText(text)
  local value = cleanText(text):gsub("^[%c%s]+", "")
  if value == "" then return "" end
  local first = value:sub(1, 1)
  if first == "/" or first == "!" then return value end
  local prefix, noisyPrefix = value:match("^([%c%s%d%p]-)([/!][%S].*)$")
  if noisyPrefix ~= nil and #(prefix or "") <= 8 then return cleanText(noisyPrefix) end
  local embedded = value:match("^[^:]{1,96}:%s*[%c%s]*([/!][%S].*)$")
  if embedded ~= nil then return cleanText(embedded) end
  return ""
end

function trimText(value)
  return tostring(value or ""):gsub("^%s+", ""):gsub("%s+$", "")
end

function splitCsv(text)
  local rows = {}
  for part in tostring(text or ""):gmatch("[^,;]+") do
    local value = trimText(part)
    if value ~= "" then table.insert(rows, value) end
  end
  return rows
end

function shouldRunScheduledJob(job, index, now)
  if extractBoolAny(job, { "Enabled", "enabled" }, true) == false then return false end
  local name = extractStringAny(job, { "Name", "name" }) or ("job-" .. tostring(index))
  local mode = extractStringAny(job, { "Mode", "mode" }) or "Command"
  if not SCHEDULED_EVENT_STARTUP_DONE and extractBoolAny(job, { "RunOnStartup", "runOnStartup" }, false) == true then
    local key = "startup|" .. SCHEDULED_EVENT_BOOT_ID .. "|" .. tostring(index) .. "|" .. name
    if not scheduledEventRunSeen(key) then return true, key, name, mode, "startup" end
  end
  local times = splitCsv(extractStringAny(job, { "ScheduleTimes", "scheduleTimes" }) or "")
  if #times > 0 then
    local current = os.date("%H:%M", now)
    local day = os.date("%Y-%m-%d", now)
    for _, timeValue in ipairs(times) do
      if timeValue == current then
        local key = "time|" .. day .. "|" .. current .. "|" .. tostring(index) .. "|" .. name
        if not scheduledEventRunSeen(key) then return true, key, name, mode, "time " .. current end
      end
    end
    return false
  end
  local intervalMinutes = extractNumberAny(job, { "IntervalMinutes", "intervalMinutes" }, 0) or 0
  if intervalMinutes > 0 then
    local bucket = math.floor(now / math.max(60, intervalMinutes * 60))
    local key = "interval|" .. tostring(bucket) .. "|" .. tostring(index) .. "|" .. name
    if not scheduledEventRunSeen(key) then return true, key, name, mode, "interval " .. tostring(intervalMinutes) .. "m" end
  end
  return false
end

function normalizeKillDistanceMeters(distance)
  local value = tonumber(distance or 0) or 0
  if value > 5000 then value = value / 100 end
  return value
end

function killWeaponLooksMelee(weapon, cause)
  local text = (tostring(weapon or "") .. " " .. tostring(cause or "")):lower()
  if text:find("melee", 1, true) ~= nil then return true end
  local tokens = {
    "sword", "knife", "axe", "spear", "katana", "machete", "cleaver",
    "bayonet", "bat", "crowbar", "wrench", "shovel", "pitchfork",
    "club", "hammer", "kunai", "nail"
  }
  for _, token in ipairs(tokens) do
    if text:find(token, 1, true) ~= nil then return true end
  end
  return false
end

function displayKillDistanceMeters(distance, weapon, cause)
  local value = normalizeKillDistanceMeters(distance)
  if value > 3 and killWeaponLooksMelee(weapon, cause) then return 1 end
  return value
end

function stripKillFeedPrefix(message)
  return cleanText(message or ""):gsub("^%[[^%]]+%]%s*", "")
end

function killFeedNameLooksRuntimeFallback(name)
  local text = cleanText(name or ""):lower()
  return text:match("^user#%d+$") ~= nil
end

function killFeedMessageHasRuntimeFallback(message)
  return tostring(message or ""):lower():find("user#%d+") ~= nil
end

function normalizeDetailedKillFeedBody(body)
  local value = tostring(body or "")
  if value:find("KillerLoc", 1, true) == nil and value:find("VictimLoc", 1, true) == nil and value:find("Distance:", 1, true) == nil then
    return value
  end
  local distanceRaw = value:match("[Dd]istance%s*:%s*([%-%d%.,]+)%s*m?")
  local prefix, detail = value:match("^(.-)%s*%((.*[Kk]iller[Ll]oc.*)%)%s*$")
  if prefix == nil then
    prefix, detail = value:match("^(.-)%s*%((.*[Dd]istance%s*:.*)%)%s*$")
  end
  if prefix == nil then return value end
  local cause = tostring(detail or ""):match("%[([^%]]+)%]") or ""
  local weapon = cleanKillWeapon(detail or "")
  local normalized = cleanText(prefix)
  if weapon ~= "" and serverKillFeedShowWeapon() then normalized = normalized .. " (" .. weapon .. ")" end
  local distanceNumber = displayKillDistanceMeters(killLogNumber(distanceRaw) or 0, weapon, cause)
  if distanceNumber > 0 and serverKillFeedShowDistance() then
    normalized = normalized .. " с " .. tostring(math.floor(distanceNumber + 0.5)) .. " м"
  end
  return normalized
end

function killFeedBodyHasVisibleDetails(body)
  local value = tostring(body or "")
  if value:find("%b()") ~= nil then return true end
  if value:match("%sс%s%d+%sм") ~= nil then return true end
  return false
end

function killFeedMessageLooksTechnical(message)
  local text = tostring(message or "")
  if text == "" then return true, "empty" end
  if killFeedMessageHasRuntimeFallback(text) then return true, "runtime-user-fallback" end
  if text:find("[%z\1-\31\127]") ~= nil then return true, "control-char" end
  if text:find("\\u", 1, true) ~= nil or text:find("\\U", 1, true) ~= nil then return true, "unicode-escape" end
  if text:find("KillerLoc", 1, true) ~= nil or text:find("VictimLoc", 1, true) ~= nil then return true, "debug-location" end
  if text:find("Distance:", 1, true) ~= nil and text:find("[Projectile]", 1, true) ~= nil then return true, "debug-projectile" end
  if text:find(" убил ", 1, true) == nil and text:find(" погиб", 1, true) == nil then return true, "not-killfeed" end
  return false, ""
end

function normalizeServerKillFeedMessage(message)
  local body = normalizeDetailedKillFeedBody(stripKillFeedPrefix(message))
  if (serverKillFeedShowWeapon() or serverKillFeedShowDistance()) and
      body:find(" убил ", 1, true) ~= nil and
      not killFeedBodyHasVisibleDetails(body) then
    return "", "filtered:missing-kill-details"
  end
  local technical, reason = killFeedMessageLooksTechnical(body)
  if technical then return "", "filtered:" .. tostring(reason or "technical") end
  if not serverKillFeedShowWeapon() then
    body = body:gsub("%s*%([^%)]*%)", "")
  end
  if not serverKillFeedShowDistance() then
    body = body:gsub("%s+с%s+%d+%s+м%s*$", "")
  end
  body = cleanText(body)
  if body == "" then return "", "filtered:empty-after-clean" end
  return serverKillFeedPrefix() .. " " .. body, ""
end

function serverKillFeedDedupKey(message)
  local body = stripKillFeedPrefix(message):lower()
  body = body:gsub("%s*%([^%)]*%)", "")
  body = body:gsub("%s+с%s+%d+%s+м%s*$", "")
  body = body:gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
  return body
end

function killFeedDisplayItemLabel(token, asCause)
  local names = {
    Minigun = { "Миниган", "минигана" },
    Mine_01 = { "Противопехотная мина", "противопехотной мины" },
    Mine_02 = { "Малая противопехотная мина", "малой противопехотной мины" },
    ImprovisedMine = { "Самодельная мина", "самодельной мины" },
    Claymore = { "Мина Claymore", "мины Claymore" },
    ImprovisedClaymore = { "Самодельная мина Claymore", "самодельной мины Claymore" },
    PromTrap = { "Мина PROM-1", "мины PROM-1" },
    PipeBomb = { "Самодельная бомба", "самодельной бомбы" },
    Frag_Grenade = { "Осколочная граната", "осколочной гранаты" },
    C4 = { "C4", "C4" }
  }
  local entry = names[token]
  return entry and entry[asCause and 2 or 1] or nil
end

function killFeedDisplayActorName(name, asCause)
  local value = tostring(name or ""):gsub("^%s+", ""):gsub("%s+$", "")
  local candidate = value:match("^[zZ]+(MIDWAY_[%w_]+)$") or value
  local actor = candidate:match("^(.-)_C_%d+$") or candidate:match("^(.-)_C$")
  if actor ~= nil then
    local hazard = killFeedDisplayItemLabel(actor, asCause)
    if hazard ~= nil then return hazard end
  end
  if actor == nil or not (actor:match("^BP_") or actor:match("^BPC_") or actor:match("^MIDWAY_")) then
    return value
  end
  actor = actor:gsub("^BPC_", ""):gsub("^BP_", ""):gsub("^MIDWAY_", "")
  local kind, level = actor:match("^(.-)_Lvl_(%d+)$")
  kind = kind or actor
  local names = { Drifter = "Дрифтер", Guard = "Охранник", BipedRobot = "Робот", Sentry = "Часовой", Brenner = "Бреннер" }
  local label = names[kind] or kind:gsub("_", " ")
  if level ~= nil then label = label .. " ур. " .. level end
  return label
end

function killFeedDisplayWeaponToken(rawWeapon)
  local value = cleanText(rawWeapon or "")
  value = value:gsub("%s+S:?%s*%[.*$", "")
  value = value:gsub("%s+S:%s*$", "")
  value = cleanText(value:gsub("%s*%[[^%]]+%]%s*", " "))
  return value
end

function killFeedWeaponLooksTechnical(rawWeapon)
  local token = killFeedDisplayWeaponToken(rawWeapon)
  if token:match("^Weapon_") or token:match("_C$") or token:match("_C_%d+$") or
      token:match("^[zZ]+MIDWAY_[%w_]+$") or token:match("^MIDWAY_[%w_]+$") then return true end
  local value = tostring(rawWeapon or "")
  return value:find("[Projectile]", 1, true) ~= nil or value:find("[Melee]", 1, true) ~= nil or
    value:find("[Explosion]", 1, true) ~= nil
end

function killFeedDisplayWeapon(rawWeapon)
  local value = killFeedDisplayWeaponToken(rawWeapon)
  value = value:gsub("_C_%d+$", ""):gsub("_C$", "")
  value = value:gsub("^Weapon_", "")
  value = value:match("^[zZ]+(MIDWAY_[%w_]+)$") or value
  value = value:gsub("^BPC_", ""):gsub("^BP_", ""):gsub("^MIDWAY_", "")
  return killFeedDisplayItemLabel(value) or cleanText(value:gsub("_", " "))
end

function formatServerKillFeedDisplay(message)
  local body = stripKillFeedPrefix(message)
  local distance = ""
  local withoutDistance, distanceSuffix = body:match("^(.-)(%s+с%s+%d+%s+м)$")
  if withoutDistance ~= nil then body, distance = withoutDistance, distanceSuffix end
  local weaponSuffix = ""
  local actors, detail = body:match("^(.*)%s+(%b())$")
  if actors ~= nil then
    local rawWeapon = detail:sub(2, -2)
    body, weaponSuffix = actors, " " .. detail
    if killFeedWeaponLooksTechnical(rawWeapon) then
      local weapon = killFeedDisplayWeapon(rawWeapon)
      weaponSuffix = weapon ~= "" and (" (" .. weapon .. ")") or ""
    end
  end
  local killer, victim = body:match("^(.-)%s+убил%s+(.+)$")
  if killer ~= nil then
    body = killFeedDisplayActorName(killer) .. " убил " .. killFeedDisplayActorName(victim)
  else
    local dead, cause = body:match("^(.-)%s+погиб от%s+(.+)$")
    if dead ~= nil then
      body = killFeedDisplayActorName(dead) .. " погиб от " .. killFeedDisplayActorName(cause, true)
    else
      dead = body:match("^(.-)%s+погиб$")
      if dead ~= nil then body = killFeedDisplayActorName(dead) .. " погиб" end
    end
  end
  return serverKillFeedPrefix() .. " " .. body .. weaponSuffix .. distance
end

function utf8FromCodepoint(cp)
  cp = tonumber(cp) or 0
  if cp <= 0 then return "" end
  if cp < 0x80 then return string.char(cp) end
  if cp < 0x800 then
    return string.char(0xC0 + math.floor(cp / 0x40), 0x80 + (cp % 0x40))
  end
  if cp < 0x10000 then
    return string.char(0xE0 + math.floor(cp / 0x1000), 0x80 + (math.floor(cp / 0x40) % 0x40), 0x80 + (cp % 0x40))
  end
  return string.char(0xF0 + math.floor(cp / 0x40000), 0x80 + (math.floor(cp / 0x1000) % 0x40), 0x80 + (math.floor(cp / 0x40) % 0x40), 0x80 + (cp % 0x40))
end

function decodeUtf16Le(text)
  local s = tostring(text or "")
  if s == "" then return "" end
  if not s:find("\0", 1, true) then return s end
  local out = {}
  local i = 1
  if s:byte(1) == 0xFF and s:byte(2) == 0xFE then i = 3 end
  while i < #s do
    local lo = s:byte(i) or 0
    local hi = s:byte(i + 1) or 0
    local cp = lo + hi * 256
    i = i + 2
    if cp >= 0xD800 and cp <= 0xDBFF and i < #s then
      local lo2 = s:byte(i) or 0
      local hi2 = s:byte(i + 1) or 0
      local cp2 = lo2 + hi2 * 256
      if cp2 >= 0xDC00 and cp2 <= 0xDFFF then
        cp = 0x10000 + ((cp - 0xD800) * 0x400) + (cp2 - 0xDC00)
        i = i + 2
      end
    end
    table.insert(out, utf8FromCodepoint(cp))
  end
  return table.concat(out)
end

function scumChatTimestampUtc(stamp)
  local y, mo, d, h, mi, se = tostring(stamp or ""):match("^(%d%d%d%d)%.(%d%d)%.(%d%d)%-(%d%d)%.(%d%d)%.(%d%d)$")
  if y == nil then return nowUtc() end
  return y .. "-" .. mo .. "-" .. d .. "T" .. h .. ":" .. mi .. ":" .. se .. "Z"
end

function killLogNumber(value)
  local text = tostring(value or ""):gsub(",", "."):gsub("[^%-%d%.]", "")
  return tonumber(text)
end

function cleanKillWeapon(rawWeapon)
  local weapon = cleanText(rawWeapon or "")
  weapon = weapon:gsub("%s*S:?%s*%[[%s%S]*$", "")
  weapon = weapon:gsub("%s+C%s*$", "")
  weapon = weapon:gsub("%s*%[[^%]]+%]%s*", " ")
  weapon = cleanText(weapon)
  weapon = weapon:gsub("_C$", "")
  return weapon
end

function killDeathTypeLabel(cause, killerId, killerName)
  local raw = cleanText(cause or "")
  local lower = raw:lower()
  if lower == "projectile" then return "пуля/снаряд" end
  if lower == "melee" then return "ближний бой" end
  if lower == "explosion" then return "взрыв" end
  if lower == "vehicle" then return "транспорт" end
  if lower == "fall" then return "падение" end
  if lower == "suicide" then return "самоубийство" end
  if tostring(killerId or "") == "NPC" then return "NPC" end
  if tostring(killerName or ""):find("BP_", 1, true) ~= nil then return "NPC" end
  return raw ~= "" and raw or "неизвестно"
end

function jsonLogUnescape(value)
  local text = tostring(value or "")
  text = text:gsub('\\"', '"')
  text = text:gsub("\\/", "/")
  text = text:gsub("\\\\", "\\")
  text = text:gsub("\\r", " ")
  text = text:gsub("\\n", " ")
  text = text:gsub("\\t", " ")
  return cleanText(text)
end

function jsonLogObject(block, key)
  return tostring(block or ""):match('"' .. tostring(key or "") .. '"%s*:%s*(%b{})')
end

function jsonLogScalar(block, key)
  local quoted = tostring(block or ""):match('"' .. tostring(key or "") .. '"%s*:%s*"([^"]*)"')
  if quoted ~= nil then return jsonLogUnescape(quoted) end
  local bare = tostring(block or ""):match('"' .. tostring(key or "") .. '"%s*:%s*([^,%}%]]+)')
  if bare ~= nil then return cleanText(bare:gsub('^"', ''):gsub('"$', '')) end
  return ""
end

function parseScumKillLogJsonLine(value)
  local stamp, json = tostring(value or ""):match("^(%d%d%d%d%.%d%d%.%d%d%-%d%d%.%d%d%.%d%d):%s*(%b{})")
  if stamp == nil or json == nil or json:find('"Killer"', 1, true) == nil or json:find('"Victim"', 1, true) == nil then return nil end

  local killerBlock = jsonLogObject(json, "Killer")
  local victimBlock = jsonLogObject(json, "Victim")
  if killerBlock == nil or victimBlock == nil then return nil end

  local killerLoc = jsonLogObject(killerBlock, "ServerLocation") or ""
  local victimLoc = jsonLogObject(victimBlock, "ServerLocation") or ""
  local killerName = jsonLogScalar(killerBlock, "ProfileName")
  local victimName = jsonLogScalar(victimBlock, "ProfileName")
  local killerId = jsonLogScalar(killerBlock, "UserId")
  local victimId = jsonLogScalar(victimBlock, "UserId")
  local weaponRaw = jsonLogScalar(json, "Weapon")
  local cause = tostring(weaponRaw or ""):match("%[([^%]]+)%]") or ""
  local weapon = cleanKillWeapon(weaponRaw)

  local killerX = killLogNumber(jsonLogScalar(killerLoc, "X"))
  local killerY = killLogNumber(jsonLogScalar(killerLoc, "Y"))
  local killerZ = killLogNumber(jsonLogScalar(killerLoc, "Z"))
  local victimX = killLogNumber(jsonLogScalar(victimLoc, "X"))
  local victimY = killLogNumber(jsonLogScalar(victimLoc, "Y"))
  local victimZ = killLogNumber(jsonLogScalar(victimLoc, "Z"))
  local distanceNumber = 0
  if killerX ~= nil and killerY ~= nil and victimX ~= nil and victimY ~= nil then
    local dx = killerX - victimX
    local dy = killerY - victimY
    distanceNumber = math.sqrt(dx * dx + dy * dy) / 100
  end

  if victimName == "" then return nil end
  local killerSteam = looksLikeSteamId(killerId) and killerId or ""
  local victimSteam = looksLikeSteamId(victimId) and victimId or ""
  local isSelf = victimSteam ~= "" and killerSteam ~= "" and victimSteam == killerSteam
  local isPve = killerSteam == "" or tostring(killerId or "") == "NPC"
  local message = ""
  if isSelf then
    message = victimName .. " погиб"
  elseif isPve then
    message = victimName .. " погиб от " .. (killerName ~= "" and killerName or "NPC")
  else
    message = (killerName ~= "" and killerName or "Unknown") .. " убил " .. victimName
  end
  if weapon ~= "" and serverKillFeedShowWeapon() then message = message .. " (" .. weapon .. ")" end
  if distanceNumber ~= nil and distanceNumber > 0 and serverKillFeedShowDistance() then
    message = message .. " с " .. tostring(math.floor(distanceNumber + 0.5)) .. " м"
  end

  return {
    timestampUtc = scumChatTimestampUtc(stamp),
    message = message,
    killerName = killerName,
    killerSteamId = killerSteam,
    killerUserId = killerId,
    victimName = victimName,
    victimSteamId = victimSteam,
    victimUserId = victimId,
    weapon = weapon,
    weaponRaw = cleanText(weaponRaw),
    cause = cleanText(cause),
    deathType = killDeathTypeLabel(cause, killerId, killerName),
    distance = distanceNumber,
    killerX = killerX,
    killerY = killerY,
    killerZ = killerZ,
    victimX = victimX,
    victimY = victimY,
    victimZ = victimZ,
    raw = value,
    isPve = isPve,
    isSelf = isSelf
  }
end

function parseScumKillLogLine(line)
  local value = cleanText(line)
  if value == "" or value:find("Game version", 1, true) ~= nil then return nil end
  if value:find('{"Killer"', 1, true) ~= nil then
    local parsedJson = parseScumKillLogJsonLine(value)
    if parsedJson ~= nil then return parsedJson end
  end
  if value:find("Died:", 1, true) == nil or value:find("Killer:", 1, true) == nil then return nil end

  local stamp, victimName, victimId, killerName, killerId, weaponRaw, tail =
    value:match("^(%d%d%d%d%.%d%d%.%d%d%-%d%d%.%d%d%.%d%d):%s*Died:%s*(.-)%s*%(([^%)]+)%),%s*Killer:%s*(.-)%s*%(([^%)]+)%)%s*Weapon:%s*(.-)%s*S:%[(.+)%]$")
  if stamp == nil then
    stamp, victimName, victimId, killerName, killerId, weaponRaw, tail =
      value:match("^(%d%d%d%d%.%d%d%.%d%d%-%d%d%.%d%d%.%d%d):%s*Died:%s*(.-)%s*%(([^%)]+)%),%s*Killer:%s*(.-)%s*%(([^%)]+)%)%s*Weapon:%s*(.-)%s*S%[(.+)%]$")
  end
  if stamp == nil then return nil end

  local killerX, killerY, killerZ = tail:match("KillerLoc%s*:%s*([%-%.%d]+)%s*,%s*([%-%.%d]+)%s*,%s*([%-%.%d]+)")
  if killerX == nil then
    killerX, killerY, killerZ = tail:match("KillerLocation%s*:%s*([%-%.%d]+)%s*,%s*([%-%.%d]+)%s*,%s*([%-%.%d]+)")
  end
  local victimX, victimY, victimZ = tail:match("VictimLoc%s*:%s*([%-%.%d]+)%s*,%s*([%-%.%d]+)%s*,%s*([%-%.%d]+)")
  if victimX == nil then
    victimX, victimY, victimZ = tail:match("VictimLocation%s*:%s*([%-%.%d]+)%s*,%s*([%-%.%d]+)%s*,%s*([%-%.%d]+)")
  end
  local distance = tail:match("Distance%s*:%s*([%-%.%d]+)")

  local cause = tostring(weaponRaw or ""):match("%[([^%]]+)%]") or ""
  local weapon = cleanKillWeapon(weaponRaw)
  victimName = cleanText(victimName)
  killerName = cleanText(killerName)
  victimId = cleanText(victimId)
  killerId = cleanText(killerId)

  if victimName == "" then return nil end
  local killerSteam = looksLikeSteamId(killerId) and killerId or ""
  local victimSteam = looksLikeSteamId(victimId) and victimId or ""
  local isSelf = victimSteam ~= "" and killerSteam ~= "" and victimSteam == killerSteam
  local isPve = killerSteam == "" or tostring(killerId or "") == "NPC"
  local message = ""
  if isSelf then
    message = victimName .. " погиб"
  elseif isPve then
    message = victimName .. " погиб от " .. (killerName ~= "" and killerName or "NPC")
  else
    message = (killerName ~= "" and killerName or "Unknown") .. " убил " .. victimName
  end
  if weapon ~= "" and serverKillFeedShowWeapon() then message = message .. " (" .. weapon .. ")" end
  local distanceNumber = displayKillDistanceMeters(killLogNumber(distance) or 0, weapon, cause)
  if distanceNumber ~= nil and distanceNumber > 0 and serverKillFeedShowDistance() then
    message = message .. " с " .. tostring(math.floor(distanceNumber + 0.5)) .. " м"
  end

  return {
    timestampUtc = scumChatTimestampUtc(stamp),
    message = message,
    killerName = killerName,
    killerSteamId = killerSteam,
    killerUserId = killerId,
    victimName = victimName,
    victimSteamId = victimSteam,
    victimUserId = victimId,
    weapon = weapon,
    weaponRaw = cleanText(weaponRaw),
    cause = cleanText(cause),
    deathType = killDeathTypeLabel(cause, killerId, killerName),
    distance = distanceNumber,
    killerX = killLogNumber(killerX),
    killerY = killLogNumber(killerY),
    killerZ = killLogNumber(killerZ),
    victimX = killLogNumber(victimX),
    victimY = killLogNumber(victimY),
    victimZ = killLogNumber(victimZ),
    raw = value,
    isPve = isPve,
    isSelf = isSelf
  }
end

function playerRpcChannel(pc)
  if pc == nil then return nil end
  local ok, rpc = pcall(function() return pc:GetPlayerRpcChannel() end)
  if ok and rpc ~= nil and isValidObject(rpc) then return rpc end
  rpc = firstProp(pc, {"PlayerRpcChannel", "_playerRpcChannel", "playerRpcChannel"})
  if rpc ~= nil and isValidObject(rpc) then return rpc end
  return nil
end
local weatherFields={
  timeOfDay={ "_timeOfDay", "TimeOfDay", "timeOfDay" },
  timeOfDaySpeed={ "_timeOfDaySpeed", "TimeOfDaySpeed", "timeOfDaySpeed" },
  sunriseTime={ "_sunriseTime", "SunriseTime", "sunriseTime" },
  sunsetTime={ "_sunsetTime", "SunsetTime", "sunsetTime" },
  rainIntensity={ "_rainIntensity", "RainIntensity", "rainIntensity" },
  snowIntensity={ "_snowIntensity", "SnowIntensity", "snowIntensity" },
  lightningRate={ "_lightningRate", "LightningRate", "lightningRate" },
  windIntensity={ "_windIntensity", "WindIntensity", "windIntensity" },
  windAzimuth={ "_windAzimuth", "WindAzimuth", "windAzimuth" },
  fogDensity={ "_fogDensity", "FogDensity", "fogDensity" },
  baseAirTemperature={ "_baseAirTemperature", "BaseAirTemperature", "baseAirTemperature" },
  airRelativeHumidity={ "_airRelativeHumidity", "AirRelativeHumidity", "airRelativeHumidity" },
  nighttimeDarkness={ "_nighttimeDarkness", "NighttimeDarkness", "nighttimeDarkness" },
  cirrostratusCoverage={ "_cirrostratusCoverage", "CirrostratusCoverage", "cirrostratusCoverage" },
  cumulonimbusCoverage={ "_cumulonimbusCoverage", "CumulonimbusCoverage", "cumulonimbusCoverage" },
  nimbostratusCoverage={ "_nimbostratusCoverage", "NimbostratusCoverage", "nimbostratusCoverage" },
  shouldSimulateInGame={ "_shouldSimulateInGame", "ShouldSimulateInGame", "shouldSimulateInGame" }
}

local function finite(n)
  return type(n)=="number" and n==n and math.abs(n)<math.huge
end

local function reject(text)
  return {ok=false,message=text,outcome="not_dispatched",gameplayOutcome="not_attempted"}
end

local function done(data, message)
  return {ok=true,data=data,message=message or "OK",outcome="transport_completed",gameplayOutcome="unverified"}
end

local function uncertain()
  return {ok=false,message="Результат действия неизвестен. Не повторяйте его автоматически.",
          outcome="uncertain",gameplayOutcome="unverified"}
end

local function field(a,k)
  local v=a[k]
  if v==nil or v==json.null then return "" end
  assert(type(v)=="string" and #v<=256 and not v:find("[%z\1-\31\127]"),"bad field")
  return v
end

local function targetField(a,k,other)
  local x,y=field(a,k),field(a,other)
  if x~="" and y~="" and x~=y then return nil end
  return x~="" and x or y
end

local function location(p)
  return finite(p.x) and finite(p.y) and finite(p.z) and playerHasUsableLocation(p)
end

local function row(p)
  local positioned=location(p)
  local r={name=p.name,steamId=p.steam,runtimeKey=p.runtimeKey,profileId=profileKeyForPlayer(p),
    userProfileId=p.userProfileId,serverUserProfileId=p.serverUserProfileId,
    online=true,status="online",source="ue4ss-live",runtimeReady=true,runtimeConfirmed=true,
    positionSource=positioned and "ue4ss-live" or "runtime-no-location"}
  if positioned then r.x,r.y,r.z=p.x,p.y,p.z end
  if finite(p.yaw) then r.yaw=p.yaw end
  if finite(p.ping) then r.ping=p.ping end
  if finite(p.score) then r.score=p.score end
  return r
end

-- SCUM server login journal. Read on the worker, never from the game thread.
-- A name or an old log cannot establish presence or select a player.
local loginRoot="../../Saved/SaveFiles/Logs/"
local loginStart=os.time()
local login={next=loginStart,offset=0,active={},owners={}}
local function observeIdentity(line)
  local stamp,body,verb=line:match("^(%d%d%d%d%.%d%d%.%d%d%-%d%d%.%d%d%.%d%d): '([^']+)' logged (%a+) at: ")
  if not stamp or (verb~="in" and verb~="out") then return end
  local steam,name,id=body:match("^%S+ (765611%d+):([^%z\1-\31\127']+)%((%d+)%)$")
  if not steam then steam,name,id=body:match("^(765611%d+):([^%z\1-\31\127']+)%((%d+)%)$") end
  if not steam or #steam~=17 or #id>19 or id:sub(1,1)=="0" or #name>200 then return end
  local when=stamp:gsub("%D","")
  if when<login.stamp or when>os.date("!%Y%m%d%H%M%S",os.time()+2) then return end
  local previous=login.owners[id]
  if previous and previous~=steam then
    login.owners[id]="conflict"
    login.active[id]=nil
    return
  end
  login.owners[id]=steam
  login.active[id]=verb=="in" and {steam=steam,name=name} or nil
end

local function pollLogins(now)
  if login.last==now then return end
  login.last,login.ready=now,false
  if not login.stamp then
    -- The log normally opens a few seconds AFTER the Lua scripts.
    -- At the beginning of a second the file for that second may not
    -- exist yet. Probe previous seconds and allow for delayed creation.
    if now>loginStart+195 then return end
    for i=1,8 do
      local probeTime
      if login.next<now and login.next<=loginStart+180 then
        probeTime=login.next
        login.next=login.next+1
      elseif i>1 and now-i>=loginStart then
        probeTime=now-i
      else break end
      local stamp=os.date("!%Y%m%d%H%M%S",probeTime)
      local probe=io.open(loginRoot.."login_"..stamp..".log","rb")
      if probe then probe:close();login.stamp=stamp;break end
    end
    if not login.stamp then return end
  end
  local f=io.open(loginRoot.."login_"..login.stamp..".log","rb")
  if not f then return end
  local size=f:seek("end")
  if not size or size<login.offset then
    f:close();login.offset=0;login.active={};return
  end
  if size==login.offset then f:close();login.ready=true;return end
  local buf=f:seek("set",login.offset) and f:read(32768)
  f:close()
  if not buf or #buf%2~=0 then return end
  local at=1
  while at<=#buf do
    local pos=buf:find("\n\0",at,true)
    if not pos and login.offset+#buf<size then break end
    local line=decodeUtf16Le(buf:sub(at,pos and pos-1 or #buf))
    if #line>2048 or not utf8.len(line) then return end
    observeIdentity(line)
    if not pos then
      -- SCUM prefixes records with a newline. Re-read the final record
      -- if it was still being appended on this poll.
      if not line:find("Game version:",1,true) and not line:find(" at: ",1,true) then
        login.offset=login.offset+at-1
        return
      end
      at=#buf+1
      break
    end
    at=pos+2
  end
  login.offset=login.offset+at-1
  login.ready=login.offset==size
end

local function bindProfiles(rows)
  local used={}
  for _,p in ipairs(rows) do
    local id=profileKeyForPlayer(p)
    local found=login.ready and os.time()-login.last<=3 and login.active[id]
    if id~="" and used[id] then return false end
    if id~="" then used[id]=true end
    if found then
      if p.steam~="" and p.steam~=found.steam then return false end
      if p.name~="" and p.name~="Unknown" and p.name~=found.name then return false end
      p.name,p.steam=found.name,found.steam
    end
  end
  return true
end

local function roster()
  -- Never accept a partially read array, nor use a log or an old UObject as a target.
  RUNTIME_ROOT_CACHE={}
  local rows,complete=collectPlayerArrayInfos("panel",true)
  if not complete or not rows then return nil end
  for _,p in ipairs(rows) do
    if not isValidObject(p.pc) or not isValidObject(p.ps) or p.runtimeKey=="" then return nil end
    local linked=firstProp(p.pc,{"PlayerState","PlayerStatePrivate"})
    if linked~=nil and (not isValidObject(linked) or objectKey(linked)~=p.psKey) then return nil end
  end
  if not bindProfiles(rows) then return nil end
  return rows
end

local function selectTarget(rows,a,write)
  local steam=targetField(a,"targetSteamId","steamId")
  local profile=targetField(a,"userProfileId","profileId")
  local runtime=targetField(a,"targetRuntimeKey","runtimeKey")
  local name=targetField(a,"targetName","name")
  if not (steam and profile and runtime and name) then return nil end
  if steam~="" and not looksLikeSteamId(steam) then return nil end
  if profile~="" and (not profile:match("^%d+$") or profile=="0") then return nil end
  if steam=="" and runtime=="" and name=="" and profile=="" then return nil end
  if write and (runtime=="" or (steam=="" and profile=="")) then return nil end
  local found
  for _,p in ipairs(rows) do
    if (steam=="" or p.steam==steam) and (runtime=="" or p.runtimeKey==runtime) and
       (name=="" or name==p.name) and (profile=="" or profileKeyForPlayer(p)==profile) then
      if found then return nil end
      found=p
    end
  end
  if not found or (a.requireSteam and not looksLikeSteamId(found.steam)) then return nil end
  if a.requireLocation and (not location(found) or not isValidObject(found.pawn)) then return nil end
  return found
end

local function weather()
  RUNTIME_ROOT_CACHE={}
  local obj=weatherControllerRoot()
  if not isValidObject(obj) then return reject("Нет данных о погоде.") end
  local data={available=true,snapshotUtc=nowUtc(),source="runtime-readonly"}
  local count=0
  for k,fields in pairs(weatherFields) do
    local value=firstProp(obj,fields)
    if finite(value) or type(value)=="boolean" then data[k]=value;count=count+1 end
  end
  if count==0 then return reject("Нет значений погоды.") end
  return done(data)
end

local fresh
local chatFields={message=true,channel=true,delivery=true,senderName=true,targetName=true,
  targetSteamId=true,targetRuntimeKey=true,runtimeKey=true,name=true,steamId=true,
  profileId=true,userProfileId=true}
local function chat(req,rows)
  local a=req.args
  for k in pairs(a) do
    if not chatFields[k] then return reject("Неизвестный параметр чата.") end
  end
  local delivery=field(a,"delivery"):lower()
  if delivery~="" and delivery~="chat" then return reject("Способ доставки не поддерживается.") end
  local channel=field(a,"channel"):lower()
  if channel=="" then channel=req.command=="chat_target" and "private" or "server" end
  local kind=({["local"]=1,localchat=1,global=2,squad=3,admin=4,server=6,private=6})[channel]
  local sender,message=field(a,"senderName"),field(a,"message")
  if not kind or #sender>48 or message:match("^%s*$") then return reject("Проверьте текст и канал.") end
  if sender~="" then message="["..sender.."]: "..message end
  if #message>220 then return reject("Сообщение длиннее 220 байт.") end
  local targeted=channel=="private" or req.command=="chat_target" or
    targetField(a,"targetRuntimeKey","runtimeKey")~="" or targetField(a,"targetSteamId","steamId")~="" or
    targetField(a,"targetName","name")~="" or targetField(a,"userProfileId","profileId")~=""
  if targeted and req.command=="chat_broadcast" then return reject("Указан получатель общей рассылки.") end
  local info
  if targeted then
    info=selectTarget(rows,a,true)
    if not info or not isLikelyPlayerControllerObject(info.pc) or
        objectKey(ownerController(info.ps))~=info.pcKey then
      return reject("Игрок не подтверждён. Обновите список игроков.")
    end
  end
  if not current() or not fresh(req) then return reject("Истёк срок команды.") end
    local misc
  pcall(function() misc = StaticFindObject("/Script/SCUM.Default__MiscStatics") end)
  if misc == nil then return reject("MiscStatics недоступен; сообщение не отправлено.") end
  local sent, route
  if targeted then
    sent, route = safeCall(misc, "SendChatLineToPlayer", info.pc, ueText(message), kind, false)
  else
    local root = worldRoot()
    if root == nil then return reject("Мир недоступен; сообщение не отправлено.") end
    sent, route = safeCall(misc, "BroadcastChatLine", root, ueString(message), kind)
  end
  if sent~=true or route==false then return uncertain() end
  return done({targeted=targeted,channel=channel},"Сообщение передано игре. Показ не подтверждён.")
end


-- Read only fixed module names from the panel's live overlay or base settings.
local function setting(cfg,key,default)
  local a,b=cfg[key],cfg[key:sub(1,1):lower()..key:sub(2)]
  if a~=nil and b~=nil and a~=b then error("ambiguous setting") end
  if a==nil then a=b end
  if a==nil then return default end
  if type(a)~=type(default) or a==json.null then error("invalid setting") end
  return a
end

local function config(key,rawTravel)
  -- A legacy installation under Binaries must never opt this instance into
  -- direct movement or override the owner's current configuration.
  for _,dir in ipairs({"../../Saved/ScumNeDjin/state/configs/","../../Saved/ScumNeDjin/configs/"}) do
    for _,suffix in ipairs({".json.live",".json"}) do
      local f,_,err=io.open(dir..key..suffix,"rb")
      if f then
        local body=f:read(65537)
        f:close()
        if not body or #body>65536 then error("invalid configuration size") end
        body=body:gsub("^\239\187\191","")
        if not body:find("^%s*{") then error("invalid configuration") end
        local value=json.decode(body,65536)
        if rawTravel==true and (key=="fast-travel" or key=="scheduled-events" or key=="point-item-spawn") then return value,body end
        return value
      elseif err~=2 then error("configuration inaccessible") end
    end
  end
  return {}
end

local function integer(cfg,key,default,lo,hi)
  local value=setting(cfg,key,default)
  assert(finite(value) and value%1==0 and value>=lo and value<=hi,"invalid range")
  return value
end

local function teleportPlayer(req,rows)
  local safety=config("bridge-safety")
  if not setting(safety,"Enabled",true) or not setting(safety,"EnableDirectTeleport",false) then
    return reject("Прямой телепорт отключён владельцем сервера.")
  end
  local a=req.args
  local x,y,z=a.x,a.y,a.z
  if not finite(x) or not finite(y) or not finite(z) or math.abs(x)>768000 or
     math.abs(y)>768000 or z<0 or z>150000 or (x==0 and y==0 and z==0) then
    return reject("Координаты вне допустимых границ карты.")
  end
  local info=selectTarget(rows,a,true)
  if not info or not location(info) or not isValidObject(info.pawn) or
     not isLikelyPlayerControllerObject(info.pc) or objectKey(ownerController(info.ps))~=info.pcKey or
     objectKey(pawnFor(info.pc,info.ps))~=info.pawnKey or
     not objectClassFullName(info.pawn):lower():find("prisoner",1,true) then
    return reject("Не подтверждён персонаж игрока.")
  end
  local parent=firstProp(info.pawn,{"Vehicle","CurrentVehicle","_vehicle","AttachParentActor"})
  if isValidObject(parent) then return reject("Игрок в транспорте.") end
  if not current() or not fresh(req) then return reject("Истёк срок команды.") end
      local location = { X = x, Y = y, Z = z }
    local okCall, err = safeCall(info.pawn, "K2_SetActorLocation", location, false, {}, true)
  if not okCall or err~=true or not isValidObject(info.pawn) or
     objectKey(pawnFor(info.pc,info.ps))~=info.pawnKey then return uncertain() end
  local tx,ty,tz=vectorOf(info.pawn)
  if not finite(tx) or not finite(ty) or not finite(tz) or
     math.abs(tx-x)>5 or math.abs(ty-y)>5 or math.abs(tz-z)>5 then return uncertain() end
  return done({route="pawn",x=tx,y=ty,z=tz},"Координаты персонажа прочитаны после перемещения.")
end

local feed,seen={},{}
function serverKillFeedPrefix()
  local prefix=cleanText(setting(feed,"Prefix","SCUM"))
  if prefix=="" then prefix="SCUM" end
  if prefix:sub(1,1)=="[" then return prefix end
  return "["..prefix.."]"
end
function serverKillFeedShowDistance() return setting(feed,"IncludeDistance",true) end
function serverKillFeedShowWeapon() return setting(feed,"IncludeWeapon",true) end
local function killFeed(req,rows)
  feed=config("server-kill-feed")
  if not setting(feed,"Enabled",false) then return reject("Лента убийств отключена.") end
  local display=normalizeServerKillFeedMessage(field(req.args,"message"))
  if display=="" or (not setting(feed,"AnnounceSuicides",true) and
      display:find(" погиб",1,true) and not display:find(" погиб от ",1,true)) then
    return done({filtered=true},"Событие исключено фильтром.")
  end
  local key=serverKillFeedDedupKey(display)
  local now,window=os.time(),integer(feed,"DuplicateWindowSeconds",4,0,120)
  for k,t in pairs(seen) do if now-t>window then seen[k]=nil end end
  if seen[key] then return done({filtered=true},"Повтор события пропущен.") end
  seen[key]=now
  return chat({command="chat_broadcast",args={message=formatServerKillFeedDisplay(display),channel="global"},
    createdUtc=req.createdUtc,timeoutMs=req.timeoutMs},rows)
end

SUPPORTED_LANGUAGES={ru=true,en=true}
local languages={}
local defaults={Help={"help"},Info={"info"},Hello={"hello"},Language={"lang","language"}}
local function safeString(value,fallback) return tostring(value or fallback) end
local function targetMessageMaxBytes() return 220 end
local function chatSafeTextUnbounded(value)
  assert(utf8.len(value),"invalid text")
  return (value:gsub("[%z\1-\31\127]+"," "):gsub(" +"," "):gsub("^ +",""):gsub(" +$",""))
end
function splitTargetMessageChunks(value, maximum)
  local remaining = chatSafeTextUnbounded(safeString(value, ""))
  local maxBytes = math.max(16, tonumber(maximum) or targetMessageMaxBytes())
  local chunks = {}
  while #remaining > maxBytes do
    local limit = utf8PrefixEndAtOrBefore(remaining, maxBytes)
    if limit <= 0 then limit = maxBytes end
    local breakAt = nil
    local searchFrom = math.max(1, limit - math.floor(maxBytes * 0.35))
    for index = limit, searchFrom, -1 do
      local byte = string.byte(remaining, index) or 0
      if byte == 32 or byte == 9 or byte == 44 or byte == 46 or byte == 59 or byte == 58 or byte == 33 or byte == 63 then
        breakAt = index
        break
      end
    end
    local consumed = breakAt or limit
    local chunk = remaining:sub(1, consumed)
    if chunk ~= "" then table.insert(chunks, chunk) end
    remaining = remaining:sub(consumed + 1)
  end
  if remaining ~= "" then table.insert(chunks, remaining) end
  return chunks
end

local function replyLines(cmd,labels,p,argument)
  local id=looksLikeSteamId(p.steam) and p.steam or "profile:"..profileKeyForPlayer(p)
  local help=config("help-response")
  local language=languages[id] or "ru"
  local english=language=="en"
  local change=setting(help,"AllowLanguageChange",true)
  if cmd=="Language" then
    if not change then return end
    local lang=normalizeLanguage(argument)
    if lang=="" then return {labels.Language.." ru | en"},140 end
    languages[id]=lang
    return {lang=="en" and "Language: English" or "Язык игры в чате — русский."},140
  elseif cmd=="Hello" then
    return {english and "Hello!" or "Привет!"},140
  end
  local cfg=cmd=="Help" and help or config("info-response")
  local lines={}
  local delay=integer(cfg,"LineDelayMs",cmd=="Help" and 140 or 160,40,1000)
  local count=integer(cfg,"MaxLines",24,1,40)
  local bytes=integer(cfg,"MaxLineBytes",220,16,220)
  if setting(cfg,"Enabled",false) and setting(cfg,"UseCustomText",false) then
    local text=english and setting(cfg,"EnglishText","") or ""
    if text:match("^%s*$") then text=setting(cfg,"Text","") end
    for line in text:gmatch("[^\r\n]+") do
      for _,chunk in ipairs(splitTargetMessageChunks(line,bytes)) do
        if chunk~="" then lines[#lines+1]=chunk end
        if #lines>=count then return lines,delay end
      end
    end
  end
  if #lines==0 then
    local titles=english and {Help="Help",Info="Server information",Hello="Greeting",Language="Language"} or
      {Help="Справка",Info="О сервере",Hello="Приветствие",Language="Язык"}
    for _,key in ipairs({"Help","Info","Hello","Language"}) do
      if labels[key] and (key~="Language" or change) then
        lines[#lines+1]=labels[key].." — "..titles[key]
      end
    end
  end
  return lines,delay
end

local function onGameThread()
  if type(IsInGameThread)~="function" then return true end
  local ok,inside=pcall(IsInGameThread)
  return ok and inside
end

local gameplay=dofile(panelScripts.."gameplay.lua")

local rewards=dofile(panelScripts.."rewards.lua")
-- Only the live server hook has this identity. A decoded request cannot supply it.
local rewardChat={}
local eventRunner
local rewardContext={
  json=json,config=config,current=current,lower=gameplay.lower,
  release=function() RUNTIME_ROOT_CACHE={} end,
  notify=function(target,message)
    return chat({command="chat_target",createdUtc=nowUtc(),timeoutMs=5000,args={
      message=message,steamId=target.steam,runtimeKey=target.runtimeKey,channel="private"}},roster())
  end,
  onGameThread=onGameThread, roster=roster, valid=isValidObject, objectKey=objectKey,
  permission=gameplay.permission,vip=gameplay.vip,feature=gameplay.feature,
  ready=function(p)
    return p and location(p) and isValidObject(p.pawn) and isValidObject(p.pc) and
      objectKey(ownerController(p.ps))==p.pcKey and objectKey(pawnFor(p.pc,p.ps))==p.pawnKey
  end
}

local function plugin(req,rows)
  local p=selectTarget(rows,req.args,true)
  if not p or not fresh(req) then return reject("Получатель не подтверждён.") end
  local word,argument=field(req.args,"message"):match("^[ \t]*([^ \t]+)[ \t]*(.-)[ \t]*$")
  local selected,labels=gameplay.resolve(config("command-aliases"),word)
  if word and word:lower()=="/events" then
    if req.rewardSource~=rewardChat then return reject("Отправьте команду лично в игре.") end
    local ok,message=pcall(eventRunner.control,p,argument)
    if not ok then message="Проверьте журнал заданий. Повторять выдачу нельзя." end
    return chat({command="chat_target",createdUtc=req.createdUtc,timeoutMs=req.timeoutMs,args={
      message=message,steamId=p.steam,runtimeKey=p.runtimeKey,channel="private"}},rows)
  end
  if req.rewardSource==rewardChat then return reject("Только расписание.") end
  local rewardReply=rewards.chat(rewardContext,p,req,word,argument,req.rewardSource==rewardChat,selected or false)
  if rewardReply then
    local target={message=rewardReply,steamId=p.steam,runtimeKey=p.runtimeKey,channel="private"}
    return chat({command="chat_target",createdUtc=req.createdUtc,timeoutMs=req.timeoutMs,args=target},rows)
  end
  local cmd=defaults[selected] and selected
  local lines,delay
  if cmd then
    lines,delay=replyLines(cmd,labels,p,argument)
  else
    if req.rewardSource~=rewardChat then return reject("Эту команду может отправить только сам игрок в игре.") end
    local ctx={config=config,json=json,location=location,profile=profileKeyForPlayer,rows=rows,
      selection=selected,language=languages[p.steam],
      move=function(r) return teleportPlayer(r,rows) end,
      deliver=function(other,text)
        return chat({command="chat_target",createdUtc=req.createdUtc,timeoutMs=req.timeoutMs,args={
          steamId=other.steam,runtimeKey=other.runtimeKey,profileId=profileKeyForPlayer(other),
          channel="private",message=text}},rows)
      end}
    local response=gameplay.chat(ctx,p,req,word,argument)
    if not response then return reject("Команда не подключена.") end
    lines,delay=type(response)=="table" and response or {response},ctx.lineDelay or 160
  end
  if not lines or #lines==0 then return reject("Ответ отключён.") end
  if #lines>1 and type(ExecuteWithDelay)~="function" then return reject("Отложенная отправка недоступна.") end
  -- Never retain a UObject across a delay. Resolve the saved scalar identity on every line.
  local target={steamId=p.steam,runtimeKey=p.runtimeKey,profileId=profileKeyForPlayer(p),channel="private"}
  local packet={command="chat_target",createdUtc=req.createdUtc,timeoutMs=req.timeoutMs,args=target}
  local index=1
  local function send(live)
    if not current() or not fresh(packet) or not live then return reject("Игрок недоступен.") end
    target.message=lines[index]
    local res=chat(packet,live)
    if not res.ok or index==#lines then return res end
    index=index+1
    packet.timeoutMs=math.max(packet.timeoutMs or 10000,#lines*delay+5000)
    local called,accepted=pcall(ExecuteWithDelay,delay,function()
      if not current() or not fresh(packet) then return end
      pcall(ExecuteInGameThread,function()
        if not current() or not onGameThread() or not fresh(packet) then return end
        pcall(function() send(roster()) end)
        RUNTIME_ROOT_CACHE={}
      end)
    end)
    if not called or accepted==false then return uncertain() end
    return done({queued=true,lines=#lines},"Отправлена первая строка. Остальные поставлены в очередь.")
  end
  return send(rows)
end

local chatHookState="waiting"
local function installCommands()
    local paths = {
    "/Script/SCUM.PlayerRpcChannel:Chat_Server_ProcessAdminCommand",
    "/Script/SCUM.PlayerRpcChannel:Chat_Server_BroadcastChatMessage"
  }
  local last,second={},nil
  local function capture(context,...)
    if not current() then return end
    local message=""
    for i,arg in ipairs({...}) do
      if i>8 then break end
      local text=paramText(arg)
      if #text<=256 and text:match("^[/!]") then message=chatCommandText(text);break end
    end
    if message=="" then return end
    local key=objectKey(unwrapHookParam(context))
    if not key or key=="" then return end
    local now=os.time()
    -- Both hooks may report one command. Deduplicate only the same text
    -- from the same RPC, and keep a bounded burst for distinct commands.
    if now~=second then second,last=now,{} end
    local seen=last[key]
    if not seen then seen={count=0};last[key]=seen end
    if seen[message] or seen.count>=4 then return end
    seen[message],seen.count=true,seen.count+1
    local stamp=nowUtc()
    ExecuteInGameThread(function()
      if not current() or not onGameThread() or os.time()-now>2 then return end
      pcall(function()
        local live=roster()
        local sender
        for _,p in ipairs(live or {}) do
          if p.rpcKey==key then
            if sender then return end
            sender=p
          end
        end
        if not sender then return end
        plugin({rewardSource=rewardChat,createdUtc=stamp,timeoutMs=5000,args={message=message,steamId=sender.steam,
          runtimeKey=sender.runtimeKey,profileId=profileKeyForPlayer(sender)}},live)
      end)
      RUNTIME_ROOT_CACHE={}
    end)
  end

  env.CommunityEventInput=function(context,...)
    for _,arg in ipairs({...}) do
      local value=paramText(arg)
      if type(value)=="string" and value:match("^/") then
        local word=value:match("^%S+")
        if not word or word:lower()~="/events" then return false end
        pcall(capture,context,...)
        return true
      end
    end
    return false
  end
  return function()
    local count=0
    for _,path in ipairs(paths) do
      if env.chatHookStatus and env.chatHookStatus[path]==true then count=count+1 end
    end
    chatHookState=count==#paths and "ready" or count>0 and "partial" or "waiting"
  end
end



local function viewHunt(req)
  if type(req.args)~="table" or req.args==json.null or next(req.args) then
    return reject("Для проверки охоты параметры не принимаются.")
  end
  if type(env.MidwayAnimalHunt)~="table" then
    return reject("Сервер не загрузил модуль охоты. Проверьте комплект и журнал запуска.")
  end
  local limit=131072
  local file=io.open(env.STATE_DIR.."\\animal-hunt.json","rb")
  if not file then return reject("Модуль охоты ещё не записал состояние.") end
  local ok,raw=pcall(file.read,file,limit+1)
  file:close()
  if not ok or type(raw)~="string" or #raw>limit or not raw:match("^%s*{") then
    return reject("Не удалось прочитать состояние охоты.")
  end
  local parsed,data=pcall(json.decode,raw,limit)
  if not parsed or type(data)~="table" or data.module~="animal-hunt" or data.version~=4 or
     not finite(data.updated) or data.updated%1~=0 or type(data.events)~="table" or
     data.events==json.null or #data.events>20 or data.gameplayConfirmed~=false then
    return reject("Не удалось проверить версию и состояние охоты.")
  end
  local age=os.time()-data.updated
  if age<0 or age>15 then return reject("Модуль охоты не обновляет состояние. Проверьте журнал сервера.") end
  for _,row in ipairs(data.events) do
    if type(row)~="table" then return reject("Повреждена запись охоты.") end
    if type(row.winner)=="table" then
      row.winner={name=row.winner.name,status=row.winner.status}
    end
  end
  if next(data.events)==nil then data.events=json.emptyList end
  return done(data)
end

local function viewJournal(req)
  local homes=req.command=="home_list"
  local file=homes and "homes.json" or "vehicle-rentals.json"
  local limit=homes and 4194304 or 1048576
  local state=env.loadStateArrayCache(env.STATE_DIR.."\\"..file,limit,false,true)
  if type(state)~="table" or state.readError or type(state.rows)~="table" then
    return reject("Не удалось прочитать журнал. Проверьте файл состояния.")
  end
  local columns=homes and {"label","name","steamId","utc","x","y","z"} or
    {"name","steamId","utc","x","y","z","status","alias","vehicleId","displayName","destroyRef",
     "entityId","vehicleEntityId","minutes","startedAt","expiresAt","initialCharge","totalCharge"}
  local rows={}
  local bytes=0
  for index,raw in ipairs(state.rows) do
    local ok,row=pcall(json.decode,raw,limit)
    if not ok or type(row)~="table" or row==json.null or not raw:match("^%s*{") then
      return reject("Повреждена запись журнала.")
    end
    if homes and (type(row.label)~="string" or not finite(row.x) or not finite(row.y) or not finite(row.z)) then
      return reject("Не удалось подтвердить точку дома.")
    end
    if not homes and (type(row.steamId)~="string" or row.steamId=="" or type(row.status)~="string"
        or row.status=="") then return reject("Не удалось подтвердить запись аренды.") end
    local out={}
    for _,field in ipairs(columns) do
      local value=row[field]
      if value~=nil and value~=json.null then
        if type(value)~="string" and not finite(value) then return reject("Некорректное поле журнала.") end
        out[field]=value
      end
    end
    bytes=bytes+#json.encode(out)+1
    if bytes>2000000 then return reject("Журнал слишком велик для одного ответа.") end
    rows[index]=out
  end
  local key=homes and "homes" or "rentals"
  return done({[key]=#rows==0 and json.emptyList or rows,count=#rows})
end

local orderJournal=dofile(panelScripts.."order_journal.lua")(env,json)
local function readGame(req)
  if req.command=="shop_journal" then
    local ok,result=pcall(orderJournal,req.args)
    if not ok then
      return {ok=false,outcome="review",message="Проверьте журнал магазина на сервере. Не повторяйте выдачу."}
    end
    return done(result)
  end
  if req.command=="animal_hunt_status" then return viewHunt(req) end
  if req.command=="home_list" or req.command=="rental_history" then
    if type(req.args)~="table" or next(req.args) then return reject("Параметры не принимаются.") end
    return viewJournal(req)
  end
  if req.command=="virtual_garage" then
    local a=req.args
    local action=a.action
    if not env.MidwayGarage then return reject("Гараж пока не загружен.") end
    if action~="list" and action~="settings" and action~="configure" then
      return reject("Управление транспортом доступно только игроку.")
    end
    if type(a.garageRequestId)~="string" or #a.garageRequestId~=32
      or not a.garageRequestId:match("^[a-f0-9]+$") then return reject("Неверная заявка.") end
    -- Never pass unreviewed keys, nested action names or unrestricted game commands.
    local fields={action=action,garageRequestId=a.garageRequestId}
    if action=="list" then
      if type(a.steamId)~="string" or #a.steamId~=17 or not a.steamId:match("^%d+$") then
        return reject("Неверный профиль.")
      end
      fields.steamId=a.steamId
    elseif action=="configure" then
      if type(a.expectedRevision)~="string" or not a.expectedRevision:match("^%d+$")
        or type(a.Enabled)~="boolean" or type(a.FeeEnabled)~="boolean"
        or math.type(a.CooldownSeconds)~="integer" or math.type(a.FeeAmount)~="integer"
        or (a.FeeCurrency~="cash" and a.FeeCurrency~="gold" and a.FeeCurrency~="mwcoin") then
        return reject("Проверьте параметры гаража.")
      end
      for _,k in ipairs({"expectedRevision","Enabled","CooldownSeconds","FeeEnabled","FeeCurrency","FeeAmount"}) do
        fields[k]=a[k]
      end
    end
    for k in pairs(a) do if fields[k]==nil then return reject("Лишний параметр.") end end
    local raw=env.MidwayGarage.panel(json.encode({args=fields}),req.id)
    local reply=json.decode(raw,1048576)
    if reply.id~=req.id or reply.command~=req.command or reply.source~="ue4ss" then return uncertain() end
    if reply.ok~=true then
      if action=="configure" then return uncertain() end
      return reject("Не удалось прочитать данные гаража.")
    end
    local data=reply.data
    if type(data)~="table" or data.requestId~=a.garageRequestId then return uncertain() end
    if action=="list" then
      if data.steamId~=fields.steamId or type(data.garage)~="table" or data.garage==json.null then
        return reject("Не удалось подтвердить список машин.")
      end
      if not next(data.garage) then
        if not raw:match('"garage"%s*:%s*%[%s*%]') then return reject("Неверный формат списка.") end
        data.garage=json.emptyList
      end
    end
    return done(data)
  end
  if req.command=="weather_snapshot" then return weather() end
  local rows=roster()
  if not rows then return reject("Состав игроков пока не подтверждён.") end
  local command=req.command
  if command=="list_players" or command=="players_snapshot" then
    local players={}
    for i,p in ipairs(rows) do players[i]=row(p) end
    return done({players=#players==0 and json.emptyList or players,count=#players,source="ue4ss-live",
      runtimeReady=true,runtimeConfirmed=true,runtimeAgeSeconds=0,cacheAgeSeconds=0,
      safeZeroPlayersProof=#players==0,snapshotUtc=nowUtc(),
      serverStats={playerCount=#players,fresh=true,ageSeconds=0}})
  end
  if command=="player_details" or command=="resolve_player_target" then
    local p=selectTarget(rows,req.args,false)
    if not p then return reject("Цель не определена однозначно.") end
    if command=="player_details" then return done({player=row(p)}) end
    local result=row(p)
    result.itemRecipientVersion=1
    return done(result)
  end
  if command=="teleport_player" then return teleportPlayer(req,rows) end
  if command=="player_plugin_command" then return plugin(req,rows) end
  if command=="kill_feed_broadcast" then return killFeed(req,rows) end
  if command=="scheduled_events_run" then return runAnnouncement(req,rows) end
  return chat(req,rows)
end

local active,previousBeat,completed=nil,0,0
local commands={shop_journal=true,welcome_pack_reset_status=true,welcome_pack_reset_preview=true,home_list=true,rental_history=true,animal_hunt_status=true,virtual_garage=true,player_wallet=true,list_players=true,players_snapshot=true,player_details=true,
  resolve_player_target=true,weather_snapshot=true}
local writes={welcome_pack_reset_all=true,chat_target=true,chat_broadcast=true,panel_chat=true,teleport_player=true,
  player_plugin_command=true,kill_feed_broadcast=true,scheduled_events_run=true}
local COMMAND="command.json"
local CLAIM="claimed.json"
local RECEIPT="result.json"
local JOURNAL="issued.json"

local function read(name)
  local f,_,errno=io.open(root..name,"rb")
  if not f then return nil,errno end
  local body=f:read(65537)
  f:close()
  if not body or #body>65536 then return nil,-1 end
  local good,obj=pcall(json.decode,body,65536)
  if not good or type(obj)~="table" or obj==json.null then return nil,-1 end
  return obj
end

-- Publish only complete JSON. A backup covers Windows runtimes where rename
-- does not replace an existing file. Never re-run an action to repair a receipt.
local function publish(name,obj)
  local path=root..name
  local tmp=path..".partial"
  local encoded=json.encode(obj)
  assert(utf8.len(encoded),"invalid text")
  local f=assert(io.open(tmp,"wb"))
  local wrote=f:write(encoded)
  local closed=f:close()
  assert(wrote and closed)
  if os.rename(tmp,path) then return end
  os.remove(path..".old")
  assert(os.rename(path,path..".old"))
  if not os.rename(tmp,path) then
    os.rename(path..".old",path)
    error("publish failed")
  end
  os.remove(path..".old")
end

local function epoch(s)
  if type(s)~="string" then return nil end
  s=s:gsub("%+00:00$","Z"):gsub("%.%d+Z$","Z")
  local y,m,d,h,mi,sec=s:match("^(%d%d%d%d)%-(%d%d)%-(%d%d)T(%d%d):(%d%d):(%d%d)Z$")
  if not y then return nil end
  y,m,d,h,mi,sec=tonumber(y),tonumber(m),tonumber(d),tonumber(h),tonumber(mi),tonumber(sec)
  if y<1970 or y>2099 or m<1 or m>12 or d<1 or h>23 or mi>59 or sec>59 then return nil end
  local months={31,(y%4==0 and 29 or 28),31,30,31,30,31,31,30,31,30,31}
  if d>months[m] then return nil end
  local days=(y-1970)*365+math.floor((y-1969)/4)+d-1
  for i=1,m-1 do days=days+months[i] end
  return ((days*24+h)*60+mi)*60+sec
end

fresh=function(req)
  local t=epoch(req.createdUtc)
  local ttl=req.timeoutMs or 10000
  if not t or not finite(ttl) or ttl<1000 or ttl>60000 then return false end
  local elapsed=os.time()-t
  return elapsed>=-3 and elapsed*1000<ttl
end

local function reserve(req, journal)
  local JOURNAL=journal or JOURNAL
  local list,err=read(JOURNAL)
  if not list then
    -- Missing and unreadable are distinct. A lost interrupted rename must
    -- never be interpreted as a fresh installation.
    local _,old=read(JOURNAL..".old")
    if err~=2 or old~=2 then return false end
    list={}
  end
  local now=os.time()
  local retained,count={},0
  for id,at in pairs(list) do
    if type(id)~="string" or not finite(at) then return false end
    if at>=now-90 then
      if id==req.id then return false end
      retained[id]=at
      count=count+1
    end
  end
  if count>=512 then return false end
  retained[req.id]=now
  publish(JOURNAL,retained)
  return true
end

local function valid(req)
  return type(req)=="table" and type(req.id)=="string" and #req.id<=96 and
    req.id:match("^[%w_.%-]+$") and type(req.command)=="string" and
    #req.command<=64 and req.command:match("^[a-z][a-z0-9_%-]*$")
end


-- The original scheduler selects due jobs. Only presentation of a literal
-- announcement is supported here. No server command interpreter is involved.
local boot=os.time()
SCHEDULED_EVENT_BOOT_ID=tostring(boot)
SCHEDULED_EVENT_STARTUP_DONE=false
local ledger
function scheduledEventRunSeen(key)
  for _,last in pairs(ledger) do if key==last then return true end end
  return false
end
local function extractSetting(job,names,fallback)
  return setting(job,names[1],fallback==nil and "" or fallback)
end
extractStringAny=extractSetting
extractNumberAny=extractSetting
extractBoolAny=extractSetting

local function announcement(job)
  if type(job)~="table" or not setting(job,"Enabled",false) then return nil end
  if setting(job,"Mode","Command"):lower()~="command" then return nil end
  local command=setting(job,"CommandTemplate","")
  local action,text=command:match("^%s*#?(%a+)%s+(.+)$")
  if not action or action:lower()~="announce" or #text>220 or text:match("^%s*$") or
     text:find("[%z\1-\31\127]") or text:find("{[%w_]+}") or not utf8.len(text) then return nil end
  return text
end

eventRunner=(function()
-- Compiled inside the standalone server bridge. Only opt-in, live admins can
-- supply the SCUM command channel. Never store an Unreal object across callbacks.
local journal="scheduled-runs.json"
local operator,active,queued,nextPoll=nil,nil,false,0
local modes={airdrop=true,worldevent=true,spawnitems=true}
local classes={BP_CargoDropEvent=true,BP_EncounterCargoDropEvent=true,BP_DeathmatchGameEvent=true,
               BP_TeamDeathmatchGameEvent=true,BP_CTFGameEvent=true,BP_DropZoneGameEvent=true}

local function clean(s,n)
  assert(type(s)=="string" and #s>0 and #s<=n and utf8.len(s) and not s:find("[%z\1-\31\127]"))
  return s
end
local function list(t,key,limit)
  local items=setting(t,key,{})
  assert(#items<=limit)
  for k in pairs(items) do assert(math.type(k)=="integer" and k>0 and k<=#items) end
  return items
end
local function coords(p,labels)
  local values={}
  for i,key in ipairs({"X","Y","Z"}) do
    local v=setting(p,key,math.huge)
    assert(finite(v) and math.abs(v)<=(i==3 and 150000 or 768000))
    values[i]=(labels and key.."=" or "")..(string.format("%.3f",v):gsub(",","."))
  end
  assert(math.abs(setting(p,"X",0))+math.abs(setting(p,"Y",0))>0)
  return table.concat(values," ")
end
local function add(items,id,qty,stack)
  assert(type(id)=="string" and #id<=160 and id:match("^[a-zA-Z0-9_]+$") and id:find("[a-zA-Z]"))
  assert(finite(qty) and qty>=1 and qty<=100 and qty%1==0)
  local line="SpawnItem "..id.." "..math.floor(qty)
  local suffix=""
  if stack then
    assert(finite(stack) and stack>=1 and stack<=1000 and stack%1==0)
    suffix=" StackCount "..math.floor(stack)
  end
  items[#items+1]={line=line,suffix=suffix,qty=qty}
end
local function parseItems(cfg,job)
  local name=clean(setting(job,"ItemSet",""),100)
  local selected
  for _,row in ipairs(list(cfg,"ItemSets",100)) do
    if gameplay.lower(setting(row,"Name",""))==gameplay.lower(name) then
      assert(not selected)
      selected=row
    end
  end
  local text=clean(setting(assert(selected),"ItemsText",""),8192)
  local items={}
  for part in text:gmatch("[^;]+") do
    local id,n,extra=part:match("^ *([a-zA-Z0-9_]+) *| *(%d+) *(.-) *$")
    local stack
    if extra and extra~="" then stack=assert(tonumber(extra:match("^| *(%d+)$"))) end
    add(items,id,tonumber(n),stack)
  end
  assert(#items>0 and #items<=integer(job,"MaxItemsPerRun",30,1,100))
  return items
end
local function makePlan(source,cfg,index,now,rows)
  assert(setting(cfg,"Enabled",false))
  local point=source=="point-item-spawn"
  local job=assert(list(cfg,point and "Rules" or "Jobs",point and 64 or 100)[index])
  assert(setting(job,"Enabled",false))
  local mode=point and "spawnitems" or setting(job,"Mode",""):lower()
  assert(modes[mode])
  local name=clean(setting(job,"Name",""),120)
  local key=(point and "rule:"..clean(setting(job,"Id",""),100) or "job:"..gameplay.lower(name))
  local points,items,template={},nil,setting(job,"CommandTemplate","")
  if point then
    assert(#rows>=integer(job,"MinOnlinePlayers",0,0,1000))
    points=list(job,"Positions",100)
    items={}
    for _,v in ipairs(list(job,"Items",30)) do
      add(items,setting(v,"ItemId",""),integer(v,"Quantity",0,1,100))
    end
  else
    local group=gameplay.lower(setting(job,"PointGroup",""))
    for _,p in ipairs(list(cfg,"Points",200)) do
      if group=="" or gameplay.lower(setting(p,"Group",""))==group then points[#points+1]=p end
    end
    if mode=="spawnitems" then
      assert(template=="")
      items=parseItems(cfg,job)
    end
  end
  assert(#points>0)
  local commands,total={},0
  local count=point and 1 or math.min(#points,integer(job,"PointCount",1,1,10))
  local event=mode=="airdrop" and "BP_CargoDropEvent" or setting(job,"WorldEventClass","")
  local first
  local pick=point and math.random(#points)
  if not items then
    assert(classes[event])
    local expected="ScheduleWorldEvent "..event.." X={X} Y={Y} Z={Z}"
    assert(template=="" or template==expected or template=="ScheduleWorldEvent {WorldEventClass} X={X} Y={Y} Z={Z}")
  end
  for i=1,count do
    local p=points[pick or (now+i-1)%#points+1]
    first=first or p
    if items then
      local location=" Location "..coords(p,false)
      for _,v in ipairs(items) do
        total=total+v.qty
        commands[#commands+1]=v.line..location..v.suffix
        assert(total<=300 and #commands<=100)
      end
    else
      commands[#commands+1]="ScheduleWorldEvent "..event.." "..coords(p,true)
    end
  end
  assert(#commands>0)
  local tags={Point=setting(first,"Name",name),ItemSet=setting(job,"ItemSet",""),WorldEventClass=event}
  local msg=setting(job,"Announcement",""):gsub("{(%w+)}",function(tag) return assert(tags[tag]) end)
  if msg~="" then clean(msg,220) end
  return commands,key,name,msg
end

local function state()
  local s,err=read(journal)
  if not s then
    local _,old=read(journal..".old")
    assert(err==2 and old==2)
    return {version=1,seq=0,slots={}}
  end
  assert(s.version==1 and math.type(s.seq)=="integer" and s.seq>0 and type(s.slots)=="table")
  assert(type(s.last)=="table" and s.last.seq==s.seq and s.slots[s.last.key])
  for key,slot in pairs(s.slots) do
    assert(type(key)=="string" and type(slot)=="table" and finite(slot.at))
  end
  return s
end
local function persist(s)
  assert(#json.encode(s)<=63000)
  publish(journal,s)
  local after=state()
  assert(after.seq==s.seq and after.last.phase==s.last.phase and after.last.sent==s.last.sent)
end
local function access(identity)
  assert(identity and current() and onGameThread())
  return rewards.admin(rewardContext,identity.id,identity.runtime,identity.rpc)
end
local function same(a,b)
  return a and b and a.id==b.id and a.runtime==b.runtime and a.rpc==b.rpc
end
local function stage(run)
  assert(active==run and operator==run.issuer and os.time()<=run.deadline and not rewards.busy())
  local actor=access(run.issuer)
  local cfg,raw=config(run.source,true)
  assert(raw==run.raw)
  if run.source=="point-item-spawn" then
    local job=list(cfg,"Rules",64)[run.index]
    assert(#assert(roster())>=integer(job,"MinOnlinePlayers",0,0,1000))
  end
  local s=state()
  local r=s.last
  assert(s.seq==run.seq and r.phase=="sending" and r.sent==run.sent and r.key==run.key)
  local number=run.sent+1
  local command=assert(run.commands[number])
  -- The durable reservation precedes every RPC. A crash or uncertain reply
  -- must leave this series blocked until an administrator checks the world.
  local answer=actor.rpc:Chat_Server_ProcessAdminCommand(ueString(command))
  assert(answer~=false)
  r.sent=number
  if number==#run.commands then r.phase="sent" end
  persist(s)
  run.sent=number
  if r.phase=="sent" then
    active=nil
    if run.msg~="" then
      pcall(function() chat({command="chat_broadcast",args={channel="server",message=run.msg},
                             createdUtc=nowUtc(),timeoutMs=5000},roster()) end)
    end
    return
  end
  local fired=false
  local accepted=ExecuteWithDelay(650,function()
    if fired or not current() or active~=run then return end
    fired=true
    local ok,res=pcall(ExecuteInGameThread,function()
      if not current() or active~=run or run.sent~=number then return end
      if not pcall(stage,run) then active=nil end
      RUNTIME_ROOT_CACHE={}
    end)
    if not ok or res==false then active=nil end
  end)
  assert(accepted~=false)
end

local function control(p,arg)
  local id={id=p.steam,runtime=p.runtimeKey,rpc=p.rpcKey}
  if not pcall(access,id) then return "Нужен подключённый администратор из AdminUsers.ini." end
  local verb=gameplay.lower(arg)
  if verb=="off" then
    operator,active=nil,nil
    return "Планировщик игровых команд приостановлен. Проверьте незавершённые выдачи."
  end
  local s=state()
  local r=s.last
  if active and active.deadline<os.time() then active=nil end
  if operator and not pcall(access,operator) then operator,active=nil,nil end
  if operator and not same(operator,id) then return "Планировщик уже подключён другим администратором." end
  if verb=="on" or verb=="manual" then
    if active then return "Дождитесь окончания задания." end
    if r and r.phase=="sending" then return "Проверьте задание №"..s.seq.." перед включением. /events status" end
    id.auto=verb=="on"
    id.jobsAt=0
    operator=id
    nextPoll=0
    return id.auto and "Включены расписание и ручной запуск до выхода. Отключить: /events off" or
                       "Разрешён только ручной запуск из панели до выхода. Отключить: /events off"
  end
  local ack=verb:match("^ack +(%d+)$")
  if ack then
    if not r or tonumber(ack)~=r.seq or r.phase~="sending" or active then return "Нет такого прерванного задания." end
    r.phase="checked"
    persist(s)
    operator=nil
    return "Проверка записана. Задание не повторялось. Для включения используйте /events on."
  end
  if verb~="" and verb~="status" then return "/events on | manual | off | status | ack номер" end
  local summary=operator and (operator.auto and "Расписание включено." or "Только ручной запуск.") or "Выключено."
  if not r then return summary.." Записей нет." end
  local detail=r.phase=="sending" and (active and "В работе." or "Прервано. После сверки /events ack "..r.seq)
        or r.phase=="checked" and "Проверено вручную." or "Проверьте в мире."
  return summary.." №"..r.seq.." Передано "..r.sent.."/"..r.count..". "..detail
end
local function slotFor(source,job,now,old,manual)
  local point=source=="point-item-spawn"
  local slot={at=now,boot=old and old.boot or "",minute=old and old.minute or ""}
  local due=manual
  if old and now-old.at<60 then return end
  if not point and setting(job,"RunOnStartup",false) and login.stamp and slot.boot~=login.stamp then
    slot.boot=login.stamp
    due=true
  end
  local times=point and "" or setting(job,"ScheduleTimes","")
  if times:find("[^,; \t\r\n]") then
    local stamp=os.date("%Y%m%d%H%M",now)
    for t in times:gmatch("[^,; \t\r\n]+") do
      if t==os.date("%H:%M",now) and slot.minute<stamp then
        slot.minute=stamp
        due=true
      end
    end
  else
    local interval=integer(job,"IntervalMinutes",0,point and 1 or 0,43200)
    if interval>0 and (not old or now-old.at>=interval*60) then due=true end
  end
  if due then return slot end
end
local function run(source,index,manual,rows,now,cfg,raw,s)
  if not operator or (manual and not pcall(access,operator)) then
    operator,active=nil,nil
    return reject("Администратору нужно включить /events manual или /events on в игре.")
  end
  if active and active.deadline<now then active=nil end
  if active or rewards.busy() then return reject("Другое задание или выдача ещё выполняется.") end
  s=s or state()
  if s.last and s.last.phase=="sending" then
    operator=nil
    return reject("Проверьте прерванное задание в игре через /events status. Повтор остановлен.")
  end
  if not cfg then cfg,raw=config(source,true) end
  local point=source=="point-item-spawn"
  local group=list(cfg,point and "Rules" or "Jobs",point and 64 or 100)
  local job=group[index]
  if not job or not setting(cfg,"Enabled",false) or not setting(job,"Enabled",false) then
    return reject("Задание отсутствует или отключено.")
  end
  local name=clean(setting(job,"Name",""),120)
  local function identity(v)
    return point and "rule:"..clean(setting(v,"Id",""),100) or "job:"..gameplay.lower(setting(v,"Name",""))
  end
  local key=identity(job)
  local slot=slotFor(source,job,now,s.slots[key],manual)
  if not slot then return reject("Это задание уже запускали. Проверьте результат в игре.") end
  for i,v in ipairs(group) do
    if i~=index and setting(v,"Enabled",false) and identity(v)==key then return reject("Повтор имени или ID задания.") end
  end
  local ok,commands,checked,_,msg=pcall(makePlan,source,cfg,index,now,rows)
  if not ok or checked~=key then
    return reject("Проверьте класс события, точки, состав набора, число игроков и лимиты.")
  end
  if #commands>1 and type(ExecuteWithDelay)~="function" then return reject("Недоступна отложенная выдача.") end
  s.seq=s.seq+1
  s.slots[key]=slot
  s.last={key=key,seq=s.seq,name=name,phase="sending",sent=0,count=#commands,at=now}
  persist(s)
  local pending={seq=s.seq,key=key,source=source,raw=raw,index=index,issuer=operator,
                 commands=commands,sent=0,deadline=now+15+2*#commands,msg=msg}
  active=pending
  if not pcall(stage,pending) then active,operator=nil,nil;return uncertain() end
  local message="Задание №"..s.seq.." передано. Результат проверьте в игре. Не повторяйте запуск."
  return done({queued=true,gameplayOutcome="unverified",number=s.seq,total=#commands,
               sent=pending.sent,message=message},message)
end
local function pulse(now)
  if not operator or not operator.auto or active and active.deadline>=now then return end
  if not pcall(access,operator) then operator,active=nil,nil;return end
  local rows,s=assert(roster()),state()
  for _,source in ipairs({"scheduled-events","point-item-spawn"}) do
    local cfg,raw=config(source,true)
    if setting(cfg,"Enabled",false) and (source=="point-item-spawn" or now>=operator.jobsAt) then
      local point=source=="point-item-spawn"
      if not point then operator.jobsAt=now+math.ceil(integer(cfg,"PollIntervalMs",15000,1000,60000)/1000) end
      for i,job in ipairs(list(cfg,point and "Rules" or "Jobs",point and 64 or 100)) do
        if setting(job,"Enabled",false) and (point or modes[setting(job,"Mode",""):lower()]) then
          local ok,result=pcall(run,source,i,false,rows,now,cfg,raw,s)
          if not operator or active or (ok and result.ok) then return end
        end
      end
    end
  end
end
local function tick(now)
  if queued or not operator or now<nextPoll then return end
  nextPoll=now+2
  queued=true
  local ok,res=pcall(ExecuteInGameThread,function()
    queued=false
    if not current() or not onGameThread() or not operator then return end
    if not operator.auto then
      if not pcall(access,operator) then operator,active=nil,nil end
      return
    end
    pcall(pulse,os.time())
    RUNTIME_ROOT_CACHE={}
  end)
  if not ok or res==false then queued=false end
end
return {tick=tick,control=control,manual=function(index,rows)
  return run("scheduled-events",index,true,rows,os.time())
end}

end)()
function runAnnouncement(req,rows)
  local i=req.args.index
  if not finite(i) or i<0 or i>=100 or i%1~=0 then return reject("Некорректный номер задания.") end
  local cfg=config("scheduled-events")
  local msg=setting(cfg,"Enabled",false) and announcement(setting(cfg,"Jobs",{})[i+1])
  if not msg and not req.expected then return eventRunner.manual(i+1,rows) end
  if not msg or (req.expected and msg~=req.expected) then
    return reject("Доступны только включённые задания Announce с готовым текстом.")
  end
  return chat({command="chat_broadcast",args={channel="server",message=msg},
    createdUtc=req.createdUtc,timeoutMs=req.timeoutMs},rows)
end

local function submit(req)
  req.createdUtc,req.timeoutMs=nowUtc(),5000
  local pending=true
  ExecuteInGameThread(function()
    if not pending or not current() or not fresh(req) or not onGameThread() then return end
    pending=false
    pcall(readGame,req)
    RUNTIME_ROOT_CACHE={}
  end)
end

local nextSchedule=0
local function schedule(now)
  if now<nextSchedule then return end
  nextSchedule=now+5
  local cfg=config("scheduled-events")
  if not setting(cfg,"Enabled",false) then return end
  nextSchedule=now+math.ceil(integer(cfg,"PollIntervalMs",15000,1000,60000)/1000)
  local jobs=setting(cfg,"Jobs",{})
  local budget=integer(cfg,"MaxRunsPerTick",1,1,5)
  if #jobs>100 then return end
  if not ledger then
    local records,err=read("announcements.json")
    if not records then
      local _,old=read("announcements.json.old")
      if err~=2 or old~=2 then return end
    end
    ledger=records or {}
  end
  -- Keep the most recent slot of each type per job, including over a reload.
  for i,job in ipairs(jobs) do
    local text=announcement(job)
    if text then
      local due,key=shouldRunScheduledJob(job,i,now)
      if due then
        if budget==0 then return end
        local slot=key:match("^%a+")..":"..tostring(i)
        if ledger[slot]~=key then
          ledger[slot]=key
          if slot:find("^startup:") then
            -- A startup announcement also covers the current interval/minute.
            local regular,other=shouldRunScheduledJob(job,i,now)
            if regular then ledger[other:match("^%a+")..":"..tostring(i)]=other end
          end
          local ok=pcall(publish,"announcements.json",ledger)
          if not ok then ledger=nil;return end
          submit({command="scheduled_events_run",args={index=i-1},expected=text})
          budget=budget-1
        end
      end
    end
  end
  SCHEDULED_EVENT_STARTUP_DONE=true
end

-- SCUM SaveFiles logs normally start with the server and use a timestamp
-- as filename. Probe a bounded set of exact filenames without invoking a
-- shell or scanning the game tree. A fixed filename is also supported.
local logDir="../../Saved/SaveFiles/Logs/"
local tail={}
local function openLog(cfg,now)
  local name=setting(cfg,"KillLogFile","")
  if name~="" then
    if not name:match("^kill_%d%d%d%d%d%d%d%d%d%d%d%d%d%d%.log$") then return end
    return name,io.open(logDir..name,"rb")
  end
  local candidates={now,now-1,now-2}
  if login.stamp and not tail.name then
    local paired="kill_"..login.stamp..".log"
    local f=io.open(logDir..paired,"rb")
    if f then return paired,f end
  end
  if not tail.name and (tail.age or 0)<180 then
    for i=0,3 do candidates[#candidates+1]=boot-(tail.age or 0)-i end
    tail.age=(tail.age or 0)+4
  end
  local checked={}
  for _,stamp in ipairs(candidates) do
    for _,fmt in ipairs({"!%Y%m%d%H%M%S","%Y%m%d%H%M%S"}) do
      name="kill_"..os.date(fmt,stamp)..".log"
      if not checked[name] then
        local f=io.open(logDir..name,"rb")
        if f then return name,f end
        checked[name]=true
      end
    end
  end
  if tail.name then return tail.name,io.open(logDir..tail.name,"rb") end
end

local function monitorKills(now)
  local cfg=config("server-kill-feed")
  local announce=setting(cfg,"Enabled",false) and setting(cfg,"ImportSaveFileKillLog",true)
      and setting(cfg,"Source","SaveFilesLogs"):lower()=="savefileslogs"
  local collect=setting(config("player-stats"),"Enabled",false)
  local hunt=setting(config("bounty-hunt"),"Enabled",false)
  if not (announce or collect or hunt) then tail={};return end
  local name,f=openLog(cfg,now)
  if not f then return end
  local size=f:seek("end")
  if not size then f:close();return end
  if tail.name~=name or size<tail.offset or size-tail.offset>65536 then
    -- Do not replay old kills on startup, after rotation, or after a long pause.
    tail={name=name,offset=size}
    f:close()
    return
  end
  local positioned=f:seek("set",tail.offset)
  local data=positioned and f:read(65536)
  f:close()
  if not data then return end
  local wide=data:find("\0",1,true)~=nil
  local ending=wide and "\n\0" or "\n"
  local start,sent=1,0
  feed=cfg
  while sent<5 do
    local a,b=data:find(ending,start,true)
    if not a then break end
    local bytes=data:sub(start,a-1)
    tail.offset=tail.offset+b-start+1
    start=b+1
    if #bytes<=16384 then
      local line=wide and decodeUtf16Le(bytes) or bytes
      if utf8.len(line) then
        local event=parseScumKillLogLine(line)
        if event then
          local ctx={config=config,json=json}
          if collect then pcall(gameplay.recordKill,ctx,event) end
          if hunt then
            local ok,notices=pcall(gameplay.recordBounty,ctx,event)
            if ok and notices then
              for _,message in ipairs(notices) do
                pcall(submit,{command="chat_broadcast",args={message=message,channel="global"}})
              end
            end
          end
          if not announce then sent=sent+1 end
        end
        if event and announce and #event.message<=220 and not event.message:find("%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d") then
          submit({command="kill_feed_broadcast",args={message=event.message}})
          sent=sent+1
        end
      end
    end
  end
end

-- Only plain account/session pairs leave the game thread. No live
-- player object or controller survives the roster callback.
local nextStats,statsCapture,statsWaiting=0,nil,nil
local function pollPlaytime(now)
  if now<nextStats and not statsCapture then return end
  local options=config("player-stats")
  local ctx={config=config,json=json}
  if not setting(options,"Enabled",false) then
    statsCapture,statsWaiting,nextStats=nil,nil,now+4
    gameplay.sample(ctx,{},now)
    return
  end
  if statsCapture then
    local captured=statsCapture
    statsCapture=nil
    if now-captured.at<=5 then gameplay.sample(ctx,captured.players,captured.at) end
  end
  if now<nextStats then return end
  nextStats=now+math.ceil(integer(options,"PlaytimePollIntervalMs",30000,2000,600000)/1000)
  if statsWaiting and now-statsWaiting<10 then return end
  statsWaiting=now
  local accepted=ExecuteInGameThread(function()
    if not current() or statsWaiting~=now then return end
    statsWaiting=nil
    if not onGameThread() or os.time()-now>5 then return end
    pcall(function()
      local rows=roster()
      if not rows then return end
      local pairs={}
      for i,p in ipairs(rows) do pairs[i]={steam=p.steam,runtimeKey=p.runtimeKey} end
      statsCapture={players=pairs,at=os.time()}
    end)
    RUNTIME_ROOT_CACHE={}
  end)
  if accepted==false then statsWaiting=nil end
end
local nextAutomation=0
local function automationTick()
  local now=os.time()
  if now<nextAutomation or type(ExecuteInGameThread)~="function" then return end
  nextAutomation=now+2
  pcall(schedule,now)
  pcall(eventRunner.tick,now)

end


local panelSettings=dofile(panelScripts.."config_mailbox.lua")(json)

local function walletRequest(job)
  local req=job.req
  local a=req.args
  for k in pairs(a) do
    if k~="steamId" and k~="runtimeKey" and k~="name" then return false end
  end
  if type(a.steamId)~="string" or not a.steamId:match("^7656119%d+$") or #a.steamId~=17 or
     type(a.runtimeKey)~="string" or a.runtimeKey=="" or (a.name~=nil and type(a.name)~="string") then
    return false
  end
  local function session()
    local rows=roster()
    local p=rows and selectTarget(rows,a,true)
    if not p or not isValidObject(p.pawn) then return end
    local profile=profileKeyForPlayer(p)
    if not profile:match("^[1-9]%d*$") or #profile>19 then return end
    return profile,p.pcKey,p.psKey,p.pawnKey
  end
  local profile,pc,ps,pawn=session()
  if not profile or not pc or pc=="" or not ps or ps=="" or not pawn or pawn=="" then return false end
  return env.CommunityBalance.wallet(a,req.id,function(valid,_,body)
    if not current() or active~=job or job.response then return end
    local good,result=pcall(function()
      if valid~=true or not fresh(req) or os.time()>=job.walletDeadline then return end
      local profileNow,pcNow,psNow,pawnNow=session()
      if profile~=profileNow or pc~=pcNow or ps~=psNow or pawn~=pawnNow then return end
      local r=json.decode(body,2048)
      if r.id~=req.id or r.ok~=true or r.commandAccepted~=false or r.verified~=false or
          r.uncertain~=false or r.steamId~=a.steamId or r.profileId~=profile then return end
      for _,k in ipairs({"normalBalance","goldBalance","moneyBalance"}) do
        if math.type(r[k])~="integer" or r[k]<-2147483648 or r[k]>2147483647 then return end
      end
      if r.famePoints~=nil and not finite(r.famePoints) then return end
      return done({steamId=r.steamId,normalBalance=r.normalBalance,goldBalance=r.goldBalance,
        moneyBalance=r.moneyBalance,famePoints=r.famePoints})
    end)
    RUNTIME_ROOT_CACHE={}
    job.response=good and result or reject("Не удалось подтвердить баланс и текущий сеанс игрока.")
  end)
end


local welcomeReset=(function()
  local preview,apply,status="welcome_pack_reset_preview","welcome_pack_reset_all","welcome_pack_reset_status"
  local pending={}
  local function token(s)
    return type(s)=="string" and #s>=16 and #s<=96 and s:match("^[A-Za-z0-9_-]+$")
  end
  local function readFile(file,limit,optional)
    local f,_,code=io.open(env.STATE_DIR.."\\"..file,"rb")
    if not f then assert(optional and code==2);return nil end
    local raw=f:read(limit+1)
    local closed=f:close()
    assert(closed and type(raw)=="string" and #raw<=limit)
    return raw
  end
  local function checkClean(file)
    -- Refuse an interrupted replacement instead of treating a missing
    -- canonical file as an empty receipt or an unused operation token.
    for _,suffix in ipairs({".nedjin-new",".nedjin-rollback"}) do
      assert(not readFile(file..suffix,1,true))
    end
  end
  local function installation()
    local id=readFile("installation.id",32)
    assert(#id==32 and id:match("^%x+$"))
    return id
  end
  local function validate(r,server,isPreview)
    assert(type(r)=="table" and r.module=="welcome-pack-reset" and r.version==1 and
      r.includesOffline==true and token(r.requestId) and r.serverId==server and
      math.type(r.rows)=="integer" and r.rows>=0 and r.rows<=4194304 and
      math.type(r.players)=="integer" and r.players>=0 and r.players<=r.rows and
      (r.players==0)==(r.rows==0))
    if isPreview then assert(r.status=="preview" and r.updated==nil)
    else assert((r.status=="prepared" or r.status=="applied") and math.type(r.updated)=="integer" and r.updated>0) end
    local out={module=r.module,version=1,status=r.status,serverId=server,requestId=r.requestId,
      rows=r.rows,players=r.players,includesOffline=true,updated=r.updated}
    for k in pairs(r) do assert(out[k]~=nil) end
    return out
  end
  local function receipt(server)
    local file="welcome-pack-reset.json"
    checkClean(file)
    local raw=readFile(file,4096,true)
    if not raw then return {module="welcome-pack-reset",version=1,serverId=server,status="none"} end
    return validate(json.decode(raw,4096),server,false)
  end
  local function unconfirmed()
    return {ok=false,outcome="reset_not_confirmed",retrySafe=false,gameplayOutcome="unverified",
      message="Сброс не подтверждён. Не повторяйте операцию. Проверьте квитанцию и таймеры на этом сервере."}
  end
  local function handle(req,phase)
    local cmd,a=req.command,req.args
    local server=installation()
    local previous=receipt(server)
    if cmd==status then
      assert(next(a)==nil)
      return done(previous)
    end
    assert(env.WelcomePackReset and type(env.WelcomePackReset.command)=="function")
    local id=a.requestId
    assert(token(id))
    for k in pairs(a) do
      assert(k=="requestId" or (cmd==apply and (k=="serverId" or k=="confirm")))
    end
    if cmd==apply then
      assert(a.serverId==server and a.confirm=="RESET_WELCOME_PACK_ALL")
    end
    if previous.status=="prepared" then return unconfirmed() end
    if previous.requestId==id then
      -- A lost response must not clear timers created after the first reset.
      assert(cmd==apply and previous.status=="applied")
      return done(previous)
    end
    local now=os.time()
    for k,p in pairs(pending) do
      if now<p.at or now-p.at>90 or p.server~=server then pending[k]=nil end
    end
    local planned=pending[id]
    if cmd==preview then
      assert(not planned)
    else
      assert(cmd==apply and planned and planned.previous==previous.requestId)
    end
    local backup="welcome-pack-reset-"..id..".backup.json"
    checkClean(backup)
    assert(not readFile(backup,1,true))
    checkClean("welcome-pack-timers.json")
    local cached=env.STATE_ARRAY_CACHE[env.STATE_DIR.."\\welcome-pack-timers.json"]
    if cached and (cached.dirty or cached.readError) then
      return reject("Таймеры ещё сохраняются или недоступны. Сброс не запускался.")
    end
    if cmd==apply then
      -- Reserve only after checking the payload, installation and preview.
      -- The actual handler checks pending grants, exact timer bytes, backup,
      -- prepared/applied receipts, canonical timer file and game-thread cache.
      assert(reserve(req))
      pending[id]=nil
      phase.started=true
    end
    local raw=env.WelcomePackReset.command(cmd,json.encode({args=a}),req.id)
    local reply=json.decode(raw,8192)
    assert(reply.id==req.id and reply.command==cmd and reply.source=="ue4ss" and reply.ok==true)
    local result=validate(reply.data,server,cmd==preview)
    assert(result.requestId==id and installation()==server)
    if cmd==preview then
      pending[id]={server=server,rows=result.rows,players=result.players,at=now,previous=previous.requestId}
      return done(result)
    end
    pending={}
    assert(result.status=="applied" and result.rows==planned.rows and result.players==planned.players)
    assert(json.encode(receipt(server))==json.encode(result))
    return done(result)
  end
  return function(req)
    local phase={}
    local ok,result=pcall(handle,req,phase)
    if ok then return result end
    if phase.started then return unconfirmed() end
    if req.command==status then return reject("Не удалось проверить квитанцию этого сервера.") end
    return reject("Сброс не запускался. Проверьте сервер, журнал таймеров и срок подтверждения.")
  end
end)()

local function dispatch(job)
  local req=job.req
  if not fresh(req) then return reject("Истёк срок команды или неверно время.") end
  local cmd=req.command
  if cmd=="panel_config" then
    local a=req.args
    if type(a)=="table" and a.op=="save" and a.key=="virtual-garage" then
      return done({status=409})
    end
    if type(a)=="table" and a.op=="save" and a.key=="vehicle-tax" then
      local valid,config=pcall(json.decode,a.after)
      if not valid or not env.CommunityTax or not env.CommunityTax.validate(config) then
        return done({status=400})
      end
    end
    return done(panelSettings(req,reserve))
  end
  if cmd=="vehicle_tax_status" or cmd=="vehicle_tax_preview" then
    local service=env.CommunityTax
    if not service then return reject("Нет подключения к журналу налогов.") end
    if cmd=="vehicle_tax_status" then return done(service.status(json.emptyList)) end
    if type(req.args)~="table" or type(req.args.config)~="table" then
      return reject("Для расчёта нужны настройки налога.")
    end
    local accepted,message=service.preview(req.args.config,function(valid,value)
      if active~=job or job.response or not current() then return end
      job.response=valid and done(value) or reject(value)
    end,json.emptyList)
    if not accepted then return reject(message) end
    return
  end
  if cmd=="ping" or cmd=="bridge_version" then
    return done({bridge="ScumNeDjinBridge",version="community-runtime-1",utc=nowUtc()})
  end
  if cmd=="queue_status" then
    return done({available=true,depth=0,active=0,completed=completed,maxDepth=1,
      preview=json.emptyList,source="nedjin_bridge"})
  end
  if not commands[cmd] and not writes[cmd] then return reject("Команда не поддерживается.") end
  if req.args==nil then req.args={} end
  if type(req.args)~="table" or req.args==json.null or req.args[1]~=nil then return reject("Проверьте параметры.") end
  if type(ExecuteInGameThread)~="function" then return reject("Игровой поток недоступен.") end
  if cmd=="player_wallet" then job.walletDeadline=os.time()+10 end
  local mutation=writes[cmd] or (cmd=="virtual_garage" and req.args.action=="configure")
  if mutation and cmd~="welcome_pack_reset_all" and not reserve(req) then return reject("Команда уже принята или журнал недоступен.") end
  local function run()
    if not current() or active~=job or job.started or job.response then return end
    job.started=true
    if not fresh(req) then job.response=reject("Истёк срок команды.");return end
    if type(IsInGameThread)=="function" then
      local known,inside=pcall(IsInGameThread)
      if not known or not inside then job.response=reject("Игровой поток не подтверждён.");return end
    end
    if cmd=="welcome_pack_reset_status" or cmd=="welcome_pack_reset_preview" or cmd=="welcome_pack_reset_all" then
      job.response=welcomeReset(req)
      return
    end
    if cmd=="player_wallet" then
      local ok,queued=pcall(walletRequest,job)
      RUNTIME_ROOT_CACHE={}
      if not ok or queued~=true then job.response=reject("Проверка баланса занята или сеанс игрока не подтверждён.") end
      return
    end
    local ok,reply=pcall(readGame,req)
    RUNTIME_ROOT_CACHE={}
    if ok and type(reply)=="table" then job.response=reply
    elseif mutation then job.response=uncertain()
    else job.response=reject("Не удалось прочитать данные игры.") end
  end
  local accepted,flag=pcall(ExecuteInGameThread,run)
  if not job.started and (not accepted or flag==false) then return reject("Игровой поток не ответил.") end
end

-- The panel reads these fields from the receipt root. Preserve the nested
-- response for direct clients. Envelope and operation identifiers stay private.
local exposed={"players","player","count","runtimeReady","runtimeConfirmed","runtimeAgeSeconds",
  "cacheAgeSeconds","safeZeroPlayersProof","snapshotUtc","serverStats","name","steamId","runtimeKey",
  "profileId","userProfileId","serverUserProfileId","online","status","positionSource","x","y","z",
  "yaw","ping","score","itemRecipientVersion","bridge","version","utc","available","depth","active",
  "completed","maxDepth","preview","targeted","channel","filtered","queued","lines","route"}
for key in pairs(weatherFields) do exposed[#exposed+1]=key end

local function finish(job)
  local response=job.response
  response.id,response.command,response.source=job.req.id,job.req.command,"bridge"
  if response.ok and response.data then
    for _,k in ipairs(exposed) do response[k]=response.data[k] end
  end
  local good,encoded=pcall(json.encode,response)
  if not good or not utf8.len(encoded) then
    response=uncertain()
    response.id,response.command,response.source=job.req.id,job.req.command,"bridge"
  end
  publish(RECEIPT,response)
  assert(os.remove(root..CLAIM))
  active=nil
  completed=completed+1
end

local function tick()
  if os.time()~=previousBeat then
    publish("heartbeat.json",{utc=nowUtc(),bridge="ScumNeDjinBridge",version="community-runtime-1",
      chatHooks=chatHookState,
      loginJournal=not login.stamp and "waiting" or (login.ready and "ready" or "reading")})
    previousBeat=os.time()
  end
  if active then
    if active.walletDeadline and not active.response and
       (os.time()>=active.walletDeadline or not fresh(active.req)) then
      active.response=reject("Истекло время проверки баланса.")
    end
    if not active.response and not active.started and not fresh(active.req) then
      active.response=reject("Игровой поток не успел принять команду.")
    end
    if active.response then finish(active) end
    return
  end
  local req,err=read(CLAIM)
  if req or err~=2 then
    if valid(req) then
      -- A previous process may already have executed this request.
      active={req=req,response=uncertain()}
      finish(active)
    end
    return
  end
  req=read(COMMAND)
  if not valid(req) then return end
  if not os.rename(root..COMMAND,root..CLAIM) then return end
  -- Use the actual claimed file, never the pre-rename snapshot.
  req=read(CLAIM)
  if not valid(req) then return end
  local job={req=req}
  active=job
  local ok,reply=pcall(dispatch,job)
  if not ok then
    job.response=job.started and uncertain() or reject("Не удалось подготовить команду.")
  elseif reply then job.response=reply end
  if job.response then finish(job) end
end

assert(type(LoopAsync)=="function","UE4SS LoopAsync required")
env.ScumNeDjinLocalSession=owner
local retryCommands=installCommands()
env.CommunityManagedRequest=function(body)
  if type(body)~="string" or #body>2097152 then return false end
  local ok,req=pcall(json.decode,body,2097152)
  if not ok or not valid(req) or #req.id~=32 or not req.id:match("^%x+$") or not fresh(req) then return false end
  if env.COMMUNITY_SERVER_APP~=true and req.command~="community_action" and req.command~="bridge_version" then
    return false
  end
  if type(req.args)~="table" or req.args==json.null then return false end
  if env.extractString(body,"command")~=req.command or env.extractString(body,"id")~=req.id then return false end
  return reserve(req,"managed-issued.json")
end
local polling=false
LoopAsync(200,function()
  if not current() then return true end
  if not polling then
    polling=true
    pcall(retryCommands,os.time())
    pcall(pollLogins,os.time())
    local ok=pcall(tick)
    if current() then pcall(automationTick);pcall(rewards.tick,rewardContext) end
    polling=false
    if not ok and previousBeat~=0 then previousBeat=0 end
  end
  return false
end)
