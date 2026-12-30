-- Pure domain logic. No UObject references, file I/O, timers or admin commands.
-- Dependencies are injected by raid_alerts.lua and exercised by the contract test.
local M = {eventsVersion=2}
M.plans = { {days=7, priceKey="Price7Days", price=25000},
  {days=14, priceKey="Price14Days", price=50000}, {days=30, priceKey="Price30Days", price=80000} }
local function steam(value) return type(value)=="string" and #value==17 and value:match("^%d+$")~=nil end
local function integer(n, min, max) return type(n)=="number" and n==math.floor(n) and n>=min and n<=max end

function M.new(d, records)
  local self = {subscriptions={}, paidOperations={}, busy={}, cooldown={}, broken=false, sequence=0, eventBusy=false}
  local coverage={}
  local function remember(r)
    if r.status=='active' then
      local old=coverage[r.steamId]
      coverage[r.steamId]={since=old and old.untilAt>=r.createdAt and old.since or r.createdAt,untilAt=r.expiresAt}
      self.paidOperations[r.steamId]=r.operationId
    end
    self.subscriptions[r.steamId]=r
  end
  for _,r in ipairs(records or {}) do
    if not steam(r.steamId) or not integer(r.expiresAt,0,9007199254740991) or
        type(r.operationId)~="string" or not integer(r.createdAt,0,9007199254740991) or
        not integer(r.days,1,30) or not integer(r.price,1,100000000) or
        not ({pending=true,active=true,declined=true,uncertain=true})[r.status] then
      self.broken=true; break
    end
    remember(r)
  end
  local function reply(id,key,vars) d.reply(id,key,vars or {}) end
  local function save(r)
    if self.broken then return false end
    local ok, written=pcall(d.append,r)
    if not ok or written~=true then self.broken=true; return false end
    remember(r)
    return true
  end
  function self.purchase(id,planIndex)
    local cfg=d.config()
    if not cfg.enabled then reply(id,"disabled"); return false end
    if not cfg.validated or not d.ready() then reply(id,"unready"); return false end
    if self.broken or not steam(id) then reply(id,"storage"); return false end
    local old=self.subscriptions[id]
    if self.busy[id] or (old and (old.status=="pending" or old.status=="uncertain")) then
      reply(id,"pending"); return false
    end
    local now=d.now()
    if now<math.max(self.cooldown[id] or 0,old and old.createdAt+cfg.commandCooldown or 0) then
      reply(id,"cooldown"); return false
    end
    local plan=M.plans[planIndex]
    local price=plan and cfg.prices[planIndex]
    if not plan or not integer(price,1,100000000) then reply(id,"unready"); return false end
    if not d.online(id) then return false end
    self.cooldown[id]=now+cfg.commandCooldown
    local token={}; self.busy[id]=token
    local contextDone=false
    local called,queued=pcall(d.context,{id},nil,function(ok,eligible)
      if contextDone or self.busy[id]~=token then return end
      contextDone=true
      if not ok or type(eligible)~="table" or not eligible[id] then self.busy[id]=nil; reply(id,ok and "noFlag" or "unready"); return end
      if not d.online(id) or not d.ready() or not d.config().enabled or not d.config().validated then self.busy[id]=nil; return end
      self.sequence=self.sequence+1
      local operation=d.bootId.."-"..tostring(self.sequence)
      local previous=old and old.expiresAt or 0
      local pending={steamId=id,expiresAt=previous,operationId=operation,status="pending",
        days=plan.days,price=price,createdAt=d.now()}
      -- Durable intent BEFORE the single debit. A crash here blocks retries for reconciliation.
      if not save(pending) then self.busy[id]=nil; reply(id,"storage"); return end
      local paymentDone=false
      local function paid(outcome,nativeOperationId)
        if paymentDone then return end
        paymentDone=true; self.busy[id]=nil
        local status,expiry="uncertain",previous
        if outcome=="verified" then status="active"; expiry=math.max(previous,d.now())+plan.days*86400
        elseif outcome=="not_dispatched" then status="declined" end
        local record={steamId=id,expiresAt=expiry,operationId=operation,status=status,
          days=plan.days,price=price,createdAt=pending.createdAt,
          nativeOperationId=type(nativeOperationId)=="string" and nativeOperationId or ""}
        if not save(record) then reply(id,"storage"); return end
        reply(id,status=="active" and "activated" or status=="declined" and "declined" or "pending",
          {days=plan.days,price=price,expiresAt=expiry})
      end
      local called,started=pcall(d.debit,id,price,operation,paid)
      -- A thrown payment dispatcher is ambiguous: NEVER retry automatically.
      if not called then paid("uncertain") elseif not started then paid("not_dispatched") end
    end)
    if (not called or not queued) and not contextDone then self.busy[id]=nil; reply(id,"unready") end
    return called and queued==true
  end
  function self.event(event)
    local cfg=d.config()
    if self.broken or not cfg.enabled or not cfg.validated or not d.ready() then return false,"unready" end
    if type(event)~="table" or not integer(event.at,0,9007199254740991) or
        d.now()-event.at>cfg.maxAge or event.at>d.now()+1 then return false,"stale" end
    local ids,onlineAtEvent={},{}
    local external=d.externalEnabled and d.externalEnabled()==true
    local private=event.kind=="mine_kill"
    if private and (not steam(event.ownerSteamId) or not steam(event.actorSteamId) or
        event.ownerSteamId==event.actorSteamId) then return false,"invalid_kill" end
    if event.externalOnly and not external then return true,"external_disabled" end
    local now=d.now()
    for id,r in pairs(self.subscriptions) do
      -- A pending renewal remains covered only until the last confirmed expiry.
      local paid=coverage[id]
      if (not private or event.ownerSteamId==id) and event.actorSteamId~=id and
          paid and paid.since<=event.at and paid.untilAt>math.max(now,event.at) and
          r.expiresAt>math.max(now,event.at) then
        local online=not event.externalOnly and (d.onlineAtEvent or d.online)(id)
        if online or external then ids[#ids+1]=id; onlineAtEvent[id]=online end
      end
    end
    if #ids==0 then return true,"no_subscribers" end
    -- One read at a time. Include the actor in the same flag query. For
    -- private kills the platform checks the victim's squad before ingestion.
    local actor=not private and event.actorSteamId
    local size=actor and 127 or 128
    local function page(offset)
      local done,batch=false,{}
      if d.now()-event.at>cfg.maxAge then return false end
      for i=offset,math.min(#ids,offset+size-1) do batch[#batch+1]=ids[i] end
      if actor then batch[#batch+1]=actor end
      local called,queued=pcall(d.context,batch,event,function(ok,eligible)
        if done then return end; done=true
        local current=d.config()
        if not ok or type(eligible)~="table" or not d.ready() or not current.enabled or
            not current.validated or d.now()-event.at>current.maxAge then return end
        if actor and eligible[actor] then return end
        for _,id in ipairs(batch) do
          local row,paid=self.subscriptions[id],coverage[id]
          if id~=actor and eligible[id] and row and row.expiresAt>d.now() and paid and
              paid.since<=event.at and paid.untilAt>d.now() then
            if external and d.externalEnabled and d.externalEnabled()==true and d.externalAlert and self.paidOperations[id] then
              pcall(d.externalAlert,id,event.at+current.maxAge,event,
                {expiresAt=math.min(row.expiresAt,paid.untilAt),operationId=self.paidOperations[id]})
            end
            if onlineAtEvent[id] and d.online(id) then d.alert(id,event.at+current.maxAge,event) end
          end
        end
        if offset+size<=#ids then page(offset+size) end
      end)
      return called and queued==true
    end
    return page(1)
  end
  function self.status(id)
    local r=self.subscriptions[id]
    return r and r.expiresAt or 0, r and r.status or "none"
  end
  return self
end
return M
