-- No network, reflection scans, file writes or UObjects in chat capture.
-- Translation text and recipients live in separate structures. The native
-- provider receives text/language only, never routing identities.
local M = { queue={}, ingress={}, ready={}, pending=nil, prefs={}, deliveries={}, dedup={}, counter=0,
  enabled=false, supported={}, maxQueue=128, ttl=20, global=true, localChat=true, localRadiusCm=5000, nextRefresh=0,
  version='translation-pending-fanout-20261111-r1' }
PlayerTranslation = M
M.version='translation-quota-pause-20261116-r1'
M.queueTtl=120 -- Bounded queue residency; independent of native request validity.
M.nonce=tostring(os.time())..'-'..tostring(type(monotonicSeconds)=='function' and math.floor(monotonicSeconds()*1000) or 0)..'-'..tostring({}):gsub('[^%x]','')
local codes = 'ru,en,uk,de,fr,es,pt,it,pl,cs,nl,sv,fi,da,el,ro,hu,tr,ar,fa,hi,id,vi,th,zh,zt,ja,ko'
local names = {ru='Русский',en='English',uk='Українська',de='Deutsch',fr='Français',es='Español',pt='Português',it='Italiano',pl='Polski',cs='Čeština',nl='Nederlands',sv='Svenska',fi='Suomi',da='Dansk',el='Ελληνικά',ro='Română',hu='Magyar',tr='Türkçe',ar='العربية',fa='فارسی',hi='हिन्दी',id='Bahasa Indonesia',vi='Tiếng Việt',th='ไทย',zh='简体中文',zt='繁體中文',ja='日本語',ko='한국어'}
local changed = {ru='Язык выбран',en='Language selected',uk='Мову вибрано',de='Sprache ausgewählt',fr='Langue sélectionnée',es='Idioma seleccionado',pt='Idioma selecionado',it='Lingua selezionata',pl='Wybrano język',cs='Jazyk vybrán',nl='Taal geselecteerd',sv='Språk valt',fi='Kieli valittu',da='Sprog valgt',el='Επιλέχθηκε γλώσσα',ro='Limba selectată',hu='Nyelv kiválasztva',tr='Dil seçildi',ar='تم اختيار اللغة',fa='زبان انتخاب شد',hi='भाषा चुनी गई',id='Bahasa dipilih',vi='Đã chọn ngôn ngữ',th='เลือกภาษาแล้ว',zh='已选择语言',zt='已選擇語言',ja='言語を選択しました',ko='언어가 선택되었습니다'}
local prefPath=STATE_DIR..'\\translation-preferences.json'
local requestPath=STATE_DIR..'\\translation-request.json'
local resultPath=STATE_DIR..'\\translation-result.json'
local healthPath=STATE_DIR..'\\translation-health.json'
local originalSend=sendTargetMessageToInfo
local originalLines=sendTargetMessageLines
local originalCommand=handlePlayerCommand
local originalCommandKey=commandKey
local originalLanguageMessage=languageMessage
local function steam(info)
  local id=tostring((info or {}).steam or (info or {}).steamId or '')
  return id:match('^%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d$') and id or ''
end
local function boundedRead(path,max)
  local f=io.open(path,'rb'); if not f then return '' end
  local text=f:read(max+1) or '';f:close()
  return #text<=max and text or ''
end
local function atomicWrite(path,text)
  local temp=path..'.tmp'
  if not writeAll(temp,text) then return false end
  if path==prefPath then
    -- Keep a last-good preference file across the Windows rename gap.
    local backup=path..'.bak'
    if boundedRead(path,4*1024*1024)~='' then
      os.remove(backup)
      local moved=os.rename(path,backup)
      if not moved then return false end
    end
    local moved=os.rename(temp,path)
    if not moved then os.rename(backup,path);return false end
    return true
  end
  -- One producer and one consumer; a missing final file is safe to retry.
  os.remove(path)
  local ok=os.rename(temp,path)
  return ok~=nil and ok~=false
