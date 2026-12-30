#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <fstream>
#include <string_view>
#include "cleanup.hpp"
#include "hash_identity.hpp"
#include "consent.hpp"

namespace guard {
namespace fs=std::filesystem;
using namespace container_cleanup;
using namespace activation_guard::identity;
#ifdef CONTAINER_BUILD_R10
constexpr char game_r10[]="02ab6afacd5a98c670763237135c8b9151d83670106209037ebf4fe5a0b52183";
constexpr auto& selected_image=game_r10;
#else
constexpr char game[]="fc5f704c0ebf4fcb02e186360482f7c9ed4de7c253c847c74e1e0748970d6ed5";
constexpr auto& selected_image=game;
#endif
constexpr char open_loader[]="3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba";
constexpr char helper[]="4bd9d0dbafbd338e60a6d387ef5e25df4118bea09707b97a5b1de79f904a16cb";
constexpr char end_play[]="b68ee443933f4f5e92f075127f4f00c001f614509b128ea15b29ec1d9fed9b8d";
fs::path root;
std::uint64_t born{};
std::atomic<bool> started{};
bool flag() { return consent::flag(root,born); }
bool loader_ok(const fs::path& exe) {
    const auto loaded=GetModuleHandleW(L"UE4SS.dll");
    if (!loaded) return false;
    wchar_t file[32768]{};
    const auto len=GetModuleFileNameW(loaded,file,32768);
    if (!len || len>=32768) return false;
    const auto path=fs::path(file);
    if (!consent::loader_path(exe,path)) return false;
    const auto loader=hash_file(path);
    return loader.ok() && loader.sha==open_loader;
}
bool matches(Address base,Address rva,ULONG size,std::string_view expected) {
    auto* p=reinterpret_cast<const void*>(base+rva);
    MEMORY_BASIC_INFORMATION m{};
    if (VirtualQuery(p,&m,sizeof(m))!=sizeof(m) ||
        reinterpret_cast<Address>(m.AllocationBase)!=base ||
        m.State!=MEM_COMMIT || m.Type!=MEM_IMAGE ||
        (m.Protect&(PAGE_GUARD|PAGE_NOACCESS)) ||
        !(m.Protect&(PAGE_EXECUTE_READ|PAGE_EXECUTE_READWRITE|PAGE_EXECUTE_WRITECOPY)) ||
        base+rva+size>reinterpret_cast<Address>(m.BaseAddress)+m.RegionSize) return false;
    const auto h=hash_memory(p,size);
    return h.ok() && h.sha==expected;
}
void publish(const char* phase) noexcept {
    try {
        const auto tmp=root/L"status-r1.tmp", dest=root/L"status-r1.json";
        std::ofstream s(tmp,std::ios::trunc);
        const auto absent=skipped.load(), total=checked.load();
        s<<"{\"revision\":\"vehicle-container-community-r2\",\"profile\":\""<<consent::profile<<"\""
         <<",\"pid\":"<<GetCurrentProcessId()<<",\"creation\":"<<born
         <<",\"phase\":\""<<phase<<"\",\"enabled\":"<<(enabled.load()?"true":"false")
         <<",\"checked\":"<<total<<",\"missing\":"<<absent
         <<",\"uptimeMs\":"<<GetTickCount64()<<"}";
        s.close();
        if (s) MoveFileExW(tmp.c_str(),dest.c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH);
    } catch (...) {}
}
const char* attach(const fs::path& exe) {
    if (_wcsicmp(exe.filename().c_str(),L"SCUMServer.exe")) return "wrong_process";
    FILETIME creation{},exit_time{},kernel{},user{};
    if (!GetProcessTimes(GetCurrentProcess(),&creation,&exit_time,&kernel,&user)) return "no_creation";
    const auto ticks=(std::uint64_t{creation.dwHighDateTime}<<32)|creation.dwLowDateTime;
    if (ticks<=116444736000000000ULL) return "clock_error";
    born=(ticks-116444736000000000ULL)/10000000ULL;
    if (!flag()) return "not_armed";
    const auto disk=hash_file(exe);
    if (!disk.ok() || disk.sha!=selected_image) return "game_mismatch";
    if (!loader_ok(exe)) return "loader_mismatch";
    const auto base=reinterpret_cast<Address>(GetModuleHandleW(nullptr));
    if (!base || !matches(base,end_play_rva,0x238,end_play) ||
        !matches(base,remove_rva,0x154,helper)) return "code_mismatch";
    if (!flag()) return "disarmed";
    return install(reinterpret_cast<void*>(base+remove_rva),base+return_rva);
}
DWORD WINAPI worker(void* module) noexcept {
    try {
        wchar_t name[32768]{};
        const auto n=GetModuleFileNameW(nullptr,name,32768);
        if (!n || n>=32768) return 0;
        const fs::path exe(name);
        const auto m=GetModuleFileNameW(static_cast<HMODULE>(module),name,32768);
        if (!m || m>=32768) return 0;
        const fs::path dll(name);
        if (!consent::placement(exe,dll)) return 0;
        root=dll.parent_path();
        const char* state=attach(exe);
        publish(state);
        if (!enabled.load()) return 0;
        // Only the background thread accesses the disk. Disabling is one-way.
        for (;;) {
            Sleep(10000);
            if (!flag()) { enabled=false; publish("bypass"); return 0; }
            publish("active");
        }
    } catch (...) {
        enabled=false;
        if (!root.empty()) publish("worker_error");
    }
    return 0;
}
}
#ifndef MIDWAY_CONTAINER_TEST
extern "C" __declspec(dllexport) int vehicle_container_init(void*) {
    if (guard::started.exchange(true)) return 0;
    HMODULE self{};
    if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_PIN,
        reinterpret_cast<LPCWSTR>(&vehicle_container_init),&self)) return 0;
    auto t=CreateThread(nullptr,0,guard::worker,self,0,nullptr);
    if (t) CloseHandle(t);
    return 0;
}
#endif
