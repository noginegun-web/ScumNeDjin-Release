"""MSVC x64 developer prompt. Verify the pinned offline image and build outside this repository."""
import argparse
import hashlib
from pathlib import Path
import struct
import subprocess
import shutil
import os
import json
import tempfile

HERE = Path(__file__).resolve().parent
STOCK = 'fc5f704c0ebf4fcb02e186360482f7c9ed4de7c253c847c74e1e0748970d6ed5'
R10 = '02ab6afacd5a98c670763237135c8b9151d83670106209037ebf4fe5a0b52183'
LOADER = '3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba'
sha = lambda b: hashlib.sha256(b).hexdigest()


def verify(exe, r10=False):
    if not __debug__:
        raise RuntimeError("Image checks require enabled assertions")
    expected = R10 if r10 else STOCK
    profile = "R10" if r10 else "stock-fc5f704c"
    with exe.open('rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != expected:
            raise ValueError(f'unsupported image: exact {profile} executable required')
        f.seek(0)
        head = f.read(4096)
        pe = struct.unpack_from('<I', head, 60)[0]
        assert head[pe:pe+6] == b'PE\0\0\x64\x86'
        count, stamp = struct.unpack_from('<HI', head, pe+6)
        assert head[:2] == b'MZ' and stamp == 1796115567
        assert struct.unpack_from('<H', head, pe+24)[0] == 0x20b
        assert struct.unpack_from('<I', head, pe+40)[0] == 0x51bdbfc
        assert struct.unpack_from('<I', head, pe+80)[0] == (138752000 if r10 else 134021120)
        offset = pe+24+struct.unpack_from('<H', head, pe+20)[0]
        sections = [struct.unpack_from('<8s4I', head, offset+40*j) for j in range(count)]
        def block(at, n):
            section, = [v for v in sections if v[2] <= at and at+n <= v[2]+v[3]]
            assert section[0].rstrip(b'\0') == b'.text' and at+n <= section[2]+section[1]
            assert struct.unpack_from('<I', head, offset+40*sections.index(section)+36)[0] & 0x20000020 == 0x20000020
            f.seek(section[4]+at-section[2])
            return f.read(n)
        src = (HERE/'guard.cpp').read_text('utf8')
        for label, digest in [('game_r10' if r10 else 'game', expected), ('helper', sha(block(0x921980, 0x154))),
                              ('end_play', sha(block(0x26a87e0, 0x238)))]:
            assert f'char {label}[]="{digest}"' in src
        call = block(0x26a8844, 5)
        assert call[0] == 0xe8 and 0x26a8849+struct.unpack_from('<i', call, 1)[0] == 0x921980
        assert sha(block(0x92199d, 3)).startswith('dd89ccf4a451')
        print(profile, 'verified, both code ranges and cleanup call match', flush=True)


def verify_loader(path):
    with path.open('rb') as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != LOADER:
            raise ValueError("Expected the pinned UE4SS 4.0.0 runtime")


def verify_binary(data, r10):
    selected, other = (R10, STOCK) if r10 else (STOCK, R10)
    stock_consent = b"I_ACCEPT_CONTAINER_GUARD_STOCK_FC5F704C "
    r10_consent = b"I_ACCEPT_CONTAINER_GUARD_R10 "
    consent, forbidden = (r10_consent, stock_consent) if r10 else (stock_consent, r10_consent)
    if (selected.encode() not in data or other.encode() in data or LOADER.encode() not in data
            or consent not in data or forbidden in data):
        raise ValueError("Wrong or mixed container guard profile")


def validate_vendor(folder):
    lock = json.loads((HERE / "minhook.lock.json").read_text("utf8"))
    if lock["commit"] != "c3fcafdc10146beb5919319d0683e44e3c30d537" or len(lock["sha256"]) != 14:
        raise ValueError("unexpected MinHook source lock")
    for name, known in lock["sha256"].items():
        path = (folder / name).resolve(strict=True)
        if not path.is_relative_to(folder) or sha(path.read_bytes()) != known:
            raise ValueError(f"unverified MinHook source: {name}")
    print("MinHook v1.3.4 headers, sources and license verified", flush=True)


def build(vendor, scratch, output, r10):
    def run(*cmd):
        subprocess.run(cmd, check=True, cwd=scratch,
                       env=dict(os.environ, TEMP=str(scratch), TMP=str(scratch)))
    sources = ["buffer", "hook", "trampoline", "hde/hde64"]
    run("cl.exe", "/nologo", "/MT", "/O2", "/c", *(vendor/"src"/(x+".c") for x in sources))
    objects = [scratch/(Path(x).name+".obj") for x in sources]
    common = ["cl.exe", "/nologo", "/std:c++20", "/EHsc", "/W4", "/WX", "/O2", "/MT", "/utf-8",
              "/I"+str(vendor/"include")]
    if r10:
        common.append("/DCONTAINER_BUILD_R10=1")
    run(*common, HERE/"test.cpp", *objects, "/link", "bcrypt.lib")
    run(scratch/"test.exe")
    dll = scratch/"vehicle_container_r1.dll"
    run(*common, "/LD", HERE/"guard.cpp", *objects, "/Fe:"+str(dll), "/link",
        "bcrypt.lib", "/DYNAMICBASE", "/NXCOMPAT", "/Brepro")
    verify_binary(dll.read_bytes(), r10)
    run(*common, "/wd4191", HERE/"test_loader.cpp")
    for mods in ("Mods", "ue4ss/Mods"):
        # The loader runs in an unrelated test process and must decline to arm.
        lib = scratch/mods/"MidwayVehicleContainer"/dll.name
        shutil.copyfile(dll, lib)
        run(scratch/"test_loader.exe", lib)
        lib.unlink()
    print("Tested DLL:", dll.stat().st_size, sha(dll.read_bytes()), flush=True)
    if output is None:
        print("Offline tests only. No deployable files retained.")
        return
    output.mkdir(parents=True, exist_ok=False)
    (output/"scripts").mkdir()
    shutil.copyfile(dll, output/dll.name)
    shutil.copyfile(HERE/"main.lua", output/"scripts"/"main.lua")
    shutil.copyfile(vendor/"LICENSE.txt", output/"LICENSE-MINHOOK.txt")
    shutil.copyfile(HERE/"README.md", output/"README.md")
    print("Unarmed mod prepared. No enabled.txt or guard.flag generated.")


def main():
    if not __debug__:
        raise RuntimeError("Assertions required")
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--vendor", type=Path, required=True)
    p.add_argument("--exe", type=Path)
    p.add_argument("--loader", type=Path)
    p.add_argument("--r10", action="store_true", help="explicit legacy build, incompatible with stock")
    p.add_argument("--out", type=Path)
    p.add_argument("--self-test", action="store_true")
    p.add_argument("--reject-image", type=Path, help="known unsupported image for a negative test")
    args = p.parse_args()
    vendor = args.vendor.resolve(strict=True)
    validate_vendor(vendor)
    output = None
    if args.self_test:
        if args.out or args.exe or args.loader:
            p.error("--self-test cannot write a mod or accept a release image")
        if args.reject_image:
            try:
                verify(args.reject_image, args.r10)
            except ValueError as exc:
                if not str(exc).startswith("unsupported image:"):
                    raise
                print("Correctly rejected incompatible image", flush=True)
            else:
                raise RuntimeError("Expected an incompatible image")
    else:
        if not args.exe or not args.loader or not args.out or not args.out.is_absolute() or args.reject_image:
            p.error("use --exe, --loader and an absolute --out for a verified build")
        verify(args.exe, args.r10)
        verify_loader(args.loader)
        output = args.out.resolve()
        if output.is_relative_to(HERE.parents[2]) or output.exists() or args.out.is_symlink():
            raise ValueError("use a new folder outside the project")
    temp = Path(os.environ.get("AGENT_TEST_TEMP") or tempfile.gettempdir()).resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="container-", dir=temp) as path:
        scratch = Path(path).resolve(strict=True)
        if scratch.parent != temp:
            raise RuntimeError("unexpected build location")
        build(vendor, scratch, output, args.r10)


if __name__ == "__main__":
    main()
