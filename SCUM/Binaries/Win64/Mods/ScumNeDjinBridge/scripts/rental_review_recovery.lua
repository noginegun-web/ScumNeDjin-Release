-- Operator-authorized R15 recovery, not proof of vehicle absence or a refund.
-- Release only captured, day-old, unconfirmed holds. Never touch a vehicle,
-- wallet, welcome entitlement, or a rental changed since the audit.
return function(g)
 local J=dofile(g.COMMUNITY_MOD..'scripts/bot_shop_json.lua')
 local loaded,plan=pcall(function()
  local raw=g.readAll(g.COMMUNITY_MOD..'scripts/rental_review_r15.json')
  if not raw then return {version=1,entries={}}end
  return J.decode(raw,4194304)
 end)
 if not loaded or type(plan)~='table'or plan.version~=1 or type(plan.entries)~='table'or #plan.entries>64 then
  g.appendLog('rental operator recovery plan invalid');return function()return false end
 end
 local index=1
 return function()
  local permit=plan.entries[index];if not permit then return false end
  index=index+1
  local function reject(why)g.appendLog('rental operator recovery skipped: '..why);return false end
  if type(permit.id)~='string'or not permit.id:match('^[a-f0-9]+$')or #permit.id~=64 or type(permit.expected)~='string'then return reject('invalid permit')end
  local row=permit.expected
  if g.rentalStatus(row)~='spawn_review'or g.vehicleDestroyRefFromRental(row)~=''or
    (g.extractNumber(row,'startedAt')or 0)<=0 or (g.extractNumber(row,'startedAt')or 0)>g.os.time()-86400 then return reject('scope or age')end
  local steam=g.extractString(row,'steamId');if not g.looksLikeSteamId(steam)then return reject('owner missing')end
  local current=g.rentalLedgerView().latest[g.rentalRecordKeyFromObject(row)]
  if current~=row then return reject('current record changed')end
  local receiptPath=g.STATE_DIR..'\\rental-review-r15-'..permit.id..'.json'
  local _,status=g.panelQuestReadReservation(receiptPath);local old=g.readAll(receiptPath)
  local receipt=J.encode({version=1,policy='operator-release-old-unconfirmed-hold-r15',originalRecord=row,
    worldOutcome='unknown',paymentChanged=false,vehicleChanged=false,refundQueued=false,reviewRequired=true})
  if status~='absent'and old~=receipt then return reject('review receipt changed')end
  if not g.writeAll(receiptPath,receipt)or g.readAll(receiptPath)~=receipt then index=index-1;return reject('receipt write failed')end
  local record=J.decode(row,4194304)
  record.status='cancelled';record.cancelledAt=g.os.time();record.noFurtherCharges=true
  record.reason='operator released old unconfirmed request; original payment and world outcome remain under review'
  record.reviewRequired=true;record.financialReviewRequired=record.charged==true and (record.initialCharge or 0)>0
  record.worldOutcome='unknown';record.refundQueued=false;record.returned=false;record.destroyAttempted=false
  record.reviewReceiptFile='rental-review-r15-'..permit.id..'.json';record.recoveryPermit=permit.id
  local cache=g.loadStateArrayCache(g.STATE_DIR..'\\vehicle-rentals.json',4194304,false,true)
  if not cache or cache.readError then index=index-1;return reject('ledger read failed')end
  local rows={};for _,r in ipairs(cache.rows or {})do if not g.stateArrayRecordLooksSafe(r)then return reject('invalid ledger')end;rows[#rows+1]=r end
  rows[#rows+1]=J.encode(record)
  if #('['..table.concat(rows,',')..']')>4194304 then return reject('ledger size')end
  if not g.writeStateObjects('vehicle-rentals.json',rows)then index=index-1;return reject('ledger write failed')end
  g.appendActionEvent('vehicle_rental_review_recovered',true,{steam=steam,name=record.name},record.reason,J.encode(record))
  return true
 end
end
