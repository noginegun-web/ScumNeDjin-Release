-- Run the original warning and settlement functions on the game thread.
-- A request reserves one exact lease. Losing a receipt permits another read only.
return function(api,json)
  local current,proof,lastKey
  local service={}
  local function freshLedger()
    local path=api.STATE_DIR.."\\vehicle-rentals.json"
    if api.readAll(path..".nedjin-rollback") then return false end
    local cache=(api.STATE_ARRAY_CACHE or {})[path]
    if cache then
      local disk,problem=api.readStateArrayText(path)
      if problem or cache.readError then return false end
      if disk~=cache.identityReadText then
        if cache.dirty then return false end
        -- An extension or return changed the file while an asynchronous read
        -- was outstanding. A stale cache must never overwrite that decision.
        local refreshed=api.loadStateArrayCache(path,1024*1024,true,true)
        if not refreshed or refreshed.readError then return false end
        return false
      end
      if not cache.dirty and cache.identityReadRowsText==table.concat(cache.rows or {},"\n") then
        return true
      end
    end
    return api.rentalLedgerReady()
  end
  local function release(job)
    if current==job then
      current,proof=nil,nil
      api.RENTAL_CLEANUP_NATIVE_PENDING=false
    end
  end
  local function valid(job)
    return current==job and os.time()>=job.start and os.time()<=job.start+45
  end
  function service.tick()
    if current and not valid(current) then release(current) end
  end
  local function guarded(job,fn)
    return function(...)
      if not valid(job) then release(job);return end
      if not pcall(fn,...) then
        release(job)
        api.appendLog("rental expiry held for review")
      end
    end
  end
  local function same(job)
    if not valid(job) or not freshLedger() then return false end
    local view=api.rentalLedgerView()
    if not valid(job) or view.latest[job.key]~=job.row or api.rentalClosed(job.row) then return false end
    for key,row in pairs(view.latest) do
      if key~=job.key and not api.rentalClosed(row) and api.rentalExactEntityIdFromObject(row)==job.id then
        return false
      end
    end
    return true
  end
  function service.confirm(row,id)
    if proof and proof.row==row and proof.id==id and same(proof) then
      proof=nil
      return true
    end
    return false
  end
  local function recordUsage(job)
    local elapsed,total,_,due,_,over,price=api.rentalTaxBreakdown(job.row,api.extractNumber(job.row,"expiresAt"))
    if due<=0 then return true end
    local path=api.STATE_DIR.."\\vehicle-rental-pending-taxes.json"
    local key=api.appendRentalPendingTax(job.owner,job.row,"cleanup-expired",due,elapsed,over,total,price,
      "Доплата по завершённой аренде.")
    if not key or not api.flushStateArrayCache(path) then return false end
    local raw,err=api.readStateArrayText(path)
    if err or not raw then return false end
    local entries=json.decode(raw,4194304)
    for i=#entries,1,-1 do
      local r=entries[i]
      if r.taxKey==key then
        return r.steamId==job.owner.steam and tostring(r.destroyRef)==job.id and r.amount==due
          and (r.status=="pending" or r.status=="paid")
      end
    end
    return false
  end
  local function settle(job)
    if same(job) and recordUsage(job) then
      proof=job
      local _,done=api.expireRentalObject(job.row,job.owner.steam,job.owner.name,job.owner,"cleanup-expired")
      if done and api.flushStateArrayCache(api.STATE_DIR.."\\vehicle-rentals.json") then
        api.sendRentalNoticeMessage(job.owner.steam,job.owner.name,"",
          "Срок аренды истёк. Сервер подтвердил удаление транспорта.","vehicle-rental","expired")
      end
    end
    release(job)
  end
  local function preflight(job,ok,exists)
    if not ok or not same(job) then release(job);return end
    local path=api.STATE_DIR.."\\rental-expiry-"..job.identity:gsub("|","-")..".txt"
    local mark=api.readAll(path)
    if mark and mark~=job.identity then release(job);return end
    if exists==false then
      if mark then settle(job)
      else
        -- A missing car alone cannot prove a sale, destruction or liability.
        api.reconcileAbsentRentalReturn(job.owner,job.row,job.id)
        release(job)
      end
      return
    end
    if exists~=true or mark or api.readAll(path..".nedjin-rollback") or api.priorRentalReturn(job.row) then
      release(job);return
    end
    -- The single-dispatch route requires a live RPC. An offline owner is
    -- not a failed attempt: leave the lease unreserved until a later sweep.
    -- Never clear a reservation after dispatch, even if its reply was lost.
    local live=api.resolveRentalNoticePlayer(job.owner.steam,"","","cleanup-expired")
    if not live or live.steam~=job.owner.steam or not live.rpc or not api.isValidObject(live.rpc)
      or not api.playerInfoHasLiveAdminChannel(live) or not same(job) then release(job);return end
    if not api.writeAll(path,job.identity,function(original) return original==nil end)
      or api.readAll(path)~=job.identity or not same(job) then release(job);return end
    if not api.destroyVehicleRef(job.id,live,"cleanup-expired") then release(job);return end
    local queued=api.nativeVehiclePollGoneAsync(job.id,"expire-after-"..job.id,
      guarded(job,function(read,gone)
        if read==true and gone==false then settle(job) else release(job) end
      end))
    if not queued then release(job) end
  end
  local function selectLease(job)
    if not freshLedger() then release(job);return end
    local warnings=api.latestRentalWarningKeys()
    local left=math.max(1,api.configNumber("vehicle-rental",{"WarningMaxPerRun","warningMaxPerRun"},5))
    local selected
    for key,row in pairs(api.rentalLedgerView().latest) do
      local expires=api.extractNumber(row,"expiresAt")
      local state=api.rentalStatus(row)
      if not api.rentalClosed(row) and expires and expires>0 then
        if expires>os.time() then
          if left>0 and api.sendRentalExpiryWarningIfNeeded(row,warnings) then
            left=left-1
            if not api.flushStateArrayCache(api.STATE_DIR.."\\vehicle-rental-warnings.json") then
              release(job);return
            end
          end
        elseif state=="active" or state=="extended" or state=="expire_pending" then
          local id=api.rentalExactEntityIdFromObject(row)
          local identity=api.rentalWelcomeIdentity(row)
          local steam=api.extractString(row,"steamId")
          local started=api.extractNumber(row,"startedAt")
          if id~="" and steam and #steam==17 and steam:match("^7656119%d+$")
            and started and math.type(started)=="integer" and started>0 and started<=expires
            and identity==steam.."|"..id.."|"..tostring(started)
            and (not selected or ((key>(lastKey or "")) and (selected<=(lastKey or "")))
              or ((key>(lastKey or ""))==(selected>(lastKey or "")) and key<selected)) then
            job.row,job.key,job.id,job.identity=row,key,id,identity
            job.owner={steam=steam,name=api.extractString(row,"name") or ""}
            selected=key
          end
        end
      end
    end
    if selected then lastKey=selected end
    if not selected or not same(job) then release(job);return end
    local queued=api.nativeVehicleEntityExistsAsync(job.id,3000,"expire-before-"..job.id,
      guarded(job,function(ok,exists) preflight(job,ok,exists) end))
    if not queued then release(job) end
  end
  function service.run()
    if current then return false,"rental expiry busy","{}" end
    if api.readAll(api.STATE_DIR.."\\vehicle-rentals.json.nedjin-rollback") then
      return false,"rental rollback requires review","{}"
    end
    if not api.readAll(api.STATE_DIR.."\\vehicle-rentals.json") and
       not (api.STATE_ARRAY_CACHE or {})[api.STATE_DIR.."\\vehicle-rentals.json"] then
      return true,"no leases","{}"
    end
    local job={start=os.time()}
    current=job
    api.RENTAL_CLEANUP_NATIVE_PENDING=true
    local ok,started=pcall(api.executeInGameThreadPreferred,guarded(job,function() selectLease(job) end))
    if not ok or not started then release(job);return false,"scheduler unavailable","{}" end
    return true,"checking rental ledger","{}"
  end
  return service
end
