-- Rebuild the rolling admin-panel history from the game's rotated UTF-16 logs.
-- No player or Unreal objects are accessed by this worker.
local channels = {global=true, localchat=true, ["local"]=true, squad=true, admin=true, private=true, server=true}
local function parse(line, cutoff)
  local stamp, steam, name, channel, body = line:match(
    "^(%d%d%d%d%.%d%d%.%d%d%-%d%d%.%d%d%.%d%d):%s*'(%d+):(.*)%(%d+%)'%s+'([%a]+):%s?(.*)'%s*$")
  if not stamp or stamp < cutoff then return end
  channel = channel:lower()
  if not channels[channel] then return end
  if channel == "localchat" then channel = "local" end
  body = body:match("^%s*(.-)%s*$")
  if body == "" or body:match("^[#!/]") or body:match("^MW2|%d+|%u|") then return end
  if chatCommandText(body) ~= "" then return end
  return stamp, '{"timestampUtc":' .. js(scumChatTimestampUtc(stamp)) ..
    ',"source":"scum-chat-log","channel":' .. js(channel) .. ',"steamId":' .. js(steam) ..
    ',"name":' .. js(name) .. ',"message":' .. js(body) .. '}'
end

local function fileNames()
  local pipe = assert(io.popen('dir /b /a-d "' .. SCUM_SAVE_LOG_DIR .. '\\chat_*.log" 2>nul', "r"))
  local names = {}
  for name in pipe:lines() do
    if name:match("^chat_%d%d%d%d%d%d%d%d%d%d%d%d%d%d%.log$") then names[#names+1] = name end
  end
  local closed = pipe:close()
  assert(closed and #names > 0, "chat log listing unavailable")
  return names
end

local function publish(path, data)
  local tmp, backup = path .. ".tmp", path .. ".previous"
  local f = assert(io.open(tmp, "wb"))
  local written = f:write(data)
  local closed = f:close()
  assert(written and closed, "chat history write failed")
  if os.rename(tmp, path) then return end
  -- Windows CRT rename cannot replace an existing destination.
  os.remove(backup)
  assert(os.rename(path, backup), "chat history backup failed")
  if not os.rename(tmp, path) then
    assert(os.rename(backup, path), "chat history recovery failed")
    error("chat history replacement failed")
  end
  os.remove(backup)
end

local function worker(logDir, destination, list, clock, pause)
  local files = {}
  return function()
    local now = clock()
    local cutoff = os.date("!%Y.%m.%d-%H.%M.%S", now - 86400)
    local first = "chat_" .. cutoff:gsub("%D","") .. ".log"
    local names = list()
    table.sort(names)
    local selected = {}
    local rows = {}
    for i, name in ipairs(names) do
      -- Include the session that started before the cutoff and ended after it.
      if not names[i+1] or names[i+1] >= first then
        local cached = files[name] or {offset=0, suffix="", entries={}}
        selected[name] = cached
        local path = logDir .. "\\" .. name
        local f = assert(io.open(path, "rb"))
        local size = f:seek("end")
        if size < cached.offset then cached.offset, cached.suffix, cached.entries = 0, "", {} end
        assert(f:seek("set", cached.offset))
        while cached.offset < size do
          local chunk = f:read(math.min(65536, size-cached.offset))
          if not chunk or #chunk == 0 then f:close(); error("chat log read interrupted") end
          local buf = cached.suffix .. chunk
          local pos, search = 1, 1
          while true do
            local lf = buf:find("\n\0",search,true)
            if not lf then break end
            if (lf-pos)%2 == 0 then
              local stamp, row = parse(decodeUtf16Le(buf:sub(pos,lf-1)), cutoff)
              if row then cached.entries[#cached.entries+1] = {stamp,row} end
              pos = lf+2
            end
            search = lf+1
          end
          cached.suffix, cached.offset = buf:sub(pos), cached.offset+#chunk
          pause()
        end
        f:close()
        local retained = {}
        for _,entry in ipairs(cached.entries) do
          if entry[1] >= cutoff then
            retained[#retained+1] = entry
            rows[#rows+1] = entry[2]
          end
        end
        cached.entries = retained
        -- SCUM can start the next record with CRLF, leaving the previous
        -- session's last complete quoted message without a trailing newline.
        -- Preview that record only; the next read will commit it on its LF.
        if #cached.suffix>0 and #cached.suffix%2==0 then
          local _, row = parse(decodeUtf16Le(cached.suffix),cutoff)
          if row then rows[#rows+1] = row end
        end
      end
    end
    local blob = '{"schema":1,"updatedAt":' .. js(os.date("!%Y-%m-%dT%H:%M:%SZ",now)) ..
      ',"messages":[' .. table.concat(rows,",") .. ']}'
    publish(destination, blob)
    files = selected
  end
end

local function install()
  local scan = worker(SCUM_SAVE_LOG_DIR,STATE_DIR .. "\\chat-history-24h.json",fileNames,os.time,coroutine.yield)
  local task, nextScan = nil, 0
  safeAsyncLoop("panel-chat-history-24h", 2000, function()
    if not task then
      if os.time() < nextScan then return end
      task = coroutine.create(scan)
    end
    local ok, problem = coroutine.resume(task)
    if not ok or coroutine.status(task) == "dead" then
      task, nextScan = nil, os.time()+60
      if not ok then appendLog("panel chat history: " .. tostring(problem)) end
    end
  end)
end

return {worker=worker, install=install}
