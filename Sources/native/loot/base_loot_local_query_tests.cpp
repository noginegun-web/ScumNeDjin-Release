// Inert fixtures for the ACTUAL production query helper. No UE4SS linkage.
#include <algorithm>
#include <cassert>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <limits>
#include <map>
#include <sstream>
#include <string>
#include <thread>
#include <unordered_set>
#include <utility>
#include <vector>
#undef assert
#define assert(x) do { if (!(x)) { std::cerr << "FAILED line " << __LINE__ << ": " << #x << '\n'; return 1; } } while(0)

namespace RC::Unreal {
struct UObject { std::string name, klass; bool item{}, chest{}, prisoner{}, valid{true}; };
struct UClass : UObject {};
struct FVector { float x{},y{},z{}; };
struct FMemory { static void* Realloc(void*,int,int); };
}
using Object=RC::Unreal::UObject;
struct TArrayAbi { void* data{}; int count{}, max{}; };
struct SphereOverlapActorsParams {
    Object* world_context_object{}; RC::Unreal::FVector sphere_pos{}; float sphere_radius{};
    TArrayAbi object_types{}; RC::Unreal::UClass* actor_class_filter{};
    TArrayAbi actors_to_ignore{},out_actors{}; bool return_value{}; std::uint8_t pad[7]{};
};
static_assert(sizeof(SphereOverlapActorsParams)==88);
namespace loot_meta { struct Identity { std::string full_name,class_name; std::uintptr_t address{}; }; }
std::map<std::string,std::string> text;
std::map<std::string,double> numbers;
std::unordered_set<std::uintptr_t> registry;
std::vector<Object*> output;
int calls{}, frees{}, abi_size=88, query_delay_ms{};
bool build_ok=true, invoke_ok=true, invalid_array=false, types_ok=false, readable=true, release_fault=false;
std::vector<unsigned> received_types;
struct LootMetadataAccess {
    bool identify(std::uintptr_t a, loot_meta::Identity& out) {
        if (!registry.contains(a)) return false; // Must reject before name access.
        auto* o=reinterpret_cast<Object*>(a); if(!o->valid)return false;
        out={o->name,o->klass,a};return true;
    }
    bool derives(const loot_meta::Identity& i,const char* s) {
        auto* o=reinterpret_cast<Object*>(i.address);std::string type=s;
        return type=="/Script/SCUM.Prisoner" ? o->prisoner : type=="/Script/SCUM.Item" ? o->item : o->chest;
    }
    bool budget(){return true;}
};
struct Property { std::wstring name; int offset{},size{},dim=1; void* next{}; };
Property props[]={{L"WorldContextObject",0,8},{L"SpherePos",8,12},{L"SphereRadius",20,4},
    {L"ObjectTypes",24,16},{L"ActorClassFilter",40,8},{L"ActorsToIgnore",48,16},
    {L"OutActors",64,16},{L"ReturnValue",80,1}};
