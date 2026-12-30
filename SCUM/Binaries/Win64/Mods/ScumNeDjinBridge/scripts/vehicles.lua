-- Only the game dispatches vehicle commands. The database worker can only read.
return function(api,codec)
  local request=api.STATE_DIR.."\\vehicle-request.txt"
  local result=api.STATE_DIR.."\\vehicle-answer.txt"
  local active,sequence,started=nil,0,false
  local known={vehicle_latest_entity_id="latest",vehicle_wait_new_entity_id="after",
    vehicle_entity_exists="exists",rental_spawn_candidate="after"}
  local service={}
  local function integer(x)
    return math.type(x)=="integer" and x>=0
  end
  local function issue(job)
    sequence=sequence+1
    job.token=string.format("%08x%08x%08x%08x",os.time()&0xffffffff,sequence&0xffffffff,
      math.random(0,0x7ffffffe),math.random(0,0x7ffffffe))
    local raw=job.token.." "..job.op.." "..job.asset.." "..tostring(job.before).."\n"
    return api.writeAll(request,raw) and api.readAll(request)==raw
  end
  function service.handles(command) return known[command]~=nil end
  function service.start(command,payload,timeout,id,callback)
    if active or not known[command] or type(callback)~="function" then return false,"Проверка транспорта занята." end
    local ok,v=pcall(codec.decode,payload,65536)
    if not ok or type(v)~="table" then return false,"Неверная заявка транспорта." end
    local op=known[command]
    local asset=op=="exists" and "-" or api.canonicalVehicleId(v.vehicleId)
    local before
    if op=="exists" then before=v.entityId elseif op=="latest" then before=0 else before=v.beforeEntityId end
    if not integer(before) or (op=="exists" and before==0) or (op~="exists" and
      (type(v.vehicleId)~="string" or not asset:match("^[%w_]+$") or #asset>96)) then
      return false,"Проверьте модель и ID транспорта."
    end
    if command=="rental_spawn_candidate" and (v.baselineKnown~=true or v.positionKnown~=true) then
      return false,"Не хватает исходных данных выдачи."
    end
    if not started then
      local loaded=pcall(function()
        local init=assert(package.loadlib(api.COMMUNITY_MOD.."native/balance-stock.dll","balance_start"))
        init()
      end)
      if not loaded then return false,"Нет модуля чтения транспорта." end
      started=true
    end
    local start=os.time()
    local budget=math.max(1,math.min(23,math.ceil((tonumber(timeout) or 3000)/1000)))
    local job={command=command,id=id or "",op=op,asset=asset,before=before,callback=callback,
      start=start,deadline=start+budget}
    if not issue(job) then return false,"Не удалось запросить данные машины." end
    active=job
    return true,id
  end
  local function complete(job,n)
    job.finishing=true
    local function run()
      if active~=job then return end
      active=nil
      if os.time()>job.deadline or os.time()<job.start then n=nil end
      local data={id=job.id,command=job.command,ok=n~=nil}
      if n then
        if job.op=="exists" then data.exists=n==1; data.entityId=job.before
        else
          data.vehicleId=job.asset
          data.entityId=n
          if job.command=="rental_spawn_candidate" then
            -- A candidate, including a unique one, is never proof of ownership.
            data.status=n>0 and "candidate" or "waiting"
          end
        end
      else data.status="read-error" end
      job.callback(data.ok,data.ok and "Сверено с сохранением." or "Учёт транспорта не подтверждён.",codec.encode(data))
    end
    local ok,scheduled=pcall(api.executeInGameThreadPreferred,run)
    if not ok or not scheduled then
      if active==job then active=nil end
      if api.appendLog then api.appendLog("vehicle callback unavailable") end
    end
  end
  function service.tick()
    local job=active
    if not job then return end
    if job.finishing then
      if os.time()>job.deadline+5 then active=nil end
      return
    end
    if os.time()>job.deadline or os.time()<job.start then return complete(job,nil) end
    job.start=os.time()
    local stream=io.open(result,"rb")
    if not stream then return end
    local raw=stream:read(80)
    stream:close()
    if not raw or raw:sub(1,33)~=job.token.." " then return end
    local digits=raw:match("^%x+ OK (%d+)\n$")
    local n=tonumber(digits)
    if #raw>56 or not integer(n) or digits~=tostring(n) or (job.op=="exists" and n>1) or
      (job.op=="after" and n>0 and n<=job.before) then return complete(job,nil) end
    if n==0 and job.command=="vehicle_wait_new_entity_id" then
      if os.time()>=job.deadline or not issue(job) then return complete(job,nil) end
      return
    end
    return complete(job,n)
  end
  return service
end
