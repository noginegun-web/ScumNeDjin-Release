#pragma once
#include "session.hpp"
#include <atomic>
#include <string_view>
#include <windows.h>

namespace open_loader {
inline constexpr std::string_view sha256 =
    "3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba";

namespace detail {
// Compare the active image to the CodeView record in the official DLL.
// The DLL must already be loaded by the host. This code never loads a DLL.
inline constexpr std::array<unsigned char, 24> rsds{
    0x52,0x53,0x44,0x53,0x92,0x98,0x6f,0x85,0x78,0x2f,0x46,0x41,
    0x8b,0xb2,0xd3,0x13,0xe8,0x4b,0x27,0x40,0x01,0x00,0x00,0x00};
inline constexpr DWORD image_bytes = 20791296;

template<class Value>
bool read_image(HMODULE module, DWORD rva, Value& out) noexcept {
    if (rva > image_bytes - sizeof(out)) return false;
    auto address = reinterpret_cast<const unsigned char*>(module) + rva;
    MEMORY_BASIC_INFORMATION region{};
    if (VirtualQuery(address, &region, sizeof(region)) != sizeof(region) ||
        region.AllocationBase != module || region.State != MEM_COMMIT || region.Type != MEM_IMAGE ||
        (region.Protect & (PAGE_GUARD | PAGE_NOACCESS)) ||
        region.RegionSize < sizeof(out) ||
        Address(address) - Address(region.BaseAddress) > region.RegionSize - sizeof(out)) return false;
    std::memcpy(&out, address, sizeof(out));
    return true;
}

inline bool metadata(HMODULE module) noexcept {
    IMAGE_DOS_HEADER dos{};
    IMAGE_NT_HEADERS64 nt{};
    IMAGE_DEBUG_DIRECTORY cv{};
    std::array<unsigned char, 24> identity{};
    if (!module || GetModuleHandleW(L"UE4SS.dll") != module ||
        !read_image(module, 0, dos) || dos.e_magic != IMAGE_DOS_SIGNATURE || dos.e_lfanew != 304 ||
        !read_image(module, static_cast<DWORD>(dos.e_lfanew), nt) || nt.Signature != IMAGE_NT_SIGNATURE ||
        nt.FileHeader.Machine != IMAGE_FILE_MACHINE_AMD64 || nt.FileHeader.TimeDateStamp != 1794448079 ||
        nt.OptionalHeader.Magic != IMAGE_NT_OPTIONAL_HDR64_MAGIC ||
        nt.OptionalHeader.SizeOfImage != image_bytes ||
        nt.OptionalHeader.NumberOfRvaAndSizes <= IMAGE_DIRECTORY_ENTRY_DEBUG) return false;
    const auto& debug = nt.OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_DEBUG];
    return debug.VirtualAddress == 0x11161a0 && debug.Size >= sizeof(cv) &&
           read_image(module, debug.VirtualAddress, cv) && cv.Type == IMAGE_DEBUG_TYPE_CODEVIEW &&
           cv.AddressOfRawData == 0x112a260 && cv.SizeOfData == 122 &&
           read_image(module, cv.AddressOfRawData, identity) && identity == rsds;
}

template<class Fn>
bool bound(HMODULE module, Fn fn, DWORD rva) noexcept {
    if (!fn || std::bit_cast<Address>(fn) != Address(module) + rva) return false;
    MEMORY_BASIC_INFORMATION region{};
    return VirtualQuery(std::bit_cast<const void*>(fn), &region, sizeof(region)) == sizeof(region) &&
           region.AllocationBase == module && region.Type == MEM_IMAGE && region.State == MEM_COMMIT &&
           !(region.Protect & PAGE_GUARD) && (region.Protect & PAGE_EXECUTE_READ);
}

inline Session session;
inline std::atomic<bool> qualified{};
inline std::atomic<DWORD> owner{};
inline bool on_owner() noexcept {
    return qualified.load() && owner.load() == GetCurrentThreadId();
}
}

// Called only by the R12 startup worker, after hash_file(modulePath)
// and Binding::init have checked the file and resolved all nine names.
template<class Api>
bool matches(HMODULE module, std::string_view digest, const Api& api) noexcept {
    using detail::bound;
    const bool ok = digest == sha256 && detail::metadata(module) &&
        bound(module, api.construct, 0xba18d0) && bound(module, api.destroy, 0x244230) &&
        bound(module, api.size, 0xba4070) && bound(module, api.integer, 0xba4b50) &&
        bound(module, api.pop, 0xba3880) && bound(module, api.push, 0xba5bf0) &&
        bound(module, api.wrap, 0x2d4b30) && bound(module, api.weakAssign, 0x218560) &&
        bound(module, api.weakGet, 0xb644f0);
    detail::qualified.store(ok);
    return ok;
}

// All calls below also require the original ready and gameThread checks.
template<class Api>
int check_stack(void* state, Api& lua) noexcept {
    if (!state || !detail::qualified.load()) return 0;
    DWORD unset = 0;
    detail::owner.compare_exchange_strong(unset, GetCurrentThreadId());
    if (!detail::on_owner()) return 0;
    return detail::session.probe(state, lua);
}

inline bool stack_ready() noexcept {
    return detail::on_owner() && detail::session.checked();
}

template<class Api>
bool check_manager(std::uintptr_t observed, std::uint64_t weak, Api& lua) noexcept {
    return stack_ready() && detail::session.bind(observed, weak, lua);
}

template<class Api>
bool permitted(std::uintptr_t observed, Api& lua) noexcept {
    return stack_ready() && detail::session.permits(observed, lua);
}
}
