-- Optional mine protection. All database work stays on the native worker; no scans,
-- reflection hooks, external manager code or network dependencies are loaded.
if _G.MineProtection then return end
local directory=debug.getinfo(1,"S").source:sub(2):match("^(.*[\\/])")
local Policy=assert(loadfile(directory.."mine_protection_core.lua"))()
local path=STATE_DIR.."\\mine-protection-journal.jsonl"
local maxJournal=64*1024*1024
local journalBytes,storageBad=0,false
local function encode(value)
  if value==nil then return "null"end
  if type(value)=="string"then return js(value)end
  if type(value)=="boolean"or type(value)=="number"then return tostring(value)end
  local parts={};for k,v in pairs(value)do parts[#parts+1]=js(tostring(k))..":"..encode(v)end
  table.sort(parts);return "{"..table.concat(parts,",").."}"
end
local function array(rows)local out={};for _,row in ipairs(rows)do out[#out+1]=js(row)end;return "["..table.concat(out,",").."]"end
local function plain(fields,types)
  local result={};for k,v in pairs(fields or {})do
    if types[k]=="object"then result[k]=plain(v.fields,v.types)
    elseif types[k]~="null"then result[k]=v end
  end;return result
end
local function parse(text)local f,t=baseLootDecodeNativePage(text);if not f then return nil end;return plain(f,t)end
local function pack(state)
  local handled,offenses,recent={},{},{}
  for id in pairs(state.handled)do handled[#handled+1]=id end;table.sort(handled)
  for sid,n in pairs(state.offenses)do offenses[#offenses+1]=sid..":"..n end;table.sort(offenses)
  for _,r in ipairs(state.recent)do recent[#recent+1]=encode(r)end
  if #handled>4096 or #offenses>4096 then return nil end
  return '{"seeded":'..tostring(state.seeded==true)..',"handled":'..array(handled)..
    ',"offenses":'..array(offenses)..',"recent":'..array(recent)..',"pending":'..js(state.pending and encode(state.pending)or "")..'}'
end
local function unpackState(text)
  local raw=parse(text);if not raw or type(raw.handled)~="table"or type(raw.offenses)~="table"or type(raw.recent)~="table"then return nil end
  local state={seeded=raw.seeded==true,handled={},offenses={},recent={}}
  for _,id in ipairs(raw.handled)do if not id:match("^%d+$")then return nil end;state.handled[id]=true end
  for _,row in ipairs(raw.offenses)do local sid,n=row:match("^(%d+):(%d+)$");if not sid then return nil end;state.offenses[sid]=tonumber(n)end
  for _,row in ipairs(raw.recent)do local r=parse(row);if not r then return nil end;state.recent[#state.recent+1]=r end
  if raw.pending and raw.pending~=""then state.pending=parse(raw.pending);if not state.pending then return nil end end
  return state
end
local saved=nil
local lastSavedText=nil
local f,_,openCode=io.open(path,"rb")
if f then
  journalBytes=f:seek("end")or maxJournal+1;f:seek("set",0)
  if journalBytes>maxJournal then storageBad=true else
    local content=f:read("*a")or ""
    if #content>0 and content:sub(-1)~="\n"then storageBad=true else
      -- Last complete checkpoint includes the pending-before-dispatch marker.
      local last=content:match("([^\n]+)\n$")
      if last then saved=unpackState(last);if not saved then storageBad=true else lastSavedText=last end end
    end
  end;f:close()
elseif openCode~=2 then storageBad=true end
local function save(state)
  local text=pack(state)
  if not storageBad and text and text==lastSavedText then return true end
  if storageBad or not text or #text>1000000 or journalBytes+#text+1>maxJournal then storageBad=true;return false end
  local out=io.open(path,"ab");if not out then storageBad=true;return false end
  local wrote=out:write(text.."\n");local flushed=out:flush();local closed=out:close()
  if not wrote or not flushed or not closed then storageBad=true;return false end
  journalBytes=journalBytes+#text+1;lastSavedText=text;return true
end
local configRaw,configParsed
local function config(raw)
  -- Still read current policy at every authorization check. Cache decoding only;
  -- a disable, malformed file or changed policy is never hidden behind a TTL.
  raw=raw or configText("mine-protection")or "{}"
  if raw~=configRaw then
    local parsed=parse(raw)or {enabled=false}
    if next(parsed)==nil then parsed.enabled=false end
    configRaw,configParsed=raw,parsed
  end
  return configParsed
end
local onlineIds={};local deferred={};local snapshotBusy=false;local sequence=0
local channels={ ["local"]=1,global=2,squad=3,admin=4,server=6 }
local proof={}
local function act(request,done)
  -- Keep persistence/core callbacks on the async heartbeat, never in a UE hook.
  local completed=false
  local function finish(ok)
    if completed then return end;completed=true
    deferred[#deferred+1]=function()done(ok==true)end
  end
  local queued=deferGameStrictQueue(function()
    if not Policy.normalize(config()).enabled or not commercialLicenseAllowsNewWork()then finish(false);return end
    local info=resolveLivePlayerInfoForPanel(request.steamId,"","",nil,"mine-protection",{requirePawn=true})
    if not info or tostring(info.steam or "")~=request.steamId then finish(false);return end
    local row=proof[request.id]
    local now=os.time()
    if not row or row.steam~=request.steamId or row.profile~=profileKeyForPlayer(info) or
        now<row.at or now>row.at+6 or configText("mine-protection")~=row.config then
      finish(false);return
    end
    if request.action=="warn"then
      local ok=targetMessageResolvedStyled(info,request.message,channels[request.channel],"mine-protection")
      finish(ok==true)
    else
      -- Exact reference executor semantics: NO target suffix, command runs as offender.
      local ok=adminExec("#Teleport "..request.x.." "..request.y.." "..request.z,info)
      if ok then pcall(targetMessageResolvedStyled,info,request.message,channels[request.channel],"mine-protection")end
      finish(ok==true)
    end
  end,"mine-protection",function()finish(false)end)
  if not queued then finish(false)end
end
local core=Policy.new({config=config,now=os.time,save=save,act=act,
  online=function(sid)return onlineIds[sid]==true end,
  defer=function(fn)deferred[#deferred+1]=fn end},saved)
core.storageBad=core.storageBad or storageBad
local lastHealth,lastHealthAt=nil,0
local function health()
  local status=core.status();local recent={}
  for _,r in ipairs(status.recent)do recent[#recent+1]=encode(r)end
  status.recent=nil
  local text=encode(status)
  text=text:sub(1,-2)..',"recent":['..table.concat(recent,",")..']}'
  local now=os.time()
  if text==lastHealth and now>=lastHealthAt and now-lastHealthAt<30 then return end
  if writeAll(STATE_DIR.."\\mine-protection-health.json",text) then
    lastHealth,lastHealthAt=text,now
  end
end
local pending,started
local codec=dofile(directory.."bot_shop_json.lua")
local mineIn=STATE_DIR.."\\mine-request.txt"
local mineOut=STATE_DIR.."\\mine-answer.txt"
local function blocked()
  pending=nil;snapshotBusy=false;proof={}
  core.poll({ready=false,readable=false,reason="snapshot_unavailable"})
end
local function submit()
  local raw=configText("mine-protection")
  local cfg=Policy.normalize(config(raw))
  if not cfg.enabled or not commercialLicenseAllowsNewWork() then return blocked() end
  if not started then
    local init=assert(package.loadlib(COMMUNITY_MOD.."native/balance-stock.dll","balance_start"))
    init();started=true
  end
  sequence=sequence+1
  local now=os.time()
  local nonce=string.format("%08x%08x%08x%08x",now&0xffffffff,sequence&0xffffffff,
      math.random(0,0x7ffffffe),math.random(0,0x7ffffffe))
  local line=nonce.." "..string.format("%.17g",cfg.marginMeters*100).."\n"
  assert(writeAll(mineIn,line) and readAll(mineIn)==line)
  pending={nonce=nonce,at=now,config=raw}
end
local function scan()
  if snapshotBusy or core.busy then return end
  snapshotBusy=true
  if not pcall(submit) then blocked() end
end
local function pollMine()
  local now=os.time()
  local job=pending
  if now<job.at or now>job.at+5 or configText("mine-protection")~=job.config or
      not commercialLicenseAllowsNewWork() then return blocked() end
  local f=io.open(mineOut,"rb")
  if not f then return end
  local data=f:read(2097153)
  f:close()
  if not data or data:sub(1,33)~=job.nonce.." " then return end
  assert(#data<=2097152 and data:sub(-1)=="\n")
  local snapshot=codec.decode(data:sub(34),2097152)
  assert(snapshot.source=="mine-protection-snapshot-v2" and snapshot.ready==true and
    math.type(snapshot.capturedAt)=="integer" and snapshot.capturedAt>=job.at and
    snapshot.capturedAt<=now and type(snapshot.traps)=="table" and snapshot.traps~=codec.null and
    data:match('"traps":%[') and data:match('%]}%s*$'))
  local seen,claims={},{}
  for i,t in pairs(snapshot.traps) do
    assert(math.type(i)=="integer" and i>=1 and i<=#snapshot.traps and
      type(t)=="table" and type(t.id)=="string" and t.id:match("^[1-9]%d*$") and
      not seen[t.id] and type(t.type)=="string")
    seen[t.id]=true
    if t.unknown==true then
      assert(t.armed==nil and t.steamId==nil and t.inArea==nil)
    else
      assert(t.armed==true and type(t.steamId)=="string" and #t.steamId==17 and
        t.steamId:match("^7656119%d+$") and type(t.ownerId)=="string" and
        t.ownerId:match("^[1-9]%d*$") and type(t.inArea)=="boolean")
      claims[t.id]={steam=t.steamId,profile=t.ownerId,at=snapshot.capturedAt,config=job.config}
    end
  end
  pending=nil;snapshotBusy=false;proof=claims
  core.poll(snapshot)
end
MineProtection={core=core,version="1.4.6-policy-port-perf-20261116",onJoin=core.onJoin}
function MineProtection.command(command)
  if command=="mine_protection_reset_offenses"then return core.resetOffenses()
  elseif command=="mine_protection_clear_history"then return core.clearHistory()end
  return false
end
local lastConfig=""
safeAsyncLoop("mine-protection",1000,function()
  if pending and not pcall(pollMine) then blocked() end
  local work=deferred;deferred={};for _,fn in ipairs(work)do fn()end
  local raw=configText("mine-protection")or "{}"
  if raw~=lastConfig then lastConfig=raw;core.changed()end
  local now=os.time();local cfg=Policy.normalize(config(raw))
  health()
  if not cfg.enabled or core.storageBad or core.busy or snapshotBusy or now-core.lastRun<cfg.pollSeconds then return end
  if not commercialLicenseAllowsNewWork()then return end
  core.lastRun=now
  local queued=deferGameStrictQueue(function()
    local nextOnline={}
    for _,info in ipairs(cachedPlayerInfos()or {})do
      local sid=tostring(info.steam or "")
      if sid~=""and playerInfoHasLiveRuntime(info)then nextOnline[sid]=true end
    end
    onlineIds=nextOnline
    deferred[#deferred+1]=scan
  end,"mine-protection-online",function()snapshotBusy=false end)
  if not queued then core.runtimeBlocked=true;core.reason="game_thread_scheduler_unavailable"end
end)
health()
