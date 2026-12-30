"""Exercise UE4SS script paths, consent and duplicate rejection without loading a DLL."""
from pathlib import Path
from lupa import lua53, lua54


def check(vm):
    lua = vm.LuaRuntime(unpack_returned_tuples=True)
    lua.execute(r'''
        io.open=function(path,mode)
            assert(mode=="rb")
            if path==other.."/native/vehicle_recovery.dll" then
                if duplicate then return {close=function() end} end
                return nil
            end
            assert(path==root.."/config.txt")
            if not cfg then return end
            return {read=function(_,n) return cfg:sub(1,n) end, close=function()end}
        end
        package.loadlib=function(path,symbol)
            assert(path==root.."/native/vehicle_recovery.dll")
            attempts=attempts+1
            if symbol=="vehicle_recovery_init" then
                if fail then return nil end
                return function() calls=calls+1 end
            end
            assert(symbol=="vehicle_recovery_active")
            return function(arg)
                assert(calls==1 and arg==1)
                probes=probes+1
                if not refused then return arg end
            end
        end
        print=function(s) status=s end
    ''')
    base = Path(__file__).parent
    script = (base / "scripts/main.lua").read_bytes()
    consent = "ENABLE_VEHICLE_RECOVERY=1"
    g = lua.globals()
    n = 0

    def run(root, cfg, text, *, fail=False, refused=False, duplicate=False):
        nonlocal n
        n += 1
        g.root, g.cfg, g.fail, g.refused = root.replace("\\", "/").removeprefix("./"), cfg, fail, refused
        g.other = (g.root.replace("ue4ss/Mods/", "Mods/") if "ue4ss/Mods/" in g.root
                   else g.root.replace("Mods/", "ue4ss/Mods/"))
        g.duplicate, g.status, g.calls, g.attempts, g.probes = duplicate, "", 0, 0, 0
        result = lua.execute(script, name="@" + root + "/scripts/main.lua")
        started = text in ("active", "activation_refused")
        if (result != text or text not in g.status or g.calls != int(started) or
                g.probes != int(started) or g.attempts != (2 if fail or started else 0)):
            raise RuntimeError(f"Unexpected loader result in case {n}: {g.status!r}")

    for sub in ("Mods", "ue4ss/Mods"):
        folder = sub + "/MidwayVehicleRecovery"
        for root in ("C:/Example/SCUM/Binaries/Win64/" + folder, folder, "./" + folder,
                     ("C:/Example/SCUM/Binaries/Win64/" + folder).replace("/", "\\")):
            for cfg in (None, "", (base / "config.txt").read_text("ascii"), consent + "\r\nx",
                        consent + "\n" + consent, "\ufeff" + consent, consent + "\0"):
                run(root, cfg, "disabled")
            for ending in ("", "\r\n", "\n"):
                run(root, consent + ending, "active")
            run(root, consent, "native_loader_failed", fail=True)
            run(root, consent, "activation_refused", refused=True)
            run(root, consent, "ambiguous_installation", duplicate=True)
    for root in ("other/Mods/MidwayVehicleRecovery", "C:/Win64/Mods/Other",
                 "C:/Example/../Win64/Mods/MidwayVehicleRecovery", "../Mods/MidwayVehicleRecovery",
                 "Mods/Other", "C:/Example/Win64/ue4ss/other/Mods/MidwayVehicleRecovery"):
        run(root, consent, "unexpected_path")
    print(vm.LUA_VERSION, n, "offline loader checks passed")


if __name__ == "__main__":
    for runtime in (lua53, lua54):
        check(runtime)
