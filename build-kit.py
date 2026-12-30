"""Build an independent Windows kit from this source distribution (Python 3.11+)."""
import argparse
import hashlib
import json
import os
import re
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent
UE_ZIP = "251ad0d1381a241750e036f5918cbf2b5d7ec58ebc608cb2dd09d459d0c81e45"
SQLITE = "dccbabb2bc7e7d4302c44d9ce41b70721a7d0914fa4d289e2f340d39766ad102"


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def copy_sources(dest):
    names = json.loads((ROOT / "SOURCE-FILES.json").read_bytes())
    if not isinstance(names, list) or not names or names != sorted(set(names)):
        raise ValueError("Check SOURCE-FILES.json")
    for name in names:
        rel = PurePosixPath(name)
        if (rel.is_absolute() or not rel.parts or rel.as_posix() != name or ":" in name or "\\" in name
                or any(p.startswith(".") or p.endswith((" ", ".")) for p in rel.parts)
                or rel.suffix.lower() in {".dll", ".exe", ".pdb", ".pak", ".db", ".zip"}):
            raise ValueError(name)
        src, target = ROOT / rel, dest / rel
        if not src.is_file() or src.resolve() != src or target.exists():
            raise ValueError(name)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, target)


def managed(kit, tmp, offline):
    project = kit / "Sources/host/ScumNeDjin.Host.csproj"
    out = tmp / "published"
    args = [project, "--artifacts-path", tmp / "dotnet", "--disable-build-servers",
            "-p:UseSharedCompilation=false", "-p:DebugType=None", "-v:q",
            "-r", "win-x64", "-p:SelfContained=true", "-p:PublishSingleFile=false", "-p:UseAppHost=false"]
    extra = []
    if offline:
        (tmp / "offline").mkdir()
        extra = ["--source", tmp / "offline", "-p:NuGetAudit=false"]
    subprocess.run(["dotnet", "restore", *args, *extra], check=True)
    subprocess.run(["dotnet", "publish", *args, "--no-restore", "-c", "Release", "-o", out], check=True)
    if digest(out / "e_sqlite3.dll") != SQLITE:
        raise ValueError("Review SQLite version and notices before changing dependencies")
    from host_files import MANAGED
    for name in sorted(MANAGED):
        shutil.copyfile(out / name, kit / "SCUM/ScumNeDjin" / name)
    # Keep notices for the runtimes actually selected by the local .NET SDK.
    deps = json.loads((out / "ScumNeDjin.Host.deps.json").read_bytes()) if (
        out / "ScumNeDjin.Host.deps.json").is_file() else None
    if not deps:
        matches = list((tmp / "dotnet").rglob("ScumNeDjin.Host.deps.json"))
        if not matches:
            raise ValueError("Missing .NET dependency manifest")
        deps = json.loads(matches[0].read_bytes())
    nuget = Path(os.environ.get("NUGET_PACKAGES", Path.home() / ".nuget/packages"))
    for package in ("netcore", "aspnetcore"):
        prefix = "microsoft." + package + ".app.runtime.win-x64"
        versions = {key.split("/")[1] for key in deps["libraries"]
                    if key.lower().split("/")[0].removeprefix("runtimepack.") == prefix}
        if len(versions) != 1:
            raise ValueError("Check .NET runtime " + prefix)
        folder = nuget / prefix / versions.pop()
        for notice in ("THIRD-PARTY-NOTICES.TXT", "LICENSE.TXT"):
            if package != "aspnetcore" or notice != "LICENSE.TXT":
                shutil.copyfile(folder / notice, kit / "Notices" / (package + "-" + notice))


