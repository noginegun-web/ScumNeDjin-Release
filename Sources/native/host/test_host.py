"""Offline test of the actual native DLL and a synthetic self-contained managed app."""
from pathlib import Path
import ctypes
import concurrent.futures
import os
import shutil
import subprocess
import sys
import time

PROJECT = """<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <RuntimeIdentifier>win-x64</RuntimeIdentifier>
    <AssemblyName>ScumNeDjin.Host</AssemblyName>
    <OutputType>Library</OutputType>
    <SelfContained>true</SelfContained>
    <UseAppHost>false</UseAppHost>
    <GenerateRuntimeConfigurationFiles>true</GenerateRuntimeConfigurationFiles>
    <DebugType>None</DebugType>
  </PropertyGroup>
  <ItemGroup><FrameworkReference Include="Microsoft.AspNetCore.App" /></ItemGroup>
</Project>"""

COMPONENT = r"""
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.AspNetCore.Builder;

namespace ScumNeDjin.Host;
public static class Bridge {
    private static readonly ManualResetEventSlim Done = new(false);
    private static int active;
    private static string Root(IntPtr p, int count) => Marshal.PtrToStringUni(p, count)!;
    private static bool Local(string root, Type t) =>
        String.Equals(root, Path.GetDirectoryName(t.Assembly.Location), StringComparison.OrdinalIgnoreCase);
    [UnmanagedCallersOnly]
    public static int Start(IntPtr p, int count) {
        try {
            string root = Root(p, count);
            if (!Path.IsPathFullyQualified(root) || !Directory.Exists(root) ||
                !Local(root, typeof(Bridge)) || !Local(root, typeof(Object)) ||
                !Local(root, typeof(WebApplication))) return 10;
            if (File.Exists(Path.Combine(root,"report-error"))) return 11;
            if (File.Exists(Path.Combine(root,"early"))) Thread.Sleep(500);
            Interlocked.Exchange(ref active,1);
            File.AppendAllText(Path.Combine(root,"ready"),"start\n");
            return Done.Wait(TimeSpan.FromSeconds(15)) ? 0 : 12;
        } catch { return 13; }
    }
    [UnmanagedCallersOnly]
    public static int Stop(IntPtr p, int count) {
        try {
            if (Volatile.Read(ref active) == 0) {
                File.WriteAllText(Path.Combine(Root(p,count),"retry"),"pending");
                return 3;
            }
            File.AppendAllText(Path.Combine(Root(p,count),"done"),"stop\n");
            Done.Set();
            return 0;
        } catch { return 14; }
    }
}
"""


def wait(root, expected):
    until = time.monotonic() + 10
    log = root / "host-start.log"
    while time.monotonic() < until:
        if log.exists() and expected in log.read_text("ascii"):
            return
        time.sleep(0.03)
    raise AssertionError(log.read_text("ascii") if log.exists() else "no host status")


def probe(root, case):
    env = ctypes.WinDLL("kernel32", use_last_error=True)
    env.GetEnvironmentVariableW.argtypes = [ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_ulong]
    def snapshot():
        def read(k):
            value = ctypes.create_unicode_buffer(32768)
            env.GetEnvironmentVariableW(k, value, len(value))
            return value.value
        return os.getcwd(), read("PATH"), read("DOTNET_ROOT"), read("DOTNET_ROOT_X64")
    before = snapshot()
    if case == "runtime-already-loaded":
        other = ctypes.WinDLL(str(root / "hostfxr.dll"))
    handle = ctypes.CDLL(str(root / "host-stock.dll"))
    for entry in (handle.host_start, handle.host_stop):
        entry.argtypes = [ctypes.c_void_p]
        entry.restype = ctypes.c_int
    start = time.monotonic()
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        assert list(pool.map(handle.host_start, range(10))) == [0] * 10
    assert time.monotonic() - start < 2, "native call blocked the Lua caller"
    if case in {"run", "early"}:
        wait(root, "calling-start")
        if case == "run":
            until = time.monotonic() + 10
            while not (root / "ready").exists() and time.monotonic() < until:
                time.sleep(.025)
            if not (root / "ready").exists():
                raise AssertionError((root / "host-start.log").read_text("ascii"))
            second = ctypes.CDLL(str(root / "second.dll"))
            assert second.host_start(None) == 0
            wait(root, "host-already-active")
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            assert list(pool.map(handle.host_stop, range(4))) == [0] * 4
        wait(root, "stopped code=0x00000000")
        assert (root / "ready").read_text() == "start\n" and (root / "done").read_text() == "stop\n"
        if case == "early":
            assert (root / "retry").exists()
    else:
        wait(root, case)
        assert not (root / "ready").exists()
    assert handle.host_start(None) == 0
    assert before == snapshot(), "host changed process environment"
    assert (root / "host-start.log").read_text("ascii").count(" loading ") == 1
    print(case, "passed", flush=True)


