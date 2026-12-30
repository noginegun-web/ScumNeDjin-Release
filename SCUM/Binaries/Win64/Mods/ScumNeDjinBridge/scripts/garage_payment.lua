-- The garage journal owns idempotency and refund eligibility. No retries here.
-- MIDWAY MarketSession (061db7c3), MW_V15CurrencyPath / MW_V15TenderSource.
-- SCUM SDK 6cf8b735: Prisoner._itemInHands, StackableItemComponent._repQuantity.
return function(api)
  local physical={
    cash={item="Cash",label="наличными",path="/Game/ConZ_Files/Items/Economy/Cash.Cash_C"},
    mwcoin={item="Copper_Coins",label="MWCoin",
      path="/Game/ConZ_Files/Items/Equipment/Active_Items/Copper_Coins.Copper_Coins_C"}
  }
  local unavailable="Платёж недоступен. Деньги не списаны."
  local review="Результат платежа не подтверждён. Не повторяйте команду, обратитесь к администратору."
  local itemClass="/Script/SCUM.Item"
  local stackClass="/Script/SCUM.StackableItemComponent"
  local function gameThread()
    return type(api.IsInGameThread)~="function" or api.IsInGameThread()==true
  end

  local function address(obj)
    assert(obj:IsValid()==true)
    local ptr=obj:GetAddress()
    assert(math.type(ptr)=="integer" and ptr>0)
    return ptr
  end

  local function empty(obj)
    return obj==nil or (obj:IsValid()==false and obj:GetAddress()==0)
  end

  local function freeHands(pawn)
    return empty(pawn:GetItemInHands()) and empty(pawn._itemInHands)
  end

  local function held(pawn,item)
    local ptr=address(item)
    return address(pawn:GetItemInHands())==ptr and address(pawn._itemInHands)==ptr
      and pawn:HasItem(item)==true
  end

  local function checkStack(pawn,item,spec,amount,stackType)
    local ptr=address(item)
    assert(item:IsA(itemClass) and item:HasAuthority()==true and item:IsActorBeingDestroyed()==false)
    assert(address(item:GetWorld())==address(pawn:GetWorld()))
    assert(item:GetClass():GetFullName():match("%S+$")==spec.path)
    local stack=item:GetComponentByClass(stackType)
    assert(stack:IsValid() and stack:IsA(stackClass) and address(stack:GetOwner())==ptr)
    assert(stack._repQuantity==amount)
    local raw=item._repServerEntitySetupAndId._value
    assert(math.type(raw)=="integer")
    local id=raw & 0xFFFFFFFFFFFF
    assert(id>0 and id<0xFFFFFFFFFFFF)
    return tostring(id)
  end

  -- Like dispatchObservedSpawn, capture only synchronous construction. Never
  -- inspect a partially constructed object or retain it across game frames.
  local observing,active=false,nil
  local function observe(item)
    if not active then return end
    if not item or active.item or not gameThread() then active.conflict=true
    else active.item=item end
  end

  local function prepare()
    assert(not active and type(api.adminExec)=="function")
    local stackType=api.StaticFindObject(stackClass)
    assert(stackType:IsValid() and type(api.adminSpawnItemCommandForInfo)=="function")
    if not observing then
      assert(api.StaticFindObject(itemClass):IsValid())
      assert(api.NotifyOnNewObject(itemClass,observe)~=false)
      observing=true
    end
    return stackType
  end

  local function returnStack(current,command,spec,amount,stackType)
    local frame={}
    active=frame
    local ok,sent=pcall(api.adminExec,command,current,true)
    active=nil
    assert(ok and sent==true and not frame.conflict)
    local item,pawn=frame.item,current.pawn
    local id=checkStack(pawn,item,spec,amount,stackType)
    if freeHands(pawn) then
      -- A drop at the player's feet is not proof of receipt.
      assert(empty(item:GetOwner()))
      local p,q=pawn:K2_GetActorLocation(),item:K2_GetActorLocation()
      assert((p.X-q.X)^2+(p.Y-q.Y)^2+(p.Z-q.Z)^2<=500^2)
      assert(pawn:TakeItemInHands(item)==true)
    end
    assert(held(pawn,item) and checkStack(pawn,item,spec,amount,stackType)==id)
    return id
  end

  -- Strict bridge payments use a normalized receipt and the existing "raid-"
  -- namespace, even for an operation initiated outside raid subscriptions.
  local function receipt(id,verified)
    return '{"verified":'..tostring(verified)..',"commandAccepted":'..tostring(verified)..
      ',"uncertain":false,"operationId":"'..id..'","route":"ue4ss-admin-rpc+native-readback"}'
  end

  local function run(live,fee,opId,done,refund)
    local finished,dispatched=false,false
    local reason=unavailable
    local function finish(status,message)
      if finished then return end
      finished=true
      done(status,message)
    end
    local function success()
      finish("ok",refund and "Плата возвращена." or "Оплата подтверждена.")
    end
    local function pay()
      assert(gameThread() and type(done)=="function" and type(fee)=="table")
      assert(type(opId)=="string" and #opId<=96 and opId:match("^[%w%-]+$"))
      local currency,amount=fee.currency,fee.amount
      local spec=physical[currency]
      assert(spec or currency=="gold")
      assert(type(amount)=="number" and amount>=1 and amount<=1000000)
      amount=assert(math.tointeger(amount))
      local tuple=api.operationTargetTupleFromInfo(live,{requireSteam=true,requireRuntime=true,requirePawn=true})
      assert(#tuple.steam==17 and tuple.steam:match("^%d+$") and api.looksLikeSteamId(tuple.steam))
      assert(tuple.profileId:match("^[1-9]%d*$") and tuple.runtimeKey~="")
      local ptr,deadline=address(live.pawn),os.time()+60
      local function samePlayer(target)
        return target and target.steam==tuple.steam and target.runtimeKey==tuple.runtimeKey
          and api.profileKeyForPlayer(target)==tuple.profileId
      end
      local function validate()
        if finished or os.time()>deadline or not gameThread() then return nil end
        local target=api.revalidateOperationTargetTuple(tuple,{requirePawn=true})
        if samePlayer(target) and address(target.pawn)==ptr and target.pawn:HasAuthority()==true
            and target.pawn:IsActorBeingDestroyed()==false then return target end
      end
      local current=assert(validate())
      if currency=="gold" then
        assert(type(api.changeMoneyVerifiedAsync)=="function")
        local id="raid-"..opId
        dispatched=true
        local queued=api.changeMoneyVerifiedAsync(tuple.steam,current.name,refund and amount or -amount,
          "Gold",tuple.runtimeKey,function(ok,message,target,proof)
            if finished then return end
            if ok==false and (proof==receipt(id,false) or proof==receipt("",false)) then
              local low=message=="Недостаточно средств: Gold"
              return finish("rejected",low and "Недостаточно золота." or unavailable)
            end
            if ok==true and proof==receipt(id,true) and samePlayer(target) then return success() end
            finish("review",review)
          end,{strictBridgePayment=true,singleRpc=true,allowDebt=false,paymentOperationId=opId,validateTarget=validate})
        if queued~=true then finish("review",review) end
        return
      end

      local stackType=prepare()
      local command=api.adminSpawnItemCommandForInfo(current,spec.item,1,{StackCount=amount})
      assert(command=="SpawnItem "..spec.item.." 1 Location "..tuple.steam.." StackCount "..amount)
      local pawn=current.pawn
      if refund then
        assert(freeHands(pawn))
        dispatched=true
        returnStack(current,command,spec,amount,stackType)
      else
        reason="Для оплаты возьмите в руки одну стопку ровно на "..amount.." "..spec.label.."."
        local item=pawn:GetItemInHands()
        assert(held(pawn,item))
        local id=checkStack(pawn,item,spec,amount,stackType)
        assert(held(pawn,item))
        dispatched=true
        assert(api.adminExec("DestroyEntity "..id,current,true)==true)
        assert((item:IsValid()==false or item:IsActorBeingDestroyed()==true) and freeHands(pawn))
      end
      success()
    end
    if not pcall(pay) and not finished then
      if dispatched or refund then finish("review",review) else finish("rejected",reason) end
    end
  end

  return {
    charge=function(live,fee,opId,done) run(live,fee,opId,done,false) end,
    refund=function(live,fee,opId,done) run(live,fee,opId,done,true) end
  }
end
