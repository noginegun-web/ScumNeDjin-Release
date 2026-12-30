"""No native or game access. Both Lua runtimes use an in-memory filesystem and a stub DLL."""
from pathlib import Path
from lupa import lua53, lua54


def main():
    if not __debug__:
        raise RuntimeError("Run tests with assertions enabled")
    source = Path(__file__).with_name("main.lua").read_text(encoding="utf-8")
    passed = 0
    for api in (lua53, lua54):
        for folder in ("./Mods/", "./ue4ss/Mods/"):
            for mode in ("ok", "missing", "no_script", "duplicate", "load_failed", "init_failed"):
                lua = api.LuaRuntime(register_eval=False, register_builtins=False)
                g = lua.globals()
                g.mode, g.folder = mode, folder + "MidwayVehicleContainer/"
                lua.execute("""
                    calls, loads, messages, handles = 0, 0, 0, 0
                    print = function(msg) messages = messages+1 end
                    io.open = function(path, flags)
                        assert(flags == 'rb')
                        if mode == 'missing' then return nil end
                        if mode ~= 'duplicate' and path:sub(1, #folder) ~= folder then return nil end
                        if mode == 'no_script' and path:find('main.lua', 1, true) then return nil end
                        handles = handles+1
                        return {close=function() handles = handles-1 end}
                    end
                    package.loadlib = function(path, name)
                        loads = loads+1
                        assert(path == folder .. 'vehicle_container_r1.dll')
                        assert(name == 'vehicle_container_init')
                        if mode == 'load_failed' then return nil end
                        return function()
                            calls = calls+1
                            if mode == 'init_failed' then error('simulation') end
                        end
                    end
                """)
                lua.execute(source)
                assert g.handles == 0
                assert g.loads == int(mode in ("ok", "init_failed", "load_failed"))
                assert g.calls == int(mode in ("ok", "init_failed"))
                assert g.messages == int(mode != "ok")
                passed += 1
    print(f"{passed} Lua 5.3/5.4 loader checks passed")


if __name__ == "__main__":
    main()
