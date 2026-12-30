-- The management API uses revisioned overlays. Reload on each admission.
return function(api,json)
  local key="virtual-garage"
  local path=api.CONFIG_OVERLAY_DIR.."\\virtual-garage.json.live"
  local defaults={Enabled=false,CooldownSeconds=0,FeeEnabled=false,FeeCurrency="mwcoin",FeeAmount=1}
  local function integer(n,lo,hi)
    return type(n)=="number" and n%1==0 and n>=lo and n<=hi
  end
  local function config(v)
    assert(type(v.Enabled)=="boolean" and type(v.FeeEnabled)=="boolean")
    assert(v.AllowVehicleLookup==nil or type(v.AllowVehicleLookup)=="boolean")
    assert(v.AllowFlagOwnerWithoutSquad==nil or type(v.AllowFlagOwnerWithoutSquad)=="boolean")
    assert(integer(v.FeeAmount,1,1000000) and integer(v.CooldownSeconds,0,2678400))
    assert(v.FeeCurrency=="cash" or v.FeeCurrency=="gold" or v.FeeCurrency=="mwcoin")
    return {Enabled=v.Enabled,CooldownSeconds=math.floor(v.CooldownSeconds),AllowVehicleLookup=v.AllowVehicleLookup~=false,
      AllowFlagOwnerWithoutSquad=v.AllowFlagOwnerWithoutSquad,
      FeeEnabled=v.FeeEnabled,FeeCurrency=v.FeeCurrency,FeeAmount=math.floor(v.FeeAmount)}
  end
  local function load()
    local raw=api.configText(key)
    local v=raw=="" and defaults or json.decode(raw,16384)
    local rev=v.GarageRevision or 0
    assert(integer(rev,0,2147483646))
    return config(v),tostring(math.floor(rev)),raw,raw~="" and v.AllowVehicleLookup==nil
  end
  local function read()
    local good,cfg,revision=pcall(load)
    if good then return cfg,revision end
    return config(defaults),nil
  end
  local function args(text)
    local doc=json.decode(text,32768)
    return doc.args or doc
  end
  local function update(text)
    local c,rev,raw,inheritLookup=load()
    local v=args(text)
    assert(v.expectedRevision==rev and tonumber(rev)<2147483646)
    local nextConfig=config(v)
    nextConfig.AllowFlagOwnerWithoutSquad=c.AllowFlagOwnerWithoutSquad
    -- The panel controls the garage, never the host's lookup policy.
    if inheritLookup then nextConfig.AllowVehicleLookup=nil
    else nextConfig.AllowVehicleLookup=c.AllowVehicleLookup end
    nextConfig.GarageRevision=tonumber(rev)+1
    local expected=json.encode(nextConfig)
    local old=api.readAll(path)
    assert((not old or old==raw) and api.configText(key)==raw)
    assert(api.writeAll(path,expected,function(displaced)
      return (displaced==nil and old==nil) or (displaced~=nil and api.readAll(displaced)==old)
    end))
    local actual,newRev,bytes=load()
    assert(bytes==expected and newRev~=rev)
    return actual,newRev
  end
  local function matches(v,c)
    return v.expectedFeeEnabled==c.FeeEnabled and v.expectedFeeAmount==c.FeeAmount
      and v.expectedFeeCurrency==c.FeeCurrency and v.expectedCooldownSeconds==c.CooldownSeconds
  end
  return {read=read,update=update,matches=function(text,c)
    local ok,v=pcall(args,text)
    return ok and type(v)=="table" and matches(v,c)
  end}
end
