"""Verify the UE4SS v4.0.0 developer ZIP against a public DLL, offline.

The archive must be the exact official zDEV-UE4SS_v4.0.0.zip. No extraction,
execution, symbol server or private Unreal headers are needed.
"""
import argparse
import hashlib
from pathlib import Path
import re
import struct
import zipfile

import pefile

HERE = Path(__file__).resolve().parent
DEV_DIGEST = "02401c207b8fecfa0f38e8bf4df1d83ee87d7e190af2f02ca5d4bc7cd7c2ef8c"
DLL_DIGEST = "3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba"
RSDS = bytes.fromhex("5253445392986f85782f46418bb2d313e84b274001000000")
LAYOUT = {
    b"RC::Unreal::FWeakObjectPtr": (8, {b"ObjectIndex": 0, b"ObjectSerialNumber": 4}),
    b"RC::LuaMadeSimple::Lua": (168, {
        b"m_lua_state": 0, b"m_post_function_process_callbacks": 8, b"m_working_metatable_name": 32,
        b"m_num_tables_being_iterated": 48, b"m_working_metamethods": 56, b"m_registry": 160,
    }),
}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def word(data, at):
    return struct.unpack_from("<H", data, at)[0]


def dword(data, at):
    return struct.unpack_from("<I", data, at)[0]


def check_pdb(data):
    # Only MSF 7.00 in the hash-pinned developer package is supported.
    require(data.startswith(b"Microsoft C/C++ MSF 7.00"), "Unsupported PDB format")
    block_size = dword(data, 32)

    def pages(length):
        return (length + block_size - 1) // block_size

    def blocks(table, at, length):
        ids = struct.unpack_from(f"<{pages(length)}I", table, at)
        return b"".join(data[i*block_size:(i+1)*block_size] for i in ids)[:length]

    directory = blocks(data, block_size * dword(data, 52), dword(data, 44))
    sizes = struct.unpack_from(f"<{dword(directory, 0)}I", directory, 4)

    def stream(index):
        before = sum(pages(n) for n in sizes[:index] if n != 0xffffffff)
        return blocks(directory, 4 + 4 * (len(sizes) + before), sizes[index])

    info = stream(1)
    require(b"RSDS" + info[12:28] + info[8:12] == RSDS, "PDB GUID or age mismatch")
    types = stream(2)
    pos, index = dword(types, 4), dword(types, 8)
    end = pos + dword(types, 16)
    records, found = {}, set()
    while pos < end:
        records[index] = pos
        length, kind = struct.unpack_from("<HH", types, pos)
        if kind in (0x1504, 0x1505) and not word(types, pos + 6) & 0x80:
            # LF_CLASS/LF_STRUCTURE with immediate size, excluding forward declarations.
            name = types[pos+22:types.index(b"\0", pos+22)]
            if name in LAYOUT:
                size, expected = LAYOUT[name]
                require(word(types, pos+20) == size, "Type size mismatch")
                fields = records[dword(types, pos+8)]
                require(word(types, fields+2) == 0x1203, "Missing LF_FIELDLIST")
                body = types[fields+4:fields+2+word(types, fields)]
                members = {}
                for member in re.finditer(rb"\x0d\x15..(.{4})(..)([a-zA-Z_]\w*)\x00", body, re.S):
                    members[member[3]] = word(member[2], 0)
                    if name.endswith(b"FWeakObjectPtr"):
                        require(dword(member[1], 0) == 0x74, "Weak field is not signed int32")
                require(members == expected, "Field layout mismatch")
                found.add(name)
        pos += 2 + length
        index += 1
    require(pos == end and found == LAYOUT.keys(), "Incomplete PDB disclosure")


def check_image(dll):
    header = (HERE / "adapter.hpp").read_text("utf8")
    binding = (HERE.parent / "garage.cpp").read_text("utf8")
    require(DLL_DIGEST in header, "Adapter fingerprint mismatch")
    expected = dict(re.findall(r"bound\(module, api\.(\w+), (0x[\da-f]+)\)", header))
    names = dict(re.findall(r'(\w+)\s*=\s*symbol<[^>]+>\(lib,"([^"]+)"\)', binding))
    require(len(names) == 9 and expected.keys() == names.keys(), "Binding and adapter disagree")
    with pefile.PE(data=dll, fast_load=True) as image:
        image.parse_data_directories(directories=[0, 6])
        require(image.FILE_HEADER.Machine == 0x8664 and image.FILE_HEADER.TimeDateStamp == 1794448079
                and image.DOS_HEADER.e_lfanew == 304 and image.OPTIONAL_HEADER.SizeOfImage == 20791296
                and image.OPTIONAL_HEADER.DATA_DIRECTORY[6].VirtualAddress == 0x11161a0,
                "Unexpected PE profile")
        cv = image.DIRECTORY_ENTRY_DEBUG[0].struct
        require(cv.Type == 2 and cv.AddressOfRawData == 0x112a260 and cv.SizeOfData == 122
                and image.get_data(cv.AddressOfRawData, len(RSDS)) == RSDS, "CodeView record mismatch")
        exports = {item.name: item.address for item in image.DIRECTORY_ENTRY_EXPORT.symbols if not item.forwarder}
        for field, name in names.items():
            require(exports.get(name.encode("ascii")) == int(expected[field], 16), "Unexpected export " + field)


def verify(archive, loader):
    require(hashlib.file_digest(archive, "sha256").hexdigest() == DEV_DIGEST, "Wrong developer ZIP")
    archive.seek(0)
    with loader.open("rb") as f:
        require(hashlib.file_digest(f, "sha256").hexdigest() == DLL_DIGEST, "Wrong public DLL")
    with zipfile.ZipFile(archive) as package:
        def part(name):
            entries = [p for p in package.namelist() if p.lower().endswith("/" + name)]
            require(len(entries) == 1, "Missing or ambiguous package member")
            return package.read(entries[0])

        dll = part("ue4ss.dll")
        require(hashlib.sha256(dll).hexdigest() == DLL_DIGEST, "Developer and public DLL differ")
        check_image(dll)
        del dll
        check_pdb(part("ue4ss.pdb"))
    print("UE4SS 4.0.0: SHA-256, RSDS, 9 exports, Lua 168 bytes and weak reference 8 bytes verified")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("loader", type=Path)
    args = parser.parse_args()
    with args.archive.open("rb") as bundle:
        verify(bundle, args.loader)
