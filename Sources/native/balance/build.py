"""MSVC x64 Native Tools. Build and verify using generated SQLite fixtures only."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess

import pefile

HERE = Path(__file__).resolve().parent
STEAM = "7656119" + "0" * 10
SCHEMA = """
CREATE TABLE user_profile(id INTEGER,user_id,money_balance);
CREATE TABLE bank_account_registry(id INTEGER,user_profile_id INTEGER,account_owner_user_profile_id INTEGER);
CREATE TABLE bank_account_registry_currencies(bank_account_id INTEGER,currency_type INTEGER,account_balance);
INSERT INTO bank_account_registry VALUES(7,NULL,42);
INSERT INTO bank_account_registry_currencies VALUES(7,2,99),(7,1,-100),(8,1,77);
"""
CASES = [
    "",
    "DELETE FROM bank_account_registry_currencies WHERE currency_type=2",
    "INSERT INTO bank_account_registry_currencies VALUES(7,1,0)",
    "UPDATE bank_account_registry_currencies SET account_balance=NULL WHERE currency_type=1",
    "UPDATE bank_account_registry_currencies SET account_balance=0.25",
    "UPDATE user_profile SET money_balance=NULL",
    "UPDATE user_profile SET user_id='other'",
    "INSERT INTO user_profile SELECT 43,user_id,2 FROM user_profile",
    "INSERT INTO user_profile VALUES(42,'other',5)",
    "UPDATE bank_account_registry SET user_profile_id=42,account_owner_user_profile_id=43",
    "UPDATE bank_account_registry SET user_profile_id=42,account_owner_user_profile_id=NULL",
    "INSERT INTO bank_account_registry VALUES(8,42,42)",
    "INSERT INTO bank_account_registry VALUES(7,43,43)",
    "UPDATE bank_account_registry SET user_profile_id=43",
    "UPDATE user_profile SET money_balance='5'",
    "DROP TABLE bank_account_registry_currencies",
    "ALTER TABLE user_profile ADD COLUMN fame_points; UPDATE user_profile SET fame_points=1e999",
    "ALTER TABLE user_profile ADD COLUMN fame_points; UPDATE user_profile SET fame_points=12.5",
    "ALTER TABLE user_profile ADD COLUMN fame_points; UPDATE user_profile SET user_id=CAST(user_id AS INTEGER)",
    "ALTER TABLE user_profile ADD COLUMN fame_points; UPDATE user_profile SET fame_points=-0.0000005",
    "ALTER TABLE user_profile ADD COLUMN fame_points; UPDATE user_profile SET fame_points=18",
]


def fixtures(work):
    files = []
    for i, change in enumerate(CASES):
        path = work / f"test-{i}.dat"
        if path.exists():
            raise FileExistsError(path)
        db = sqlite3.connect(path)
        try:
            db.executescript(SCHEMA)
            db.execute("INSERT INTO user_profile VALUES(42,?,-3)", (STEAM,))
            db.executescript(change)
            db.commit()
        finally:
            db.close()
        files.append(path)
    return files


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_dll(path):
    with pefile.PE(str(path)) as pe:
        names = [s.name for s in pe.DIRECTORY_ENTRY_EXPORT.symbols if not s.forwarder]
        if names != [b"balance_start"] or len(pe.DIRECTORY_ENTRY_EXPORT.symbols) != 1:
            raise RuntimeError("Unexpected exports")
        if pe.FILE_HEADER.Machine != 0x8664 or not pe.is_dll():
            raise RuntimeError("Not an x64 DLL")
        imports = {item.dll.lower() for item in pe.DIRECTORY_ENTRY_IMPORT}
        if imports - {b"kernel32.dll", b"bcrypt.dll"}:
            raise RuntimeError(f"Unexpected imports {imports}")
    raw = path.read_bytes()
    for pin in (b"fc5f704c0ebf4fcb02e186360482f7c9ed4de7c253c847c74e1e0748970d6ed5",
                b"3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba"):
        if pin not in raw:
            raise RuntimeError("Image fingerprint missing")


def run(work, output):
    compiler = shutil.which("cl.exe")
    if not compiler or Path(compiler).parent.name.lower() != "x64":
        raise RuntimeError("Use an MSVC x64 Native Tools prompt")
    if not work.is_dir() or work.is_relative_to(HERE) or any(work.iterdir()):
        raise ValueError("Choose an empty temporary work directory outside the source tree")
    if output and (output.exists() or output.is_symlink() or output.resolve().is_relative_to(work)):
        raise ValueError("Choose a new external destination file")
    env = dict(os.environ, TEMP=str(work), TMP=str(work), AGENT_TEST_TEMP=str(work))
    for key in ("CL", "_CL_", "LINK", "_LINK_"):
        env.pop(key, None)

    def invoke(*args):
        subprocess.run(args, cwd=work, env=env, timeout=40, check=True)

    opts = [compiler, "/nologo", "/std:c++20", "/EHsc", "/W4", "/WX", "/O2", "/MT", "/utf-8"]
    link = ["/link", "bcrypt.lib", "/DYNAMICBASE", "/NXCOMPAT", "/Brepro"]
    invoke(*opts, HERE / "test.cpp", *link)
    state = work / "state"
    state.mkdir()
    files = fixtures(work)
    before = {p: sha(p) for p in files}
    invoke(work / "test.exe")
    if any(sha(p) != value for p, value in before.items()):
        raise RuntimeError("Read-only fixture changed")
    invoke(*opts, HERE / "test_vehicles.cpp", *link)
    invoke(work / "test_vehicles.exe", work / "test-vehicles.dat")
    for channel in ("flags", "taxes", "raid", "mines"):
        invoke(*opts, HERE / f"test_{channel}.cpp", *link)
        invoke(work / f"test_{channel}.exe", work / f"test-{channel}.dat")
        files.extend(work / name for name in (f"test_{channel}.exe", f"test_{channel}.obj", f"test-{channel}.dat"))
    invoke(*opts, "/LD", HERE / "balance.cpp", "/Fe:balance-stock.dll", *link)
    dll = work / "balance-stock.dll"
    check_dll(dll)
    digest = sha(dll)
    if output:
        with dll.open("rb") as source, output.open("xb") as target:
            shutil.copyfileobj(source, target)
            target.flush()
            os.fsync(target.fileno())
        if sha(output) != digest:
            raise RuntimeError("Export readback failed")
        check_dll(output)
    print("balance-stock.dll", digest, "export balance_start")
    files.extend(state / name for name in ("balance-request.txt", "balance-answer.txt",
                                           "vehicle-request.txt", "vehicle-answer.txt",
                                           "flag-request.txt", "flag-answer.txt",
                                           "raid-request.txt", "raid-answer.txt",
                                           "mine-request.txt", "mine-answer.txt",
                                           "vehicle-tax-request.txt", "vehicle-tax-answer.json"))
    files.extend(work / name for name in ("test.exe", "test.obj", "test.lib", "test.exp", "balance.obj",
                                           "balance-stock.lib", "balance-stock.exp", "balance-stock.dll",
                                           "test_vehicles.exe","test_vehicles.obj","test-vehicles.dat"))
    for p in files:
        if not p.exists():
            continue
        if p.resolve() != p or not p.is_file() or p.stat().st_nlink != 1:
            raise RuntimeError("Unexpected test file")
        p.unlink()
    state.rmdir()
    if any(work.iterdir()):
        raise RuntimeError("Unexpected temporary files")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, help="New output DLL outside the temporary directory")
    parser.add_argument("--work", type=Path, default=os.getenv("AGENT_TEST_TEMP"))
    args = parser.parse_args()
    if not args.work:
        parser.error("Provide --work or AGENT_TEST_TEMP")
    run(args.work.resolve(strict=True), args.out)
