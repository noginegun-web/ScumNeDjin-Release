-- Plain metadata only. enqueue runs on GameThread; flush runs on LoopAsync.
-- No HTTP, UObject, player message, payment or subscription mutation here.
local M={eventsVersion=2}
local kinds={lockpick=true,base_damage=true,mine=true,defusal=true,explosion=true,mine_kill=true}
local function steam(value)
  return type(value)=="string" and #value==17 and value:match("^%d+$")
end
function M.new(d)
  local self={pending={},rows=d.rows or {},sent={},sequence=0,queued=0,written=0,rejected=0,writeErrors=0,evicted=0,suppressed=0}
  local sources={}
  local id=d.source()
  if type(id)=="string" and #id==32 and id:match("^%x+$") then sources[id]=true end
  -- The game log can emit both text and JSON for one death. Repeated reads
  -- across a restart must also resolve to a single private delivery.
  local function key(id,kind,actor,at)
    if kind=='mine_kill' then return id..':'..kind..':'..actor..':'..at end
    return id..':'..kind
  end
  if d.decode then
    for i=#self.rows,1,-1 do
      local ok,r=pcall(d.decode,self.rows[i])
      if ok and type(r)=='table' and sources[r.sourceId] and steam(r.recipientSteamId)
          and kinds[r.kind] and type(r.occurredAt)=='number' and type(r.contextCheckedAt)=='number'
          and (r.kind~='mine_kill' or steam(r.actorSteamId)) then
        if d.now()-r.contextCheckedAt>300 then break end
        local k=key(r.recipientSteamId,r.kind,r.actorSteamId,r.occurredAt)
        if not self.sent[k] and r.contextCheckedAt<=d.now() then self.sent[k]=r.contextCheckedAt end
      end
    end
  end
  function self.enqueue(id,deadline,event,paid)
    local now=d.now();local source=d.source()
    if not sources[source] or not steam(id) or
        type(event)~='table' or type(event.at)~='number' or event.at~=math.floor(event.at) or
        (event.kind~=nil and not kinds[event.kind]) or event.actorSteamId==id or
        (event.kind=='mine_kill' and (not steam(event.actorSteamId) or event.ownerSteamId~=id)) or
        type(deadline)~='number' or type(paid)~='table' or type(paid.expiresAt)~='number' or
        paid.expiresAt<=now or event.at>now+1 or now>deadline or now-event.at>30 or
        type(paid.operationId)~='string' or #paid.operationId>180 or not paid.operationId:match('^[%w_-]+$') then
      self.rejected=self.rejected+1;return false
    end
    -- Older lock handlers omit the discriminator. No other omitted kind
    -- is ever emitted by the bridge.
    local kind=event.kind or 'lockpick'
    local k=key(id,kind,event.actorSteamId,event.at)
    if self.sent[k] and now-self.sent[k]<(kind=='mine_kill' and 60 or d.cooldown()) then
      self.suppressed=self.suppressed+1;return false
    end
    if #self.pending>=256 then self.rejected=self.rejected+1;return false end
    self.sequence=self.sequence+1
    local row='{"schema":1,"sourceId":'..d.quote(source)..',"eventId":'..d.quote(d.boot..'-'..self.sequence)..
      ',"recipientSteamId":'..d.quote(id)..',"kind":'..d.quote(kind)..',"occurredAt":'..event.at..
      (kind=='mine_kill' and ',"actorSteamId":'..d.quote(event.actorSteamId) or '')..
      ',"contextCheckedAt":'..now..',"paidExpiresAt":'..paid.expiresAt..',"paidOperationId":'..d.quote(paid.operationId)..
      ',"eligibility":"raid-alert-context-v1"}'
    self.pending[#self.pending+1]=row;self.sent[k]=now;self.queued=self.queued+1
    return true
  end
  function self.flush()
    local now=d.now()
    for id,at in pairs(self.sent) do if now-at>300 then self.sent[id]=nil end end
    if #self.pending==0 then return true end
    local batch=math.min(#self.pending,64);local rows={}
    local begin=math.max(1,#self.rows+batch-2048+1)
    for i=begin,#self.rows do rows[#rows+1]=self.rows[i] end
    for i=1,batch do rows[#rows+1]=self.pending[i] end
    local ok,result=pcall(d.write,rows)
    if not ok or result~=true then self.writeErrors=self.writeErrors+1;return false end
    self.evicted=self.evicted+math.max(0,begin-1)
    self.rows=rows
    for _=1,batch do table.remove(self.pending,1) end
    self.written=self.written+batch
    return true
  end
  return self
end
return M