def exercise(dll):
    work = dll.parent
    project = work / "fixture"
    project.mkdir()
    (project / "host.csproj").write_text(PROJECT, "utf8")
    (project / "Bridge.cs").write_text(COMPONENT, "utf8")
    root = work / "проверка хоста" / "SCUM" / "ScumNeDjin"
    offline = work / "packages"
    offline.mkdir()
    env = dict(os.environ, DOTNET_CLI_HOME=str(work / "cli"), DOTNET_NOLOGO="1",
               DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE="1", MSBuildEnableWorkloadResolver="false",
               DOTNET_CLI_TELEMETRY_OPTOUT="1", DOTNET_SKIP_FIRST_TIME_EXPERIENCE="1",
               TEMP=str(work), TMP=str(work))
    env.setdefault("NUGET_PACKAGES", str(Path.home() / ".nuget/packages"))
    args = ["dotnet", "publish", "host.csproj", "-c", "Release", "-r", "win-x64", "--self-contained",
            "true", "-o", root, "--disable-build-servers", "-p:UseSharedCompilation=false",
            "-p:NuGetAudit=false", "-v:q"]
    if not os.environ.get("CI") and os.environ.get("AGENT_TEST_TEMP"):
        args += ["--source", offline]
    subprocess.run(args, cwd=project, check=True, env=env, timeout=100)
    assert (root / "hostfxr.dll").is_file() and not (root / "ScumNeDjin.Host.exe").exists()
    shutil.copyfile(dll, root / "host-stock.dll")
    shutil.copyfile(dll, root / "second.dll")
    log = root / "host-start.log"
    env.update(PATH=str(Path(os.environ["SystemRoot"]) / "System32"),
               DOTNET_ROOT=str(work / "no-shared-runtime"),
               DOTNET_ROOT_X64=str(work / "no-shared-runtime"),
               DOTNET_MULTILEVEL_LOOKUP="0")
    def run(case):
        if log.exists():
            log.unlink()
        subprocess.run([sys.executable, "-I", "-B", __file__, root, case], cwd=project, env=env,
                       check=True, timeout=25)
    cfg = root / "ScumNeDjin.Host.runtimeconfig.json"
    original = cfg.read_bytes()
    cfg.unlink()
    run("incomplete-package")
    cfg.write_bytes(b"{broken")
    run("initialize-runtime")
    cfg.write_bytes(original)
    run("runtime-already-loaded")
    flag = root / "report-error"
    flag.touch()
    run("start-error code=0x0000000B")
    flag.unlink()
    (root / "early").touch()
    run("early")
    for name in ("early", "ready", "done", "retry"):
        (root / name).unlink()
    run("run")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Enable assertions for the host tests")
    if len(sys.argv) == 2:
        exercise(Path(sys.argv[1]).resolve(strict=True))
    else:
        probe(Path(sys.argv[1]), sys.argv[2])
