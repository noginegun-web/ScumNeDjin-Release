#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <atomic>
#include <fstream>
#include <mutex>
#include <memory>
#include <vector>
#include <bit>
#include "MinHook.h"
#include "hash_identity.hpp"
#include "garage.hpp"
#include "fleet.hpp"
#include "flag_reader.hpp"
#if defined(GARAGE_OPEN_UE4SS)
#include "open_loader/adapter.hpp"
#if defined(GARAGE_TEST_R9)
#error Stock and test profiles cannot be combined
#endif
#endif

namespace garage {
namespace fs=std::filesystem;
using namespace activation_guard::identity;
using U=std::uintptr_t;
using Pair=void(*)(U,U);
using Weak=U(*)(U);
static_assert(sizeof(U)==8);
constexpr U queueRva=0x2691050, unloadRva=0x2692cb0, weakRva=0x2e58440;
static U image{};
static Pair queueOriginal{};
static Holds holds;
static std::recursive_mutex gate;
static std::atomic<U> observedManager{};
static std::atomic<bool> started{},ready{};
static fs::path indexFile,logFile;
static HMODULE ownModule{};

template<class T> T read(U p){
    __try {return *reinterpret_cast<const T*>(p);}
    __except(EXCEPTION_EXECUTE_HANDLER){return {};}
}
Id identity(U pair){
    const U ref=read<U>(pair+8), data=read<U>(pair);
    return ref && data && read<int>(ref+8)>0 ? read<Id>(data+0xd8) : 0;
}
std::string bytes(const fs::path& path) {
    std::ifstream in(path,std::ios::binary);
    if(!in || fs::file_size(path)>262144) return {};
    return {std::istreambuf_iterator<char>(in),{}};
}
bool flushLedger() {
    HANDLE h=CreateFileW(logFile.c_str(),GENERIC_WRITE,FILE_SHARE_READ,nullptr,OPEN_EXISTING,0,nullptr);
    if(h==INVALID_HANDLE_VALUE) return false;
    const bool ok=FlushFileBuffers(h)!=0;
    CloseHandle(h);
    return ok;
}
bool writeIndex(const Holds& next) {
    const auto data=next.encode();
    const auto tmp=indexFile.wstring()+L".new";
    HANDLE h=CreateFileW(tmp.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_FLAG_WRITE_THROUGH,nullptr);
    if(h==INVALID_HANDLE_VALUE) return false;
    DWORD n{};
    bool good=WriteFile(h,data.data(),static_cast<DWORD>(data.size()),&n,nullptr) &&
              n==data.size() && FlushFileBuffers(h);
    CloseHandle(h);
    return good && MoveFileExW(tmp.c_str(),indexFile.c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH)
        && bytes(indexFile)==data;
}

// Re-resolve the manager-owned record and weak actor as in VehicleRecovery.
struct Engine {
    U manager{},spawner{};
    Holds& held;
    int bucketCount() const {return read<int>(manager+0x6d8);}
    int population() const {
        const auto count=read<int>(manager+0x698), vacancies=read<int>(manager+0x6c4);
        if(count<=0 || count>100000 || vacancies<0 || vacancies>=count || !read<U>(manager+0x690)) return -1;
        return count-vacancies;
    }
    int first(int bucket) const {
        const auto base=read<U>(manager+0x6d0);
        return read<int>((base ? base : manager+0x6c8)+4*U(bucket));
    }
    bool containsIndex(int pos) const {return pos>=0 && pos<read<int>(manager+0x698);}
    U entryAt(int pos) const {return read<U>(manager+0x690)+32*U(pos);}
    Id key(int pos) const {return read<Id>(entryAt(pos));}
    int link(int pos) const {return read<int>(entryAt(pos)+24);}
    bool matchesIndex(int pos) const {return read<U>(entryAt(pos)+8)==spawner;}
    bool bound(Id id,U obj) const {return identity(obj+0x670)==id;}
    bool find(Id id){
        const auto count=read<int>(manager+0x698), vacancies=read<int>(manager+0x6c4);
        const auto n=read<int>(manager+0x6d8);
        if(count<=0 || count>100000 || vacancies<0 || vacancies>=count ||
           n<=0 || n>262144 || (n&(n-1))) return false;
        U buckets=read<U>(manager+0x6d0);
        if(!buckets) buckets=manager+0x6c8;
        const auto data=read<U>(manager+0x690);
        if(!data) return false;
        int pos=read<int>(buckets+4*((id^(id>>32))&(n-1)));
        for(int i=0;i<64 && pos>=0 && pos<count;++i){
            const auto entry=data+U(pos)*32;
            if(read<Id>(entry)==id){
                const U ref=read<U>(entry+16);
                spawner=read<U>(entry+8);
                return ref && spawner && read<int>(ref+8)>0 && read<U>(spawner)==spawner &&
                    read<U>(spawner+8)==ref && identity(spawner+0x10)==id;
            }
            pos=read<int>(entry+24);
        }
        return false;
    }
    bool idle() const {return read<unsigned char>(spawner+0x6c)==0;}
    bool relevant() const {return read<int>(spawner+0x64)>0;}
    U actor() const {return reinterpret_cast<Weak>(image+weakRva)(spawner+0x38);}
    bool same(Id id,U obj) const {return identity(obj+0x670)==id && read<U>(obj+0x560)!=0;}
    void unload() const {reinterpret_cast<Pair>(image+unloadRva)(manager,spawner);}
    void load() const {queueOriginal(manager,spawner);}
    bool commit(Holds& next) {
        if(!flushLedger() || bytes(indexFile)!=held.encode() || !writeIndex(next)){
            ready=false;
            return false;
        }
        held.slots.swap(next.slots);
        return true;
    }
};
void onQueue(U manager,U spawner) {
    observedManager.store(manager,std::memory_order_relaxed);
    {
        std::lock_guard lock(gate);
        if(!holds.slots.empty() && holds.contains(identity(spawner+0x10))) return;
    }
    queueOriginal(manager,spawner);
}

template<class T> T symbol(HMODULE m,const char* name){
    return std::bit_cast<T>(GetProcAddress(m,name));
}
struct Binding {
    void (*construct)(void*,void*);
    void (*destroy)(void*);
    int (*size)(const void*);
    bool (*integer)(const void*,int);
    std::int64_t (*pop)(const void*,int);
    void (*push)(const void*,std::int64_t);
    void (*wrap)(const void*,void*);
    void (*weakAssign)(void*,void*);
    U (*weakGet)(const void*);
    bool init(HMODULE lib){
        construct=symbol<decltype(construct)>(lib,"??0Lua@LuaMadeSimple@RC@@QEAA@PEAUlua_State@@@Z");
        destroy=symbol<decltype(destroy)>(lib,"??1Lua@LuaMadeSimple@RC@@QEAA@XZ");
        size=symbol<decltype(size)>(lib,"?get_stack_size@Lua@LuaMadeSimple@RC@@QEBAHXZ");
        integer=symbol<decltype(integer)>(lib,"?is_integer@Lua@LuaMadeSimple@RC@@QEBA_NH@Z");
        pop=symbol<decltype(pop)>(lib,"?get_integer@Lua@LuaMadeSimple@RC@@QEBA_JH@Z");
        push=symbol<decltype(push)>(lib,"?set_integer@Lua@LuaMadeSimple@RC@@QEBAX_J@Z");
        wrap=symbol<decltype(wrap)>(lib,"?auto_construct_object@LuaType@RC@@YAXAEBVLua@LuaMadeSimple@2@PEAVUObject@Unreal@2@@Z");
        weakAssign=symbol<decltype(weakAssign)>(lib,"??4FWeakObjectPtr@Unreal@RC@@QEAAXPEAVUObject@12@@Z");
        weakGet=symbol<decltype(weakGet)>(lib,"?Get@FWeakObjectPtr@Unreal@RC@@QEBAPEAVUObject@23@XZ");
        return construct && destroy && size && integer && pop && push && wrap && weakAssign && weakGet;
    }
} lua{};
struct Wrapper {
    alignas(16) std::byte object[256]{};
    explicit Wrapper(void* L){lua.construct(object,L);}
    ~Wrapper(){lua.destroy(object);}
};
bool gameThread(){
    using Query=LONG(NTAPI*)(HANDLE,ULONG,PVOID,ULONG,PULONG);
    const auto query=symbol<Query>(GetModuleHandleW(L"ntdll.dll"),"NtQueryInformationThread");
    U start{};
    return query && query(GetCurrentThread(),9,&start,sizeof(start),nullptr)>=0 && start==image+0x51bdbfc;
}
bool stackReady() noexcept {
#if defined(GARAGE_OPEN_UE4SS)
    return open_loader::stack_ready();
#else
    return true;
#endif
}
bool confirmedManager(U address) noexcept {
    if(!address || address!=observedManager.load()) return false;
#if defined(GARAGE_OPEN_UE4SS)
    if(!open_loader::permitted(address,lua)) return false;
#endif
    return address==observedManager.load();
}
#if defined(GARAGE_OPEN_UE4SS)
extern "C" __declspec(dllexport) int garage_probe(void* state) noexcept {
    if(!state || !ready.load() || !gameThread()) return 0;
    return open_loader::check_stack(state,lua);
}
#endif

// Only the worker opens SQLite. A failed, stale, contested or ambiguous
// snapshot is never a reason to change a garage record.
namespace territory {
struct Batch { ULONGLONG stamp{}; std::vector<Flag> flags; };
using View=std::shared_ptr<const Batch>;
static View current,previous;
static std::mutex publication;
static std::atomic<bool> reading{};
static ULONGLONG lastRequest{};
DWORD WINAPI refresh(void*) noexcept {
    std::shared_ptr<Batch> batch;
    try {
        batch=std::make_shared<Batch>();
        batch->stamp=GetTickCount64();
        const auto db=indexFile.parent_path().parent_path().parent_path()/L"SaveFiles"/L"SCUM.db";
        if(!snapshot(db,batch->flags)) batch.reset();
    } catch(...) { batch.reset(); }
    {
        std::lock_guard lock(publication);
        previous=batch ? std::move(current) : nullptr;
        current=std::move(batch);
    }
    reading=false;
    return 0;
}
std::pair<View,View> latest(){
    const auto now=GetTickCount64();
    if((!lastRequest || now-lastRequest>=15000) && !reading.exchange(true)){
        lastRequest=now;
        if(!QueueUserWorkItem(refresh,nullptr,WT_EXECUTEDEFAULT)) reading=false;
    }
    std::lock_guard lock(publication);
    if(!current || !previous || now<current->stamp || now-current->stamp>=20000 ||
       current->stamp<previous->stamp+15000 || current->stamp>previous->stamp+60000) return {};
    return {previous,current};
}
}

extern "C" __declspec(dllexport) int garage_territory(void* state) noexcept {
    if(!state || !ready.load() || !gameThread() || !stackReady()) return 0;
    try {
        Wrapper stack(state);
        if(lua.size(stack.object)!=7) return 0;
        for(int i=1;i<=7;++i) if(!lua.integer(stack.object,i)) return 0;
        const auto readArg=[&](){return lua.pop(stack.object,1);};
        const auto id=readArg(), slot=readArg(), x=readArg(), y=readArg(), extent=readArg(), shape=readArg(), original=readArg();
        if(id<=0 || slot<=0 || original<=0 || x < -1000000000 || x>1000000000 ||
           y < -1000000000 || y>1000000000 || extent<50000 || extent>2000000 || (shape!=1 && shape!=2)) return 0;
        {
            std::lock_guard lock(gate);
            if(!holds.matches(Id(id),Id(slot))) return 0;
        }
        const auto [prior,batch]=territory::latest();
        if(!batch) return 0;
        const auto* match=territory::covering(batch->flags,original,x,y,extent,shape==2);
        if(!match) return 0;
        const auto* before=territory::covering(prior->flags,original,x,y,extent,shape==2);
        if(!before || *before!=*match) return 0;
        const auto& f=*match;
        const std::int64_t reply[]={static_cast<std::int64_t>(batch->stamp),f.element,f.base,f.x100,f.y100,
            f.owner,f.squad,f.leader,f.steam};
        for(auto n:reply) lua.push(stack.object,n);
        return 9;
    } catch(...) { return 0; }
}

// The initial address is obtained from a freshly validated VehicleManager
// on this thread. Only retain its weak identity (object index + serial).
// Neither the hook nor the GC path invokes Lua or allocates a wrapper here.
extern "C" __declspec(dllexport) int garage_manager(void* state) noexcept {
    if(!state || !ready.load() || !gameThread() || !stackReady()) return 0;
    try {
        Wrapper stack(state);
        if(lua.size(stack.object)!=1 || !lua.integer(stack.object,1)) return 0;
        const auto first=lua.pop(stack.object,1);
        const auto observed=observedManager.load();
        if(!observed || first<0 || (first && U(first)!=observed)) return 0;
        static Id weak{};
        if(first){
            Id fresh{};
            lua.weakAssign(&fresh,reinterpret_cast<void*>(observed));
            if(!(fresh>>32) || lua.weakGet(&fresh)!=observed) return 0;
            weak=fresh;
        }
        if(!weak) return 0;
        const auto current=lua.weakGet(&weak);
        if(!current || current!=observed || current!=observedManager.load()) return 0;
#if defined(GARAGE_OPEN_UE4SS)
        if(first && !open_loader::check_manager(observed,weak,lua)) return 0;
#endif
        if(!confirmedManager(current)) return 0;
        lua.wrap(stack.object,reinterpret_cast<void*>(current));
        return 1;
    } catch(...) {return 0;}
}

// Begin(manager, id or 0, limit) -> generation, count. Fetch(manager,
// -generation, 0) -> one current UObject. Entire request runs synchronously
// on the game thread. No caller-supplied actor address is ever wrapped.
extern "C" __declspec(dllexport) int garage_fleet(void* state) noexcept {
    if(!state || !ready.load() || !gameThread() || !stackReady()) return 0;
    try {
        Wrapper stack(state);
        if(lua.size(stack.object)!=3) return 0;
        for(int i=1;i<=3;++i) if(!lua.integer(stack.object,i)) return 0;
        const auto manager=lua.pop(stack.object,1);
        const auto request=lua.pop(stack.object,1);
        const auto limit=lua.pop(stack.object,1);
        if(manager<=0 || U(manager)!=observedManager.load() || request==INT64_MIN) return 0;
        std::lock_guard lock(gate);
        if(!confirmedManager(U(manager))) return 0;
        Engine engine{U(manager),0,holds};
        static Fleet fleet; // Only the verified game thread can access this.
        if(request>=0){
            if(limit<1 || limit>4096 || !fleet.begin(engine,Id(request),int(limit))) return 0;
            lua.push(stack.object,fleet.generation);
            lua.push(stack.object,std::int64_t(fleet.ids.size()));
            return 2;
        }
        if(limit!=0) return 0;
        const auto actor=fleet.resolve(engine,-request);
        if(!actor) return 0;
        lua.wrap(stack.object,reinterpret_cast<void*>(actor));
        return 1;
    } catch(...) {return 0;}
}

extern "C" __declspec(dllexport) int garage_action(void* state) noexcept {
    if(!state || !ready.load() || !gameThread() || !stackReady()) return 0;
    try {
        Wrapper stack(state);
        if(lua.size(stack.object)!=5) return 0;
        for(int i=1;i<=5;++i) if(!lua.integer(stack.object,i)) return 0;
        const auto op=lua.pop(stack.object,1);
        const auto manager=lua.pop(stack.object,1);
        const auto id=lua.pop(stack.object,1);
        const auto slot=lua.pop(stack.object,1);
        const auto actor=lua.pop(stack.object,1);
        if(manager<=0 || U(manager)!=observedManager.load() || op<1 || op>5 || id<1 || slot<1 || actor<0) return 0;
        std::lock_guard lock(gate);
        if(!confirmedManager(U(manager))) return 0;
        if(op==5 && (fs::exists(indexFile.wstring()+L".new") || bytes(indexFile)!=holds.encode())){
            ready=false;
            return 0;
        }
        Engine engine{U(manager),0,holds};
        lua.push(stack.object,act(engine,int(op),Id(id),Id(slot),Id(actor)));
        return 1;
    } catch(...) {ready=false;return 0;}
}

bool matches(U rva,ULONG size,const char* digest){
    return hash_memory(reinterpret_cast<const void*>(image+rva),size).sha==digest;
}

const char* attach(const fs::path& exe,const fs::path& root) {
    if(_wcsicmp(exe.filename().c_str(),L"SCUMServer.exe")) return "wrong_process";
#if defined(GARAGE_OPEN_UE4SS)
    if(!fs::is_regular_file(root/L"garage.enabled") || bytes(root/L"garage.enabled")!="GARAGE-STOCK-1\n")
        return "not_armed";
    if(hash_file(exe).sha!="fc5f704c0ebf4fcb02e186360482f7c9ed4de7c253c847c74e1e0748970d6ed5")
        return "server_mismatch";
#else
    if(!fs::is_regular_file(root/L"laboratory.flag") || bytes(root/L"laboratory.flag")!="GARAGE-R1\n")
        return "not_armed";
#if defined(GARAGE_TEST_R9)
    if(hash_file(exe).sha!="3fd55367429f6983022047ec4f77bbf33bb2aad0e5e7c9dcc487b4b9879b4972")
#else
    if(hash_file(exe).sha!="02ab6afacd5a98c670763237135c8b9151d83670106209037ebf4fe5a0b52183")
#endif
        return "server_mismatch";
#endif
    auto loader=GetModuleHandleW(L"UE4SS.dll");
    wchar_t file[32768]{};
#if defined(GARAGE_OPEN_UE4SS)
    if(!loader || !GetModuleFileNameW(loader,file,32768) || !lua.init(loader) ||
       !open_loader::matches(loader,hash_file(file).sha,lua)) return "loader_mismatch";
#else
    if(!loader || !GetModuleFileNameW(loader,file,32768) ||
        hash_file(file).sha!="3ffd2d38f907f2960d98c37cd0ec491ec5e34be5a533c9bd6600e789bd28d410" ||
        !lua.init(loader)) return "loader_mismatch";
#endif
    image=reinterpret_cast<U>(GetModuleHandleW(nullptr));
    if(!matches(queueRva,0xf9,"d87577cc8c586ede5cc0bacf0e555567c07564732bd07a0540830435cf212408") ||
       !matches(unloadRva,0x20a,"d9156d5493b63a4cda70939739fac4b3236479b8b86e200e4dafe411e5929306") ||
       !matches(weakRva,0x38,"eab788ae81af3ec4407bccbc5693f2e1c0516f8638997d64d02cbf310345df29") ||
       !matches(0x2690b3f,0x21,"fb878c294f6433b68423d43dd0e11d8043a46bb86afe511e16f96ec1cba15031"))
        return "code_mismatch";
    const auto dir=exe.parent_path().parent_path().parent_path()/L"Saved"/L"ScumNeDjin"/L"state";
    indexFile=dir/L"garage-v1.holds";
    logFile=dir/L"garage-v1.log";
    if(!fs::is_directory(dir) || fs::exists(indexFile.wstring()+L".new")) return "storage_review";
    if(!fs::exists(indexFile) && (fs::exists(logFile) || !writeIndex(holds))) return "index_missing";
    if(!holds.decode(bytes(indexFile)) || (!holds.slots.empty() && !fs::exists(logFile))) return "index_error";
    auto target=reinterpret_cast<void*>(image+queueRva);
    if(MH_Initialize()!=MH_OK || MH_CreateHook(target,reinterpret_cast<void*>(onQueue),
        reinterpret_cast<void**>(&queueOriginal))!=MH_OK || MH_EnableHook(target)!=MH_OK) return "queue_unavailable";
    ready=true;
    return "ready";
}

DWORD WINAPI worker(void*) noexcept {
    try {
        wchar_t file[32768]{};
        if(!GetModuleFileNameW(nullptr,file,32768)) return 0;
        const fs::path exe(file);
        const auto bin=exe.parent_path();
        const auto rel=fs::path(L"Mods")/L"ScumNeDjinBridge"/L"native";
        const auto direct=bin/rel;
        const auto nested=bin/L"ue4ss"/rel;
        wchar_t module[32768]{};
        const auto n=GetModuleFileNameW(ownModule,module,32768);
        if(!n || n>=32768) return 0;
        const auto root=fs::path(module).parent_path();
        if((_wcsicmp(root.c_str(),direct.c_str()) && _wcsicmp(root.c_str(),nested.c_str())) ||
           (fs::exists(direct) && fs::exists(nested))) return 0;
        auto phase=attach(exe,root);
        if(fs::is_directory(root)) std::ofstream(root/L"garage-status.txt")<<GetCurrentProcessId()<<" "<<phase<<"\n";
    } catch(...) {ready=false;}
    return 0;
}
extern "C" __declspec(dllexport) int garage_init(void*) noexcept {
    if(started.exchange(true)) return 0;
    HMODULE self{};
    if(!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_PIN,
        reinterpret_cast<LPCWSTR>(&garage_init),&self)) return 0;
    ownModule=self;
    auto h=CreateThread(nullptr,0,worker,nullptr,0,nullptr);
    if(h) CloseHandle(h);
    return 0;
}
// Lua passes the literal 1. Return that argument only on success.
extern "C" __declspec(dllexport) int garage_sync(void* L) noexcept {
    return L && ready.load() && gameThread() && flushLedger() ? 1:0;
}
extern "C" __declspec(dllexport) int garage_ready(void* L) noexcept {
    return L && ready.load() && observedManager.load()!=0 ? 1:0;
}
}
