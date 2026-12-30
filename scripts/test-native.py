"""Run from an x64 MSVC developer prompt on Windows. No game files needed."""
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.request import urlopen
import zipfile

ROOT = Path(__file__).resolve().parents[1] / "Sources/native"


def vendor(folder):
    lock = json.loads((ROOT / "container_guard/minhook.lock.json").read_bytes())
    commit = "c3fcafdc10146beb5919319d0683e44e3c30d537"
    if lock["commit"] != commit or len(lock["sha256"]) != 14:
        raise ValueError("Check MinHook source lock")
    with urlopen("https://codeload.github.com/TsudaKageyu/minhook/zip/" + commit, timeout=60) as response:
        payload = response.read(2_000_001)
    if len(payload) > 2_000_000:
        raise ValueError("Check MinHook archive")
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        for name, digest in lock["sha256"].items():
            target = (folder / name).resolve()
            if not target.is_relative_to(folder) or ":" in name or "\\" in name:
                raise ValueError("Invalid vendor path")
            item = archive.getinfo(f"minhook-{commit}/{name}")
            if item.file_size > 500_000:
                raise ValueError(name)
            data = archive.read(item)
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError(name)
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as stream:
                stream.write(data)


def test(work):
    hook = work / "minhook"
    vendor(hook)
    for module, flags in (
        ("balance", []),
        ("garage", ["--tests-only"]),
        ("host", ["--tests-only"]),
        ("loot", ["--tests-only"]),
        ("container_guard", ["--vendor", hook, "--self-test"]),
        ("vehicle_recovery", ["-MinHook", hook, "-CheckOnly"]),
        ("animal_hunt", ["-MinHook", hook, "-CheckOnly"]),
    ):
        scratch = work / module
        scratch.mkdir()
        env = dict(os.environ, TEMP=str(scratch), TMP=str(scratch), AGENT_TEST_TEMP=str(scratch))
        if flags and flags[0] == "-MinHook":
            args = ["pwsh", "-NoProfile", "-NonInteractive", "-File", ROOT / module / "build.ps1"]
        else:
            args = [sys.executable, "-P", "-B", ROOT / module / "build.py"]
        print("Testing", module, flush=True)
        subprocess.run([*args, *flags], check=True, env=env, cwd=scratch)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(dir=os.getenv("AGENT_TEST_TEMP")) as tmp:
        test(Path(tmp).resolve())
