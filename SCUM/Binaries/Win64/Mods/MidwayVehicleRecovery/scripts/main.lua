-- Run before the garage. Resolve only the UE4SS script location or the
-- explicit dofile path used by the community bridge in the game directory.
local function start()
    if not (debug and debug.getinfo and package and type(package.loadlib)=="function") then
        return "native_loader_unavailable"
    end
    local source=debug.getinfo(1,"S").source:gsub("\\","/")
    local root=source:match("^@(.+)/[Ss]cripts/main%.lua$")
    if not root or root:find("/%.%./") or root:find("/%./") then return "unexpected_path" end
    root=root:gsub("^%./","")
    local direct="Mods/MidwayVehicleRecovery"
    local nested="ue4ss/"..direct
    local folder=root:lower()
    local win=folder:match("^([a-z]:/.+/win64/)")
    if win and (root:find(":",3,true) or root:find("//",1,true)) then return "unexpected_path" end
    local prefix=win and root:sub(1,#win) or ""
    local name=folder:sub(#prefix+1)
    if name~=direct:lower() and name~=nested:lower() then return "unexpected_path" end
    local other=prefix..(name==direct:lower() and nested or direct)
    local duplicate=io.open(other.."/native/vehicle_recovery.dll","rb")
    if duplicate then duplicate:close();return "ambiguous_installation" end
    local cfg=io.open(root.."/config.txt","rb")
    if not cfg then return "disabled" end
    local consent="ENABLE_VEHICLE_RECOVERY=1"
    local line=cfg:read(#consent+3)
    cfg:close()
    if line~=consent and line~=consent.."\n" and line~=consent.."\r\n" then return "disabled" end
    local path=root.."/native/vehicle_recovery.dll"
    local init=package.loadlib(path,"vehicle_recovery_init")
    local active=package.loadlib(path,"vehicle_recovery_active")
    if type(init)~="function" or type(active)~="function" then return "native_loader_failed" end
    init()
    return active(1)==1 and "active" or "activation_refused"
end

local ok,state=pcall(start)
if not ok then state="activation_refused" end
print("[MidwayVehicleRecovery] "..state.."\n")
return state
