-- One owner-installed mod. The native guard decides whether activation is allowed.
local ok, failure = pcall(function()
    local name = "MidwayVehicleContainer/"
    local dll = "vehicle_container_r1.dll"
    local function present(path)
        local file = io.open(path, "rb")
        if not file then return false end
        file:close()
        return true
    end
    local chosen
    for _, base in ipairs({"./Mods/", "./ue4ss/Mods/"}) do
        local folder = base .. name
        if present(folder .. dll) then
            if chosen then error("two copies of the mod") end
            chosen = folder
        end
    end
    if not chosen or not present(chosen .. "scripts/main.lua") then error("mod files missing") end
    local init = assert(package.loadlib(chosen .. dll, "vehicle_container_init"))
    init()
end)
if not ok then print("[MidwayVehicleContainer] startup failed: " .. tostring(failure)) end
