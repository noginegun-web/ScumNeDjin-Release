-- Resolve fresh manager-owned vehicles on the game thread.
-- No cached position, owner, lock or address authorizes a move.
-- SDK 6cf8b735, catalog/native/decl-001.jsonl (ChestItem, Item),
-- decl-002.jsonl (Vehicle, VehicleAttachment*, VehicleBaseMountSlot).
return function(api,resolve)
  local scum = "/Script/SCUM."
  local locks = {
    Lock_Item_Basic=true, Lock_Item_Medium=true, Lock_Item_Advanced=true,
    DialLock_Item=true, BCULock_Item=true
  }
  local unreadable = "Не удалось проверить состояние транспорта."
  local occupied = "Попросите всех выйти из транспорта и дождитесь завершения посадки."
  local moving = "Остановите транспорт и заглушите двигатель."
  local missing = "Подходящий транспорт поблизости не найден."
  local changed = "Данные транспорта или замка изменились. Нужна проверка."
  local wrongOwner = "Этот транспорт закреплён за другим игроком. Нужен ваш личный замок."
  local noOwner = "У транспорта нет подтверждённого владельца. Установите свой замок."
  local noLock = "На вашем транспорте сервер не видит установленного замка."
  local badLock = "Транспорт ваш, но сервер не подтвердил состояние замка."
  local ambiguous = "Рядом несколько машин. Укажите ID транспорта."
  local busy = "Не удалось проверить весь список транспорта. Попробуйте позже."
  local messages={
    pawn="Не удалось проверить персонажа. Выйдите из транспорта и повторите команду.",
    vehicle="Не удалось проверить машину. Подойдите к ней и укажите её ID.",
    container="Сервер не смог проверить контейнер транспорта и его владельца.",
    lock="Не удалось проверить установленный замок. Проверьте, что замок ваш.",
    seats="Не удалось проверить все места. Выйдите из транспорта и дождитесь завершения высадки.",
    physics="Не удалось проверить движение транспорта. Остановитесь и заглушите двигатель.",
    parts="Не удалось проверить шасси и установленные детали транспорта.",
    engine="Не удалось проверить двигатель и топливо. Заглушите двигатель.",
    battery="Не удалось проверить аккумулятор транспорта.",
    lookup="Поиск транспорта временно недоступен. Повторите команду позже."
  }

  -- As in network/rx_watch.lua, only unwrap explicitly typed UE4SS params.
  -- In particular, never call a similarly named getter on an arbitrary actor.
  local function typeTag(v) return v:type() end
  local function value(v)
    for _=1,4 do
      if type(v)~="userdata" and (type(v)~="table" or type(rawget(v,"type"))~="function") then return v end
      local ok,tag=pcall(typeTag,v)
      if not ok then return v end
      if tag~="RemoteUnrealParam" and tag~="LocalUnrealParam" then return v end
      v=v:get()
    end
    return v
  end

  -- Only these fixed messages may cross the command boundary.
  local rejection={}
  local function need(ok, message)
    if not ok then error({[rejection]=message or unreadable}, 0) end
  end

  local function finite(v)
    return type(v)=="number" and v==v and math.abs(v)<math.huge
  end

  local function decimal(s)
    return type(s)=="string" and s:match("^[1-9]%d*$") and #s<=19
      and math.type(tonumber(s))=="integer"
  end

  local function positive(n)
    need(math.type(n)=="integer" and n>0)
    return n
  end

  local function entity(a)
    local raw=value(value(a._repServerEntitySetupAndId)._value)
    need(math.type(raw)=="integer")
    local id=raw & 0xFFFFFFFFFFFF
    need(id>0 and id<0xFFFFFFFFFFFF)
    return tostring(id),tostring(raw)
  end

  local function valid(obj)
    return obj and value(obj:IsValid())==true and value(obj:HasAnyFlags(0x18030))==false
      and value(obj:HasAnyInternalFlags(0x30000000))==false
  end

  local function worldOf(actor, kind)
    need(valid(actor) and value(actor:IsA(scum..kind))==true and value(actor:HasAuthority())==true
      and value(actor:IsActorBeingDestroyed())==false)
    local world=value(actor:GetWorld())
    need(valid(world))
    return positive(world:GetAddress())
  end

  local function location(a)
    local v=a:K2_GetActorLocation()
    local x,y,z=v.X,v.Y,v.Z
    need(finite(x) and finite(y) and finite(z) and (x~=0 or y~=0 or z~=0))
    return x,y,z
  end

  local function velocity(v,returning)
    local x,y,z=v.X,v.Y,v.Z
    need(finite(x) and finite(y) and finite(z))
    -- On store, never unload moving vehicles. A newly loaded vehicle may
    -- settle under gravity. Its receipt independently checks the parking spot.
    if not returning then need(x*x+y*y+z*z<=1, moving) end
  end

  -- GetArrayNum and 1-based reads follow the bridge's checked roster path.
  -- Never accept a partially readable TArray as an empty set of passengers.
  local function array(a, limit, visit)
    local n=value(a:GetArrayNum())
    need(math.type(n)=="integer" and n>=0 and n<=limit)
    for i=1,n do
      local item=value(a[i])
      need(item~=nil)
      visit(item)
    end
    need(value(a:GetArrayNum())==n)
    return n
  end

  local function vacant(obj, key)
    local actor=value(obj[key])
    if actor==nil then
      -- A missing field on a changed server build is not an empty seat.
      local prop=api.findRuntimePropertyOnObject(obj,key)
      if not prop and api.findRuntimePropertyInClassTree then
        local cls=obj:GetClass()
        prop=api.findRuntimePropertyInClassTree(cls,key)
        if not prop and api.findRuntimePropertyByForEach then prop=api.findRuntimePropertyByForEach(cls,key) end
      end
      need(prop~=nil and prop~=false)
    else
      need(value(actor:IsValid())==false and value(actor:GetAddress())==0, occupied)
    end
  end

  local function inspectParts(a, row,d,returning)
    d.stage="seats_driver"
    vacant(a,"_driver")
    d.stage="seats_driver_rep"
    vacant(a,"_driverRep")
    d.stage="physics_velocity"
    velocity(a:GetVelocity(),returning)
    d.stage="physics_root"
    local root=value(a.RootComponent)
    need(valid(root) and value(root:IsA("/Script/Engine.PrimitiveComponent"))==true)
    local bone=api.FName("None")
    d.stage="physics_simulation"
    local sim=value(root:IsSimulatingPhysics(bone))
    need(type(sim)=="boolean")
    if sim then
      d.stage="physics_linear"
      velocity(root:GetPhysicsLinearVelocity(bone),returning)
      d.stage="physics_angular"
      velocity(root:GetPhysicsAngularVelocityInDegrees(bone),returning)
    end

    local seen={}
    row.seats=0
    local function unique(obj, kind)
      need(valid(obj) and value(obj:IsA(scum..kind))==true)
      local addr=positive(obj:GetAddress())
      need(not seen[addr])
      seen[addr]=true
      return addr
    end
    local function health(part)
      local now,max=value(part._health),value(part._maxHealth)
      need(finite(now) and finite(max) and now>0 and now<=max)
      return now,max
    end
    d.stage="parts_list"
    array(value(a._vehicleAttachments),256,function(part)
      d.stage="parts_identity"
      local address=unique(part,"VehicleAttachment")
      local function is(kind)
        local matches=value(part:IsA(scum.."VehicleAttachment_"..kind))
        need(type(matches)=="boolean")
        return matches
      end
      local chassis=is("Chassis")
      if chassis or is("Seat") or is("MountableInventoryExpansion") then
        d.stage="seats_slots"
        local slots=array(value(part._mountSlots),64,function(slot)
          d.stage="seats_owner"
          unique(slot,"VehicleBaseMountSlot")
          local owner=value(slot.AttachmentOwner)
          need(valid(owner) and owner:GetAddress()==address)
          d.stage="seats_mountee"
          vacant(slot,"_mountee")
          d.stage="seats_reservee"
          vacant(slot,"_reservee")
          d.stage="seats_slots"
        end)
        d.stage="seats_classes"
        need(slots==value(value(part._mountSlotClasses):GetArrayNum()))
        row.seats=row.seats+slots
      end
      if chassis then
        d.stage="parts_chassis"
        need(not row.hp)
        row.hp,row.maxHp=health(part)
      elseif is("EngineBlock") then
        d.stage="engine_state"
        local state=value(part._simulationData)
        local actual,rep=value(state.State),value(part._repEngineBlockState)
        local starter,torque=value(state.StarterMotorTurnedOn),value(state.ShouldApplyTorque)
        need(type(actual)=="number" and type(rep)=="number" and type(starter)=="boolean" and type(torque)=="boolean")
        need(actual==0 and rep==0 and not starter and not torque,moving)
        d.stage="engine_fuel"
        need(not row.fuel)
        row.fuel,row.maxFuel=value(state.CurrentFuelCapacity),value(value(part.EngineSetup).FuelCapacity)
        need(finite(row.fuel) and finite(row.maxFuel) and row.fuel>=0 and row.fuel<=row.maxFuel)
      elseif is("Battery") then
        d.stage="battery_charge"
        need(not row.battery)
        row.battery,row.maxBattery=value(value(part._simulationData).CurrentCharge),value(value(part.BatterySetup).Charge)
        need(finite(row.battery) and finite(row.maxBattery) and row.battery>=0 and row.battery<=row.maxBattery)
      end
      d.stage="parts_list"
    end)
    d.stage="seats_empty"
    need(row.seats>0)
    d.stage="parts_no_chassis"
    need(row.hp)
  end

  -- A saved physical LockSlot can consist of _assetId and LockHP alone.
  -- Bind that slot to the exact main container. Ownership alone is insufficient.
  local function readLock(box, live, row,d, savedBcu)
    d.stage="lock_class"
    local classes=array(value(box._lockItemsClasses),1,function(cls)
      need(value(cls:IsValid())==true and value(cls:IsA("/Script/CoreUObject.Class"))==true)
      d.stage="lock_type"
      local name=cls:GetFName():ToString():match("^([%w_]+)_C$")
      local path="/Game/ConZ_Files/Items/Fortifications/"..tostring(name).."."..tostring(name).."_C"
      need(locks[name] and cls:GetFullName():match("%S+$")==path,"Этот тип замка не поддерживается.")
      row.lock=name
    end)
    d.stage="lock_id"
    local ids=array(value(box._locks),1,function(id)
      row.lockId=tostring(positive(value(id.Value)))
    end)
    d.stage="lock_data"
    local slots=array(value(box._lockData),1,function(data)
      d.stage="lock_object"
      need(valid(data) and value(data:IsA(scum.."LockData"))==true)
      d.stage="lock_health"
      row.lockHp=value(data.LockHP)
      need(finite(row.lockHp) and row.lockHp>0,badLock)
    end)
    d.stage="lock_proof"
    d.ids,d.classes,d.slots=ids,classes,slots
    if classes==0 and ids==0 and slots==0 then return false end
    need(classes==1 and (ids==1 or slots==1),badLock)
    if ids==0 then row.lockSlot=1 end
    if row.lock=="BCULock_Item" then
      d.stage="lock_bcu"
      local bcu=value(value(box._attachedBCULockItem):Get())
      need(valid(bcu) and value(bcu:IsA(scum.."BCULockItem"))==true,wrongOwner)
      row.bcuProfile=tostring(positive(value(value(bcu._connectedServerUserProfileId).Value)))
      need(row.bcuProfile==(savedBcu or tostring(live.serverUserProfileId)),wrongOwner)
    end
    return true
  end

  -- Resolve on the game thread for this call only. Never persist userdata,
  -- including in the queue, diagnostics or deferred receipt.
  local function candidates(ref,d,maxCount,maxMs,deadline)
    d.stage="lookup_policy"
    need(not api.IsInGameThread or api.IsInGameThread()==true)
    local policy=api.configBool("virtual-garage",{"AllowVehicleLookup"},nil)
    need(policy==true or (policy==nil and api.vehicleRuntimeScanAllowed(false)==true),"Поиск транспорта на сервере отключён.")
    d.stage="lookup_manager"
    local start=os.clock()
    if deadline then maxMs=math.min(maxMs,(deadline-start)*1000) end
    d.stage="lookup_time"
    need(maxMs>=0,busy)
    d.stage="lookup_manager"
    local list=resolve(ref,maxCount,start+maxMs/1000)
    d.lookup=math.floor((os.clock()-start)*1000)
    need(type(list)=="table",busy)
    local count=0
    local started=start
    for k,item in pairs(list) do
      d.stage="lookup_count"
      count=count+1
      need(math.type(k)=="integer" and k>0 and k<=maxCount and count<=maxCount,busy)
      d.stage="vehicle_flags"
      need(item and value(item:IsValid())==true)
      d.stage="lookup_time"
      need((os.clock()-started)*1000<=maxMs,busy)
    end
    d.stage="lookup_count"
    for i=1,count do need(rawget(list,i)~=nil,busy) end
    d.count=count
    return list,started
  end

  local function loaded(ref,deadline)
    local ok,list=pcall(function()
      local n=api.runtimeBudgetNumber({"RuntimeObjectScanMaxObjects","runtimeObjectScanMaxObjects"},256)
      local ms=api.runtimeBudgetNumber({"RuntimeObjectScanMaxMilliseconds","runtimeObjectScanMaxMilliseconds"},20)
      return candidates(ref or "",{},n,ms,deadline)
    end)
    if ok then return list end
    return nil
  end

  local function inspect(d,live, ref, expected,manager)
    need(not api.IsInGameThread or api.IsInGameThread()==true)
    d.stage="vehicle_id"
    need(ref=="" or (decimal(ref) and tonumber(ref)<0xFFFFFFFFFFFF),"Укажите числовой ID транспорта.")
    d.stage="pawn_profile"
    local profile
    if manager then
      need(expected and expected.entityId==ref and decimal(expected.owner))
      profile=expected.owner
    else
      profile=api.profileKeyForPlayer(live)
    end
    need(decimal(profile),"Не удалось подтвердить профиль персонажа.")
    -- Only verify() receives a saved record. A garage transfer leaves the
    -- physical container and the BCU bound to their original profiles.
    local lockOwner,savedBcu=profile,nil
    local transferred=expected and expected.lockOwner~=nil
    if transferred then
      d.stage="vehicle_transfer"
      need(expected.owner==profile and decimal(expected.lockOwner) and expected.entityId==ref
        and decimal(expected.containerId) and type(expected.name)=="string" and expected.name~=""
        and locks[expected.lock],changed)
      need((decimal(expected.lockId) and expected.lockSlot==nil) or
        (expected.lockId==nil and expected.lockSlot==1 and expected.lockHp~=nil),changed)
      if expected.lockHp~=nil then need(finite(expected.lockHp) and expected.lockHp>0,changed) end
      lockOwner=expected.lockOwner
      if expected.lock=="BCULock_Item" then
        need(decimal(expected.bcuProfile),changed)
        if lockOwner~=profile then savedBcu=expected.bcuProfile end
      end
    end
    d.stage="pawn_world"
    local world,px,py,pz
    if manager then
      -- A receipt authorizes no operation. Check the original physical
      -- owner/BCU and parking coordinates even when the owner is offline.
      world=worldOf(manager,"VehicleManager")
      px,py,pz=expected.x,expected.y,expected.z
      need(finite(px) and finite(py) and finite(pz))
      if expected.lock=="BCULock_Item" then
        need(decimal(expected.bcuProfile),changed)
        savedBcu=expected.bcuProfile
      end
    else
      world=worldOf(live.pawn,"Prisoner")
      d.stage="pawn_location"
      px,py,pz=location(live.pawn)
    end
    local radius=expected and 15000 or 800
    if manager then radius=200 end
    local maxCount=api.runtimeBudgetNumber({"RuntimeObjectScanMaxObjects","runtimeObjectScanMaxObjects"},256)
    local maxMs=api.runtimeBudgetNumber({"RuntimeObjectScanMaxMilliseconds","runtimeObjectScanMaxMilliseconds"},20)
    local list,started=candidates(ref,d,maxCount,maxMs)
    local selected,selectedId,selectedBox,selectedLock
    d.stage="lookup_scan"
    local near,owned,unclaimed=false,false,false
    for _,item in ipairs(list) do
      d.stage="lookup_time"
      need((os.clock()-started)*1000<=maxMs,busy)
      d.stage="vehicle_flags"
      local a=item
      need(valid(a) and value(a:IsA(scum.."Vehicle"))==true)
      do
        d.stage="vehicle_location"
        local x,y,z=location(a)
        if (x-px)^2+(y-py)^2+(z-pz)^2<=radius^2 and worldOf(a,"Vehicle")==world then
          near=true
          d.stage="vehicle_entity"
          local id=entity(a)
          if ref=="" or ref==id then
            d.stage="container_world"
            local box=value(a._itemContainer)
            need(worldOf(box,"VehicleItemContainer")==world)
            d.stage="container_owner"
            local owner=value(value(box._owningUserProfileId).Value)
            need(math.type(owner)=="integer")
            if tostring(owner)==lockOwner then
              owned=true
              local lock={}
              if readLock(box,live,lock,d,savedBcu) then
                d.stage="vehicle_ambiguous"
                need(not selected,ambiguous)
                selected,selectedId,selectedBox,selectedLock=a,id,positive(box:GetAddress()),lock
              end
            elseif ref~="" then
              need(false,owner>0 and wrongOwner or noOwner)
            elseif owner<=0 then
              unclaimed=true
            end
          end
        end
      end
    end
    d.stage="lookup_time"
    need((os.clock()-started)*1000<=maxMs,busy)
    if not selected then
      if owned or (ref=="" and near) then
        d.stage=owned and "lock_missing" or "container_not_owner"
        need(false,owned and noLock or unclaimed and noOwner or wrongOwner)
      end
      d.stage=near and "vehicle_id_not_near" or "vehicle_not_near"
      need(false,expected and missing or "Подойдите к центру транспорта на расстояние до 8 м и проверьте его ID.")
    end
    d.stage="vehicle_recheck"
    local a,box=selected,value(selected._itemContainer)
    local row={address=positive(a:GetAddress()),owner=profile}
    if transferred then row.lockOwner=lockOwner end
    row.x,row.y,row.z=location(a)
    row.entityId,row.packedEntity=entity(a)
    d.stage="container_identity"
    row.containerId,row.packedContainer=entity(box)
    need(row.containerId~=row.entityId and row.entityId==selectedId and box:GetAddress()==selectedBox,changed)
    need((row.x-px)^2+(row.y-py)^2+(row.z-pz)^2<=radius^2,changed)
    d.stage="vehicle_class"
    row.name=a:GetClass():GetFName():ToString():gsub("_C$","")
    need(#row.name>0 and #row.name<=768 and utf8.len(row.name) and not row.name:find("[%c%s]"))
    inspectParts(a,row,d,expected~=nil)
    d.stage="container_recheck"
    need(worldOf(a,"Vehicle")==world and worldOf(box,"VehicleItemContainer")==world
      and tostring(positive(value(value(box._owningUserProfileId).Value)))==lockOwner,changed)
    if transferred then
      need((manager or api.profileKeyForPlayer(live)==profile) and entity(a)==row.entityId
        and value(a._itemContainer):GetAddress()==selectedBox and entity(box)==row.containerId,changed)
    end
    need(readLock(box,live,row,d,savedBcu),changed)
    d.stage="lock_recheck"
    need(row.lock==selectedLock.lock and row.lockId==selectedLock.lockId and
      row.lockSlot==selectedLock.lockSlot and row.lockHp==selectedLock.lockHp
      and row.bcuProfile==selectedLock.bcuProfile,changed)
    if expected then
      for _,k in ipairs({"name","lock","owner","containerId"}) do
        d.stage="vehicle_verify_"..k
        need(row[k]==expected[k],changed)
      end
      d.stage="lock_verify_id"
      if expected.lockId or expected.lockSlot then
        need(row.lockId==expected.lockId and row.lockSlot==expected.lockSlot,changed)
      end
      if transferred or expected.bcuProfile~=nil then
        need(row.bcuProfile==expected.bcuProfile,changed)
      end
      if transferred then need((row.lockHp==nil)==(expected.lockHp==nil),changed) end
      if expected.lockHp then
        d.stage="lock_verify_health"
        need(row.lockHp and math.abs(row.lockHp-expected.lockHp)<0.001,changed)
      end
    end
    return row
  end

  local function safe(live,ref,expected,manager)
    local d={stage="game_thread"}
    local ok,result=pcall(inspect,d,live,ref,expected,manager)
    if ok and api.appendLog then
      pcall(api.appendLog,"garage-v1 proof ids="..d.ids.." types="..d.classes..
        " data="..d.slots.." parts=ok count="..d.count.." lookupMs="..d.lookup)
    end
    if ok then return result end
    local message=type(result)=="table" and rawget(result,rejection)
    local reason=not message and "read_error" or message==occupied and "occupied" or
      message==moving and "moving" or message==wrongOwner and "owner_or_lock" or "rejected"
    if api.appendLog then
      pcall(api.appendLog,"garage-v1 "..(expected and "verify" or "inspection").." stage="..d.stage.." reason="..reason)
    end
    if not message or message==unreadable then message=messages[d.stage:match("^[a-z]+")] or unreadable end
    if message==busy and ref=="" then
      message="Список транспорта ещё не готов. Повторите /garage store позже или добавьте ID транспорта после store."
    end
    return nil,message
  end

  -- Chat only. The ledger, receipts and vehicle verification use the original class.
  -- Human-readable names for chat messages.
  local labels={}
  local function label(text,keys)
    for key in keys:gmatch("[^|]+") do labels[key]=text end
  end
  label("Raptor 6×6","V6_Preta")
  label("MIDWAY Raptor","MWRaptor_BPC_MWRaptor|MWRaptor_MWRaptor|MW_Raptor")
  label("Mercedes-AMG G 65","zzMIDWAY_G65_BPC_MercedesG65|MB3g")
  label("КамАЗ","zzMIDWAY_BPC_MIDWAY_Kamaz|BPC_MIDWAY_Kamaz|Kamaz")
  label("Spy Hypersport","zzzzzMIDWAY_BPC_SpyHypersport|zzzzzMIDWAY_SpyHypersport|BPC_SpyHypersport|SpyHypersport|Спортбайк")
  label("MH-6 Little Bird","zzMIDWAY_BP_MH6_LittleBird|BP_MH6_LittleBird|MH6_LittleBird|zzMIDWAY_BP_MH6_Vehicle|Вертолёт")
  label("Яхта","zzMIDWAY_BPC_Yacht|BPC_Yacht|zzMIDWAY_Yacht|Yacht")
  label("V-22 Osprey","zzMIDWAY_BPC_V22_Osprey|BPC_V22_Osprey|zzMIDWAY_V22_Osprey|Конвертоплан")
  label("МиГ-29","zzzzzzMIDWAY_BPC_Mig29|BPC_Mig29|zzzzzzMIDWAY_Mig29|Истребитель")
  label("Skyline","Скайлайн|BPC_Skyline")
  label("ZZ HeliNK","ZZ_HeliNK|HeliNK|Вертолет2")
  label("ЗИЛ","ZZ_Truck")
  label("MWTruck","zzMIDWAY_MWTruck")
  label("Танк","BPC_MIDWAY_Tank|MIDWAY_Tank")
  label("Лошадь","ZZ_ZZHorse")
  label("Лошадь с телегой","ZZ_ZZZCart|Лошадь_с_телегой")
  label("Телега","ZZ_ZZZZCart")
  label("MIDWAY Camper","MW_CamperTransport02")
  label("RIS","BP_Quad_01_A")
  label("Cruiser","BP_Cruiser_01")
  label("Sidecar","BPC_SidecarBike|SidecarBike")
  label("City Bike","BPC_CityBike|CityBike|BP_Bicycle_01_A")
  label("Mountain Bike","BPC_MountainBike|MountainBike|BP_Bicycle_02_A")
  label("Motorboat","BP_Motorboat_02|BPC_Dinghy|Dinghy")
  label("Small Raft","BPC_SmallRaft|BP_Improvised_Raft_Small|SmallRaft")
  label("Big Raft","BPC_BigRaft|BigRaft|BP_Improvised_Raft_Big")
  label("Wheelbarrow","BP_WheelBarrow_Improvised|BP_WheelBarrow_02|WheelBarrow_Improvised|WheelBarrow")
  label("Metal Wheelbarrow","BP_WheelBarrow_Metal|BP_WheelBarrow_01|MetalWheelBarrow")
  label("Tractor","BP_Tractor_01_A")
  -- Exact stored spellings from vehicle_database_assets.hpp. Never guess by suffix.
  labels[string.rep(utf8.char(0xfffd),166).."V6_Preta"]=labels.V6_Preta
  labels[string.rep(utf8.char(0xfffd),37).."MWRaptor_BPC_MWRaptor"]=labels.MW_Raptor
  labels[string.rep("z",161).."BPC_MIDWAY_Tank"]="Танк"

  local function displayName(raw)
    local fallback="Транспорт"
    if type(raw)~="string" or #raw>768 then return fallback end
    local key=raw:gsub("^Vehicle:",""):gsub("_C$","")
    if labels[key] then return labels[key] end
    -- New classes keep a short readable name. Drop controls, markup and malformed UTF-8.
    local text=key:gsub("^BPC?_",""):gsub("[_ ]+"," "):gsub("^ ",""):gsub(" $","")
    local n=utf8.len(text)
    if not n or n==0 then return fallback end
    if n>24 then text=text:sub(1,utf8.offset(text,24)-1).."…" end
    for _,c in utf8.codes(text) do
      if not (c==32 or c==45 or c==46 or (c>=48 and c<=57) or (c>=65 and c<=90)
        or (c>=97 and c<=122) or (c>=0x410 and c<=0x44f) or c==0x401 or c==0x451
        or c==0x2026) then return fallback end
    end
    return text
  end

  return {
    loaded=loaded,entity=entity,displayName=displayName,paramValue=value,
    inspect=function(live,ref) return safe(live,ref) end,
    receipt=function(manager,row)
      if not manager or type(row)~="table" or row.status~="review" or not decimal(row.entityId) then return nil end
      return safe(nil,row.entityId,row,manager)
    end,
    verify=function(live,ref,expected)
      if type(expected)~="table" or ref=="" then return nil,changed end
      return safe(live,ref,expected)
    end
  }
end
