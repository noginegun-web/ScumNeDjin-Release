-- One installation, one SCUM game thread. Each transition creates a new file.
-- An interrupted or unreadable record is a hold, never an invitation to retry.
return function(api,json)
  local function digits(value,limit)
    return type(value)=="string" and #value<=limit and value:match("^[1-9]%d*$")
  end
  local function hex(value,n)
    return type(value)=="string" and #value==n and value:match("^[a-f0-9]+$")
  end
  local function read(path,limit)
    local f,_,code=io.open(path,"rb")
    if not f then assert(code==2) return end
    local body=f:read(limit+1)
    assert(f:close() and type(body)=="string" and #body>0 and #body<=limit)
    return body
  end
  local function create(path,row)
    local tmp=path..".partial"
    local body=json.encode(row)
    assert(#body<=4096 and not read(path,4096) and not read(tmp,4096))
    local f=assert(io.open(tmp,"wb"))
    local wrote=f:write(body)
    assert(f:close() and wrote and read(tmp,4096)==body)
    assert(not read(path,4096) and os.rename(tmp,path))
    assert(read(path,4096)==body)
  end
  local transitions={"reserved","issued","confirming","confirmed"}
  local function vehicle(v)
    if type(v)~="string" then return false end
    local asset=v:gsub("^Vehicle:","")
    return #asset<=96 and asset:match("^[%w_]+$")~=nil
  end
  local function vipSpec(v)
    return math.type(v.durationDays)=="integer" and v.durationDays>=1 and v.durationDays<=3650
      and type(v.tier)=="string" and #v.tier<=48 and v.tier:match("^[a-zA-Z0-9_.%-]+$")
      and not v.tier:find("..",1,true)
  end
  local manual={fame=true,setfame=true,skill=true,allskills=true,attributes=true,cargodropplayer=true}
  local function rewardSpec(v)
    local mode,grant=v.mode,v.reward
    if not manual[mode] or type(grant)~="string" or #grant>96 then return false end
    if mode=="cargodropplayer" then return grant=="cargodropplayer|1" end
    if mode=="attributes" then return grant:match("^attributes|[1-8]|[1-5]|[1-5]|[1-5]$") end
    local function number(value)
      return digits(value,10) and tonumber(value)<=2147483647
    end
    if mode=="fame" or mode=="setfame" then return number(grant:match("^"..mode.."|(%d+)$")) end
    local exp
    if mode=="skill" then
      local name
      name,exp=grant:match("^skill|([a-z][a-z0-9_]*)|[1-4]|(%d+)$")
      if not name or #name>48 then return false end
    else exp=grant:match("^allskills|[1-4]|(%d+)$") end
    return exp=="0" or number(exp)
  end
  local function inspect(prefix,a)
    local current,missing=nil,false
    for _,step in ipairs(transitions) do
      local path=prefix..step..".json"
      assert(not read(path..".partial",4096))
      local raw=read(path,4096)
      if raw then
        local r=json.decode(raw,4096)
        assert(not missing and r.stage==step and r.order==a.order and r.project==a.project
          and r.server==a.server and r.spec==a.spec and r.steamId==a.steamId and r.mode==a.mode
          and hex(r.ticket,32) and digits(r.profileId,19) and math.type(r.updated)=="integer" and r.updated>0)
        if current then
          for _,k in ipairs({"ticket","profileId","lines","quantity","vehicleId","amount","tier","durationDays","reward"}) do
            assert(current[k]==r[k])
          end
          if current.entityId then assert(r.entityId==current.entityId) end
          if current.expiresAt then assert(r.expiresAt==current.expiresAt) end
        end
        if manual[r.mode] then
          assert(rewardSpec(r))
          if step~="reserved" then assert(r.needsReview==true) end
          if step=="confirming" or step=="confirmed" then assert(r.reviewed==true) end
        elseif r.mode=="item" then
          assert(math.type(r.lines)=="integer" and r.lines>=1 and r.lines<=100 and
            math.type(r.quantity)=="integer" and r.quantity>=r.lines and r.quantity<=100*r.lines)
          if step~="reserved" then assert(r.needsReview==true) end
          if step=="confirming" or step=="confirmed" then assert(r.reviewed==true) end
        elseif r.mode=="vehicle" then
          assert(vehicle(r.vehicleId))
          if step~="reserved" then assert(digits(r.entityId,19)) end
        elseif r.mode=="vip" then
          assert(vipSpec(r))
          if step=="reserved" then assert(r.expiresAt==nil)
          else assert(math.type(r.expiresAt)=="integer" and r.expiresAt>0) end
        else
          assert(math.type(r.amount)=="integer" and r.amount>=1 and r.amount<=2147483647)
        end
        current=r
      else missing=true end
    end
    return current
  end
  local function target(a)
    assert(type(a.runtimeKey)=="string" and #a.runtimeKey>0 and #a.runtimeKey<=512)
    local p=api.resolveLivePlayerInfoForPanel(a.steamId,"",a.runtimeKey,nil,a.provider or "wargm",
      {requirePawn=true,requireSteam=true})
    assert(p and p.steam==a.steamId and api.runtimeKeyMatches(p,a.runtimeKey)
      and api.profileKeyForPlayer(p)==a.profileId and digits(a.profileId,19))
    return p
  end
  local function proof(r)
    local text=assert(read(api.BRIDGE_DIR.."\\managed-result.json",2097152))
    local reply=json.decode(text,2097152)
    local d=reply.data
    assert(reply.id==r.ticket and reply.ok==true and reply.source=="ue4ss" and type(d)=="table")
    if r.mode=="vehicle" then
      assert(reply.command=="spawn_vehicle" and d.verified==true and digits(d.runtimeRef,19)
        and d.vehicleId==r.vehicleId and d.minutes==0 and d.targetSteamId==r.steamId
        and d.targetProfileId==r.profileId)
      r.entityId=d.runtimeRef
    else
      assert(r.mode=="item" and reply.command=="deliver_items_batch" and d.targetSteamId==r.steamId
        and d.transportDispatched==true and d.gameplayConfirmed==false
        and d.requested==r.lines and d.transportDispatchedItems==r.lines
        and d.transportDispatchedQuantity==r.quantity)
      r.needsReview=true
    end
  end
  -- The game writes one signal per shop for /pay and /wargm. Consume on the game
  -- thread, without an external service, and only for the same live session.
  local activeClaims={}
  local function claim(a,provider)
    assert(not api.COMMUNITY_SERVER_APP and hex(a.claimId,32))
    local path=api.STATE_DIR.."\\"..provider.."-claim-request.json"
    local raw=read(path,4096)
    if not raw then return {pending=false} end
    local request=json.decode(raw,4096)
    local id,key=request.steamId,request.runtimeKey
    assert(request.source=="player-command" and math.type(request.at)=="integer")
    local now=os.time()
    assert(read(path,4096)==raw and os.remove(path))
    if request.at>now or now-request.at>30 or not digits(id,17) or #id~=17 or not id:match("^7656119")
        or type(key)~="string" or key=="" or #key>512 then return {pending=false} end
    local p=api.resolveLivePlayerInfoForPanel(id,"",key,nil,provider,{requirePawn=true,requireSteam=true})
    if not p or p.steam~=id or not api.runtimeKeyMatches(p,key) then return {pending=false} end
    local profile=api.profileKeyForPlayer(p)
    assert(digits(profile,19))
    if request.profileId~=nil and request.profileId~=profile then return {pending=false} end
    activeClaims[provider]={project=a.project,server=a.server,claimId=a.claimId,steamId=id,
      runtimeKey=key,profileId=profile,at=request.at}
    return {pending=true,claimId=a.claimId,steamId=id,runtimeKey=key,profileId=profile}
  end
  -- Only use the original chat request. The client cannot provide chat text,
  -- a recipient or an issued count. Count only complete receipts on this host.
  local function claimResult(a,provider,store)
    local c=activeClaims[provider]
    assert(not api.COMMUNITY_SERVER_APP and c and c.claimId==a.claimId and
      c.server==a.server and c.project==a.project)
    activeClaims[provider]=nil
    local now=os.time()
    if now<c.at or now-c.at>30 then return {reported=false} end
    target({provider=provider,steamId=c.steamId,runtimeKey=c.runtimeKey,profileId=c.profileId})
    local status,message,issued="claim-pending","Проверка покупки продолжается.",0
    if a.outcome=="checked" then
      local seen={}
      assert(type(a.receipts)=="table" and #a.receipts>0 and #a.receipts<=100)
      for _,entry in ipairs(a.receipts) do
        assert(digits(entry.order,30) and not seen[entry.order] and hex(entry.spec,64)
          and (entry.mode=="money" or entry.mode=="gold" or entry.mode=="vehicle" or entry.mode=="item"
            or entry.mode=="vip" or manual[entry.mode]))
        seen[entry.order]=true
        local prefix=api.STATE_DIR.."\\shop-"..store.."-"..entry.order.."-"
        local r=inspect(prefix,{project=c.project,server=c.server,steamId=c.steamId,
          order=entry.order,mode=entry.mode,spec=entry.spec})
        assert(r and r.stage=="confirmed" and r.profileId==c.profileId)
        issued=issued+1
      end
      status,message="claim-finished","Подтверждено покупок — "..issued.."."
    elseif a.outcome=="empty" then
      status,message="claim-empty","В корзине нет покупок."
    elseif a.outcome=="failed" then
      status,message="claim-failed","Покупка не подтверждена. Свяжитесь с администратором."
    elseif a.outcome=="items" then
      message="Проверьте предметы в игре и сообщите администратору о получении."
    elseif a.outcome=="reward" then
      message="Проверьте награду в игре и сообщите администратору о получении."
    else assert(a.outcome=="pending") end
    local row={status=status,steamId=c.steamId,at=c.at,message=message,issued=issued}
    assert(api.appendJsonArray(api.STATE_DIR.."\\"..provider.."-shop.json",json.encode(row),1048576))
    return {reported=true}
  end
  local function journal(a)
    local gs=a.provider=="gamestores"
    assert(api.IsInGameThread() and (gs or a.provider==nil))
    assert(digits(a.project,10) and (digits(a.server,10) or (gs and a.server=="0")))
    if gs then
      assert(api.moduleEnabled("gamestores-shop",false) and
        api.configNumber("gamestores-shop",{"ShopId","shopId","StoreId","storeId"},0)==tonumber(a.project) and
        api.configNumber("gamestores-shop",{"ServerId","serverId","GameStoresServerId","gameStoresServerId"},0)==tonumber(a.server))
    elseif a.action~="status" then
      assert(api.moduleEnabled("wargm-shop",false) and
        api.configNumber("wargm-shop",{"ProjectId","projectId"},0)==tonumber(a.project) and
        api.configNumber("wargm-shop",{"WargmServerId","wargmServerId"},0)==tonumber(a.server))
    end
    local store=gs and ("gs-"..a.project.."-"..a.server) or ("wg-"..a.project)
    local provider=gs and "gamestores" or "wargm"
    if a.action=="claim" then return claim(a,provider) end
    if a.action=="claim-result" then return claimResult(a,provider,store) end
    assert(digits(a.order,30))
    assert(hex(a.spec,64) and digits(a.steamId,17) and #a.steamId==17 and a.steamId:match("^7656119"))
    assert(a.mode=="item" or a.mode=="vehicle" or a.mode=="money" or a.mode=="gold" or a.mode=="vip" or manual[a.mode])
    local prefix=api.STATE_DIR.."\\shop-"..store.."-"..a.order.."-"
    local r=inspect(prefix,a)
    local function result(changed)
      return {provider=a.provider,order=a.order,spec=a.spec,changed=changed==true,stage=r and r.stage or "new",
        tier=r and r.tier,durationDays=r and r.durationDays,expiresAt=r and r.expiresAt,reward=r and r.reward,
        ticket=r and r.ticket,entityId=r and r.entityId,needsReview=r and r.needsReview==true or false}
    end
    local function commit(stage)
      r.stage=stage
      r.updated=os.time()
      create(prefix..stage..".json",r)
    end
    if a.action=="status" then return result(false) end
    if a.action=="begin" then
      if r then return result(false) end
      assert(hex(a.ticket,32))
      local live=target(a)
      r={project=a.project,server=a.server,order=a.order,spec=a.spec,mode=a.mode,
         ticket=a.ticket,steamId=a.steamId,profileId=a.profileId}
      if a.mode=="item" then
        assert(math.type(a.lines)=="integer" and a.lines>=1 and a.lines<=100 and
          math.type(a.quantity)=="integer" and a.quantity>=a.lines and a.quantity<=100*a.lines)
        r.lines,r.quantity=a.lines,a.quantity
      elseif a.mode=="vehicle" then
        assert(vehicle(a.vehicleId))
        r.vehicleId=a.vehicleId
      elseif a.mode=="vip" then
        assert(vipSpec(a) and api.vipModuleEnabled() and type(api.grantVipPrivilege)=="function"
          and type(api.vipActiveRecordForInfo)=="function" and type(api.configBool)=="function")
        r.durationDays,r.tier=a.durationDays,a.tier
      elseif manual[a.mode] then
        assert(rewardSpec(a) and type(api.CommunityGrant)=="function")
        r.reward=a.reward
      else
        assert(math.type(a.amount)=="integer" and a.amount>=1 and a.amount<=2147483647)
        r.amount=a.amount
      end
      commit("reserved")
      if manual[r.mode] then
        assert(api.CommunityGrant(a,live)==true)
        local held=inspect(prefix,a)
        assert(held and held.stage=="reserved" and held.ticket==r.ticket and held.profileId==r.profileId
          and held.reward==r.reward)
        r.needsReview=true
        commit("issued")
      elseif r.mode=="vip" then
        -- An interrupted extension stays reserved. Never extend again if the
        -- write, readback or receipt is lost.
        local player={steam=r.steamId,name=live.name,userProfileId=r.profileId}
        local prior=api.vipActiveRecordForInfo(player)
        local extend=api.configBool("vip-system",{"ExtendExisting","extendExisting"},true)~=false
        local base=extend and prior and prior.expiresAt or 0
        local note="order="..r.order.." ticket="..r.ticket
        target(a)
        local start=os.time()
        assert(api.grantVipPrivilege(player,r.durationDays,r.tier,provider,note)==true)
        local active=assert(api.vipActiveRecordForInfo(player))
        local member=json.decode(active.object,65536)
        local expiry=member.ExpiresAt
        assert(member.Enabled==true and member.SteamId==r.steamId and member.UserProfileId==r.profileId
          and member.Tier==r.tier and member.Source==provider and member.Note==note
          and math.type(expiry)=="integer" and expiry==active.expiresAt
          and expiry>=math.max(base,start)+r.durationDays*86400
          and expiry<=math.max(base,os.time())+r.durationDays*86400)
        local held=inspect(prefix,a)
        assert(held and held.stage=="reserved" and held.ticket==r.ticket and held.profileId==r.profileId
          and held.tier==r.tier and held.durationDays==r.durationDays)
        r.expiresAt=expiry
        commit("issued")
      elseif r.amount then
        local op=(gs and "gs-" or "wg-")..a.ticket
        local function completed(ok,_,player,details)
          if ok~=true or not player or player.steam~=a.steamId or api.profileKeyForPlayer(player)~=a.profileId
              or not api.runtimeKeyMatches(player,a.runtimeKey) then return end
          local info=json.decode(details,4096)
          assert(info.verified==true and info.commandAccepted==true and info.uncertain==false
            and info.operationId=="raid-"..op)
          local previous=inspect(prefix,a)
          assert(previous and previous.stage=="reserved" and previous.ticket==a.ticket)
          assert(previous.amount==r.amount and previous.profileId==r.profileId)
          commit("issued")
        end
        api.changeMoneyVerifiedAsync(a.steamId,live.name,r.amount,a.mode=="gold" and "Gold" or "Normal",
          a.runtimeKey,completed,{strictBridgePayment=true,singleRpc=true,paymentOperationId=op,
          validateTarget=function()return target(a)end})
      end
      return result(true)
    end
    assert(r and r.ticket==a.ticket)
    if a.action=="receipt" and r.stage=="reserved" and (r.mode=="item" or r.mode=="vehicle") then
      proof(r)
      commit("issued")
    elseif a.action=="confirm" and r.stage=="issued" then
      assert(not r.needsReview or a.reviewed==a.order)
      r.reviewed=r.needsReview
      commit("confirming")
    elseif a.action=="complete" and r.stage=="confirming" then
      commit("confirmed")
    else return result(false) end
    return result(true)
  end
  return journal
end
