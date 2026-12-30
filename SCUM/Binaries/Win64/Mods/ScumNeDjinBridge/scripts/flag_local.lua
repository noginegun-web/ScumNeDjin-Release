-- Homes and the garage use two reads. The loot gate checks the flag and
-- squad in one saved-world transaction and repeats it before moving items.
-- All three use a single mailbox on the server's read-only SQLite worker.
return function(api,codec)
  local input=api.STATE_DIR.."\\flag-request.txt"
  local output=api.STATE_DIR.."\\flag-answer.txt"
  local service={}
  local active,sequence,started=nil,0,false
  local function decimal(n) return string.format("%.17g",n) end
  local function id(s,zero)
    if not s or not s:match("^%d+$") or #s>16 then return nil end
    local n=api.baseLootValidateAccessInteger(s,zero)
    if n and tostring(n)==s then return n end
  end
  local function squad(s)
    return s=="0" or (s:match("^[1-9]%d*$") and (#s<19 or (#s==19 and s<="9223372036854775807")))
  end
  local function coordinate(s)
    if #s>32 then return nil end
    local mantissa=s:match("^(.-)[eE][+-]?%d+$") or s
    if not (mantissa:match("^%-?%d+$") or mantissa:match("^%-?%d+%.%d+$"))
        or mantissa:match("^%-?0%d") then return nil end
    local n=tonumber(s)
    -- abs(math.mininteger) wraps in native Lua. Check the lower bound directly.
    if not api.baseLootContextFinite(n,10000000) or n < -10000000 or (n==0 and mantissa:find("[1-9]")) then return nil end
    return n
  end

  local function receipt(job,f)
    -- Preserve exact query coordinates. Generic Lua tostring rounds doubles.
    local fields={}
    for k,v in pairs(f) do
      fields[#fields+1]=codec.encode(k)..":"..(type(v)=="number" and decimal(v) or codec.encode(v))
    end
    return '{"ok":true,"id":"'..job.token..'","message":"flag","data":{'..table.concat(fields,",")..'}}'
  end

  local function lootContext(job,flag,ps,osquad,why,ms)
    local r=job.req
    -- The worker reports owner first. For an owner in a squad the original
    -- loot policy requires the same positive squad evidence as for a member.
    local reason=ps~="0" and ps==osquad and "squad" or why
    local raw=receipt(job,{contractVersion=1,source="balance-stock-sqlite-flag",
      sourceScope="save-db",snapshotScope="read-transaction",runtimeMembershipVerified=false,
      retryable=false,readStatus="ready",elapsedMs=ms,dbAvailable=true,
      allowed=reason=="owner" or reason=="squad",reason=reason,steamId=r.steamId,profileId=r.profileId,
      queryX=r.x,queryY=r.y,shape=r.shape,extentCm=r.extentCm,
      expectedBaseId=r.expectedBaseId,expectedElementId=r.expectedElementId,
      playerSquadId=ps,ownerSquadId=osquad,ownerProfileId=flag.ownerProfileId,
      baseId=flag.baseId,elementId=flag.elementId,x=flag.x,y=flag.y,z=flag.z,
      distanceCm=math.sqrt((r.x-flag.x)^2+(r.y-flag.y)^2)})
    return api.baseLootValidateContextResult(raw,r,job.token)
  end

  local function parse(job,line)
    if line==job.token.." NONE\n" then return nil,"outside_flag_zone",false end
    if line==job.token.." ERROR\n" then return nil,"native_unavailable",true end
    local t={}
    for field in line:gmatch("[^ \n]+") do t[#t+1]=field end
    if #line>512 or #t~=18 or table.concat(t," ").."\n"~=line or t[1]~=job.token then
      return nil,"invalid_receipt",true
    end
    local r=job.req
    local base,element,owner,ms=id(t[9]),id(t[10]),id(t[14]),id(t[18],true)
    local fx,fy,fz=coordinate(t[11]),coordinate(t[12]),coordinate(t[13])
    local ps,osquad,why=t[15],t[16],t[17]
    if t[2]~=r.steamId or id(t[3])~=r.profileId or coordinate(t[4])~=r.x or coordinate(t[5])~=r.y
        or t[6]~=r.shape or id(t[7])~=r.extentCm or t[8]~=(job.allow and "1" or "0")
        or not base or not element or not owner or not fx or not fy or not fz or not ms or ms>job.timeout
        or not squad(ps) or not squad(osquad)
        or (job.flag and (base~=r.expectedBaseId or element~=r.expectedElementId)) then
      return nil,"request_mismatch",true
    end
    local same=ps~="0" and ps==osquad
    local own=owner==r.profileId
    local expected=own and job.allow and "owner" or same and "squad" or "not_squad_member"
    if (own and ps~=osquad) or why~=expected then
      return nil,"invalid_decision",true
    end
    local flag={baseId=base,elementId=element,ownerProfileId=owner,x=fx,y=fy,z=fz}
    if job.loot then return lootContext(job,flag,ps,osquad,why,ms) end
    if not api.baseLootPointInArea(r.x,r.y,flag,r.shape,r.extentCm,"home-flag") then
      return nil,"outside_flag_zone",true
    end
    if not job.flag then
      flag.distance=math.sqrt((r.x-fx)^2+(r.y-fy)^2)
      if flag.distance>job.radius then return nil,"outside_flag_zone",false end
      flag.source="native-db-nearest-flag"
      local selected,code=api.baseLootFinalizeCurrentFlag(job.info,flag,job.params)
      return selected,code,false
    end
    local raw=receipt(job,{contractVersion=1,source="native-dll-sqlite-home-flag",ownershipSource="flag-element",
      dbAvailable=true,readStatus="ready",elapsedMs=ms,allowed=why~="not_squad_member",reason=why,
      allowOwnerWithoutSquad=job.allow,steamId=t[2],profileId=id(t[3]),baseId=base,elementId=element,
      queryX=coordinate(t[4]),queryY=coordinate(t[5]),shape=t[6],extentCm=id(t[7]),ownerProfileId=owner,
      playerSquadId=ps,ownerSquadId=osquad,flagX=fx,flagY=fy,flagZ=fz})
    local verified,code,problem=api.homeSetValidateFlagAccess(raw,r,job.token,job.allow)
    return verified,code,problem,raw
  end

  local function expired(job)
    local now=api.wallClockSeconds()
    if now<job.last or now>job.deadline then return true end
    job.last=now
    return false
  end
  local function policy(loot)
    if not loot then return api.homeSetAllowFlagOwnerWithoutSquad() end
    local ok,inside=pcall(api.IsInGameThread)
    if not ok or inside~=true or api.moduleEnabled("base-loot-collector",false)~=true then return nil end
    return api.baseLootBool({"AllowFlagOwnerWithoutSquad","allowFlagOwnerWithoutSquad"},true)
  end
  local function runtime(info,r)
    local tuple=api.operationTargetTupleFromInfo(info,{requireSteam=true,requireRuntime=true})
    if tuple and tuple.steam==r.steamId and api.baseLootValidateAccessInteger(tuple.profileId,false)==r.profileId
        and type(tuple.runtimeKey)=="string" and tuple.runtimeKey~="" then return tuple.runtimeKey end
  end
  local function verify(job,line)
    if not line or expired(job) then return nil,"context_expired",true end
    local params=not job.loot and job.flag and api.homeSetFlagParams(job.info) or job.params
    local current=api.baseLootContextRequest(job.info,params,job.flag)
    if not current or policy(job.loot)~=job.allow or (job.loot and runtime(job.info,current)~=job.runtime) then
      return nil,"context_changed",true
    end
    for k,v in pairs(job.req) do
      if current[k]~=v then return nil,"context_changed",true end
    end
    return parse(job,line)
  end
  local function finish(job,line)
    job.finishing=true
    local function run()
      if active~=job then return end
      active=nil
      local ok,value,code,problem,raw=pcall(verify,job,line)
      if not ok then value,code,problem,raw=nil,"invalid_receipt",true,nil end
      if job.flag and not job.loot then
        if value then
          job.flag.x,job.flag.y,job.flag.z,job.flag.ownerProfileId=value.x,value.y,value.z,value.ownerProfileId
        end
        value=value~=nil
      end
      job.callback(value,code,problem==true,raw or "{}")
    end
    local ok,queued=pcall(api.executeInGameThreadPreferred,run)
    if active==job and (not ok or not queued) then
      -- Never execute callbacks on the worker thread or accept an expired answer.
      job.finishing=false
      if api.wallClockSeconds()>job.deadline+5 then
        active=nil
        api.appendLog("flag callback unavailable")
      end
    end
  end

  local function begin(info,params,flag,callback,loot)
    if type(callback)~="function" then return false,"invalid_callback" end
    local function reject(reason)
      if flag and not loot then callback(false,reason,true,"{}") else callback(nil,reason,true,"{}") end
      return false,reason
    end
    if active then return reject("queue_unavailable") end
    if loot and (type(info)~="table" or type(params)~="table" or
        (flag~=nil and type(flag)~="table")) then return reject("invalid_request") end
    local r,reason=api.baseLootContextRequest(info,params,flag)
    if not r then return reject(reason) end
    if not r.steamId:match("^7656119%d+$") or #r.steamId~=17 then return reject("identity_unavailable") end
    if r.x==0 and r.y==0 then return reject("player coordinates missing") end
    if r.x < -10000000 or r.y < -10000000 or r.extentCm>20000 then return reject("geometry_invalid") end
    local allow=policy(loot)
    if type(allow)~="boolean" then return reject("invalid_policy") end
    local key=loot and runtime(info,r)
    if loot and not key then return reject("identity_unavailable") end
    local radius=tonumber(params.flagLookupRadiusCm or params.radius or 5000)
    if not api.baseLootContextFinite(radius,100000) or radius<500 then return reject("geometry_invalid") end
    local timeout
    if flag and not loot then
      timeout=api.configNumber("home-system",{"DbCheckTimeoutMs","dbCheckTimeoutMs","FlagCheckTimeoutMs","flagCheckTimeoutMs"},1200)
    else timeout=api.baseLootNumber({"DbCheckTimeoutMs","dbCheckTimeoutMs"},1200) end
    if not api.baseLootContextFinite(timeout,10000000) then timeout=1200 end
    timeout=math.max(300,math.min(2500,math.floor(timeout)))
    if not started then
      started=pcall(function()
        local init=assert(package.loadlib(api.COMMUNITY_MOD.."native/balance-stock.dll","balance_start"))
        init()
      end)
      if not started then return reject("native_unavailable") end
    end
    sequence=sequence+1
    local token=string.format("%08x%08x%08x%08x",os.time()&0xffffffff,sequence&0xffffffff,
      math.random(0,0x7ffffffe),math.random(0,0x7ffffffe))
    local line=table.concat({token,r.steamId,r.profileId,decimal(r.x),decimal(r.y),r.shape,
      math.floor(r.extentCm),r.expectedBaseId,r.expectedElementId,allow and 1 or 0}," ").."\n"
    local now=api.wallClockSeconds()
    if not api.writeAll(input,line) or api.readAll(input)~=line then return reject("queue_unavailable") end
    active={token=token,info=info,params=params,flag=flag,req=r,allow=allow,radius=math.floor(radius),loot=loot,runtime=key,
      callback=callback,last=now,deadline=now+math.ceil(timeout/1000),timeout=timeout}
    return true,token
  end
  function service.context(info,params,expectedFlag,callback)
    return begin(info,params,expectedFlag,callback,true)
  end
  function service.tick()
    local job=active
    if not job then return end
    if job.finishing then
      if api.wallClockSeconds()>job.deadline+5 then active=nil end
      return
    end
    if expired(job) then return finish(job,nil) end
    local stream=io.open(output,"rb")
    if not stream then return end
    local line=stream:read(513)
    stream:close()
    if line and line:sub(1,33)==job.token.." " then finish(job,line) end
  end
  function service.install()
    assert(type(api.baseLootCurrentFlagAsync)=="function" and type(api.homeSetNativeAccessAsync)=="function")
    api.baseLootCurrentFlagAsync=function(info,params,callback) return begin(info,params,nil,callback) end
    api.homeSetNativeAccessAsync=function(info,flag,callback)
      if type(flag)~="table" then
        if type(callback)=="function" then callback(false,"flag_identity_invalid",true,"{}") end
        return false,"flag_identity_invalid"
      end
      return begin(info,api.homeSetFlagParams(info),flag,callback)
    end
  end
  return service
end
