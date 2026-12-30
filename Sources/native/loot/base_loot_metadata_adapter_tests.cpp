// Executes the production Windows adapter against inert, explicit SDK export
// doubles. No UE4SS.dll is loaded and no game/world/process is inspected.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include "base_loot_metadata.hpp"
#include <array>
#include <chrono>
#include <cstring>
#include <map>
#include <memory>
#include <iostream>
#include <stdexcept>
#include <type_traits>
#include <unordered_set>
#include <utility>
#include <vector>

struct FUObjectItemAbi { std::uintptr_t object{}; std::int32_t flags{},cluster_root_index{},serial_number{},padding{}; };
struct TArrayAbi { void* data{}; std::int32_t count{},max{}; };
static std::vector<std::pair<std::uintptr_t,std::size_t>> ranges;
static bool committed_readable_address(std::uintptr_t pointer,std::size_t bytes=sizeof(void*))
{
    for(auto [start,size]:ranges) if(pointer>=start && pointer-start<=size && bytes<=size-(pointer-start)) return true;
    return false;
}
template<class T> static bool safe_read(std::uintptr_t pointer,T& out)
{ if(!committed_readable_address(pointer,sizeof(T))) return false; std::memcpy(&out,reinterpret_cast<void*>(pointer),sizeof(T)); return true; }
static bool safe_copy_from_address(void* out,std::uintptr_t pointer,std::size_t bytes)
{ if(!committed_readable_address(pointer,bytes)) return false; std::memcpy(out,reinterpret_cast<void*>(pointer),bytes); return true; }
static std::string narrow(const std::wstring& text)
{
    std::string out;
    for(const auto c:text) { if(c>127) throw std::runtime_error("fixture name must be ASCII"); out+=static_cast<char>(c); }
    return out;
}
static std::string object_path_from_full_name(const std::string& name)
{ const auto space=name.find(' '); return space==std::string::npos ? name : name.substr(space+1); }
namespace RC::Unreal
{
    struct UObject { std::array<std::byte,32> object_data{}; std::wstring name; std::wstring GetFullName() { return name; } };
    struct FVector { float x{},y{},z{}; };
}
static bool actor_location_noexcept(RC::Unreal::UObject*,RC::Unreal::FVector& out) { out={1,2,3}; return true; }

#include "base_loot_metadata_adapter.hpp"

