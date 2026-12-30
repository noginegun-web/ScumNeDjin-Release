-- Original SCUMNED implementation of the supplied Mine Protection 1.4.6 policy.
-- Provenance and deliberate safety differences: docs/mine-protection-port.md.
-- No UObject, network, SQL or file access. Host adapters own all side effects.
local M={}
M.catalog={"ImprovisedMine","Mine_01","Mine_02","ImprovisedClaymore","Claymore",
  "PressureCookerBomb","PipeBomb","PromTrap","CartridgeTrap","StakePitTrap",
  "BarbedSpikeTrap","FlareTrap","SilentAlarm","C4"}
M.defaults={enabled=true,pollSeconds=6,marginMeters=0,action="teleport_to_mine",
  warningsBeforeAction=1,requireOnline=true,channel="local",
  message="Placing a mine outside your flag is not allowed. Enjoy your own trap.",
  warnMessage="Warning: arming a mine outside your flag is not allowed. Next one takes you with it."}
local function finite(n)return type(n)=="number" and n==n and math.abs(n)<math.huge end
local function copy(t)local r={};for k,v in pairs(t or {})do r[k]=type(v)=="table" and copy(v)or v end;return r end
local function count(t)local n=0;for _ in pairs(t)do n=n+1 end;return n end
local known={};for _,v in ipairs(M.catalog)do known[v]=true end
local function defaultTypes()local r={};for i=1,8 do r[i]=M.catalog[i]end;return r end
local function number(v,d)local n=tonumber(v);return finite(n)and n or d end
function M.normalize(raw)
  raw=type(raw)=="table" and raw or {};local c=copy(M.defaults)
  for k in pairs(c)do if raw[k]~=nil then c[k]=raw[k]end end
  c.enabled=c.enabled~=false;c.requireOnline=c.requireOnline~=false
  if raw.Enabled~=nil then c.enabled=raw.Enabled~=false end -- shared panel toggle compatibility
  c.pollSeconds=number(c.pollSeconds,6);if c.pollSeconds==0 then c.pollSeconds=6 end
  c.pollSeconds=math.max(2,math.min(120,c.pollSeconds))
  c.marginMeters=math.max(0,number(c.marginMeters,0))
  c.warningsBeforeAction=math.max(0,math.min(10,math.floor(number(c.warningsBeforeAction,0))))
  if raw.warnFirst~=nil and raw.warningsBeforeAction==nil then c.warningsBeforeAction=raw.warnFirst and 1 or 0 end
  c.action=c.action=="warn" and "warn" or "teleport_to_mine"
  local channels={local_=true,global=true,squad=true,admin=true,server=true}
  if c.channel~="local" and not channels[c.channel]then c.channel="local"end
  c.watchedTypes={};for _,v in ipairs(type(raw.watchedTypes)=="table" and raw.watchedTypes or defaultTypes())do
    if known[tostring(v)]then c.watchedTypes[#c.watchedTypes+1]=tostring(v)end
  end
  if #c.watchedTypes==0 then c.watchedTypes=defaultTypes()end -- source's Clear/save behavior
  c.exemptSteamIds={};for _,v in ipairs(type(raw.exemptSteamIds)=="table" and raw.exemptSteamIds or {})do
    local id=tostring(v):match("^%s*(.-)%s*$");if id~=""then c.exemptSteamIds[#c.exemptSteamIds+1]=id end
  end
  for _,key in ipairs({"message","warnMessage"})do
    c[key]=tostring(c[key] or "");if c[key]==""then c[key]=M.defaults[key]end
  end
  return c
end

function M.new(deps, saved)
  local state=copy(saved or {seeded=false,handled={},offenses={},recent={}})
  state.handled=state.handled or {};state.offenses=state.offenses or {};state.recent=state.recent or {}
  if saved and saved.seen and not saved.handled then for _,id in ipairs(saved.seen)do state.handled[tostring(id)]=true end;state.seeded=true end
  if saved and saved.warned and not saved.offenses then for _,id in ipairs(saved.warned)do state.offenses[tostring(id)]=1 end end
  local self={state=state,busy=false,lastRun=-math.huge,runtimeBlocked=true,
    reason="snapshot_not_loaded",storageBad=state.pending~=nil,absent={},lastSnapshot=nil}
  local function persist()
    if self.storageBad then return false end
    local ok,result=pcall(deps.save,copy(state))
    if not ok or result~=true then self.storageBad=true;self.reason="state_write_failed";return false end
    return true
  end
  function self.changed()self.lastRun=-math.huge end
  self.onJoin=self.changed
  function self.resetOffenses()
    if self.busy or self.storageBad then return false end
    state.offenses={};return persist()
  end
  function self.clearHistory()
    if self.busy or self.storageBad then return false end
    state.recent={};return persist()
  end
  function self.status()
    local c=M.normalize(deps.config())
    return {enabled=c.enabled,action=c.action,knownMines=count(state.handled),warnedPlayers=count(state.offenses),
      recent=copy(state.recent),runtimeBlocked=self.runtimeBlocked or self.storageBad,
      reason=self.storageBad and "state_reconciliation_required"or self.reason,busy=self.busy,
      serverRunning=self.lastSnapshot and self.lastSnapshot.readable==true or false,
      runtimeVerified=false,seeded=state.seeded==true,unknownMines=self.unknownMines or 0}
  end
  function self.poll(snapshot, finished)
    local c=M.normalize(deps.config());finished=finished or function()end
    if self.busy or not c.enabled or self.storageBad then finished(false);return false end
    self.lastSnapshot=snapshot
    if type(snapshot)~="table"or snapshot.ready~=true or type(snapshot.traps)~="table"then
      self.runtimeBlocked=true;self.reason=snapshot and snapshot.reason or "snapshot_unavailable";finished(false);return false
    end
    if #snapshot.traps>4096 then self.runtimeBlocked=true;self.reason="snapshot_overflow";finished(false);return false end
    local watched,exempt,mines,current={},{},{},{}
    self.unknownMines=0
    for _,v in ipairs(c.watchedTypes)do watched[v]=true end
    for _,v in ipairs(c.exemptSteamIds)do exempt[v]=true end
    for _,m in ipairs(snapshot.traps)do
      if watched[m.type]and m.unknown==true then
        if not m.id or not tostring(m.id):match("^%d+$") or current[tostring(m.id)]then
          self.runtimeBlocked=true;self.reason="invalid_trap_snapshot";finished(false);return false
        end
        current[tostring(m.id)]=true;self.unknownMines=self.unknownMines+1
      elseif watched[m.type]and m.armed==true and m.ownerId and tostring(m.ownerId)~="0"then
        if not m.id or not finite(m.x)or not finite(m.y)or not finite(m.z)then
          self.runtimeBlocked=true;self.reason="invalid_trap_snapshot";finished(false);return false
        end
        local id=tostring(m.id)
        if current[id]then self.runtimeBlocked=true;self.reason="duplicate_trap_id";finished(false);return false end
        current[id]=true;mines[#mines+1]=m
      end
    end
    self.runtimeBlocked=false;self.reason=self.unknownMines>0 and "ready_with_unknown_records"or "ready"
    if not state.seeded then
      state.handled=copy(current);state.seeded=true;persist();finished(true);return true
    end
    self.busy=true;local index=0
    local function finish()
      for id in pairs(current)do self.absent[id]=nil end
      for id in pairs(state.handled)do if not current[id]then
        local n=(self.absent[id]or 0)+1
        if n>=20 then state.handled[id]=nil;self.absent[id]=nil else self.absent[id]=n end
      end end
      persist();self.busy=false;finished(not self.storageBad)
    end
    local nextMine
    nextMine=function()
      if self.storageBad or not M.normalize(deps.config()).enabled then self.busy=false;finished(false);return end
      while index<#mines do
        index=index+1;local m=mines[index];local id=tostring(m.id);local sid=tostring(m.steamId or "")
        if not state.handled[id]and sid~=""then
          if exempt[sid]or m.inArea==true then state.handled[id]=true
          elseif m.inArea==false and (not c.requireOnline or deps.online(sid))then
            local n=state.offenses[sid]or 0
            local action=(c.action=="warn"or n<c.warningsBeforeAction)and "warn"or "teleport"
            state.pending={id=id,steamId=sid,action=action}
            if not persist()then self.busy=false;finished(false);return end
            local request={id=id,steamId=sid,name=m.placerName,type=m.type,action=action,
              x=math.floor(m.x+0.5),y=math.floor(m.y+0.5),z=math.floor(m.z+0.5),
              message=action=="warn"and c.warnMessage or c.message,channel=c.channel}
            local completed=false
            local function done(ok)
              if completed then return end;completed=true
              if ok==true then
                state.offenses[sid]=n+1;state.handled[id]=true
                table.insert(state.recent,1,{at=deps.now()*1000,player=m.placerName,steamId=sid,
                  mine=m.name or m.type,type=m.type,action=action,loc={x=request.x,y=request.y,z=request.z}})
                while #state.recent>100 do table.remove(state.recent)end
              end
              state.pending=nil
              if not persist()then self.busy=false;finished(false);return end
              -- Host defer keeps many sync completions off the Lua call stack.
              if deps.defer then deps.defer(nextMine)else nextMine()end
            end
            local ok=pcall(deps.act,request,done)
            if not ok then done(false)end
            return
          end
        end
      end
      finish()
    end
    nextMine();return true
  end
  return self
end
return M
