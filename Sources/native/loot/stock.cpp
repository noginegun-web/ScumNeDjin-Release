#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include "../garage/hash_identity.hpp"
#include <atomic>
#include <charconv>
#include <chrono>
#include <cstring>
#include <memory>
#include <unordered_set>
#include <vector>
#include "base_loot_floor_contract.hpp"

namespace {
using U = std::uintptr_t;
constexpr char server_sha[]="fc5f704c0ebf4fcb02e186360482f7c9ed4de7c253c847c74e1e0748970d6ed5";
constexpr char loader_sha[]="3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba";
constexpr char floor_sha[]="901379ab49aec4d72804ab94c1dbf9008f0344d7231a37803cf54de189eb3255";
constexpr U base_loot_floor_rva=0x1ddf740;
std::array<unsigned char,107> verified_body{};
std::atomic<bool> started{}, ready{};
template<class T> T lookup(const char* name) {
    auto h=GetModuleHandleW(L"UE4SS.dll");
    return h ? reinterpret_cast<T>(GetProcAddress(h,name)) : nullptr;
}
bool committed_readable_address(U address,size_t count) {
    MEMORY_BASIC_INFORMATION m{};
    if(!address || !count || !VirtualQuery(reinterpret_cast<void*>(address),&m,sizeof m)
        || m.State!=MEM_COMMIT || (m.Protect&(PAGE_NOACCESS|PAGE_GUARD)) || count>m.RegionSize) return false;
    return address-reinterpret_cast<U>(m.BaseAddress)<=m.RegionSize-count;
}
bool safe_copy_from_address(void* dest,U address,size_t n) {
    if(!committed_readable_address(address,n)) return false;
    __try { std::memcpy(dest,reinterpret_cast<void*>(address),n); return true; }
    __except(EXCEPTION_EXECUTE_HANDLER){return false;}
}
template<class T> bool safe_read(U address,T& out){return safe_copy_from_address(&out,address,sizeof out);}
bool floor_body_matches(U address) {
    decltype(verified_body) loaded{};
    return ready.load() && safe_read(address,loaded) && loaded==verified_body;
}
bool base_loot_verified_server_binary(std::string&,bool) { return ready.load(); }
std::string narrow(const std::wstring& v) {
    if(v.empty()||v.size()>4096)return {};
    int n=WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,v.data(),int(v.size()),nullptr,0,nullptr,nullptr);
    std::string r(n,'\0');
    if(n<=0||WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,v.data(),int(v.size()),r.data(),n,nullptr,nullptr)!=n)return {};
    return r;
}
std::string object_path_from_full_name(const std::string& full) {
    auto at=full.find(' ');
    return at==std::string::npos ? std::string{} : full.substr(at+1);
}
std::string json_escape(const std::string& v) {
    std::string r;
    for(unsigned char c:v){
        if(c<32) throw std::invalid_argument("control character");
        if(c=='\\'||c=='"')r+='\\';
        r+=char(c);
    }
    return r;
}
std::string hex_address(U value) {
    std::ostringstream s; s<<"0x"<<std::hex<<value;return s.str();
}
U parse_uobject_address(std::string_view text) {
    unsigned radix=10;
    if(text.starts_with("0x")||text.starts_with("0X")){text.remove_prefix(2);radix=16;}
    U n{};
    return midway::loot::metadata::unsigned_text(text,UINTPTR_MAX,n,radix) && n%alignof(void*)==0 ? n : 0;
}
void append_json_string_array(std::ostream& out,const std::vector<std::string>& values) {
    out<<'[';
    bool comma=false;
    for(const auto& v:values){if(comma)out<<',';out<<'"'<<json_escape(v)<<'"';comma=true;}
    out<<']';
}
struct TArrayAbi {void* data{};int count{},max{};};
struct FUObjectItemAbi {U object{};int flags{},cluster_root_index{},serial_number{},padding{};};
using ProcessEvent = void(*)(void*,void*,void*);
struct Engine {
    ProcessEvent process{};
    void* (*full)(void*,std::wstring*,void*){};
    void* (*location)(void*,void*){};
    void* (*realloc)(void*,size_t,unsigned){};
    bool (*in_thread)(){};
    bool bind(){
        process=lookup<decltype(process)>("?ProcessEvent@UObject@Unreal@RC@@QEAAXPEAVUFunction@23@PEAX@Z");
        full=lookup<decltype(full)>("?GetFullName@UObject@Unreal@RC@@QEBA?AV?$basic_string@_WU?$char_traits@_W@std@@V?$allocator@_W@2@@std@@PEAV123@@Z");
        location=lookup<decltype(location)>("?K2_GetActorLocation@AActor@Unreal@RC@@QEAA?AUFVector@23@XZ");
        realloc=lookup<decltype(realloc)>("?Realloc@FMemory@Unreal@RC@@SAPEAXPEAX_KI@Z");
        in_thread=lookup<decltype(in_thread)>("?IsInGameThread@Unreal@RC@@YA_NXZ");
        return process && full && location && realloc && in_thread;
    }
} engine;
}
namespace RC::Unreal {
struct UObject {
    std::wstring GetFullName(){std::wstring r;engine.full(this,&r,nullptr);return r;}
};
struct UClass;
struct FVector {float x,y,z;};
struct FMemory {static void Realloc(void* ptr,size_t n,unsigned alignment){engine.realloc(ptr,n,alignment);}};
}
namespace {
using namespace RC::Unreal;
bool actor_location_noexcept(UObject* object,FVector& out) {
    // v4 uses a 24-byte return slot. The UE4 reflected vector occupies its first 12 bytes.
    alignas(16) std::array<float,6> result{};
    if(engine.location(object,result.data())!=result.data()||result[3]||result[4]||result[5])return false;
    out={result[0],result[1],result[2]};
    return std::isfinite(out.x)&&std::isfinite(out.y)&&std::isfinite(out.z);
}
struct SphereOverlapActorsParams {
    UObject* world_context_object{};
    FVector sphere_pos{};
    float sphere_radius{};
    TArrayAbi object_types{};
    UClass* actor_class_filter{};
    TArrayAbi actors_to_ignore{},out_actors{};
    bool return_value{};
};
static_assert(sizeof(SphereOverlapActorsParams)==88 && offsetof(SphereOverlapActorsParams,out_actors)==64);
FVector make_vector(double x,double y,double z){return {float(x),float(y),float(z)};}
ProcessEvent process_event_from_ue4ss_export(void*,std::string&){return engine.process;}
bool invoke_process_event_noexcept(ProcessEvent invoke,void* context,void* func,void* params,unsigned long& code){
    __try {invoke(context,func,params);return true;}
    __except(EXCEPTION_EXECUTE_HANDLER){code=GetExceptionCode();return false;}
}
UObject* read_uobject_array_item_noexcept(const TArrayAbi* list,int i){
    UObject* p{};
    return i>=0 && i<list->count && safe_read(reinterpret_cast<U>(list->data)+sizeof(p)*i,p)?p:nullptr;
}
}
#include "base_loot_metadata_adapter.hpp"
#include "target.hpp"
#include "base_loot_floor_relocate.hpp"
namespace {
thread_local loot_meta::Atom query;
std::string first_regex_value(const std::string&,std::initializer_list<const char*> keys){
    const auto& a=query.members.at(*keys.begin());
    if(a.type!='s'||a.text.empty())throw std::invalid_argument("query");
    return a.text;
}
double regex_number(const std::string& raw,const char* key,double){
    const auto& a=query.members.at(key);
    if(a.type!='s'&&a.type!='n')throw std::invalid_argument("type");
    double result{};
    auto end=a.text.data()+a.text.size();
    auto [p,error]=std::from_chars(a.text.data(),end,result);
    if(p!=end||error!=std::errc{}||!std::isfinite(result)||std::abs(result)>1e8)throw std::invalid_argument("number");
    return result;
}
}
#include "base_loot_local_query.hpp"
namespace {
struct LuaApi {
    void (*construct)(void*,void*){};
    void (*destroy)(void*){};
    int (*size)(void*){};
    bool (*string)(void*,int){};
    void* (*get)(void*,std::string_view*,int){};
    void (*push)(void*,const char*,size_t){};
    bool bind(){
        construct=lookup<decltype(construct)>("??0Lua@LuaMadeSimple@RC@@QEAA@PEAUlua_State@@@Z");
        destroy=lookup<decltype(destroy)>("??1Lua@LuaMadeSimple@RC@@QEAA@XZ");
        size=lookup<decltype(size)>("?get_stack_size@Lua@LuaMadeSimple@RC@@QEBAHXZ");
        string=lookup<decltype(string)>("?is_string@Lua@LuaMadeSimple@RC@@QEBA_NH@Z");
        get=lookup<decltype(get)>("?get_string@Lua@LuaMadeSimple@RC@@QEBA?AV?$basic_string_view@DU?$char_traits@D@std@@@std@@H@Z");
        push=lookup<decltype(push)>("?set_string@Lua@LuaMadeSimple@RC@@QEBAXPEBD_K@Z");
        return construct && destroy && size && string && get && push;
    }
} lua;
struct Frame {
    alignas(16) std::byte obj[256]{};
    explicit Frame(void* context){lua.construct(obj,context);}
    ~Frame(){lua.destroy(obj);}
};
bool matches(HMODULE module,const char* expected) {
    wchar_t file[32768]{};
    auto n=GetModuleFileNameW(module,file,32768);
    return n && n<32768 && activation_guard::identity::hash_file(file).sha==expected;
}
DWORD WINAPI initialize(void*) noexcept {
    try {
        HMODULE loader=GetModuleHandleW(L"UE4SS.dll");
        if(!loader||!matches(nullptr,server_sha)||!matches(loader,loader_sha))return 0;
        const auto address=reinterpret_cast<U>(GetModuleHandleW(nullptr))+base_loot_floor_rva;
        if(!safe_read(address,verified_body))return 0;
        activation_guard::identity::Hasher hasher;
        if(!hasher.add(verified_body.data(),ULONG(verified_body.size()))||hasher.finish().sha!=floor_sha)return 0;
        if(engine.bind() && lua.bind() && LootMetadataExports{}.ready)ready.store(true);
    }catch(...){}
    return 0;
}
std::string dispatch(const std::string& packet){
    auto sep=packet.find('\n');
    if(sep==std::string::npos||packet.size()>32768)return {};
    auto command=packet.substr(0,sep),payload=packet.substr(sep+1);
    auto envelope=[&]{return "{\"id\":\"loot\",\"inlineGameThread\":true,\"command\":\""+command+"\",\"payload\":"+payload+"}";};
    std::pair<bool,std::string> reply;
    if(command=="base_loot_overlap_candidates"){
        query={};
        if(!loot_meta::RequestParser(payload,16).parse(query)||query.type!='o'||query.members.size()!=13)return {};
        reply=base_loot_local_query(payload);
        query={};
    }else if(command=="base_loot_target_metadata")reply=base_loot_target_metadata(envelope());
    else if(command=="base_loot_floor_relocate")reply=base_loot_floor_relocate(envelope());
    else return {};
    return std::string(reply.first?"1":"0")+reply.second;
}
}
extern "C" __declspec(dllexport) int loot_start(void*) noexcept {
    if(started.exchange(true))return 0;
    HMODULE h{};
    if(!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_PIN,
        reinterpret_cast<LPCWSTR>(&loot_start),&h))return 0;
    if(auto worker=CreateThread(nullptr,0,initialize,nullptr,0,nullptr))CloseHandle(worker);
    return 0;
}
extern "C" __declspec(dllexport) int loot_execute(void* L) noexcept {
    if(!L||!ready.load())return 0;
    try{
        if(!engine.in_thread())return 0;
        Frame f(L);
        if(lua.size(f.obj)!=1||!lua.string(f.obj,1))return 0;
        std::string_view raw;
        lua.get(f.obj,&raw,1);
        if(raw.empty()||raw.size()>32768)return 0;
        auto out=dispatch(std::string(raw));
        if(out.empty())return 0;
        lua.push(f.obj,out.data(),out.size());
        return 1;
    } catch(...) {return 0;}
}
