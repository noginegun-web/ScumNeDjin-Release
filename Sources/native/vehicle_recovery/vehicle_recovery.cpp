// Exact-build recovery. Existing entity/spawner only; no SQL mutations,
// no SpawnVehicle calls and no disk-executable changes.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <bcrypt.h>
#include <intrin.h>
#include <atomic>
#include <array>
#include <cstdint>
#include <cstring>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <map>
#include <mutex>
#include <sstream>
#include <string>
#include <vector>
#include "MinHook.h"
#include "vehicle_profile.h"
#include "recovery_policy.h"
#include <psapi.h>
#include "activation.h"
namespace {
using U=std::uintptr_t;using Id=std::uint64_t;namespace fs=std::filesystem;
namespace vp=vehicle_profile;
U image{};std::atomic<DWORD> game_thread{};std::atomic<bool> initialized{};
using Pair=std::uint8_t(__fastcall*)(U,U);
using VoidPair=void(__fastcall*)(U,U);
using Manager=void(__fastcall*)(U);
using Remove=void(__fastcall*)(U,U,U);
using Callback=std::uint8_t(__fastcall*)(U,U,U);
using Destroy=std::uint64_t(__fastcall*)(U,U);
Pair original_begin{},original_spawn{},original_load{};
VoidPair original_save{};Manager original_manager{};Remove original_remove{};
Callback original_callback{};Destroy original_destroy{};
struct Record {recovery::Attempt policy;U manager{},spawner{};bool asset_wait{};int completed{},requested{};};
struct Retired {U actor{};Id weak{},entity{};};
std::map<Id,Record> records;
std::vector<Retired> retired;
thread_local U in_spawn{},cleaning{};
thread_local Id spawn_id{};
thread_local bool spawn_cancelled{};
std::atomic<unsigned long long> tick_count{},dropped{};
std::atomic<unsigned long long> successful_spawns_observed{};
std::atomic<std::size_t> retained_count{},retired_count{};
// Only counters leave the game thread. No object addresses, player or vehicle
// identifiers are written to the local status file.
std::array<const char*,8192> events{};
std::mutex event_mutex;
std::size_t used{};
void emit(const char* kind){
    std::lock_guard lock(event_mutex);
    if(used<events.size())events[used++]=kind;else ++dropped;
}
template<class T>T rd(U p){T out{};__try{out=*reinterpret_cast<const T*>(p);}__except(EXCEPTION_EXECUTE_HANDLER){}return out;}
Id entity(U spawner){auto ref=rd<U>(spawner+0x18);return ref&&rd<int>(ref+8)>0?rd<Id>(rd<U>(spawner+0x10)+0xd8):0;}
Id actor_entity(U actor){auto ref=rd<U>(actor+0x678);return ref&&rd<int>(ref+8)>0?rd<Id>(rd<U>(actor+0x670)+0xd8):0;}
U actor(U spawner){return reinterpret_cast<U(__fastcall*)(U)>(image+vp::weak_get)(spawner+0x38);}
Id weak(U object){Id w{};reinterpret_cast<void(__fastcall*)(Id*,U)>(image+vp::weak_set)(&w,object);return w;}
bool eligible(Id id){return id!=0;}
bool gt(){return game_thread.load()==GetCurrentThreadId();}
bool retired_identity(const Retired& r){
    // Exact build's FWeakObjectPtr resolver, without PendingKill/Unreachable
    // filtering. Keep callbacks protected until the UObject slot is recycled.
    const auto index=static_cast<std::int32_t>(r.weak);
    const auto serial=static_cast<std::uint32_t>(r.weak>>32);
    if(index<0||!serial||index>=rd<int>(image+vehicle_profile::object_count))return false;
    auto chunks=rd<U>(image+vehicle_profile::object_chunks);
    auto chunk=rd<U>(chunks+std::size_t(index>>16)*8);
    auto item=chunk+std::size_t(index&65535)*24;
    return chunk&&rd<U>(item)==r.actor&&rd<std::uint32_t>(item+16)==serial;
}
void prune_retired(){
    static std::size_t cursor=0;
    for(unsigned n=0;n<32&&!retired.empty();++n){
        if(cursor>=retired.size())cursor=0;
        if(retired_identity(retired[cursor]))++cursor;
        else {retired[cursor]=retired.back();retired.pop_back();}
    }
}
void failed(U manager,U spawner,Id id,const char* reason){
    auto& r=records[id];r.manager=manager;r.spawner=spawner;r.policy.id=id;r.policy.failed(GetTickCount64());
    emit(reason);
}
std::uint8_t __fastcall begin_hook(U manager,U spawner){
    const auto id=entity(spawner);
    const auto result=original_begin(manager,spawner);
    if(!result||(gt()&&records.contains(id)))emit("begin");
    if(gt()&&eligible(id)&&!result){failed(manager,spawner,id,"begin_retained");return 1;}
    return result;
}
std::uint8_t __fastcall load_hook(U object,U save){
    const auto result=original_load(object,save);
    if(!result&&gt()&&spawn_id){
        emit("load_failed");
    }
    return result;
}
std::uint64_t __fastcall destroy_hook(U object,U reason){
    // Both stock failure paths share a single destruction call.
    auto caller=reinterpret_cast<U>(_ReturnAddress())-image;
    if(gt()&&in_spawn&&eligible(spawn_id)&&caller==vp::failed_return){
        auto id=actor_entity(object);
        const Retired candidate{object,id==spawn_id?weak(object):0,id};
        if(id==spawn_id&&retired_identity(candidate)){retired.push_back(candidate);emit("failed_actor_retired");}
        else emit("failed_actor_identity_mismatch");
    }
    return original_destroy(object,reason);
}
std::uint8_t __fastcall callback_hook(U manager,U object,U reason){
    // The same native function is also used by explicit removal. Only the
    // reflected OnVehicleActorDestroyed caller may consume a retirement.
    const auto caller=reinterpret_cast<U>(_ReturnAddress())-image;
    if(gt()&&object&&!retired.empty()&&caller==vp::callback_return){
        const auto w=weak(object);
        for(const auto& r:retired)if(r.actor==object&&r.weak==w&&actor_entity(object)==r.entity){
            emit("failed_actor_callback_filtered");return 1;
        }
    }
    return original_callback(manager,object,reason);
}
void __fastcall remove_hook(U manager,U spawner,U reason){
    const auto id=entity(spawner);
    if(gt()&&in_spawn==spawner)spawn_cancelled=true;
    if(gt()){auto it=records.find(id);if(it!=records.end()){it->second.policy.cancel();emit("explicit_removal_allowed");records.erase(it);}}
    original_remove(manager,spawner,reason);
}
void __fastcall save_hook(U manager,U spawner){
    if(gt()&&cleaning==spawner){emit("retry_cleanup_save_suppressed");return;}
    original_save(manager,spawner);
}
std::uint8_t __fastcall spawn_hook(U manager,U spawner){
    const auto id=entity(spawner);
    if(gt()&&eligible(id)){
        auto it=records.find(id);
        if(it!=records.end()&&it->second.manager==manager&&it->second.spawner==spawner&&it->second.policy.waiting)return 2;
    }
    const auto previous=in_spawn;const auto previous_id=spawn_id;const auto previous_cancelled=spawn_cancelled;
    in_spawn=spawner;spawn_id=id;spawn_cancelled=false;
    const auto result=original_spawn(manager,spawner);
    if(!result&&gt()&&id&&++successful_spawns_observed<=2048){
        // Bounded success witnesses for existing spawns, including initial
        // restoration. The existing exact-build weak resolver is read-only.
        const auto current=actor(spawner);
        emit(current&&actor_entity(current)==id?"spawn_succeeded":"spawn_identity_unconfirmed");
    }
    const bool cancelled=spawn_cancelled;
    in_spawn=previous;spawn_id=previous_id;spawn_cancelled=previous_cancelled;
    if(result!=2&&(result!=0||(gt()&&records.contains(id))))emit("spawn_result");
    if(gt()&&eligible(id)&&!cancelled){
        if(result!=0&&result!=2){failed(manager,spawner,id,"spawn_retained");return 2;}
        if(!result){auto it=records.find(id);if(it!=records.end()){
            const auto object=actor(spawner);
            emit(object&&actor_entity(object)==id?"same_entity_loaded":"load_identity_unconfirmed");
            records.erase(it);
        }}
    }
    return result;
}
U find_spawner(U manager,Id id);
void retry_one(U manager){
    const auto now=GetTickCount64();
    for(auto& [id,r]:records){
        if(r.manager!=manager||!r.policy.waiting||now<r.policy.due)continue;
        // Resolve through the engine-owned live weak queue each time. The stored
        // address alone is never sufficient to authorize a call after a frame.
        auto array=rd<U>(manager+0x620);auto count=rd<int>(manager+0x628);bool found=false;
        if(count<0||count>100000){emit("invalid_queue_shape");return;}
        for(int n=0;n<count;++n){const auto p=array+std::size_t(n)*16;
            auto ref=rd<U>(p+8);if(!ref||rd<int>(ref+8)<=0)continue;
            auto object=rd<U>(p);if(object==r.spawner&&entity(object)==id){found=true;break;}
        }
        if(!found||find_spawner(manager,id)!=r.spawner){
            emit("queue_identity_lost");r.policy.due=now+300000;return;
        }
        if(r.asset_wait && (entity(r.spawner)!=id || actor(r.spawner) ||
            !recovery::stranded(rd<unsigned char>(r.spawner+0x6c),rd<U>(r.spawner+0x70)!=0,
                rd<int>(r.spawner+0x88),rd<int>(r.spawner+0x90)) ||
            rd<int>(r.spawner+0x88)!=r.completed || rd<int>(r.spawner+0x90)!=r.requested)){
            emit("asset_wait_progress_resumed");records.erase(id);return;
        }
        if(!r.policy.retry(now,true,actor(r.spawner)==0)){r.policy.due=now+300000;emit("retry_live_actor_blocked");return;}
        const Id expected_id=id;
        const U expected_spawner=r.spawner;
        cleaning=expected_spawner;
        reinterpret_cast<VoidPair>(image+vp::cleanup)(manager,expected_spawner);
        cleaning=0;
        // The game can dispatch removal synchronously. Do not retain a map
        // reference across the cleanup callback or resurrect a cancelled job.
        auto current=records.find(expected_id);
        if(current==records.end())return;
        auto& pending=current->second;
        if(pending.manager!=manager||pending.spawner!=expected_spawner||
           find_spawner(manager,expected_id)!=expected_spawner||
           !pending.policy.retry(now,true,actor(expected_spawner)==0))return;
        if(rd<U>(expected_spawner+0x70)||rd<int>(expected_spawner+0x88)||rd<int>(expected_spawner+0x90)){
            emit("retry_cleanup_incomplete");pending.policy.due=now+300000;return;
        }
        pending.asset_wait=false;pending.policy.queued();
        reinterpret_cast<VoidPair>(image+vp::queue)(manager,expected_spawner);
        emit("same_spawner_requeued");return;
    }
}
U find_spawner(U manager,Id id){
    // The manager must still map this ID to the same live spawner.
    auto slots=rd<int>(manager+0x698),free=rd<int>(manager+0x6c4),buckets=rd<int>(manager+0x6d8);
    if(free<0||slots<=free||slots<=0||slots>100000||buckets<=0||buckets>262144||(buckets&(buckets-1)))return 0;
    auto hash=rd<U>(manager+0x6d0);if(!hash)hash=manager+0x6c8;
    auto slot=rd<int>(hash+4*((static_cast<unsigned>(id)^static_cast<unsigned>(id>>32))&(buckets-1)));
    auto array=rd<U>(manager+0x690);
    for(int n=0;n<slots&&slot!=-1;++n){
        if(slot<0||slot>=slots){emit("invalid_spawner_map");return 0;}
        auto entry=array+std::size_t(slot)*32;
        if(rd<Id>(entry)==id){
            auto s=rd<U>(entry+8),ref=rd<U>(entry+16);
            return s&&ref&&rd<int>(ref+8)>0&&entity(s)==id?s:0;
        }
        slot=rd<int>(entry+0x18);
    }
    return 0;
}
// Inspect a slice of the existing weak task queue. Never enumerate world actors.
void check_asset_waits(U manager){
    struct Sample{Id id{};U manager{},spawner{},ref{};int done{},expected{};ULONGLONG since{},seen{};};
    static std::array<Sample,128> samples{};
    static int cursor=0;
    static ULONGLONG next=0;
    const auto now=GetTickCount64();
    if(now<next)return;
    next=now+1000;
    const auto count=rd<int>(manager+0x628);
    if(count<=0||count>100000)return;
    const auto queue=rd<U>(manager+0x620);
    for(int i=0;i<count && i<64;++i){
        if(cursor>=count)cursor=0;
        const auto entry=queue+std::size_t(cursor++)*16;
        const auto ref=rd<U>(entry+8),s=rd<U>(entry);
        if(!ref||rd<int>(ref+8)<=0||!s)continue;
        const int done=rd<int>(s+0x88),expected=rd<int>(s+0x90);
        if(!recovery::stranded(rd<unsigned char>(s+0x6c),rd<U>(s+0x70)!=0,done,expected))continue;
        const Id id=entity(s);
        if(!eligible(id)||actor(s)||find_spawner(manager,id)!=s)continue;
        const auto active=records.find(id);
        if(active!=records.end() && active->second.policy.waiting)continue;
        Sample* last=nullptr;
        for(auto& sample:samples){
            if(sample.id==id){last=&sample;break;}
            if(!last && (!sample.id||now-sample.seen>300000))last=&sample;
        }
        if(!last)continue;
        if(last->id!=id||last->manager!=manager||last->spawner!=s||last->ref!=ref||
           last->done!=done||last->expected!=expected||now-last->seen>300000){
            *last={id,manager,s,ref,done,expected,now,now};continue;
        }
        last->seen=now;
        if(now-last->since<60000)continue;
        emit("asset_wait_stalled");
        failed(manager,s,id,"begin_retained");
        auto& record=records.at(id);
        record.asset_wait=true;record.completed=done;record.requested=expected;
        *last={};return;
    }
}
void __fastcall manager_hook(U manager){
    DWORD unset=0;game_thread.compare_exchange_strong(unset,GetCurrentThreadId());
    if(gt()){check_asset_waits(manager);retry_one(manager);}
    original_manager(manager);++tick_count;
    if(gt()){prune_retired();retained_count=records.size();retired_count=retired.size();}
}
std::string digest(const fs::path& p){
    std::ifstream in(p,std::ios::binary);if(!in)return {};
    BCRYPT_ALG_HANDLE alg{};BCRYPT_HASH_HANDLE h{};
    if(BCryptOpenAlgorithmProvider(&alg,BCRYPT_SHA256_ALGORITHM,nullptr,0)<0)return {};
    if(BCryptCreateHash(alg,&h,nullptr,0,nullptr,0,0)<0){BCryptCloseAlgorithmProvider(alg,0);return {};}
    std::array<char,65536> block;bool ok=true;
    while(in){in.read(block.data(),block.size());auto n=static_cast<ULONG>(in.gcount());
        if(n&&BCryptHashData(h,reinterpret_cast<PUCHAR>(block.data()),n,0)<0){ok=false;break;}}
    if(in.bad()||!in.eof())ok=false;
    unsigned char hash[32]{};if(BCryptFinishHash(h,hash,32,0)<0)ok=false;
    BCryptDestroyHash(h);BCryptCloseAlgorithmProvider(alg,0);
    if(!ok)return {};std::ostringstream out;for(auto c:hash)out<<std::hex<<std::setw(2)<<std::setfill('0')<<int(c);return out.str();
}
bool install(){
    struct Hook{U rva;void* replacement;void** original;};
    Hook hooks[]{
        {vp::manager,reinterpret_cast<void*>(manager_hook),reinterpret_cast<void**>(&original_manager)},
        {vp::begin_load,reinterpret_cast<void*>(begin_hook),reinterpret_cast<void**>(&original_begin)},
        {vp::spawn,reinterpret_cast<void*>(spawn_hook),reinterpret_cast<void**>(&original_spawn)},
        {vp::load,reinterpret_cast<void*>(load_hook),reinterpret_cast<void**>(&original_load)},
        {vp::destroy,reinterpret_cast<void*>(destroy_hook),reinterpret_cast<void**>(&original_destroy)},
        {vp::callback,reinterpret_cast<void*>(callback_hook),reinterpret_cast<void**>(&original_callback)},
        {vp::remove,reinterpret_cast<void*>(remove_hook),reinterpret_cast<void**>(&original_remove)},
        {vp::save,reinterpret_cast<void*>(save_hook),reinterpret_cast<void**>(&original_save)}};
    if(MH_Initialize()!=MH_OK)return false;
    for(const auto& h:hooks)if(MH_CreateHook(reinterpret_cast<void*>(image+h.rva),h.replacement,h.original)!=MH_OK){MH_Uninitialize();return false;}
    for(const auto& h:hooks)if(MH_QueueEnableHook(reinterpret_cast<void*>(image+h.rva))!=MH_OK){MH_Uninitialize();return false;}
    if(MH_ApplyQueued()!=MH_OK){MH_DisableHook(MH_ALL_HOOKS);MH_Uninitialize();return false;}return true;
}

fs::path module_path(HMODULE module) {
    std::wstring name(32768, L'\0');
    const auto length = GetModuleFileNameW(module, name.data(), static_cast<DWORD>(name.size()));
    if(!length || length>=name.size()) return {};
    name.resize(length);
    return fs::path(name);
}
bool ordinary(const fs::path& path, bool directory=false) {
    const auto flags = GetFileAttributesW(path.c_str());
    return flags != INVALID_FILE_ATTRIBUTES && !(flags & FILE_ATTRIBUTE_REPARSE_POINT) &&
           bool(flags & FILE_ATTRIBUTE_DIRECTORY)==directory;
}
bool region_matches(const vp::Region& region){
    auto address=reinterpret_cast<unsigned char*>(image+region.rva);
    MEMORY_BASIC_INFORMATION memory{};
    if(VirtualQuery(address,&memory,sizeof(memory))!=sizeof(memory) ||
       memory.State!=MEM_COMMIT||memory.Type!=MEM_IMAGE||
       reinterpret_cast<U>(memory.AllocationBase)!=image||
       (memory.Protect&(PAGE_NOACCESS|PAGE_GUARD))||
       !(memory.Protect&(PAGE_EXECUTE_READ|PAGE_EXECUTE_READWRITE|PAGE_EXECUTE_WRITECOPY))||
       reinterpret_cast<U>(memory.BaseAddress)+memory.RegionSize<image+region.rva+region.size)
        return false;
    BCRYPT_ALG_HANDLE alg{};
    if(BCryptOpenAlgorithmProvider(&alg,BCRYPT_SHA256_ALGORITHM,nullptr,0)<0)return false;
    unsigned char hash[32]{};
    const auto status=BCryptHash(alg,nullptr,0,address,region.size,hash,32);
    BCryptCloseAlgorithmProvider(alg,0);
    if(status<0)return false;
    constexpr char digits[]="0123456789abcdef";
    for(unsigned i=0;i<32;++i){
        if(digits[hash[i]>>4]!=region.sha256[i*2]||digits[hash[i]&15]!=region.sha256[i*2+1])return false;
    }
    return region.sha256[64]=='\0';
}
bool witnesses_match(std::size_t size) {
    __try {
        if(size!=vp::image_size)return false;
        const auto dos=reinterpret_cast<const IMAGE_DOS_HEADER*>(image);
        if(dos->e_magic!=IMAGE_DOS_SIGNATURE||dos->e_lfanew<0||
           static_cast<std::size_t>(dos->e_lfanew)>size-sizeof(IMAGE_NT_HEADERS64))return false;
        const auto nt=reinterpret_cast<const IMAGE_NT_HEADERS64*>(image+dos->e_lfanew);
        if(nt->Signature!=IMAGE_NT_SIGNATURE||nt->FileHeader.Machine!=IMAGE_FILE_MACHINE_AMD64||
           nt->FileHeader.TimeDateStamp!=vp::stamp||nt->OptionalHeader.Magic!=IMAGE_NT_OPTIONAL_HDR64_MAGIC||
           nt->OptionalHeader.AddressOfEntryPoint!=vp::entry||nt->OptionalHeader.SizeOfImage!=size)return false;
        for(const auto& w:vehicle_profile::witnesses){
            if(w.rva>=size || w.size>size-w.rva ||
               std::memcmp(reinterpret_cast<const void*>(image+w.rva),w.bytes,w.size)!=0) return false;
        }
        for(const auto& region:vp::regions){
            if(region.rva>=size||region.size>size-region.rva||!region_matches(region))return false;
        }
    } __except(EXCEPTION_EXECUTE_HANDLER) { return false; }
    return true;
}
bool write_status(const fs::path& path, const std::string& data) {
    // Refuse to truncate redirected files. There is only one writer per server.
    HANDLE file=CreateFileW(path.c_str(),GENERIC_WRITE,FILE_SHARE_READ,nullptr,OPEN_ALWAYS,
                            FILE_ATTRIBUTE_NORMAL|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
    if(file==INVALID_HANDLE_VALUE)return false;
    BY_HANDLE_FILE_INFORMATION info{};
    DWORD written{};
    bool ok=GetFileInformationByHandle(file,&info) && info.nNumberOfLinks==1 &&
        !(info.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT|FILE_ATTRIBUTE_DIRECTORY)) &&
        WriteFile(file,data.data(),static_cast<DWORD>(data.size()),&written,nullptr) &&
        written==data.size() && SetEndOfFile(file);
    CloseHandle(file);
    return ok;
}
// Written only during synchronous setup, then owned by the reporting thread.
fs::path root;
std::map<std::string,std::uint64_t> counts;
bool receipt(const char* phase){
        if(root.empty())return false;
        std::ostringstream out;
        out<<"{\"phase\":\""<<phase<<"\",\"protect\":"<<(initialized?"true":"false")
           <<",\"ticks\":"<<tick_count<<",\"retained\":"<<retained_count
           <<",\"retired\":"<<retired_count<<",\"dropped_events\":"<<dropped
           <<",\"successful_spawns_observed\":"<<successful_spawns_observed
           <<",\"success_trace_limit\":2048,\"events\":{";
        bool first=true;
        for(const auto& [name,count]:counts){
            if(!first)out<<',';
            first=false;
            out<<'"'<<name<<"\":"<<count;
        }
        out<<"}}\n";
        return write_status(root/L"status.json",out.str());
}
DWORD WINAPI report_worker(void*) noexcept {
    try{
        std::vector<const char*> batch;
        batch.reserve(events.size());
        for(unsigned cycle=0;;){
            Sleep(250);
            {
                std::lock_guard lock(event_mutex);
                batch.assign(events.begin(),events.begin()+used);
                used=0;
            }
            for(const auto* kind:batch)++counts[kind];
            if(++cycle%20==0)receipt("active");
        }
    }catch(...){
        try{receipt("worker_failed_after_install");}catch(...){}
    }
    return 0;
}
void attach(HMODULE module) noexcept {
    try{
        const auto process=GetModuleHandleW(nullptr);
        const auto loader=GetModuleHandleW(L"UE4SS.dll");
        if(!process || !loader || !module)return;
        const auto exe=module_path(process),runtime=module_path(loader),dll=module_path(module);
        if(!recovery::valid_layout(exe,runtime,dll))return;
        const auto directory=dll.parent_path().parent_path();
        const auto win=exe.parent_path();
        for(auto path=dll.parent_path();!recovery::same_path(path,win);path=path.parent_path()){
            if(path.empty() || path==path.parent_path() || !ordinary(path,true))return;
        }
        if(!ordinary(win,true)||!ordinary(runtime.parent_path(),true)||!ordinary(dll)||
           !ordinary(exe)||!ordinary(runtime))return;
        const auto mod=fs::path(L"Mods")/L"MidwayVehicleRecovery";
        const auto other=recovery::same_path(directory,win/mod)?win/L"ue4ss"/mod:win/mod;
        if(GetFileAttributesW(other.c_str())!=INVALID_FILE_ATTRIBUTES)return;
        const auto error=GetLastError();
        if(error!=ERROR_FILE_NOT_FOUND&&error!=ERROR_PATH_NOT_FOUND)return;
        const auto config=directory/L"config.txt";
        if(!ordinary(config)||!recovery::read_consent(config))return;
        root=directory;
        if(!receipt("checking"))return;
        if(!recovery::supported_images(digest(exe),digest(runtime))){
            receipt("build_mismatch");return;
        }
        image=reinterpret_cast<U>(process);
        MODULEINFO info{};
        if(!GetModuleInformation(GetCurrentProcess(),process,&info,sizeof(info)) ||
           info.lpBaseOfDll!=process || !witnesses_match(info.SizeOfImage)){
            receipt("witness_mismatch");return;
        }
        if(!ordinary(config)||!recovery::read_consent(config)){receipt("disabled");return;}
        if(!install()){receipt("hook_install_failed");return;}
        initialized=true;
        receipt("active");
        const auto thread=CreateThread(nullptr,0,report_worker,nullptr,0,nullptr);
        if(thread)CloseHandle(thread);else receipt("worker_failed_after_install");
    }catch(...){
        try{receipt(initialized?"worker_failed_after_install":"initialization_failed");}catch(...){}
    }
}
}
// This must finish before the garage installs its hook on the queue function.
// No game call is made here; the first stock manager tick owns subsequent work.
extern "C" __declspec(dllexport) int vehicle_recovery_init(void*) noexcept {
    static std::once_flag once;
    try{
        std::call_once(once,[]() noexcept {
            HMODULE self{};
            if(GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_PIN,
                reinterpret_cast<LPCWSTR>(&vehicle_recovery_init),&self))attach(self);
        });
    }catch(...){}
    return 0;
}
// Lua always supplies the literal 1. Echo that stack argument only on success.
extern "C" __declspec(dllexport) int vehicle_recovery_active(void* state) noexcept {
    return state && initialized.load()?1:0;
}
