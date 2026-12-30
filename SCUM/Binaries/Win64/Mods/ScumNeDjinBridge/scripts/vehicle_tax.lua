-- On-demand vehicle tax executor. No timer, world scan, RCON, or direct DB write.
-- A durable reservation is never replayed, including after process restart.
return function(a)
  local function safeText(v) return tostring(v or '') end
  return function(text,id)
    local operation=a.extractString(text,'operationId') or ''
    local steam=a.extractString(text,'steamId') or ''
    local profile=a.extractString(text,'profileId') or ''
    local group=a.extractString(text,'group') or ''
    local currency=a.extractString(text,'currency') or ''
    local amount=a.extractNumber(text,'amount')
    local command='vehicle_tax_debit'
    if #operation~=64 or operation:find('[^0-9a-f]') or not steam:match('^%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d$') or
       not profile:match('^[1-9]%d*$') or not group:match('^%a+:%d+$') or
       (currency~='Normal' and currency~='Gold') or type(amount)~='number' or amount~=math.floor(amount) or
       amount<1 or amount>2147483647 then return a.fail(command,'vehicle_tax_invalid_request',id) end
    local path=a.STATE_DIR..'\\vehicle-tax-'..operation..'.json'
    local fingerprint=steam..'|'..profile..'|'..group..'|'..currency..'|'..tostring(amount)
    local old=a.readAll(path)
    if old and old~='' then
      if a.extractString(old,'fingerprint')~=fingerprint then return a.fail(command,'vehicle_tax_id_conflict',id) end
      return a.ok(command,'vehicle_tax_existing_receipt',old,id)
    end
    local function save(status,message,receipt)
      local data='{"operationId":'..a.js(operation)..',"fingerprint":'..a.js(fingerprint)..
        ',"status":'..a.js(status)..',"steamId":'..a.js(steam)..',"profileId":'..a.js(profile)..
        ',"group":'..a.js(group)..',"amount":'..tostring(amount)..',"currency":'..a.js(currency)..
        ',"updatedAt":'..tostring(os.time())..',"message":'..a.js(safeText(message))..',"receipt":'..(receipt or '{}')..'}'
      if not a.writeAll(path,data) or a.readAll(path)~=data then return nil end
      return data
    end
    local live,reason=a.resolveLivePlayerInfoForPanel(steam,'','',nil,'vehicle-tax',{requirePawn=true,requireSteam=true})
    if not live then return a.ok(command,'vehicle_tax_waiting_player','{"status":"not_dispatched","reason":"player_offline"}',id) end
    local function exact(info)
      return info and safeText(info.steam)==steam and a.profileKeyForPlayer(info)==profile
    end
    if not exact(live) then return a.fail(command,'vehicle_tax_profile_changed',id) end
    local reserved=save('reserved','Awaiting exact target and balance confirmation')
    if not reserved then return a.fail(command,'vehicle_tax_reservation_failed',id) end
    local queued,why=a.enqueueMutation('vehicle-tax',live,function(owner)
      local current=a.mutationQueueLiveTarget(owner)
      if not exact(current) then
        save('not_dispatched','Target changed before dispatch');return nil
      end
      local started,message=a.changeMoneyVerifiedAsync(steam,current.name,-amount,currency,current.runtimeKey,
        function(confirmed,detail,_,receipt)
          local uncertain=a.extractBool(receipt or '{}','uncertain',false)
          local accepted=a.extractBool(receipt or '{}','commandAccepted',false)
          local verified=confirmed==true and a.extractBool(receipt or '{}','verified',false)
          save(verified and 'paid' or ((uncertain or accepted) and 'unconfirmed' or 'not_dispatched'),detail,receipt)
          a.finishMutationQueueAsync(owner,verified,'Vehicle tax receipt recorded')
        end,{ownerItem=owner,strictBridgePayment=true,singleRpc=true,paymentOperationId='tax-'..operation,
          validateTarget=function()
            if not a.mutationQueueOwns(owner) then return nil end
            local latest=a.mutationQueueLiveTarget(owner)
            if exact(latest) then return latest end
          end})
      -- The payment helper invokes its completion even on a pre-dispatch failure.
      if not started then return nil end
      return '__mutation_async__'
    end,{strictTargetTuple=true,requireTargetPawn=true,onNotDispatched=function(_,reason)
      save('not_dispatched',reason)
    end})
    if not queued then save('not_dispatched',why) end
    return a.ok(command,'vehicle_tax_receipt',a.readAll(path) or reserved,id)
  end
end