struct Node : RC::Unreal::UObject
{
    int index{1}, dimension{1}, element{4}, offset{}, size{128};
    void* clazz{}, *outer{}, *super{}, *child{}, *next{}, *structure{};
    FUObjectItemAbi slot;
    std::wstring field_name,field_class_name;
    bool pending{},bool_value{};
    alignas(16) std::array<std::byte,128> storage{};
};
static std::map<void*,Node*> nodes;
static bool cpp_exception{},seh_exception{};
static Node& node(void* value)
{
    if(cpp_exception) throw std::runtime_error("inert missing UE4SS offset");
    if(seh_exception) RaiseException(EXCEPTION_ACCESS_VIOLATION,0,0,nullptr);
    return *nodes.at(value);
}
struct Fixture
{
    std::vector<std::unique_ptr<Node>> owned;
    LootMetadataExports api{false};
    Node *object{},*klass{},*float_class{},*field{};
    Node& add(const wchar_t* name)
    {
        auto ptr=std::make_unique<Node>(); ptr->name=name;
        auto& n=*ptr; owned.push_back(std::move(ptr)); nodes[&n]=&n;
        ranges.push_back({reinterpret_cast<std::uintptr_t>(&n),sizeof(n)});
        n.slot={reinterpret_cast<std::uintptr_t>(&n),0,0,17,0}; n.clazz=&n;
        return n;
    }
    Fixture()
    {
        nodes.clear(); ranges.clear(); cpp_exception=false; seh_exception=false;
        api.dimension=[](void* x){return &node(x).dimension;}; api.element_size=[](void* x){return &node(x).element;};
        api.offset=[](void* x){return &node(x).offset;}; api.properties_size=[](void* x){return &node(x).size;};
        api.structure=[](void* x){return &node(x).structure;}; api.children=[](void* x){return &node(x).child;};
        api.next=[](void* x){return &node(x).next;}; api.super=[](void* x){return &node(x).super;};
        api.field_class=[](void* x){return &node(x).clazz;}; api.object_class=api.field_class;
        api.outer=[](void* x){return &node(x).outer;};
        api.field_name=[](void* x,std::wstring* out)->void* { *out=node(x).field_name; return out; };
        api.field_class_name=[](void* x,std::wstring* out)->void* { *out=node(x).field_class_name; return out; };
        api.boolean=[](void* x,const void*){return node(x).bool_value;};
        api.characters=[](void* x)->void* {return x;};
        api.internal_index=[](void* x){return node(x).index;};
        api.object_item=[](void* x)->void* {return &node(x).slot;};
        api.item_valid=[](void* x,bool even_pending){
            auto* slot=static_cast<FUObjectItemAbi*>(x); return even_pending || !node(reinterpret_cast<void*>(slot->object)).pending;
        }; api.ready=true;
        object=&add(L"Actor /Map.Object1"); klass=&add(L"Class /Script/Test.Actor");
        object->clazz=klass; float_class=&add(L"Unused"); float_class->field_class_name=L"FloatProperty";
        field=&add(L"Unused"); field->field_name=L"X"; field->clazz=float_class; klass->child=field;
        float value=12.5f; std::memcpy(object->storage.data(),&value,sizeof(value));
    }
    loot_meta::View view()
    { return {reinterpret_cast<std::uintptr_t>(object->storage.data()),reinterpret_cast<std::uintptr_t>(klass),0,128}; }
};
static unsigned checks{};
static void check(bool value,const char* label)
{ ++checks; if(!value) throw std::runtime_error(label); }
int main()
{
    try
    {
        {
            // Exercise the real MSVC x64 *member* string-return ABI, not only
            // free-function test doubles (which hid the original register swap).
            struct Member { std::wstring value=std::wstring(100,L'Z'); __declspec(noinline) std::wstring get() { return value; } } object;
            auto member=&Member::get;
            LootMetadataExports::GetName entry{};
            static_assert(sizeof(member)==sizeof(entry));
            std::memcpy(&entry,&member,sizeof(entry));
            check(LootMetadataExports::name(entry,&object)==object.value,"real member sret this/return register ordering");
        }
        {
            Fixture f; LootMetadataAccess a(f.api); loot_meta::View field; double value{}; loot_meta::Identity id;
            check(a.identify(reinterpret_cast<std::uintptr_t>(f.object),id) && id.serial==17 && id.full_name=="Actor /Map.Object1","actual identify uses supplied registry/exports");
            check(a.field(f.view(),L"X",loot_meta::Type::real,nullptr,field) && a.number(field,value) && value==12.5,"actual reflected float read");
            check(a.derives(id,"/Script/Test.Actor"),"actual class exact match");
            check(!a.derives(id,"/Script/Test.Lookalike") && a.budget(),"proven class chain end is negative not failure");
        }
        for(const auto scenario:{0,1,2,3,4,5,6,7,8,9,10,11,12,13})
        {
            Fixture f; LootMetadataAccess a(f.api); loot_meta::View out; loot_meta::Identity id;
            if(scenario==0) f.float_class->field_class_name=L"ObjectProperty";
            if(scenario==1) f.field->offset=126;
            if(scenario==2) f.field->dimension=2;
            if(scenario==3) f.field->element=8;
            if(scenario==4) f.field->offset=-1;
            if(scenario==5) f.klass->child=nullptr;
            if(scenario==6) { f.field->field_name=L"Other"; f.field->next=f.field; }
            if(scenario==7) { f.klass->child=nullptr; f.klass->super=f.klass; }
            if(scenario==8) f.klass->slot.object=0;
            if(scenario==9) f.klass->pending=true;
            if(scenario==10) f.klass->size=1024*1024+1;
            if(scenario==11) cpp_exception=true;
            if(scenario==12) seh_exception=true;
            if(scenario==13) f.api.ready=false;
            check(!a.field(f.view(),L"X",loot_meta::Type::real,nullptr,out),"actual adapter rejects failed schema/type/offset/exception/cycle");
        }
        {
            Fixture f; LootMetadataAccess a(f.api); loot_meta::Identity id;
            f.object->slot.serial_number=0;
            check(a.identify(reinterpret_cast<std::uintptr_t>(f.object),id) && !id.versioned(),"adapter does not allocate serial");
            check(f.object->slot.serial_number==0,"serial remains unchanged");
        }
        {
            Fixture f; LootMetadataAccess a(f.api); loot_meta::Identity id;
            f.object->slot.object=reinterpret_cast<std::uintptr_t>(f.klass);
            check(!a.identify(reinterpret_cast<std::uintptr_t>(f.object),id),"registry slot must reference requested object");
        }
        {
            Fixture f; LootMetadataAccess a(f.api); loot_meta::View out;
            f.float_class->field_class_name=L"StructProperty"; f.field->element=16;
            auto& structure=f.add(L"ScriptStruct /Script/Test.Struct"); structure.size=16; f.field->structure=&structure;
            check(a.field(f.view(),L"X",loot_meta::Type::structure,"/Script/Test.Struct",out) && out.schema==reinterpret_cast<std::uintptr_t>(&structure),"actual typed struct schema");
        }
        for(const bool wrong_size:{false,true})
        {
            Fixture f; LootMetadataAccess a(f.api); loot_meta::View out;
            f.float_class->field_class_name=L"StructProperty"; f.field->element=16;
            auto& structure=f.add(L"ScriptStruct /Script/Test.Struct"); structure.size=wrong_size ? 15 : 16; f.field->structure=&structure;
            check(!a.field(f.view(),L"X",loot_meta::Type::structure,wrong_size ? "/Script/Test.Struct" : "/Script/Test.Lookalike",out),"actual struct exact identity/size");
        }
        for(int test=0;test<6;++test)
        {
            Fixture f; LootMetadataAccess a(f.api); std::u16string text;
            std::array<char16_t,4> chars{u'A',u'B',u'C',0}; ranges.push_back({reinterpret_cast<std::uintptr_t>(chars.data()),sizeof(chars)});
            TArrayAbi array{chars.data(),4,4}; ranges.push_back({reinterpret_cast<std::uintptr_t>(&array),sizeof(array)});
            loot_meta::View value{reinterpret_cast<std::uintptr_t>(&array),0,0,sizeof(array)};
            if(test==1) array.count=258;
            if(test==2) array.max=3;
            if(test==3) chars[3]=u'D';
            if(test==4) chars[1]=0xd800;
            if(test==5) array.data=nullptr;
            check(a.text(value,text)==(test==0),"actual FString getter/copy/count/terminator/Unicode");
        }
        {
            Fixture f; LootMetadataAccess a(f.api); loot_meta::View out; Node* previous=nullptr;
            for(unsigned i=0;i<513;++i)
            {
                auto& current=f.add(L"Unused"); current.field_name=L"Other"; current.clazz=f.float_class;
                if(previous) previous->next=&current; else f.klass->child=&current;
                previous=&current;
            }
            check(!a.field(f.view(),L"X",loot_meta::Type::real,nullptr,out) && !a.budget(),"actual bounded field count");
        }
        std::cout<<checks<<" actual Windows adapter checks PASS; no UE4SS/game loaded\n";
    }
    catch(const std::exception& e) { std::cerr<<"FAIL: "<<e.what()<<" after "<<checks<<" checks\n"; return 1; }
}