end
-- Delivery audit: bounded scalar counters only. Never record chat, names,
-- SteamIDs or runtime addresses. Capture/game-thread paths only increment;
-- the existing background pump persists at most one 64 KiB snapshot / 10s.
M.deliveryAudit={version='translation-delivery-audit-20261114-r1',started=os.time(),counts={},recent={}}
local function audit(reason,job)
  local a=M.deliveryAudit
  a.counts[reason]=(a.counts[reason] or 0)+1
  if job then
    if not job.audit then
      job.audit={sequence=M.counter,language=job.language,kind=job.kind,created=os.time(),counts={}}
      if #a.recent>=64 then table.remove(a.recent,1) end
      a.recent[#a.recent+1]=job.audit
    end
    job.audit.counts[reason]=(job.audit.counts[reason] or 0)+1
    job.audit.recipients=#job.recipients
    job.audit.updated=os.time()
  end
end
local function auditResolveReason(reason)
  local known={['target disconnected']='disconnected',['target controller unavailable']='controller_unavailable',
    ['target SteamID changed']='steam_changed',['target name changed']='name_changed',
    ['target runtime changed']='runtime_changed',['target connection generation changed']='generation_changed',
    ['exact target is no longer live']='not_live',['exact target matched more than once']='ambiguous',
    ['target identity missing']='identity_missing',['target tuple missing']='tuple_missing'}
  if known[reason] then return 'resolve_'..known[reason] end
  if type(reason)=='string' and reason:find('PlayerArray refresh failed:',1,true)==1 then return 'resolve_snapshot_failed' end
  return 'resolve_other'
end
local function auditCounters(values)
  local rows={}
  for key,value in pairs(values) do rows[#rows+1]=js(key)..':'..tostring(value) end
  return '{'..table.concat(rows,',')..'}'
end
local function persistDeliveryAudit()
  local now=os.time()
  if now<(M.nextDeliveryAudit or 0) then return end
  M.nextDeliveryAudit=now+10
  local path=STATE_DIR..'\\translation-delivery-health.json'
  local a=M.deliveryAudit
  if not a.rotated then
    local previous=boundedRead(path,65536)
    if previous~='' and extractString(previous,'version')==a.version then
      if not atomicWrite(path..'.previous',previous) then audit('persist_failed');return end
    end
    a.rotated=true
  end
  local rows={}
  for _,r in ipairs(a.recent) do
    rows[#rows+1]='{"sequence":'..r.sequence..',"language":'..js(r.language)..',"kind":'..js(r.kind)..',"created":'..r.created..',"updated":'..r.updated..',"recipients":'..r.recipients..',"counts":'..auditCounters(r.counts)..'}'
  end
  local snapshot='{"version":'..js(a.version)..',"recoveryVersion":'..js(M.version)..',"started":'..a.started..',"utcEpoch":'..now..',"enabled":'..tostring(M.enabled)..',"queue":'..#M.queue..',"ingress":'..#M.ingress..',"ready":'..#M.ready..',"pending":'..tostring(M.pending~=nil)..',"counts":'..auditCounters(a.counts)..',"recent":['..table.concat(rows,',')..']}'
  if #snapshot>65536 or not atomicWrite(path,snapshot) then audit('persist_failed') end
end
for code in codes:gmatch('[^,]+') do SUPPORTED_LANGUAGES[code]=true end
local oldNormalize=normalizeLanguage
normalizeLanguage=function(value)
  local v=tostring(value or ''):lower():gsub('_','-'):gsub('^%s+',''):gsub('%s+$','')
  local aliases={['zh-cn']='zh',['zh-hans']='zh',['zh-tw']='zt',['zh-hant']='zt',['pt-br']='pt',['pt-pt']='pt',['ua']='uk'}
  v=aliases[v] or v
  if SUPPORTED_LANGUAGES[v] then return v end
  return oldNormalize(v)
end
local function accountPreference(id)
  return M.prefs[id] or {language=M.defaultLanguage or DEFAULT_LANGUAGE,chat=true,modules=true,version=0,source='fallback'}
end
local function preference(info)
  if type(playerLanguageChangeAllowed)=='function' and not playerLanguageChangeAllowed() then
    return {language=configuredDefaultLanguage(),chat=false,modules=false,version=-1,source='server-policy'}
  end
  return accountPreference(steam(info))
end
M.defaultLanguage=type(configuredDefaultLanguage)=='function' and configuredDefaultLanguage() or DEFAULT_LANGUAGE
-- Load once. Names/profile IDs are not identities: renamed/duplicate names
-- must never inherit somebody else's language.
for object in boundedRead(LANGUAGE_STATE_FILE,512*1024):gmatch('%b{}') do
  local id=extractString(object,'steamId') or ''
  local lang=normalizeLanguage(extractString(object,'language'))
  if #id==17 and id:match('^%d+$') and lang~='' then
    M.prefs[id]={language=lang,chat=true,modules=true,version=0,source='manual'}
    M.preferencesDirty=true
  end
end
local savedPreferences=boundedRead(prefPath,4*1024*1024)
if savedPreferences=='' then savedPreferences=boundedRead(prefPath..'.bak',4*1024*1024) end
for object in savedPreferences:gmatch('%b{}') do
  local id=extractString(object,'steamId') or ''
  local lang=normalizeLanguage(extractString(object,'language'))
  if #id==17 and id:match('^%d+$') and lang~='' then
    M.prefs[id]={language=lang,chat=true,modules=true,version=0,source=extractString(object,'source') or 'manual'}
    if not extractBool(object,'chat',false) or not extractBool(object,'modules',false) then M.preferencesDirty=true end
  end
end
playerLanguage=function(info) return preference(info).language end
languageMessage=function(lang,key)
  lang=normalizeLanguage(lang)
  if key=='languageChanged' then return (changed[lang] or changed.en)..': '..(names[lang] or lang)..'.' end
  if key=='languageUsage' or key=='languageUnknown' or key=='helpLanguageHint' then
    return '/lang <code> | /lang list | /translate'
  end
  return originalLanguageMessage(lang,key)
end
function M.refresh()
  local refreshNow=os.time()
  if M.nextRefresh and refreshNow<M.nextRefresh then return end
  M.nextRefresh=refreshNow+1
  local config=configText('player-translation') or ''
  local health=boundedRead(healthPath,4096)
  -- Windows replaces this file via a brief missing-file gap. Retain only the
  -- last valid sample; its original epoch still expires, never refresh it here.
  if (tonumber(extractNumber(health,'utcEpoch')) or 0)>0 and
    (extractBool(health,'enabled',nil)~=nil) then M.lastHealth=health
  else health=M.lastHealth or '' end
  local epoch=tonumber(extractNumber(health,'utcEpoch')) or 0
  local age=refreshNow-epoch
  -- The native worker publishes its heartbeat before a synchronous provider
  -- call. Keep an already accepted request alive within its ORIGINAL deadline;
  -- a slow response must not disable delivery and erase the waiting chat.
  -- Idle/dead workers still fail closed; this never renews a pending deadline.
  local pendingHealthy=M.pending and refreshNow<=(M.pending.pendingDeadline or M.pending.expires) and age>=0 and age<=60
  M.configuredEnabled=extractBool(config,'Enabled',false)
  M.workerExplicitDisabled=extractBool(health,'enabled',nil)==false
  M.cacheOnlySupported=extractString(health,'version')=='translation-cooldown-20261114-r1'
  -- Daily quota cannot recover through per-message retries. Keep cache-only
  -- delivery working and probe again after 15 minutes, anchored to the actual
  -- failure (not the heartbeat). No claim about the provider's reset timezone.
  if M.quotaConfig and M.quotaConfig~=config then M.quotaIgnoreBefore=refreshNow end
  M.quotaConfig=config
  local failureAt=tonumber(extractNumber(health,'lastFailureUtc')) or 0
  local daily=extractString(health,'lastFailureCode')=='daily_limit'
  M.quotaPauseUntil=(daily and age>=0 and age<=5 and failureAt>(M.quotaIgnoreBefore or 0)
    and failureAt<=refreshNow and failureAt+900>refreshNow) and failureAt+900 or 0
  M.enabled=M.configuredEnabled and extractBool(health,'enabled',false) and (math.abs(age)<=5 or pendingHealthy==true)
  M.global=extractBool(config,'GlobalChatEnabled',true)
  M.localChat=extractBool(config,'LocalChatEnabled',true)
  -- Unreal positions are centimeters.  The range is bounded and used only
  -- against the already refreshed player cache; no actor scan is performed
  -- from a chat hook.
  local localMeters=tonumber(extractNumber(config,'LocalChatRadiusMeters')) or 50
  M.localRadiusCm=math.max(500,math.min(10000,math.floor(localMeters*100)))
  M.autoLanguage=extractBool(config,'AutoLanguageFromIp',true)
  M.maxQueue=math.max(8,math.min(128,tonumber(extractNumber(config,'MaxQueue')) or 128))
  M.ttl=math.max(3,math.min(20,tonumber(extractNumber(config,'QueueTtlSeconds')) or 20))
  M.supported={}
  for code in (extractString(config,'Languages') or codes):gmatch('[^,]+') do
    if names[code] then M.supported[code]=true end
  end
end
local function save(info,p)
  local id=steam(info); if id=='' then return false end
  p.version=(preference(info).version or 0)+1
  M.prefs[id]=p
  M.preferencesDirty=true
  return true
end
function M.applyAutomaticLanguage(info,language)
  if type(playerLanguageChangeAllowed)=='function' and not playerLanguageChangeAllowed() then return false end
  local id=steam(info);if id=='' then return false end
  local prior=M.prefs[id]
  -- Any existing choice wins, for every language. IP is an initial hint only.
  if prior and prior.source~='fallback' then return false end
  local lang=M.autoLanguage and normalizeLanguage(language) or ''
  local source=lang~='' and 'ip' or 'fallback'
  if lang=='' then lang=M.defaultLanguage end
  if not M.supported[lang] then lang=M.defaultLanguage;source='fallback' end
  if prior and prior.language==lang and prior.source==source then return false end
  return save(info,{language=lang,chat=true,modules=true,source=source})
end
local function control(info,text)
  return originalLines(info,{text},'translation-control',nil,{forceQueue=true})
end
local function usable(info,mode)
  local p=preference(info)
  return M.enabled and M.supported[p.language] and p[mode]==true and steam(info)~=''
end
local function identity(info)
  if steam(info)=='' then return nil end
  return targetChatDispatcherIdentityFromInfo(info)
end
local function recipient(info,mode)
  local id=identity(info)
  if not id then return nil end
  local p=preference(info)
  return {identity=id,mode=mode,version=p.version,language=p.language,expires=os.time()+M.queueTtl}
end
local function cloneChatTypes(value)
  local out={}
  if type(value)=='table' then
    for _,entry in ipairs(value) do
      local kind=tonumber(entry)
      if kind then out[#out+1]=math.floor(kind) end
    end
  else
    local kind=tonumber(value)
    if kind then out[1]=math.floor(kind) end
  end
  return #out>0 and out or nil
end
local function chatTypeKey(types)
  return types and table.concat(types,',') or ''
end
local function current(r)
  if type(playerLanguageChangeAllowed)=='function' and not playerLanguageChangeAllowed() then return false end
  local p=M.prefs[r.identity.steam]
  return p and p.version==r.version and p.language==r.language and p[r.mode]==true
end
-- Compare the restored message, before adding the sender label. A provider may
-- only change casing, surrounding punctuation or spacing on same-language text.
-- Do not infer a message's language from the sender's preferred language.
local function comparableText(text)
  local parts={}
  for _,code in utf8.codes(tostring(text or '')) do
    if (code>=65 and code<=90) or (code>=1040 and code<=1071) or
      (code>=192 and code<=222 and code~=215) then code=code+32
    elseif code>=1024 and code<=1039 then code=code+80 end
    if code==160 or (code>=8192 and code<=8202) or code==8239 or code==12288 then code=32 end
    if code==8216 or code==8217 then code=39 end
    if code==8220 or code==8221 then code=34 end
    if code==8230 then parts[#parts+1]='...' else parts[#parts+1]=utf8.char(code) end
  end
  return table.concat(parts):gsub('%s+',' '):gsub('^[%s%p]+',''):gsub('[%s%p]+$','')
end
function M.sameText(original,translated)
  if original==translated then return true end
  local ok,a=pcall(comparableText,original)
  local valid,b=pcall(comparableText,translated)
  return ok and valid and a==b
end
-- Placeholders must return exactly once or the provider result is discarded.
-- Preserve commands, names, IDs, quantities, templates and standard loot labels.
function M.protect(text,playerName)
  local tokens={}
  if text:find('ZXQ%d+QXZ') then return nil end
  local function keep(value)
    tokens[#tokens+1]=value; return 'ZXQ'..#tokens..'QXZ'
  end
  -- Reuse a translation across server-generated NPC kills. Each recipient
  -- restores the original name, weapon and numbers from their own event.
  if playerName~=nil and not text:find('[%c]') then
    local prefix,kind,level,tail=text:match('^(%[[^%]]+%]) ([^ ]+) ур%. (%d+) убил (.+)$')
    local npc={['Охранник']=true,['Робот']=true,['Часовой']=true,['Бреннер']=true,['Дрифтер']=true}
    if prefix and npc[kind] then
      local body,distance=tail:match('^(.-) с (%d+) м$')
      body=body or tail
      local name,weapon=body:match('^(.-) %(([^()]+)%)$')
      name=name or body
      if name~='' then
        local protected=keep(prefix)..' '..kind..' ур. '..keep(level)..' убил '..keep(name)
        if weapon then protected=protected..' ('..keep(weapon)..')' end
        if distance then protected=protected..' с '..keep(distance)..' м' end
        return protected,tokens
      end
    end
  end
  if playerName and playerName~='' then
    text=text:gsub(playerName:gsub('([^%w])','%%%1'),keep)
  end
  text=text:gsub('https?://[^%s]+',keep)
  text=text:gsub('[#!/][%a][%w_%-]*',keep)
  text=text:gsub('{[^{}]+}',keep):gsub('<[^<>]+>',keep)
  text=text:gsub('[%a][%w_]*',function(word)
    if word:match('^ZXQ%d+QXZ$') then return word end
    if word:find('_',1,true) or ({weapon=true,weapons=true,loot=true,ammo=true,medical=true,food=true,gear=true})[word:lower()] then return keep(word) end
    return word
  end)
  -- Skip existing tokens while preserving quantities/coordinates/SteamIDs.
  local pieces,at={},1
  while at<=#text do
    local a,b=text:find('ZXQ%d+QXZ',at)
    local tail=a and text:sub(at,a-1) or text:sub(at)
    pieces[#pieces+1]=tail:gsub('%d+[%.%,]?%d*',keep)
    if not a then break end
    pieces[#pieces+1]=text:sub(a,b);at=b+1
  end
  return table.concat(pieces),tokens
end
function M.restore(text,tokens)
  for index in ipairs(tokens) do
    local _,n=text:gsub('ZXQ'..index..'QXZ','')
    if n~=1 then return nil end
  end
  text=text:gsub('ZXQ(%d+)QXZ',function(i)return tokens[tonumber(i)] or 'ZXQ'..i..'QXZ' end)
  if text:find('ZXQ%d+QXZ') then return nil end
  return text
end
local function enqueue(info,text,mode,label,lease,chatTypes,event)
  if not usable(info,mode) or #text>2048 or text=='' then return false end
  local r=lease or recipient(info,mode); if not r or not current(r) then return false end
  local protected,tokens
  if mode=='chat' and event and event.text==text then
    -- Chat protection only depends on this exact message. Each lease keeps
    -- its own token array. Never share per-player module substitutions.
    if not event.protection then
      local body,values=M.protect(text,nil)
      event.protection={body=body,values=values}
    end
    protected=event.protection.body
    tokens={}
    for i,value in ipairs(event.protection.values or {}) do tokens[i]=value end
  else
    protected,tokens=M.protect(text,mode=='modules' and tostring(info.name or '') or nil)
  end
  if not protected or #protected>2048 then return false end
  r.chatTypes=cloneChatTypes(chatTypes or r.chatTypes)
  local key=mode..'\n'..tostring(label or '')..'\n'..r.language..'\n'..chatTypeKey(r.chatTypes)..'\n'..protected
  -- The audience is transformed in slices of eight. Later slices must join
  -- the request already being translated, not create another queued job.
  -- Keep per-recipient identity, original text and placeholders separate.
  local function join(job)
    if job and job.key==key and job.expires>=os.time() and #job.recipients<128 then
      -- This private, append-only job index is a negative filter only.
      -- Account collisions still require the complete original comparison.
      local seen=job.seenAccounts
      if not seen then
        seen={}
        for _,prior in ipairs(job.recipients) do seen[prior.identity.steam]=true end
        job.seenAccounts=seen
      end
      if seen[r.identity.steam] then
        for _,prior in ipairs(job.recipients) do
          if prior.identity.steam==r.identity.steam and prior.identity.runtimeKey==r.identity.runtimeKey and prior.identity.generation==r.identity.generation and prior.version==r.version and prior.mode==r.mode and prior.original==text then return true end
        end
      end
      r.tokens=tokens;r.original=text;r.label=label
      job.recipients[#job.recipients+1]=r
      seen[r.identity.steam]=true
      audit('joined',job)
      return true
    end
  end
  if join(M.pending) then return true end
  for _,job in ipairs(M.queue) do if join(job) then return true end end
  if #M.queue>=M.maxQueue then return false end
  M.counter=M.counter+1
  r.tokens=tokens;r.original=text;r.label=label
  M.queue[#M.queue+1]={id=M.nonce..'-'..M.counter,text=protected,key=key,language=r.language,kind=mode,expires=r.expires or (os.time()+M.queueTtl),recipients={r}}
  audit('queued',M.queue[#M.queue])
  return true
end
function M.flushReady()
  if M.deliveryScheduled or #M.ready==0 then return end
  M.deliveryScheduled=true
  deferGameStrictDelayedQueue(function()
    M.deliveryScheduled=false
    for _=1,4 do
      local ready=table.remove(M.ready,1);if not ready then break end
      local r=ready.recipient
      if current(r) and ready.expires>=os.time() and (M.enabled or ready.fallback or (M.configuredEnabled and not M.workerExplicitDisabled)) then
        local state=type(targetChatDispatcherState)=='function' and targetChatDispatcherState() or {}
        if (state.queuedBatches or 0)>=8 or (state.queuedLines or 0)>=80 then
          audit('dispatcher_busy',ready.job)
          table.insert(M.ready,1,ready);break
        end
        local live,reason=targetChatDispatcherResolveTarget({identity=r.identity})
        if live then
          M.deliveries[ready.source]={recipient=r,expires=ready.expires,fallback=ready.fallback}
          local sent=originalSend(live,ready.text,ready.source,ready.chatType,{prevalidatedIdentity=r.identity})
          audit(sent and 'send_accepted' or 'send_rejected',ready.job)
        else
          audit(auditResolveReason(reason),ready.job)
        end
      else
        audit(not current(r) and 'ready_preference_changed' or ready.expires<os.time() and 'ready_expired' or 'ready_disabled',ready.job)
      end
    end
  end,'translation-delivery',function() M.deliveryScheduled=false end,1)
end
local function splitTranslatedLines(text)
  text=tostring(text or ''):gsub('\r\n','\n'):gsub('\r','\n')
  local lines={}
  for line in (text..'\n'):gmatch('(.-)\n') do
    if line~='' then lines[#lines+1]=line end
  end
  if #lines==0 and text~='' then lines[1]=text end
  return lines
end
local function deliver(job,translated)
  for index,r in ipairs(job.recipients) do
    if current(r) then
      local text=M.enabled and translated and M.restore(translated,r.tokens) or nil
      if M.enabled and translated and not text then audit('restore_failed',job) end
      if not text and r.mode=='modules' then text=r.original end
      -- Chat and module broadcasts are already visible in their original form.
      -- Direct module replies still need delivery, including unchanged fallbacks.
      if text and (r.mode=='chat' or r.originalDelivered) and M.sameText(r.original,text) then audit('unchanged',job);text=nil end
      if text and #text<=4096 and #M.ready<128 then
        local translatedLines=splitTranslatedLines(text)
        for lineIndex,line in ipairs(translatedLines) do
          if #M.ready>=128 then audit('ready_full',job);break end
          local output=r.label and ('['..r.label..'] '..line) or line
          local source='translation-result:'..job.id..':'..index..':'..lineIndex
          M.ready[#M.ready+1]={recipient=r,text=output,chatType=r.chatTypes and (r.chatTypes[lineIndex] or r.chatTypes[#r.chatTypes]) or nil,source=source,expires=math.min(os.time()+20,r.expires or job.expires),fallback=not translated and r.mode=='modules',job=job}
          audit('ready',job)
        end
      elseif text then
        audit(#text>4096 and 'output_too_long' or 'ready_full',job)
      end
    else
      audit('result_preference_changed',job)
    end
  end
  M.flushReady()
end
local function noteProviderPause(response,reason,now)
  if reason~='backoff' and reason~='rate-limit' and reason~='provider-unavailable' then return end
  local retryAt=tonumber(extractNumber(response or '','retryAt')) or
    tonumber(extractNumber(boundedRead(healthPath,4096),'retryAt')) or 0
  if retryAt<now or retryAt>now+60 then retryAt=now+3 end
  M.providerPauseUntil=math.max(M.providerPauseUntil or 0,now+3,retryAt)
end
local function deferBeforeProvider(job,reason,now,response)
  -- Only these native results prove that the provider was NOT invoked.
  -- Never retry provider-unavailable/timeout: acceptance and billing are unknown.
  if reason~='backoff' and reason~='rate-limit' and reason~='cache-miss' then return false end
  if not M.enabled or #M.queue>=M.maxQueue then return false end
  local retryAt=tonumber(extractNumber(response or '','retryAt')) or
    tonumber(extractNumber(boundedRead(healthPath,4096),'retryAt')) or 0
  if retryAt<0 or retryAt>now+60 then retryAt=0 end
  local nextAttempt=math.max(now+3,math.floor(retryAt),M.providerPauseUntil or 0,M.quotaPauseUntil or 0)
  if nextAttempt>=job.expires then return false end
  job.deferrals=(job.deferrals or 0)+1
  job.notBefore=nextAttempt
  job.cacheKnownMiss=true
  -- Preserve id, audience, identity leases, language and ORIGINAL expiry.
  M.queue[#M.queue+1]=job
  audit('deferred_before_provider',job)
  return true
end
function M.pump()
  M.refresh()
  -- Diagnostics must never interrupt translation if storage is unavailable.
  local auditOk=pcall(persistDeliveryAudit)
  if not auditOk then audit('persist_failed') end
  if M.enabled and os.time()>=(M.nextAutoLanguage or 0) then
    M.nextAutoLanguage=os.time()+5
    local hints={}
    if M.autoLanguage then
      for object in boundedRead(STATE_DIR..'\\translation-auto-language.json',512*1024):gmatch('%b{}') do
        local id=extractString(object,'steamId') or ''
        if #id==17 and id:match('^%d+$') then hints[id]=extractString(object,'language') end
      end
    end
    for index,info in ipairs(PLAYER_INFO_CACHE or {}) do
      if index>128 then break end
      M.applyAutomaticLanguage(info,hints[steam(info)])
    end
  end
  if M.preferencesDirty then
    local rows={}
    for id,p in pairs(M.prefs) do
      rows[#rows+1]='{"steamId":'..js(id)..',"language":'..js(p.language)..',"chat":'..tostring(p.chat)..',"modules":'..tostring(p.modules)..',"source":'..js(p.source or 'manual')..'}'
    end
    local snapshot='['..table.concat(rows,',')..']'
    if #snapshot<=4*1024*1024 and atomicWrite(prefPath,snapshot) then M.preferencesDirty=false end
  end
  local now=os.time()
  for source,d in pairs(M.deliveries) do if d.expires<now or not current(d.recipient) then M.deliveries[source]=nil end end
  for key,expires in pairs(M.dedup) do if expires<now then M.dedup[key]=nil end end
  M.flushReady()
  if M.pending then
    local job=M.pending
    local response=boundedRead(resultPath,16384)
    if extractString(response,'id')==job.id then
      os.remove(resultPath);M.pending=nil
      local reason=extractString(response,'reason')
      local known={disabled=true,['invalid-request']=true,expired=true,['unchanged-symbols']=true,cached=true,backoff=true,['rate-limit']=true,['provider-unavailable']=true,translated=true,['cache-miss']=true}
      audit('native_'..(known[reason] and reason or 'other'),job)
      noteProviderPause(response,reason,now)
      if now<=job.expires and now<=(job.pendingDeadline or job.expires) then
        audit(extractBool(response,'ok',false) and 'provider_ok' or 'provider_failed',job)
        if extractBool(response,'ok',false) then deliver(job,extractString(response,'text'))
        elseif not deferBeforeProvider(job,reason,now,response) then deliver(job,nil) end
      else audit('result_expired',job);deliver(job,nil) end
    elseif now>(job.pendingDeadline or job.expires) then M.pending=nil;audit('pending_expired',job);deliver(job,nil) end
  end
  if not M.enabled then
    if not M.configuredEnabled or M.workerExplicitDisabled then
      for _,job in ipairs(M.queue) do audit('queue_disabled',job);deliver(job,nil) end
      M.queue={};M.ingress={}
    else
      -- A temporarily stale worker pauses dispatch, not the accepted audience.
      -- Fixed bounds (128 jobs / 32 ingress events) still apply during outage.
      for i=#M.queue,1,-1 do
        if M.queue[i].expires<now then local job=table.remove(M.queue,i);audit('queue_expired',job);deliver(job,nil) end
      end
      -- Preserve immediate original replies in canonical/non-live variants too.
      for _,job in ipairs(M.queue) do
        if job.kind=='modules' then
          local needsOriginal=false
          for _,r in ipairs(job.recipients) do if not r.originalDelivered then needsOriginal=true;break end end
          if needsOriginal then deliver(job,nil);for _,r in ipairs(job.recipients) do r.originalDelivered=true end end
        end
      end
      for i=#M.ingress,1,-1 do if M.ingress[i].expires<now then table.remove(M.ingress,i);audit('ingress_expired') end end
    end
    return
  end
  -- Transform at most eight captured recipients per background tick.
  -- The RPC callback only captured scalar identities and the original text.
  local event=M.ingress[1]
  if event then
    if event.expires<now then audit('ingress_expired');table.remove(M.ingress,1)
    else
      for _=1,8 do
        local r=event.recipients[event.next]
        if not r then table.remove(M.ingress,1);break end
        event.next=event.next+1
        local info={steam=r.identity.steam,name=r.identity.name}
        if current(r) then
          if not enqueue(info,event.text,r.mode,event.label,r,event.chatTypes,event) then audit('enqueue_rejected') end
        else audit('ingress_preference_changed') end
      end
    end
  end
  if M.pending then return end
  -- Do not overwrite an earlier file while the native worker is consuming it.
  if boundedRead(requestPath,16384)~='' then audit('request_slot_busy');return end
  local job=nil
  local paused=now<math.max(M.providerPauseUntil or 0,M.quotaPauseUntil or 0)
  local selected=nil
  -- A deferred request must not block cached translations for other languages.
  -- Still reap expired jobs; the queue is bounded by maxQueue (at most 128).
  for index,candidate in ipairs(M.queue) do
    local eligible=(candidate.notBefore or 0)<=now and
      (not paused or (M.cacheOnlySupported and not candidate.cacheKnownMiss))
    if candidate.expires<now or eligible then
      if not selected or candidate.expires<M.queue[selected].expires then selected=index end
    end
  end
  if selected then job=table.remove(M.queue,selected) end
  if not job then return end
  if job.expires<now then audit('queue_expired',job);deliver(job,nil);return end
  local interested=false
  for _,r in ipairs(job.recipients) do if current(r) then interested=true;break end end
  if not interested then audit('no_interested_recipients',job);return end
  local requestExpires=math.min(job.expires,now+M.ttl)
  job.pendingDeadline=math.min(job.expires,now+60)
  if atomicWrite(requestPath,'{"id":'..js(job.id)..',"text":'..js(job.text)..',"language":'..js(job.language)..',"kind":'..js(job.kind)..',"expires":'..requestExpires..',"cacheOnly":'..tostring(paused)..'}') then M.pending=job;audit('submitted',job)
  else audit('request_write_failed',job);deliver(job,nil) end
end
-- Called only for the proven BroadcastChatMessage(Message, Channel) signature.
-- Numeric 2 is Global. Unknown/local/squad/admin channels are NOT inferred.
local function senderFromChatHook(context,args,text)
  -- On current SCUM builds the sender can be stored in context or any hook
  -- argument.  Resolve from the exact live cache and fail closed if ambiguous.
  if type(findPlayerByChatContextCached)=='function' then
    return findPlayerByChatContextCached(context,args,text)
  end
  return PLAYER_INFO_CACHE_BY_KEY[objectKey(unwrapHookParam(context))]
end
local function audience(mode,senderId,localSender)
  local sx,sy,sz,radiusSquared
  if localSender then
    sx,sy,sz=tonumber(localSender.x),tonumber(localSender.y),tonumber(localSender.z)
    if sx==nil or sy==nil or sz==nil then return {} end
    local radius=M.localRadiusCm or 5000
    radiusSquared=radius*radius
  end
  -- One policy read for this synchronous capture only. current() and
  -- dispatch still validate each recipient again before delivery.
  if type(playerLanguageChangeAllowed)=='function' and not playerLanguageChangeAllowed() then return {} end
  local recipients={}
  for index,info in ipairs(PLAYER_INFO_CACHE or {}) do
    if index>128 then break end
    local account=steam(info)
    if account~='' and account~=senderId then
      local inside=not localSender
      if localSender then
        local x,y,z=tonumber(info.x),tonumber(info.y),tonumber(info.z)
        if x~=nil and y~=nil and z~=nil then
          local dx,dy,dz=x-sx,y-sy,z-sz
          inside=dx*dx+dy*dy+dz*dz<=radiusSquared
        end
      end
      if inside then
        local p=accountPreference(account)
        if M.enabled and M.supported[p.language] and p[mode]==true then
          local id=targetChatDispatcherIdentityFromInfo(info)
          if id then
            local r={identity=id,mode=mode,version=p.version,language=p.language,expires=os.time()+M.queueTtl}
            if mode=='modules' then r.originalDelivered=true end
            recipients[#recipients+1]=r
          end
        end
      end
    end
  end
  return recipients
end
local function capturePlayerChat(context,args,channel,localOnly)
  if not M.enabled or M.broadcasting or #M.queue>=M.maxQueue or #M.ingress>=32 then
    audit(not M.enabled and 'capture_disabled' or M.broadcasting and 'capture_broadcast' or #M.queue>=M.maxQueue and 'capture_queue_full' or 'capture_ingress_full');return
  end
  if paramText(args[2])~=channel then return end
  local text=paramText(args[1])
  if text=='' or #text>2048 or text:match('^%s*[#!/]') then return end
  if playerInfoCacheAgeSeconds()>30 then audit('capture_stale_cache');return end
  local sender=senderFromChatHook(context,args,text)
  local senderId=steam(sender)
  if not sender or senderId=='' then audit('capture_sender_unknown');return end
  local dedup=(localOnly and 'local\n' or 'global\n')..senderId..'\n'..text
  if M.dedup[dedup] then audit('capture_duplicate');return end
  -- At most one incoming message per sender per second.
  local rate='rate:'..senderId
  if M.dedup[rate] and M.dedup[rate]>=os.time() then audit('capture_rate');return end
  M.dedup[rate]=os.time();M.dedup[dedup]=os.time()+2
  local recipients=audience('chat',senderId,localOnly and sender or nil)
  if #recipients>0 then
    audit('capture_accepted')
    M.ingress[#M.ingress+1]={text=text,label=tostring(sender.name or 'Player'),chatTypes={localOnly and 1 or 2},recipients=recipients,next=1,expires=os.time()+M.queueTtl}
  else audit('capture_no_recipients') end
end
function M.captureGlobal(context,args)
  if not M.global then return end
  capturePlayerChat(context,args,'2',false)
end
function M.captureLocal(context,args)
  -- Numeric 1 is the local/proximity channel in the current server enum.
  -- The translated line is sent individually only to cached players inside
  -- the configured local radius and retains the white local chat style.
  if not M.localChat then return end
  capturePlayerChat(context,args,'1',true)
end
-- Existing module broadcasts remain unchanged. Recipients receive
-- an additional private translation; these messages never become player chat.
for _,key in ipairs({'broadcast','broadcastGlobalChatOnly'}) do
  local original=_G[key]
  if type(original)=='function' then
    _G[key]=function(message,...)
      local nested=M.broadcasting
      M.broadcasting=true
      local ok,result,detail=pcall(original,message,...)
      M.broadcasting=nested
      if not ok then error(result) end
      if result and not nested and M.enabled and #M.ingress<32 and #tostring(message or '')<=2048 then
        local recipients=audience('modules')
        if #recipients>0 then
          local safeMessage=sanitizePlayerFacingMessage(tostring(message))
          local kind=nil
          if key=='broadcastGlobalChatOnly' then kind=2 elseif type(targetMessageChatType)=='function' then pcall(function() kind=targetMessageChatType(safeMessage,'broadcast') end) end
          M.ingress[#M.ingress+1]={text=safeMessage,label='Server',chatTypes={kind or 2},recipients=recipients,next=1,expires=os.time()+M.queueTtl}
        end
      end
      return result,detail
    end
  end
end
sendTargetMessageToInfo=function(info,message,source,chatType,options)
  source=source or 'command-reply'
  local requestedChatType=chatType or (type(options)=='table' and options.chatType or nil)
  if source:sub(1,19)=='translation-result:' then
    local d=M.deliveries[source]
    if not d or d.expires<os.time() or (not M.enabled and not d.fallback) or not current(d.recipient) or steam(info)~=d.recipient.identity.steam then return false,'translation cancelled' end
    if not targetChatDispatcherIdentityMatchesLive(d.recipient.identity,info) then return false,'translation target changed' end
    return originalSend(info,message,source,chatType,options)
  end
  if source=='player-private-chat' or source=='player-private-echo' or source=='panel-chat' then
    local ok,detail=originalSend(info,message,'translation-original',chatType,options)
    if ok and source~='player-private-echo' then enqueue(info,tostring(message or ''),'chat','PM',nil,{requestedChatType or (type(targetMessageChatType)=='function' and targetMessageChatType(message,source) or nil)}) end
    return ok,detail
  end
  if source:sub(1,12)=='translation-' then return originalSend(info,message,source,chatType,options) end
  -- Use the existing static English catalog without waiting on the provider.
  if preference(info).language=='en' and preference(info).modules and type(translatePlayerMessageText)=='function' then
    local translated=translatePlayerMessageText(info,sanitizePlayerFacingMessage(tostring(message or '')))
    if translated~=message then return originalSend(info,translated,'translation-static',chatType,options) end
  end
  if usable(info,'modules') then
    local safeMessage=sanitizePlayerFacingMessage(tostring(message or ''))
    local kind=requestedChatType
    if kind==nil and type(targetMessageChatType)=='function' then pcall(function() kind=targetMessageChatType(safeMessage,source) end) end
    if enqueue(info,safeMessage,'modules',nil,nil,{kind or 2}) then return true,'translation queued' end
    return originalSend(info,message,'translation-original',chatType,options)
  end
  return originalSend(info,message,source,chatType,options)
end
sendTargetMessageLines=function(info,lines,source,chatTypeFn,options)
  source=source or 'command-reply'
  if source:sub(1,12)~='translation-' and usable(info,'modules') then
    local safe={}
    local types={}
    for _,line in ipairs(type(lines)=='table' and lines or {tostring(lines or '')}) do
      local safeLine=sanitizePlayerFacingMessage(tostring(line));safe[#safe+1]=safeLine
      local kind=type(options)=='table' and options.chatType or nil
      if kind==nil and type(chatTypeFn)=='function' then pcall(function() kind=chatTypeFn(line) end) end
      if kind==nil and type(targetMessageChatType)=='function' then pcall(function() kind=targetMessageChatType(safeLine,source) end) end
      types[#types+1]=kind or 2
    end
    if enqueue(info,table.concat(safe,'\n'),'modules',nil,nil,types) then return true,'translation queued' end
    return originalLines(info,lines,'translation-original',chatTypeFn,options)
  end
  return originalLines(info,lines,source,chatTypeFn,options)
end
commandKey=function(command)
  local c=tostring(command or ''):lower()
  if c=='/translate' or c=='!translate' then return 'language' end
  return originalCommandKey(command)
end
handlePlayerCommand=function(info,message)
  local words=splitWords(message);local c=tostring(words[1] or ''):lower()
  if c~='/translate' and c~='!translate' and not commandMatches(c,'language') then return originalCommand(info,message) end
  if type(playerLanguageChangeAllowed)=='function' and not playerLanguageChangeAllowed() then
    return control(info,'На этом сервере используется язык '..configuredDefaultLanguage()..'. Смена языка отключена администратором.')
  end
  if steam(info)=='' then return control(info,'Language: player identity is not ready. Retry after joining.') end
  local old=preference(info)
  local p={language=old.language,chat=old.chat,modules=old.modules,version=old.version,source=old.source or 'manual'}
  if c=='/translate' or c=='!translate' then
    -- Compatibility with old on/off commands: no toggle and no version change.
    -- A status request must not invalidate translations already in flight.
    local text=p.language=='ru' and 'Перевод всегда включён. Язык: ' or 'Translation is always enabled. Language: '
    return control(info,text..p.language..'. /lang <code>; /lang list')
  end
  local lang=normalizeLanguage(words[2])
  if lang~='' then
    p.language=lang;p.chat=true;p.modules=true;p.source='manual'
    if not save(info,p) then return control(info,'Language setting could not be saved. Please retry in a few seconds.') end
    return control(info,(changed[lang] or changed.en)..': '..names[lang]..'. /lang list')
  end
  if tostring(words[2] or ''):lower()~='list' then
    local text=p.language=='ru' and 'Язык: ' or 'Language: '
    return control(info,text..p.language..'. /lang en = English; /lang ru = Русский; /lang list')
  end
  local list={'/lang <code>'}
  local row={}
  for code in codes:gmatch('[^,]+') do
    row[#row+1]=code..'='..names[code]
    if #row==4 then list[#list+1]=table.concat(row,' | ');row={} end
  end
  if #row>0 then list[#list+1]=table.concat(row,' | ') end
  return originalLines(info,list,'translation-control',nil,{forceQueue=true})
end
safeAsyncLoop('player-translation',150,function() M.pump() end)
if type(appendLogLine)=='function' then appendLogLine('player-translation loaded '..M.version) end
