#pragma once
#include <windows.h>
#include <charconv>
#include <cstdint>
#include <filesystem>
#include <string_view>

namespace consent {
namespace fs=std::filesystem;
constexpr wchar_t mod_name[]=L"MidwayVehicleContainer";
constexpr wchar_t library[]=L"vehicle_container_r1.dll";
#ifdef CONTAINER_BUILD_R10
constexpr std::string_view profile="r10";
constexpr std::string_view agree="I_ACCEPT_CONTAINER_GUARD_R10 ";
#else
constexpr std::string_view profile="stock-fc5f704c";
constexpr std::string_view agree="I_ACCEPT_CONTAINER_GUARD_STOCK_FC5F704C ";
#endif

inline bool loader_path(const fs::path& exe,const fs::path& dll) {
    const auto bin=exe.parent_path();
    return _wcsicmp(dll.c_str(),(bin/L"ue4ss"/L"UE4SS.dll").c_str())==0 ||
           _wcsicmp(dll.c_str(),(bin/L"UE4SS.dll").c_str())==0;
}

// Reject ambiguous installations. Never select another server by the working directory.
inline bool placement(const fs::path& exe,const fs::path& module) {
    const auto bin=exe.parent_path();
    const auto legacy=bin/L"Mods"/mod_name/library;
    const auto nested=bin/L"ue4ss"/L"Mods"/mod_name/library;
    const bool direct=_wcsicmp(module.c_str(),legacy.c_str())==0;
    if (!direct && _wcsicmp(module.c_str(),nested.c_str())) return false;
    std::error_code ec;
    const bool duplicate=fs::exists(direct?nested:legacy,ec);
    return !duplicate && !ec;
}

inline bool allowed(std::string_view text,std::uint64_t creation) {
    if(!text.starts_with(agree)) return false;
    text.remove_prefix(agree.size());
    if(text.ends_with("\r\n")) text.remove_suffix(2);
    else if(text.ends_with('\n')) text.remove_suffix(1);
    if(text.size()!=10) return false;
    std::uint64_t after{};
    const auto last=text.data()+text.size();
    const auto r=std::from_chars(text.data(),last,after);
    return r.ec==std::errc{} && r.ptr==last && after>=1798063080ULL &&
           after<=4102444800ULL && after<creation;
}

inline bool flag(const fs::path& root,std::uint64_t born) {
    struct File {HANDLE h;~File(){if(h!=INVALID_HANDLE_VALUE) CloseHandle(h);}};
    File f{CreateFileW((root/L"guard.flag").c_str(),GENERIC_READ,FILE_SHARE_READ,
                      nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr)};
    if(f.h==INVALID_HANDLE_VALUE || GetFileType(f.h)!=FILE_TYPE_DISK) return false;
    BY_HANDLE_FILE_INFORMATION info{};
    if(!GetFileInformationByHandle(f.h,&info) ||
       (info.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT)) ||
       info.nNumberOfLinks!=1 || info.nFileSizeHigh || info.nFileSizeLow>64) return false;
    const auto timestamp=(std::uint64_t{info.ftLastWriteTime.dwHighDateTime}<<32)|
                        info.ftLastWriteTime.dwLowDateTime;
    if(timestamp<=116444736000000000ULL ||
       (timestamp-116444736000000000ULL)/10000000ULL>=born) return false;
    char data[64]{};
    DWORD count{};
    return ReadFile(f.h,data,sizeof(data),&count,nullptr) && count==info.nFileSizeLow &&
           allowed({data,count},born);
}
}
