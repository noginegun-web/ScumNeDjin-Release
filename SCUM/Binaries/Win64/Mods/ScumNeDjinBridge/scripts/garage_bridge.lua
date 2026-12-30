return function(api)
  local base=api.COMMUNITY_MOD
  local path=api.STATE_DIR.."\\garage-v1.log"
  local indexPath=api.STATE_DIR.."\\garage-v1.holds"
  local dll=base.."native/garage-stock.dll"
  local fleet,managerRef,stackProbe,probeDone
  local attempted,ready,action,sync=false,nil,nil,nil
  local function initialize()
    if attempted then return end
    attempted=true
    -- garage_init is one-shot. Its worker checks the installation marker, the
    -- image, loader and index. Only garage_ready can attest completion.
    local ok=pcall(function()
      local init=assert(package.loadlib(dll,"garage_init"))
      fleet=assert(package.loadlib(dll,"garage_fleet"))
      managerRef=assert(package.loadlib(dll,"garage_manager"))
      ready=assert(package.loadlib(dll,"garage_ready"))
      action=assert(package.loadlib(dll,"garage_action"))
      stackProbe=assert(package.loadlib(dll,"garage_probe"))
      init()
      sync=assert(package.loadlib(dll,"garage_sync"))
    end)
    if not ok and api.appendLog then api.appendLog("garage-v1 native unavailable") end
  end
  local function probe(file,empty)
    local f,_,errno=io.open(file,"rb")
    if not f then return errno~=2 end
    local safe=false
    if empty then
      local n=f:seek("end")
      safe=n==#empty and f:seek("set",0)==0 and (n==0 or f:read(n)==empty)
    end
    return not f:close() or not safe
  end
  local function needsGuard()
    -- A nonempty ledger may contain an interrupted transition, even if the
    -- index is absent or says zero. Never rely on settings to protect it.
    return probe(indexPath,"MIDWAY1 0\n") or probe(indexPath..".new") or probe(path,"")
  end
  local checked,risk=pcall(needsGuard)
  if not checked or risk then initialize() end
  local json=dofile(base.."scripts/bot_shop_json.lua")
  local nextBind=0
  local function checked(manager)
    if not manager or not manager:IsValid() or not manager:IsA("/Script/SCUM.VehicleManager")
      or manager:IsActorBeingDestroyed() or not manager:HasAuthority() then return nil end
    return manager
  end
  local function verifiedStack()
    if api.IsInGameThread and not api.IsInGameThread() then return false end
    if not ready or not stackProbe then return false end
    local checkedReady,status=pcall(ready,1)
    if not checkedReady or status~=1 then return false end
    if probeDone~=nil then return probeDone end
    probeDone=false
    local ok,a,b,c=pcall(stackProbe,12,9007199254740993,-4294967297)
    if not ok or math.type(a)~="integer" or math.type(b)~="integer" or math.type(c)~="integer"
      or a~=-4294967297 or b~=9007199254740993 or c~=12 then return false end
    local valid,result=pcall(stackProbe,a,b,c)
    probeDone=valid and math.type(result)=="integer" and result==1
    return probeDone
  end
  local function currentManager()
    if not verifiedStack() then return nil end
    if not managerRef or (api.IsInGameThread and not api.IsInGameThread()) then return nil end
    local current=checked(managerRef(0))
    if current then return current end
    -- One cold lookup per manager lifetime. Never fall back to repeated
    -- scans if the weak identity cannot be confirmed after a world change.
    if os.time()<nextBind then return nil end
    nextBind=os.time()+60
    local t=os.clock()
    local first=checked(api.FindFirstOf("VehicleManager"))
    if not first then return nil end
    local actor=checked(managerRef(math.tointeger(first:GetAddress())))
    if not actor or actor:GetAddress()~=first:GetAddress() then return nil end
    if api.appendLog then api.appendLog("garage-v1 manager bound ms="..math.floor((os.clock()-t)*1000)) end
    return actor
  end
  local function resolve(ref,limit,deadline)
    if not fleet then return nil end
    local manager=currentManager()
    if not manager then return nil end
    local ptr=math.tointeger(manager:GetAddress())
    local n=math.min(4096,math.floor(limit))
    local token,count=fleet(ptr,ref=="" and 0 or math.tointeger(ref),n)
    if math.type(token)~="integer" or token<1 or math.type(count)~="integer"
      or count<0 or count>n or (ref~="" and count~=1) then return nil end
    local rows={}
    for i=1,count do
      if deadline and os.clock()>deadline then return nil end
      local actor=fleet(ptr,-token,0)
      if not actor then return nil end
      rows[i]=actor
    end
    return rows
  end
  local vehicles=dofile(base.."scripts/garage_vehicle.lua")(api,resolve)
  local settings=dofile(base.."scripts/garage_settings.lua")(api,json)
  local size=0
  local storage={}
  function storage.replay(accept)
    local f,_,errno=io.open(path,"rb")
    if not f then
      assert(errno==2)
      local index,_,indexError=io.open(indexPath,"rb")
      assert(index or indexError==2)
      if index then
        local first=index:read(100)
        index:close()
        assert(first=="MIDWAY1 0\n")
      end
      return
    end
    local ok=pcall(function()
      local length=assert(f:seek("end"))
      assert(length<=64*1024*1024)
      assert(f:seek("set",0))
      for line in f:lines("L") do
        assert(#line<=8193 and line:sub(-1)=="\n")
        accept(line:sub(1,-2))
        size=size+#line
      end
      assert(size==length)
    end)
    assert(f:close() and ok)
  end
  function storage.append(raw)
    local line=raw.."\n"
    if size+#line>64*1024*1024 then return false end
    local f=assert(io.open(path,"a+b"))
    local ok=pcall(function()
      assert(f:seek("end")==size)
      assert(f:write(line))
      assert(f:flush())
      assert(f:seek("set",size))
      assert(f:read(#line+1)==line)
    end)
    if not f:close() or not ok then return false end
    size=size+#line
    return true
  end
  local native={}
  local territory
  function native.territory(row,params)
    if not verifiedStack() then return nil end
    if not territory then territory=package.loadlib(dll,"garage_territory") end
    if not territory then return nil end
    local stamp,element,baseId,x,y,owner,squad,leader,steam=territory(
      tonumber(row.entityId),tonumber(row.id),math.floor(row.x*100+0.5),math.floor(row.y*100+0.5),
      math.floor(params.flagZoneHalfExtentCm*100),params.flagZoneShape=="circle" and 2 or 1,tonumber(row.flagId))
    if not stamp then return nil end
    return {stamp=stamp,paired=true,elementId=tostring(element),baseId=tostring(baseId),x=x/100,y=y/100,
      owner=tostring(owner),squad=tostring(squad),leader=tostring(leader),steam=tostring(steam)}
  end
  local function admission(receipt)
    local cfg,revision=settings.read()
    if not revision or not cfg.AllowVehicleLookup or (not receipt and not cfg.Enabled) then return false end
    local localPolicy=api.configBool("virtual-garage",{"AllowVehicleLookup"},nil)
    if localPolicy~=nil then return localPolicy==true end
    return api.vehicleRuntimeScanAllowed(false)==true
  end
  local function permitted(receipt)
    local ok,allowed=pcall(admission,receipt)
    return ok and allowed==true
  end
  if api.appendLog then api.appendLog("garage-v1 resolver=manager-stock") end
  if permitted() then initialize() end
  function storage.sync() return sync~=nil and sync(1)==1 end
  local priorStage
  local function stage(name)
    if name~=priorStage then
      priorStage=name
      if api.appendLog then pcall(api.appendLog,"garage-v1 availability="..name) end
    end
    return name=="ready"
  end
  function native.ready()
    if not permitted() then return stage("policy") end
    initialize()
    if not ready or not action or not sync then return stage("library") end
    local ok,result=pcall(ready,1)
    if not ok or result~=1 then return stage("waiting_native_vehicle") end
    if not verifiedStack() then return stage("lua_thread_or_stack") end
    local bound,manager=pcall(currentManager)
    return stage(bound and manager~=nil and "ready" or "manager_unconfirmed")
  end
  -- Optional, short-lived deployment check. Requires a separate operator
  -- marker and host lookup permission. Never opens admission for players.
  -- An empty fleet proves manager traversal only, not actor construction.
  local function checkFleet()
    local f=io.open(base.."native/garage-r12.check","rb")
    if not f then return end
    local raw=f:read(32)
    f:close()
    local untilTime=tonumber(raw and raw:match("^R12 ([1-9]%d+)$"))
    if not untilTime or untilTime<=os.time() or untilTime>os.time()+1800 or not permitted(true) then return end
    initialize()
    local tries=0
    local function run()
      if os.time()>untilTime or not permitted(true) then return end
      tries=tries+1
      if not ready or ready(1)~=1 then
        -- No FindFirstOf or manager walk until a real vehicle enters scope.
        if tries<12 then return api.deferGameStrictDelayedQueue(run,"garage-r12-check",nil,30000) end
        api.appendLog("garage-v1 check not_ready")
        return
      end
      if not currentManager() then return api.appendLog("garage-v1 check no_manager") end
      local t=os.clock()
      local rows=vehicles.loaded()
      local n=rows and #rows or -1
      local same=false
      if n>0 then
        local a=rows[1]
        local id=vehicles.entity(a)
        local one=vehicles.loaded(tostring(id))
        same=one and #one==1 and one[1]:GetAddress()==a:GetAddress() or false
      end
      api.appendLog("garage-v1 check count="..n.." exact="..tostring(same).." ms="..math.floor((os.clock()-t)*1000))
    end
    api.deferGameStrictDelayedQueue(run,"garage-r12-check",nil,60000)
  end
  if api.deferGameStrictDelayedQueue then pcall(checkFleet) end
  function native.call(op,row,live,address)
    -- A disable blocks new mutations, not verification of an outstanding one.
    if not action then return nil end
    if op==3 or op==4 then
      if not permitted(true) then return nil end
    elseif not native.ready() then return nil end
    local manager=currentManager()
    if not manager or manager:GetWorld():GetAddress()~=live.pawn:GetWorld():GetAddress() then return nil end
    return action(op,math.tointeger(manager:GetAddress()),tonumber(row.entityId),tonumber(row.id),address or 0)
  end
  function native.receipt(row)
    if row.status~="review" or not permitted() or not action or not verifiedStack() then return nil end
    -- Do not start a cold singleton lookup for a background receipt.
    if not managerRef or (api.IsInGameThread and not api.IsInGameThread()) then return nil end
    local manager=checked(managerRef(0))
    if not manager or action(4,math.tointeger(manager:GetAddress()),tonumber(row.entityId),tonumber(row.id),0)~=1 then return nil end
    return vehicles.receipt(manager,row)
  end
  -- Only a measured distance can prove occupancy. A joining player, expired
  -- actor or partial fleet blocks the take but is not a parking obstruction.
  local function finite(v)
    return type(v)=="number" and v==v and v>-math.huge and v<math.huge
  end
  local param=vehicles.paramValue or function(v) return v end
  local function clearance(live,row)
    if not native.ready() or (api.IsInGameThread and not api.IsInGameThread())
      or not finite(row.x) or not finite(row.y) or not finite(row.z) then return false,"unavailable" end
    local deadline=os.clock()+api.runtimeBudgetNumber({"RuntimeObjectScanMaxMilliseconds","runtimeObjectScanMaxMilliseconds"},20)/1000
    local world
    local function distance2(actor)
      if not api.isValidObject(actor) or param(actor:IsActorBeingDestroyed())~=false then return nil end
      local w=actor:GetWorld()
      if not api.isValidObject(w) then
        w=param(w)
        if not api.isValidObject(w) then return nil end
      end
      local address=w:GetAddress()
      if math.type(address)~="integer" or address<=0 or (world and address~=world) then return nil end
      world=address
      local p=actor:K2_GetActorLocation()
      local x,y,z=p.X,p.Y,p.Z
      if not finite(x) or not finite(y) or not finite(z) or (x==0 and y==0 and z==0) then return nil end
      return (x-row.x)^2+(y-row.y)^2+(z-row.z)^2
    end
    local d=distance2(live.pawn)
    if not d then return false,"unavailable" end
    if d<=450^2 then return false,"self" end
    if d>13000^2 then return false,"far" end
    if os.clock()>deadline then return false,"budget" end
    local people,code=api.playerStateRosterReadOnly()
    if type(people)~="table" or code~="complete" then return false,"unavailable" end
    for _,person in pairs(people) do
      if os.clock()>deadline then return false,"budget" end
      local other=distance2(api.pawnFor(api.ownerController(person.ps),person.ps))
      if not other then return false,"unavailable" end
      if other<=450^2 then return false,"player" end
    end
    if os.clock()>deadline then return false,"budget" end
    local fleet=vehicles.loaded("",deadline)
    if os.clock()>deadline then return false,"budget" end
    if type(fleet)~="table" then return false,"unavailable" end
    local count=0
    local limit=api.runtimeBudgetNumber({"RuntimeObjectScanMaxObjects","runtimeObjectScanMaxObjects"},256)
    for _,actor in pairs(fleet) do
      count=count+1
      if count>limit or os.clock()>deadline then return false,"budget" end
      local vehicle=distance2(actor)
      if not vehicle then return false,"unavailable" end
      if vehicle<=450^2 then return false,"vehicle" end
    end
    if os.clock()>deadline then return false,"budget" end
    return true
  end
  function native.clear(live,row)
    local ok,clear,reason=pcall(clearance,live,row)
    if not ok then return false,"unavailable" end
    return clear,reason
  end
  local payment=dofile(base.."scripts/garage_payment.lua")(api)
  return dofile(base.."scripts/virtual_garage.lua")(api,json,vehicles,native,storage,settings,payment)
end
