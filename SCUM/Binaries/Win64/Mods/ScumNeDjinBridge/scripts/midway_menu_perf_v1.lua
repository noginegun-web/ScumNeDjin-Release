-- Local Midway menu protocol. Authority remains in the existing command handlers.
-- No SCUM.db writes, UObject enumeration, external HTTP or background polling.
local M = { version = '0.4.0', sessions = {} }
local function integer(v) return math.floor(tonumber(v) or 0) end
local function field(v)
    return tostring(v or ''):gsub('%%', '%%25'):gsub('|', '%%7C'):gsub('[\r\n]', ' ')
end

function M.snapshot(api, info, request)
    local frames = {}
    local prefix = 'MW2|' .. tostring(request) .. '|'
    local function push(kind, values)
        local f = prefix .. kind
        for _,v in ipairs(values) do f = f .. '|' .. field(v) end
        -- Respect the existing targeted-message budget; never let it split a frame.
        assert(#f <= 120, 'menu frame exceeds the chat budget')
        frames[#frames+1] = f
    end
    local homes = api.homes(info)
    push('M', { math.min(#homes,8), #homes, api.homeLimit(info) })
    for i=1,math.min(#homes,8) do
        -- The existing home handler limits names. Fail instead of showing a wrong truncated name.
        push('H', { i, homes[i].label })
    end
    local rental = api.rental(info)
    if rental then
        local now = api.now()
        local expires = integer(api.number(rental,'expiresAt'))
        local started = integer(api.number(rental,'startedAt'))
        local mins,total,extra,due,paid,after,rate = api.tax(rental,now)
        push('R', { math.max(0,expires-now), started, expires, integer(paid), integer(due), integer(rate), integer(now) })
        push('V', { api.string(rental,'displayName') or api.string(rental,'alias') or 'Transport', api.status(rental) })
    else
        push('R', { 0,0,0,0,0,0,api.now() })
        push('V', { '-', 'none' })
    end
    push('E', { #frames+1 })
    return frames
end

-- Seven days per explicit request: no background catalogue push, grants or polling.
function M.calendar(api, info, request, firstDay, previewVip)
    local frames = {}
    local prefix = 'MW2|' .. tostring(request) .. '|'
    local function push(kind, values)
        local f = prefix .. kind
        for _,v in ipairs(values) do f = f .. '|' .. field(v) end
        assert(#f <= 120, 'calendar frame exceeds chat budget')
        frames[#frames+1] = f
    end
    local state=api.progress(info)
    local maxDays=api.maxDays()
    local first=math.max(1,math.min(integer(firstDay),maxDays))
    push('B',{maxDays,state.day,api.vip(info) and 1 or 0,api.wait(info,state),api.enabled(info) and 1 or 0,first,previewVip and 1 or 0})
    for slot=1,7 do
        local day=first+slot-1
        if day<=maxDays then
            local r=api.reward(day,previewVip)
            push('D',{slot,day,r and r.enabled and 1 or 0,r and r.money or 0,r and r.gold or 0,r and r.fame or 0})
            local items=api.items(r and r.itemsSpec or '')
            -- Existing configuration is bounded and each item name is an ASCII game class.
            assert(#items<=12,'calendar reward contains too many items')
            for _,item in ipairs(items) do
                push('I',{slot,item.name,item.amount})
            end
        end
    end
    push('Q',{#frames+1})
    return frames
end

function M.install()
    local originalHandle = handlePlayerCommand
    local originalKey = commandKey
    assert(type(originalHandle)=='function' and type(originalKey)=='function','Midway command pipeline missing')
    commandKey = function(command)
        if tostring(command):lower() == '/midwayui' then return 'midwayui' end
        return originalKey(command)
    end
    local api = {
        homes = homesForInfo,
        homeLimit = homeLimitForInfo,
        now = os.time,
        number = extractNumber,
        string = extractString,
        tax = rentalTaxBreakdown,
        status = rentalStatus,
        rental = function(info)
            -- latestActiveRental can expire a vehicle as a side effect. This view is read-only.
            local latest = latestRentalRecordForInfo(info)
            if latest and not rentalClosed(latest) then return latest end
            return nil
        end
    }
    local calendarApi={
        progress=dailyRewardsCurrentState,
        maxDays=dailyRewardsMaxDays,
        vip=dailyRewardsVipEnabledForInfo,
        enabled=function(info) return moduleEnabled('battlepass',false) and hasPermission(info,configString('battlepass',{'RequiredPermission','requiredPermission'},'')) end,
        wait=function(info,state)
            if state.day>=dailyRewardsMaxDays() then return 0 end
            if state.lastDate==dailyRewardsTodayKey() then return 86400-(os.time()%86400) end
            local pending=DAILY_REWARDS_PENDING[dailyRewardsStableKey(info)]
            return pending and math.max(0,(pending.dueAt or os.time())-os.time()) or dailyRewardsDelaySeconds()
        end,
        reward=function(day,vip)
            if vip then
                local rows=dailyRewardsObjects('VipRewards')
                if #rows==0 then rows=dailyRewardsObjects('vipRewards') end
                for _,object in ipairs(rows) do local r=dailyRewardFromObject(object); if r.day==day then return r end end
            end
            for _,object in ipairs(dailyRewardsObjects('Rewards')) do local r=dailyRewardFromObject(object); if r.day==day then return r end end
        end,
        items=function(spec)
            local result={}
            for segment in tostring(spec):gmatch('[^;\r\n]+') do
                local name,amount=segment:match('^%s*([%w_]+)%s*|%s*(%d+)%s*$')
                assert(name,'unsupported calendar item format')
                result[#result+1]={name=name,amount=tonumber(amount)}
            end
            return result
        end
    }
    handlePlayerCommand = function(info,message)
        local request = tostring(message):match('^/midwayui sync (%d+)$')
        local calRequest,firstDay,track=tostring(message):match('^/midwayui calendar (%d+) (%d+) ([01])$')
        local operation=calRequest and 'calendar' or 'sync'
        request=request or calRequest
        if not request then
            if tostring(message):match('^/midwayui') then return true end
            return originalHandle(info,message)
        end
        request = integer(request)
        if request<1 or request>1000000000 then return true end
        -- Use only the player identity resolved by the game's authenticated chat pipeline.
        local key = tostring(info and info.steam or '')
        if key=='' or not info or not info.pc then return true end
        local now=os.time()
        local sessionKey=key..':'..operation
        local previous=M.sessions[sessionKey]
        if previous and now-previous.at<2 then return true end
        M.sessions[sessionKey]={at=now,request=request}
        local ok,frames
        if operation=='calendar' then
            ok,frames=pcall(M.calendar,calendarApi,info,request,firstDay,track=='1')
        else
            ok,frames=pcall(M.snapshot,api,info,request)
        end
        if not ok then
            appendLog('midway-menu snapshot failed: '..tostring(frames))
            return true
        end
        sendTargetMessageLines(info,frames,'midway-menu',function() return 5 end,
            {forceQueue=true,delayMs=180})
        appendLog('midway-menu '..operation..' request='..request..' frames='..#frames)
        -- Bound stale bookkeeping; no per-player timers are created.
        for id,session in pairs(M.sessions) do if now-session.at>120 then M.sessions[id]=nil end end
        return true
    end
    appendLog('midway-menu protocol '..M.version..' ready; private game chat only')
    local source=debug.getinfo(1,'S').source
    local directory=source:sub(2):match('^(.*[\\/])')
    if not MIDWAY_MENU_TEST and directory then
        local chunk=loadfile(directory..'midway_catalog_adapter.lua')
        if chunk then
            local ok,result=pcall(function() return chunk().install(directory) end)
            appendLog(ok and 'midway dynamic catalogue ready' or ('midway catalogue unavailable: '..tostring(result)))
        end
    end
end

if not MIDWAY_MENU_TEST then M.install() end
return M
