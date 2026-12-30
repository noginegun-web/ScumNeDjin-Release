-- SCUM priority access only. There are no game objects or player lookups here.
local M = {}
local ini = "..\\..\\Saved\\Config\\WindowsServer\\WhitelistedUsers.ini"
local limit = 4194304
local bom = "\239\187\191"

-- Unlike readAll, distinguish a missing file from a sharing violation or
-- partial read. Never treat a locked/manual list as an empty list.
local function read(path)
  local file, _, code = io.open(path, "rb")
  if not file and code == 2 then return nil end
  assert(file, "open")
  local size = file:seek("end")
  local raw
  if size and size <= limit and file:seek("set", 0) then raw = file:read("*a") end
  assert(file:close() and raw and #raw == size, "read")
  return raw
end

local function recover(path)
  local data = read(path)
  if data == nil and read(path .. ".nedjin-rollback") ~= nil then
    -- writeAll was interrupted between its two Windows renames.
    assert(os.rename(path .. ".nedjin-rollback", path))
    data = assert(read(path))
  end
  return data
end

local function save(path, before, after)
  assert(#after <= limit, "size")
  local ok, reason = writeAll(path, after, function(backup)
    if not backup then return before == nil end
    return read(backup) == before
  end)
  if not ok then error(reason or "write", 0) end
  assert(read(path) == after, "readback")
end

local function valid(id)
  return type(id) == "string" and #id == 17 and id:match("^765611%d+$") ~= nil
end

local function parse(json, raw)
  local spans = {}
  local config = json.decode(raw, limit, spans)
  local function check(item, mark)
    local range = spans[item]
    assert(range and raw:sub(range[1], range[1]) == mark, "shape")
    return range
  end
  check(config, "{")
  local enabled = config.Enabled
  if enabled == nil then enabled = config.enabled end
  assert(enabled == nil or type(enabled) == "boolean", "enabled")
  local result = {enabled=enabled ~= false, raw=raw, rows={}, arrays={}}
  for _, key in ipairs({"Members", "members"}) do
    local members = config[key]
    if members ~= nil then
      table.insert(result.arrays, check(members, "["))
      for _, row in ipairs(members) do
        local range = check(row, "{")
        local steam = row.SteamId or row.steamId or row.SteamID or row.steamID or row.Steam or row.steam
        -- Never recover an ID by nickname, profile, or a rounded JSON float.
        local id = type(steam) == "string" and vipTrim(steam) or ""
        result.rows[#result.rows+1] = {
          id=valid(id) and id or nil, raw=raw:sub(range[1], range[2]), member=row
        }
      end
    end
  end
  assert(#result.arrays > 0 or not result.enabled, "members")
  table.sort(result.arrays, function(a,b) return a[1] > b[1] end)
  return result
end

-- Keep all pre-existing lines byte-for-byte, including comments and a UTF-8
-- BOM. Only one bare line per ID can belong to us, even if an admin adds a copy.
local function plan(raw, owned, wanted)
  assert(not raw:find("\0", 1, true), "encoding")
  local prefix = raw:sub(1,3) == bom and bom or ""
  local eol = raw:match("\r\n") or raw:match("[\r\n]") or "\r\n"
  local out, seen, managed = {prefix}, {}, {}
  local added, removed, pos = {}, 0, #prefix+1
  while pos <= #raw do
    local first, last = raw:find("[\r\n]", pos)
    if first and raw:sub(first,first+1) == "\r\n" then last = last+1 end
    local line = raw:sub(pos, first and first-1 or #raw)
    local id = line:match("^%s*(%d+)%s*$")
    if id then seen[id] = true end
    if owned[line] and not managed[line] then
      managed[line] = true
      if not wanted[line] then
        removed = removed+1
      else
        out[#out+1] = raw:sub(pos,last or #raw)
      end
    else
      out[#out+1] = raw:sub(pos,last or #raw)
    end
    pos = (last or #raw)+1
  end
  for id in pairs(wanted) do
    if not seen[id] then added[#added+1] = id end
  end
  table.sort(added)
  local keep = {}
  for id in pairs(managed) do if wanted[id] then keep[id] = true end end
  if #added > 0 then
    -- If the final manual line has no terminator, insert before that
    -- line instead of permanently changing it.
    local tail
    if #out > 1 and not out[#out]:match("[\r\n]$") then tail = table.remove(out) end
    for _, id in ipairs(added) do
      out[#out+1] = id .. eol
      keep[id] = true
    end
    if tail then out[#out+1] = tail end
  end
  return table.concat(out), keep, added, removed
end

function M.new(json)
  -- Don't switch existing VIP grants to an incompatible codec on a partial update.
  parse(json, '{"Members":[]}')
  local ledger = STATE_DIR .. "\\vip-priority.json"
  local service, cached = {}, nil
  local bases = {CONFIG_OVERLAY_DIR, LEGACY_CONFIG_OVERLAY_DIR, CONFIG_DIR, LEGACY_CONFIG_DIR}
  local function source()
    -- Same precedence as configText. Never overwrite a legacy installation.
    for index, base in ipairs(bases) do
      local path = base .. "\\vip-system.json"
      for _, suffix in ipairs({".live", ""}) do
        local raw = read(path .. suffix)
        if raw then
          if not cached or cached.raw ~= raw or cached.path ~= path .. suffix then
            cached = parse(json, raw)
            cached.path, cached.legacy = path .. suffix, index%2 == 0
          end
          local dest = cached.legacy and bases[index-1] .. "\\vip-system.json" or cached.path
          return cached, dest
        end
      end
    end
    return nil, vipConfigPath()
  end

  -- Grants and reconciliation must use the same source. A default is allowed
  -- only for the first grant, when there is no configuration at any location.
  function service.source()
    return pcall(source)
  end

  local phase, nextCheck, lastError, lastReport = "start", 0, nil, 0
  local function sync(now)
    phase = "config"
    local config = assert(source(), "missing")
    local wanted = {}
    if config.enabled then
      for _, row in ipairs(config.rows) do
        if row.id and vipObjectActive(row.member, now) then wanted[row.id] = true end
      end
    end

    phase = "ledger"
    local previous = recover(ledger)
    local state = {version=1,owned={}}
    if previous then state = json.decode(previous, limit) end
    assert(state.version == 1 and type(state.owned) == "table" and state.owned ~= json.null)
    for id, flag in pairs(state.owned) do assert(valid(id) and flag == true) end
    if not next(wanted) and not next(state.owned) then return 0,0 end

    phase = "list"
    local original = recover(ini)
    local updated, keep, added, removed = plan(original or "", state.owned, wanted)
    local final = json.encode({version=1, owned=keep})
    if updated ~= (original or "") then
      phase = "conflict"
      assert(source() == config and read(ini) == original)
      -- Reserve additions before writing the INI. Don't forget removals
      -- until readback succeeds. Either interrupted state can be reconciled.
      local oldLedger = previous
      if #added > 0 then
        phase = "reserve"
        for _,id in ipairs(added) do state.owned[id] = true end
        local reserved = json.encode(state)
        if reserved ~= previous then
          save(ledger, previous, reserved)
          previous = reserved
        end
      end
      phase = "replace"
      local ok, reason = pcall(save, ini, original, updated)
      if not ok then
        -- A rejected write must not claim a later manual addition.
        if previous ~= oldLedger and (reason == "conflict" or recover(ini) == original) then
          save(ledger, previous, oldLedger or json.encode({version=1,owned={}}))
        end
        error("replace")
      end
    end
    phase = "commit"
    if previous ~= final then save(ledger, previous, final) end
    return #added, removed
  end

  function service.request() nextCheck = 0 end
  function service.tick()
    local now = os.time()
    if now < nextCheck and nextCheck-now <= 30 then return end
    nextCheck = now+30
    local ok, added, removed = pcall(sync, now)
    if not ok then
      if lastError ~= phase or now-lastReport >= 300 then
        appendLog("vip-priority deferred phase=" .. phase .. " retry=30s")
        lastReport = now
      end
      lastError = phase
    else
      if lastError or added > 0 or removed > 0 then
        appendLog("vip-priority verified added=" .. added .. " removed=" .. removed)
      end
      lastError = nil
    end
    return ok
  end
  return service
end

return M
