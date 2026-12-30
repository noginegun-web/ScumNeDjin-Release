"""Build and check the self-hosted Windows x64 base loot module."""
from pathlib import Path
import argparse
import hashlib
import os
import re
import struct
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
SERVER = "fc5f704c0ebf4fcb02e186360482f7c9ed4de7c253c847c74e1e0748970d6ed5"
LOADER = "3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba"
FLOOR = 0x1ddf740
SITES = {
    FLOOR: (107, "901379ab49aec4d72804ab94c1dbf9008f0344d7231a37803cf54de189eb3255"),
    0x1e06b00: (429, "f26082fb006c6560ed1d90201b375c1d0651bc494283ca084508fe75eff2abaa"),
    0x1e078a0: (691, "1a15f85d544e949b9aea86c2fb8db50e5ce78ef7e73c28ca7bbd9018119e5364"),
    0x1ddea80: (42, "87808265d9580495ee9e51c86d68590d2119593d08d8749df1391e6e02fbfe11"),
}
TESTS = ["base_loot_"+s+"_tests" for s in ("floor_contract", "metadata", "metadata_adapter", "local_query")]


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def exports(path):
    import pefile
    with pefile.PE(str(path), fast_load=True) as pe:
        require(pe.FILE_HEADER.Machine == 0x8664, "Expected x64 module")
        pe.parse_data_directories(directories=[0])
        return {s.name.decode() for s in pe.DIRECTORY_ENTRY_EXPORT.symbols if s.name}


def qualify(server, loader):
    import pefile
    require(digest(server)==SERVER and digest(loader)==LOADER, "Unsupported server or UE4SS image")
    api = exports(loader)
    code = (HERE / "stock.cpp").read_text("utf8")
    require(all(v in code for v in (SERVER, LOADER, SITES[FLOOR][1], hex(FLOOR))), "Check build profile")
    required = set(re.findall(r'"(\?[^"]+@@[^"]*)"', code+(HERE/"base_loot_metadata_adapter.hpp").read_text("utf8")))
    require(len(required)==29 and required<=api, "Missing UE4SS exports")
    with pefile.PE(str(server), fast_load=True) as pe:
        pdata = next(s for s in pe.sections if s.Name.startswith(b".pdata"))
        spans = {a:b-a for a,b,_ in struct.iter_unpack("<III",pdata.get_data()[:pdata.Misc_VirtualSize//12*12])}
        for address, (size, checksum) in SITES.items():
            require(spans.get(address)==size and hashlib.sha256(pe.get_data(address,size)).hexdigest()==checksum,
                    "Unexpected game function")
        body = pe.get_data(FLOOR,107)
        for offset, target in zip((52,62,79),list(SITES)[1:],strict=True):
            require(body[offset-1]==0xe8 and FLOOR+offset+4+struct.unpack_from("<i",body,offset)[0]==target,
                    "Changed game call")
    print("Verified server image, four functions, three calls and 29 UE4SS exports")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tests-only", action="store_true")
    for option in ("server","loader","out"):
        parser.add_argument("--"+option,type=Path)
    args = parser.parse_args()
    require(os.name=="nt" and struct.calcsize("P")==8,"Run on Windows x64")
    if not args.tests_only:
        require(args.out and args.server and args.loader and not args.out.exists(), "Use --server, --loader and a new --out")
        qualify(args.server, args.loader)
    with tempfile.TemporaryDirectory(dir=os.environ.get("AGENT_TEST_TEMP")) as folder:
        scratch=Path(folder)
        for name in [*TESTS, "stock"]:
            dll=name=="stock"
            # /MD shares the C++ runtime used by the loader's string results.
            # This adapter uses no RTTI. Avoid path-dependent anonymous class names in the PE.
            args_cl=["cl","/nologo","/utf-8","/O2","/Brepro","/GR-","/MD","/EHsc","/std:c++20",HERE/(name+".cpp")]
            if dll:
                args_cl+=["/LD","bcrypt.lib","/Fe:loot-stock.dll"]
            subprocess.run([*args_cl,"/link","/INCREMENTAL:NO","/Brepro"],cwd=scratch,check=True)
            if not dll:
                subprocess.run([scratch/(name+".exe")],cwd=scratch,check=True)
        result=scratch/"loot-stock.dll"
        require(exports(result)=={"loot_start","loot_execute"},"Unexpected native entry points")
        if not args.tests_only:
            with args.out.open("xb") as target:
                target.write(result.read_bytes())
        print("loot-stock.dll",digest(result))


if __name__=="__main__":
    main()