def build(kit, tmp, args):
    copy_sources(kit)
    sys.path.insert(0, str(kit / "Client"))
    import install
    if digest(args.server) != install.SERVER_SHA256 or digest(args.ue4ss) != UE_ZIP:
        raise ValueError("Unsupported SCUM Server or UE4SS archive")
    runtime = kit / install.RUNTIME_DIR
    with zipfile.ZipFile(args.ue4ss) as z:
        for name in ("ue4ss/UE4SS.dll", "dwmapi.dll"):
            (runtime / name).write_bytes(z.read(name))
    list(install.checked_tree(runtime, runtime, install.RUNTIME_SHA256))
    loader = runtime / "ue4ss/UE4SS.dll"
    native = kit / "Sources/native"
    work = tmp / "compile"
    work.mkdir()

    def run(module, *flags):
        scratch = work / module
        scratch.mkdir()
        env = dict(os.environ, AGENT_TEST_TEMP=str(scratch), TMP=str(scratch), TEMP=str(scratch))
        if module == "balance" and args.balance_msvc:
            vc = args.balance_msvc.resolve(strict=True)
            tools = vc / "bin/Hostx64/x64"
            if not all((tools / exe).is_file() for exe in ("cl.exe", "link.exe")):
                raise ValueError("Check --balance-msvc toolset directory")
            for key, path in (("PATH", tools), ("LIB", vc / "lib/x64"), ("INCLUDE", vc / "include")):
                env[key] = str(path.resolve(strict=True)) + os.pathsep + os.environ.get(key, "")
        subprocess.run([sys.executable, "-B", "-P", native / module / "build.py", *flags], check=True, env=env)

    # This first build also checks every MinHook input against the pinned source lock.
    run("container_guard", "--vendor", args.minhook, "--exe", args.server,
        "--loader", loader, "--out", tmp / "guard")
    run("garage", "--stock", args.minhook, loader, args.server, "--export", tmp)
    run("host", "--out", tmp / "host-stock.dll")
    run("balance", "--out", tmp / "balance-stock.dll")
    run("loot", "--loader", loader, "--server", args.server, "--out", tmp / "loot-stock.dll")
    for module in ("vehicle_recovery", "animal_hunt"):
        scratch = work / module
        scratch.mkdir()
        env = dict(os.environ, AGENT_TEST_TEMP=str(scratch), TMP=str(scratch), TEMP=str(scratch))
        subprocess.run(["pwsh", "-NoProfile", "-NonInteractive", "-File", native / module / "build.ps1",
                        "-MinHook", args.minhook, "-Output", tmp / module], env=env, check=True)
    pins = kit / "Client/install.py"
    source = pins.read_bytes()
    for name, result in (
        (install.APP + "host-stock.dll", tmp / "host-stock.dll"),
        (install.GUARD + "vehicle_container_r1.dll", tmp / "guard/vehicle_container_r1.dll"),
        (install.MOD + "native/loot-stock.dll", tmp / "loot-stock.dll"),
        (install.MOD + "native/garage-stock.dll", tmp / "garage.dll"),
        (install.MOD + "native/balance-stock.dll", tmp / "balance-stock.dll"),
        (install.RECOVERY + "native/vehicle_recovery.dll",
         tmp / "vehicle_recovery/MidwayVehicleRecovery/native/vehicle_recovery.dll"),
        (install.MOD + "native/ScumAnimalHunt.dll",
         tmp / "animal_hunt/ScumNeDjinBridge/native/ScumAnimalHunt.dll"),
    ):
        old = install.NATIVE_SHA256[name].encode()
        if source.count(old) != 1 or (kit / name).exists():
            raise ValueError(name)
        # A source export has no empty native directory for the recovery plugin.
        (kit / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(result, kit / name)
        new = digest(result)
        source = source.replace(old, new.encode())
        print(name, new, flush=True)
    # Record only the seven local compiler outputs. Never trust a downloaded manifest.
    pins.write_bytes(source)
    managed(kit, tmp, args.offline)
    hashes = {p.relative_to(kit).as_posix(): digest(p) for p in (kit / "SCUM").rglob("*") if p.is_file()}
    (kit / "files.json").write_text(json.dumps(dict(sorted(hashes.items())), ensure_ascii=False, indent=2) + "\n", "utf-8", newline="\n")
    prepare = kit / "Prepare-Upload.ps1"
    pinned, changed = re.subn(rb"(?m)^\$manifestPin = '[a-f0-9]{64}'",
                              b"$manifestPin = '" + digest(kit / "files.json").encode() + b"'",
                              prepare.read_bytes())
    if changed != 1:
        raise ValueError("Check the upload script")
    prepare.write_bytes(pinned)
    verify = """import sys
from pathlib import Path
root = Path(sys.argv[1])
sys.path.insert(0, str(root / 'Client'))
import install
plan = install.inspect_bundle(root, open_runtime=True)
if not install.has_native(plan):
    raise ValueError('Missing native modules')
print('Embedded host', len(plan))
"""
    subprocess.run([sys.executable, "-B", "-I", "-c", verify, kit], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("server", "ue4ss", "minhook", "out"):
        parser.add_argument("--" + arg, required=True, type=Path)
    parser.add_argument("--offline", action="store_true", help="Use only locally restored NuGet packages")
    parser.add_argument("--balance-msvc", type=Path, help="Optional MSVC toolset directory for balance-stock.dll")
    args = parser.parse_args()
    dest = args.out.absolute()
    if (dest.exists() or dest.is_symlink() or not dest.parent.is_dir() or dest.resolve() != dest
            or dest.is_relative_to(ROOT)):
        parser.error("Choose a new folder outside the source directory")
    if not __debug__ or os.name != "nt" or not shutil.which("cl.exe"):
        parser.error("Use an x64 MSVC developer prompt on Windows")
    with tempfile.TemporaryDirectory(dir=dest.parent) as temp:
        tmp = Path(temp).resolve()
        kit = tmp / "kit"
        build(kit, tmp, args)
        kit.rename(dest)
    print("Ready:", dest)


if __name__ == "__main__":
    main()