void* first_property=props;
struct LootMetadataExports {
    bool ready=true; int field_name{};
    static int* properties_size(void*){return &abi_size;}
    static void** children(void*){return &first_property;}
    static int* offset(void* p){return &static_cast<Property*>(p)->offset;}
    static int* element_size(void* p){return &static_cast<Property*>(p)->size;}
    static int* dimension(void* p){return &static_cast<Property*>(p)->dim;}
    static void** next(void* p){return &static_cast<Property*>(p)->next;}
    static std::wstring name(int,void* p){return static_cast<Property*>(p)->name;}
};
template<class F> bool loot_metadata_guard(F f){try{f();return true;}catch(...){return false;}}
bool base_loot_verified_server_binary(std::string&,bool reflected_floor_route){return build_ok && reflected_floor_route;}
std::string first_regex_value(const std::string&,std::initializer_list<const char*> keys){return text[*keys.begin()];}
double regex_number(const std::string&,const char* key,double fallback){return numbers.contains(key)?numbers[key]:fallback;}
std::uintptr_t parse_uobject_address(const std::string& s){try{return std::stoull(s);}catch(...){return 0;}}
std::string json_escape(const std::string& s){return s;}
bool committed_readable_address(std::uintptr_t a,std::size_t){return a&&readable;}
RC::Unreal::FVector make_vector(double x,double y,double z){return {float(x),float(y),float(z)};}
void* process_event_from_ue4ss_export(Object*,std::string&){return reinterpret_cast<void*>(1);}
bool invoke_process_event_noexcept(void*,Object*,Object*,void* data,unsigned long&){
    ++calls;auto* p=static_cast<SphereOverlapActorsParams*>(data);
    if(query_delay_ms)std::this_thread::sleep_for(std::chrono::milliseconds(query_delay_ms));
    types_ok=p->object_types.count==1&&p->object_types.max==1&&p->actors_to_ignore.count==0;
    received_types.clear();
    for(int i=0;i<p->object_types.count;++i)received_types.push_back(static_cast<std::uint8_t*>(p->object_types.data)[i]);
    p->out_actors={output.empty()?nullptr:output.data(),int(output.size()),int(output.size())};
    if(invalid_array)p->out_actors.max=-1;
    p->return_value=!output.empty();return invoke_ok;
}
Object* read_uobject_array_item_noexcept(const TArrayAbi* a,int i){return static_cast<Object**>(a->data)[i];}
void* RC::Unreal::FMemory::Realloc(void*,int,int){++frees;if(release_fault)throw 1;return nullptr;}
void append_json_string_array(std::ostringstream& o,const std::vector<std::string>& values){
    o<<'[';bool first=true;for(auto& s:values){if(!first)o<<',';first=false;o<<'"'<<s<<'"';}o<<']';
}
#include "base_loot_local_query.hpp"
int main(){
    for(int i=0;i<7;++i)props[i].next=&props[i+1];
    Object pawn{"BP_Prisoner_C /Game/Test.Pawn","/Script/SCUM.Prisoner",false,false,true};
    Object kismet{"KismetSystemLibrary /Script/Engine.Default__KismetSystemLibrary","/Script/Engine.KismetSystemLibrary"};
    Object item_class{"Class /Script/SCUM.Item","/Script/CoreUObject.Class"};
    Object function{"Function /Script/Engine.KismetSystemLibrary:SphereOverlapActors","/Script/CoreUObject.Function"};
    Object item{"Apple_C /Game/Test.Apple","/Game/Apple_C",true};
    Object chest{"Refrigerator_C /Game/Test.Chest","/Game/Refrigerator_C",true,true};
    auto bind=[&](const char* key,Object& o){registry.insert(reinterpret_cast<std::uintptr_t>(&o));text[key]=std::to_string(reinterpret_cast<std::uintptr_t>(&o));};
    bind("pawnAddress",pawn);bind("kismetAddress",kismet);bind("itemClassAddress",item_class);bind("functionAddress",function);
    bind("unused",item);bind("unused",chest);
    text["requestId"]="fixture";text["pawnFullName"]=pawn.name;
    numbers={{"localQueryVersion",1},{"objectType",1},{"radiusCm",7072},{"centerX",10},{"centerY",20},{"centerZ",30},{"maxActors",1000}};
    auto r=base_loot_local_query("");assert(r.first&&calls==1&&frees==0&&types_ok);
    assert(r.second.find("\"rawCount\":0")!=std::string::npos);
    output={&item,&chest,&item};r=base_loot_local_query("");assert(r.first&&frees==1);
    assert(r.second.find("\"chestPaths\":[\"Refrigerator_C /Game/Test.Chest\"]")!=std::string::npos);
    numbers["localQueryVersion"]=2;numbers["objectType"]=-1;
    const auto union_before=calls;r=base_loot_local_query("");
    assert(r.first&&calls==union_before+1&&received_types.size()==32);
    for(unsigned i=0;i<32;++i)assert(received_types[i]==i);
    assert(r.second.find("\"localQueryVersion\":2")!=std::string::npos);
    assert(r.second.find("\"candidatePaths\":[\"Apple_C /Game/Test.Apple\",\"Refrigerator_C /Game/Test.Chest\"]")!=std::string::npos);
    numbers["objectType"]=0;assert(!base_loot_local_query("").first&&calls==union_before+1);
    numbers["localQueryVersion"]=1;numbers["objectType"]=1;
    const int before=calls;
    text["pawnAddress"]="1";assert(!base_loot_local_query("").first&&calls==before);bind("pawnAddress",pawn);
    pawn.valid=false;assert(!base_loot_local_query("").first&&calls==before);pawn.valid=true;
    props[3].offset=32;assert(!base_loot_local_query("").first&&calls==before);props[3].offset=24;
    function.klass="wrong";assert(!base_loot_local_query("").first&&calls==before);function.klass="/Script/CoreUObject.Function";
    numbers["objectType"]=32;assert(!base_loot_local_query("").first&&calls==before);numbers["objectType"]=1;
    numbers["radiusCm"]=9000;assert(!base_loot_local_query("").first&&calls==before);numbers["radiusCm"]=7072;
    build_ok=false;assert(!base_loot_local_query("").first&&calls==before);build_ok=true;
    invalid_array=true;const int prior=frees;assert(!base_loot_local_query("").first&&frees==prior);invalid_array=false;
    invoke_ok=false;assert(!base_loot_local_query("").first&&frees==prior);invoke_ok=true;
    item.valid=false;r=base_loot_local_query("");assert(!r.first&&frees==prior+1);item.valid=true;
    numbers["maxActors"]=1;r=base_loot_local_query("");assert(!r.first&&r.second.find("\"candidatePaths\":[]")!=std::string::npos);
    assert(r.second.find("\"failureKind\":\"candidate-limit\"")!=std::string::npos);
    numbers["maxActors"]=1000;query_delay_ms=100;r=base_loot_local_query("");
    assert(!r.first&&r.second.find("\"failureKind\":\"budget-exceeded\"")!=std::string::npos);
    assert(r.second.find("\"invocationConfirmed\":true,\"arrayValid\":true,\"arrayReleased\":true")!=std::string::npos);
    assert(r.second.find("\"candidatePaths\":[],\"chestPaths\":[]")!=std::string::npos);
    // A slow failure is NOT a budget receipt, even when it exceeds 80 ms.
    invoke_ok=false;r=base_loot_local_query("");invoke_ok=true;
    assert(!r.first&&r.second.find("\"invocationConfirmed\":false")!=std::string::npos);
    assert(r.second.find("\"failureKind\":\"budget-exceeded\"")==std::string::npos);
    invalid_array=true;r=base_loot_local_query("");invalid_array=false;
    assert(!r.first&&r.second.find("\"arrayValid\":false")!=std::string::npos);
    assert(r.second.find("\"failureKind\":\"budget-exceeded\"")==std::string::npos);
    release_fault=true;r=base_loot_local_query("");release_fault=false;query_delay_ms=0;
    assert(!r.first&&r.second.find("\"failureKind\":\"array-release-failed\"")!=std::string::npos);
    assert(r.second.find("\"arrayReleased\":false")!=std::string::npos);
    std::cout<<"local query actual helper: empty/dedup/chest/identity/ABI/bounds/fault/free contracts passed\n";
}
