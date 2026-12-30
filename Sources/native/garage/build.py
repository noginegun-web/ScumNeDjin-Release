"""Build a garage profile for exactly one server and one UE4SS image."""
from pathlib import Path
import hashlib
import os
import subprocess
import argparse
import re
import shutil

HERE = Path(__file__).resolve().parent
BASE = HERE.parents[2]
STOCK = 'fc5f704c0ebf4fcb02e186360482f7c9ed4de7c253c847c74e1e0748970d6ed5'
R10 = '02ab6afacd5a98c670763237135c8b9151d83670106209037ebf4fe5a0b52183'
TEST_R9 = '3fd55367429f6983022047ec4f77bbf33bb2aad0e5e7c9dcc487b4b9879b4972'
LOADER = '3ffd2d38f907f2960d98c37cd0ec491ec5e34be5a533c9bd6600e789bd28d410'
# The official build requires the separate checked adapter and game-thread handshake.
PUBLIC_UE4SS = '3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba'
# These windows are identical on the two images. Check on disk before
# compiling, in addition to the narrower checks in the loaded process.
LAYOUT = {
    (0x2680000, 0x20000): 'de25e60e544b0d7073ad24b04862dad47e1e28b7b1ce5739b59c06aa3523e396',
    (0x2e50000, 0x10000): '5832924df0dcacdc19633f585b9cfc89646589f4452eb6957dda30969b5f00f9',
}


def verify_image(pe, image, test_r9, source, stock=False):
    expected = STOCK if stock else TEST_R9 if test_r9 else R10
    if image != expected or expected not in source:
        raise ValueError("Wrong SCUMServer image for this garage profile")
    if pe.FILE_HEADER.Machine != 0x8664 or pe.OPTIONAL_HEADER.AddressOfEntryPoint != 0x51bdbfc:
        raise ValueError("Wrong architecture or game thread entry point")
    if stock and (pe.FILE_HEADER.TimeDateStamp != 1796115567 or pe.OPTIONAL_HEADER.SizeOfImage != 134021120):
        raise ValueError("Wrong stock SCUMServer layout")
    for (start, size), checksum in LAYOUT.items():
        if hashlib.sha256(pe.get_data(start, size)).hexdigest() != checksum:
            raise ValueError("Vehicle manager or weak pointer layout mismatch")
    for start, size in [(0x2691050, 0xf9), (0x2692cb0, 0x20a), (0x2e58440, 0x38), (0x2690b3f, 0x21)]:
        if hashlib.sha256(pe.get_data(start, size)).hexdigest() not in source:
            raise ValueError("Garage runtime code witness mismatch")


def verify_profile(binary, test_r9, stock=False):
    expected = STOCK if stock else TEST_R9 if test_r9 else R10
    expected_loader = PUBLIC_UE4SS if stock else LOADER
    if ({p for p in (STOCK, TEST_R9, R10) if p.encode() in binary} != {expected} or
            {p for p in (PUBLIC_UE4SS, LOADER) if p.encode() in binary} != {expected_loader}):
        raise ValueError("Incorrect or mixed garage DLL profile")


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def verify_loader(path, source, *, stock=False):
    fingerprint = digest(path)
    if fingerprint != (PUBLIC_UE4SS if stock else LOADER):
        raise ValueError("loader_mismatch: unqualified UE4SS image")
    if LOADER not in source or PUBLIC_UE4SS not in (HERE/"open_loader/adapter.hpp").read_text("utf-8"):
        raise ValueError("Unexpected R12 loader profile in source")
    import pefile
    with pefile.PE(str(path), fast_load=True) as pe:
        if pe.FILE_HEADER.Machine != 0x8664:
            raise ValueError("UE4SS must be x64")
        pe.parse_data_directories(directories=[0])
        names = {s.name for s in pe.DIRECTORY_ENTRY_EXPORT.symbols if not s.forwarder}
        required = set(re.findall(rb'\(lib,"([^"]+)"\)', source.encode()))
        if len(required) != 9 or not required <= names:
            raise ValueError("loader_mismatch: missing R12 exports")
    if digest(path) != fingerprint:
        raise ValueError("loader_mismatch: file changed during verification")


def export_target(directory, build_dir):
    folder = directory.resolve(strict=True)
    if not folder.is_dir() or folder.is_relative_to(BASE) or folder.is_relative_to(build_dir):
        raise ValueError("Use a separate external export directory")
    target = folder / 'garage.dll'
    if target.exists() or target.is_symlink():
        raise FileExistsError(target)
    return target


def export_verified(source, target, expected):
    # Never overwrite a release, even if a file appeared during compilation.
    with source.open('rb') as src, target.open('xb') as dst:
        shutil.copyfileobj(src, dst)
        dst.flush()
        os.fsync(dst.fileno())
        written = os.fstat(dst.fileno())
    current = target.lstat()
    if (not os.path.samestat(written, current) or current.st_nlink != 1
            or digest(target) != expected):
        raise RuntimeError("Export verification failed")


