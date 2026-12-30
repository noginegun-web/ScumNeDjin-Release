-- Native legacy identity resolution also considers partial display names.
-- Financial requests already carry an authenticated Steam ID: never let the
-- native resolver replace that account with an unrelated name substring.
local M={version='exact-money-identity-20261203-r1'}
function M.payload(codec,text)
  assert(type(text)=='string' and #text<=65536,'financial JSON size limit')
  local row=codec.decode(text,65536)
  assert(type(row)=='table' and type(row.steamId)=='string' and
    #row.steamId==17 and row.steamId:match('^7656119%d+$'),'exact Steam identity required')
  -- Preserve balances, operation ID, currency and runtime tuple. Only the
  -- optional display-name fallback is removed; all downstream checks remain.
  row.name=''
  return codec.encode(row)
end
function M.install(codec)
  assert(type(codec)=='table' and type(codec.decode)=='function' and type(codec.encode)=='function')
  local original=assert(nativeMoneyCommandAsync)
  assert(type(original)=='function')
  nativeMoneyCommandAsync=function(payload,timeout,id,callback,command)
    local ok,exact=pcall(M.payload,codec,tostring(payload or '{}'))
    if not ok then
      return false,'Не удалось определить точный аккаунт для оплаты. Деньги не списаны.'
    end
    return original(exact,timeout,id,callback,command)
  end
  appendLog('native money identity ready '..M.version..'; name fallback disabled')
  return M
end
return M
