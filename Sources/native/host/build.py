"""Build the x64 in-process host. Use an x64 MSVC prompt with the .NET 8 SDK."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent


def sdk_headers():
    dotnet = shutil.which("dotnet")
    if not dotnet:
        raise RuntimeError("Install the x64 .NET 8 SDK to build the host")
    base = Path(dotnet).resolve().parent / "packs/Microsoft.NETCore.App.Host.win-x64"
    headers = [p for p in base.glob("8.0.*/runtimes/win-x64/native")
               if re.fullmatch(r"8\.0\.\d+", p.parents[2].name)
               and all((p / f).is_file() for f in ("hostfxr.h", "coreclr_delegates.h"))]
    if not headers:
        raise RuntimeError("Missing .NET 8 x64 hosting headers")
    return max(headers, key=lambda p: int(p.parents[2].name.rsplit(".", 1)[1]))


def compile_host(work):
    cl = shutil.which("cl.exe")
    if not cl or Path(cl).parent.name.lower() != "x64":
        raise RuntimeError("Use an MSVC x64 developer prompt")
    target = work / "host-stock.dll"
    env = dict(os.environ, TEMP=str(work), TMP=str(work))
    for key in ("CL", "_CL_", "LINK", "_LINK_"):
        env.pop(key, None)
    subprocess.run([cl, "/nologo", "/W4", "/WX", "/EHsc", "/std:c++20", "/utf-8", "/O2",
                    "/MT", "/Brepro", "/LD", "/I" + str(sdk_headers()), HERE / "host.cpp",
                    "/Fe:" + str(target), "/link", "/Brepro", "/INCREMENTAL:NO", "/DYNAMICBASE", "/NXCOMPAT"],
                   cwd=work, env=env, check=True)
    table = subprocess.check_output(["dumpbin.exe", "/nologo", "/exports", target], cwd=work)
    exports = re.findall(rb"(?m)^\s*\d+\s+[a-fA-F0-9]+\s+[a-fA-F0-9]+\s+(\S+)", table)
    if sorted(exports) != [b"host_start", b"host_stop"]:
        raise RuntimeError("Check host exports")
    imports = subprocess.check_output(["dumpbin.exe", "/nologo", "/imports", target], cwd=work)
    if re.search(rb"(?i)(?:CreateProcess|ShellExecute|WinExec|SetCurrentDirectory|SetDllDirectory|"
                 rb"(?:MSVCP|VCRUNTIME|hostfxr|coreclr|hostpolicy|UE4SS)[\w.-]*\.dll)", imports):
        raise RuntimeError("Unexpected host dependencies")
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--out", type=Path, help="New DLL file outside the source directory")
    mode.add_argument("--tests-only", action="store_true", help="Smoke test with a private synthetic .NET 8 component")
    args = parser.parse_args()
    out = None
    if args.out:
        out = args.out.absolute()
        if (out.suffix.lower() != ".dll" or os.path.lexists(out) or not out.parent.is_dir()
                or out.parent.resolve() != out.parent or out.is_relative_to(HERE)):
            parser.error("Choose a new DLL in an existing output folder")
    with tempfile.TemporaryDirectory(dir=os.environ.get("AGENT_TEST_TEMP")) as tmp:
        work = Path(tmp).resolve()
        dll = compile_host(work)
        if args.tests_only:
            subprocess.run([sys.executable, "-I", "-B", HERE / "test_host.py", dll],
                           cwd=work, check=True, timeout=180)
        else:
            with out.open("xb") as target, dll.open("rb") as stream:
                shutil.copyfileobj(stream, target)
        print("host-stock.dll", hashlib.sha256(dll.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