def main():
    if not __debug__:
        raise RuntimeError("Enable assertions")
    p = argparse.ArgumentParser(allow_abbrev=False)
    mode = p.add_mutually_exclusive_group()
    mode.add_argument("--probe-loader", type=Path, help="Check UE4SS without loading it or building a DLL")
    mode.add_argument("--tests-only", action="store_true", help="Run policy and synthetic SQLite tests without game files")
    p.add_argument("vendor", type=Path, nargs="?")
    p.add_argument("loader", type=Path, nargs="?")
    p.add_argument("image", type=Path, nargs="?")
    profile_group=p.add_mutually_exclusive_group()
    profile_group.add_argument("--test-r9", action="store_true", help="Build only for the verified TEST R9 executable")
    profile_group.add_argument("--stock", action="store_true", help="Use the stock server and official UE4SS 4.0.0")
    p.add_argument("--out", type=Path, default=os.getenv("AGENT_TEST_TEMP"))
    p.add_argument("--export", type=Path, metavar="DIRECTORY",
                   help="Write only garage.dll to a separate existing directory, without overwriting")
    args = p.parse_args()
    source = (HERE/'garage.cpp').read_text('utf8')
    if args.probe_loader or args.tests_only:
        if any((args.vendor, args.loader, args.image, args.test_r9, args.export)):
            p.error("Offline diagnostics cannot build or export the garage DLL")
    elif not all((args.vendor, args.loader, args.image)):
        p.error("A build needs MinHook, UE4SS.dll and SCUMServer.exe")
    if not args.tests_only:
        try:
            verify_loader(args.probe_loader or args.loader, source, stock=args.stock)
        except ValueError as exc:
            p.error(str(exc))
        if args.probe_loader:
            print("Loader fingerprint and exports match. In-game handshake remains mandatory on stock.")
            return
        import pefile
        image = digest(args.image)
        if image != (STOCK if args.stock else TEST_R9 if args.test_r9 else R10):
            p.error("server_mismatch: unqualified SCUMServer image")
        with pefile.PE(str(args.image), fast_load=True) as pe:
            verify_image(pe, image, args.test_r9, source, args.stock)
        print('Checked code ranges on',image,'stock' if args.stock else 'TEST R9' if args.test_r9 else 'R10')
    if not args.out:
        p.error("Supply --out or use AGENT_TEST_TEMP")
    dest = args.out.resolve()
    if not dest.is_dir() or dest.is_relative_to(BASE):
        raise ValueError("Use an external work directory")
    target = export_target(args.export, dest) if args.export else None
    temporary = os.getenv("AGENT_TEST_TEMP") and Path(os.environ["AGENT_TEST_TEMP"]).resolve()==dest
    expected = ['test.obj','test.exe','test_flag_reader.obj','test_flag_reader.exe','flags.dat']
    if not args.tests_only:
        expected += ['garage.obj','garage.dll','garage.lib','garage.exp',
                     'buffer.obj','hook.obj','hde64.obj','trampoline.obj']
    if any(dest.iterdir()):
        raise FileExistsError("Use a new test directory")
    # Use the caller's x64 Native Tools prompt, no machine-specific build helpers.
    env = os.environ.copy()
    compiler = shutil.which('cl.exe')
    if not compiler or Path(compiler).parent.name.lower() != 'x64':
        p.error("Use an MSVC x64 Native Tools prompt with Windows SDK")
    for key in ('CL', '_CL_', 'LINK', '_LINK_'):
        env.pop(key, None)
    env.update(TEMP=str(dest),TMP=str(dest),AGENT_TEST_TEMP=str(dest))

    def run(*cmd):
        subprocess.run(cmd, check=True, cwd=dest, env=env, timeout=90)

    opts = [compiler,'/nologo','/std:c++20','/EHsc','/W4','/WX','/O2','/MT','/utf-8']
    run(*opts,HERE/'test.cpp')
    run(dest/'test.exe')
    run(*opts,HERE/'test_flag_reader.cpp')
    run(dest/'test_flag_reader.exe')
    if not args.tests_only:
        vendor = args.vendor.resolve()
        assert (vendor/'LICENSE.txt').is_file()
        sources = ['buffer','hook','trampoline','hde/hde64']
        run(compiler,'/nologo','/MT','/O2','/c',*(vendor/'src'/(x+'.c') for x in sources))
        profile = ['/DGARAGE_OPEN_UE4SS=1'] if args.stock else ['/DGARAGE_TEST_R9=1'] if args.test_r9 else []
        run(*opts,*profile,'/I'+str(vendor/'include'),'/LD',HERE/'garage.cpp',
            *(Path(x).name+'.obj' for x in sources),
            '/Fe:garage.dll','/link','bcrypt.lib','/DYNAMICBASE','/NXCOMPAT','/Brepro')
        with pefile.PE(str(dest/'garage.dll'),fast_load=True) as pe:
            pe.parse_data_directories(directories=[0])
            exports={b'garage_action',b'garage_init',b'garage_ready',b'garage_sync',b'garage_territory',b'garage_fleet',b'garage_manager'}
            if args.stock:
                exports.add(b'garage_probe')
            assert {s.name for s in pe.DIRECTORY_ENTRY_EXPORT.symbols}==exports
        dll = dest / 'garage.dll'
        verify_profile(dll.read_bytes(), args.test_r9, args.stock)
        checksum = digest(dll)
        print('garage.dll', checksum)
        if target is not None:
            export_verified(dll, target, checksum)
            print('Verified export', target, checksum)
    if temporary:
        for name in expected:
            path = dest/name
            assert path.resolve()==path and path.is_file() and path.stat().st_nlink==1
            path.unlink()


if __name__ == '__main__':
    main()
