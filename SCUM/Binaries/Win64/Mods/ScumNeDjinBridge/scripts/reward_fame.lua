-- Confirmation for an existing reward RPC, only while that exact reward owns
-- the player queue. Three bounded readbacks, no idle loop or RCON.
return function(a)
  return function(owner,amount,done)
    local ended,sent,before=false,false,nil
    local function finish(accepted,confirmed,message)
      if ended then return end;ended=true
      done(accepted==true,confirmed==true,tostring(message or ''),sent and not confirmed)
    end
    local function target()
      if not a.mutationQueueOwns(owner) then return nil end
      return a.mutationQueueLiveTarget(owner)
    end
    local initial=target()
    if not initial then finish(false,false,'Reward target changed');return true end
    local steam=tostring(initial.steam or '')
    local token='reward-fame-'..tostring(os.time())..'-'..tostring(owner.id or '')
    local function payload(live)
      return '{"steamId":'..a.js(steam)..',"name":'..a.js(live.name or '')..',"currency":"Normal"}'
    end
    local function schedule(fn,delay)
      return a.deferGameStrictDelayedQueue(function()
        local live=target()
        if not live or tostring(live.steam or '')~=steam then finish(sent,false,'Reward target changed');return end
        fn(live)
      end,'reward-fame-readback',function(reason)finish(sent,false,reason)end,delay)
    end
    local readback
    readback=function(attempt)
      schedule(function(live)
        local started,reason=a.nativeMoneyReadOnlyAsync('money_snapshot',payload(live),15000,token..'-after-'..attempt,
          function(ok,message,result)
            if ended then return end
            local value=ok and a.extractNumber(result or '{}','famePoints') or nil
            if value and math.abs(value-before-amount)<=0.01 then finish(true,true,'Слава начислена и подтверждена через SCUM.db.')
            elseif attempt<3 then readback(attempt+1)
            else finish(true,false,'Команда славы отправлена; изменение ещё не подтверждено.') end
          end)
        if not started then finish(true,false,reason)end
      end,({500,1500,3000})[attempt])
    end
    local started,reason=a.nativeMoneyReadOnlyAsync('money_snapshot',payload(initial),15000,token..'-before',
      function(ok,message,result)
        if ended then return end
        before=ok and a.extractNumber(result or '{}','famePoints') or nil
        if type(before)~='number' or before~=before or math.abs(before)==math.huge then finish(false,false,'Не удалось прочитать славу до награды.');return end
        schedule(function(live)
          if sent or ended then return end
          sent=true
          local called,accepted,detail=pcall(a.adminExec,'#ChangeFamePoints '..tostring(amount)..' '..steam,live)
          if not called then finish(false,false,'Результат команды славы неизвестен.');return end
          if accepted~=true then finish(false,false,detail);return end
          readback(1)
        end,1)
      end)
    if not started then finish(false,false,reason)end
    return true
  end
end
