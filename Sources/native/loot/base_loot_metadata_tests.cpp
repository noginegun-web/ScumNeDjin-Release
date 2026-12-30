#include "base_loot_metadata.hpp"
#include <iostream>
#include <map>
#include <stdexcept>
#include <vector>

namespace m = midway::loot::metadata;
static unsigned checks{};
static void check(bool result, const char* label)
{
    ++checks;
    if (!result) throw std::runtime_error(label);
}
struct Fixture : m::Access
{
    struct Property { m::Type type; std::string structure; m::View view; };
    std::map<std::uintptr_t, m::Identity> objects;
    std::map<std::uintptr_t, std::vector<std::string>> ancestors;
    std::map<std::uintptr_t, m::View> roots;
    std::map<std::pair<std::uintptr_t, std::wstring>, Property> properties;
    std::map<std::uintptr_t, std::uintptr_t> links, outers;
    unsigned calls{}, fail_at{}, actor_reads{};
    bool fault{}, stale{}, floor_valid{true}, nonfinite{}, swap_presence{}, swap_inventory{}, empty_name{}, invalid_name{}, actor_location_failed{};
    std::int64_t flag{25};
    m::Point location{10,20,30};
    m::Point actor_point{110,120,130};
    bool step() { ++calls; if (fail_at && calls >= fail_at) fault = true; return !fault; }
    bool budget() override { return step(); }
    void add(std::uintptr_t n, const char* klass, std::vector<std::string> parents)
    {
        objects[n] = {n, n + 10000, static_cast<int>(n), static_cast<int>(n + 7), "Object /Map.Object" + std::to_string(n), klass};
        ancestors[n] = std::move(parents); roots[n] = {n, n + 10000, 0, 1024};
    }
    void prop(std::uintptr_t object, const wchar_t* name, m::Type type, std::uintptr_t data, const char* structure = "")
    {
        properties[{object, name}] = {type, structure, {data, data + 10000, data + 20000, 16}};
    }
    explicit Fixture(bool chest)
    {
        add(100, chest ? "/Game/TestChest_C" : "/Game/TestItem_C", chest ? std::vector<std::string>{"/Script/SCUM.Item", "/Script/SCUM.ChestItem"} : std::vector<std::string>{"/Script/SCUM.Item"});
        if (chest)
        {
            add(200, "/Script/SCUM.ChestInventoryComponent", {"/Script/SCUM.ChestInventoryComponent"});
            add(300, "/Script/SCUM.NameableItemComponent", {"/Script/SCUM.NameableItemComponent"});
            prop(100,L"_inventory",m::Type::object,101); links[101]=200; outers[200]=100;
            prop(100,L"_nameableItemComponent",m::Type::object,102); links[102]=300; outers[300]=100;
            prop(300,L"_nameData",m::Type::structure,301,"/Script/SCUM.ItemNameReplicationData");
            prop(301,L"Name",m::Type::string,302);
            prop(100,L"_protectingFlagId",m::Type::structure,103,"/Script/SCUM.DbIntegerId");
            prop(103,L"Value",m::Type::integer64,104);
        }
        else
        {
            add(400,"/Script/SCUM.ItemPresence_OnTheFloor",{"/Script/SCUM.ItemPresence"});
            prop(100,L"_serverPresence",m::Type::object,105); links[105]=400; outers[400]=100;
            prop(400,L"Data",m::Type::structure,401,"/Script/SCUM.ItemPresence_OnTheFloor_RepData");
            prop(401,L"IsValid",m::Type::boolean,402);
            prop(401,L"Location",m::Type::structure,403,"/Script/Engine.Vector_NetQuantize10");
            prop(403,L"X",m::Type::real,404); prop(403,L"Y",m::Type::real,405); prop(403,L"Z",m::Type::real,406);
        }
    }
    m::Request request(const char* kind)
    { return {100,objects.at(100).full_name,kind,false,-1,0}; }
    bool identify(std::uintptr_t address, m::Identity& out) override
    {
        if (!step() || !objects.count(address)) return false;
        out = objects.at(address);
        if (address == 100 && ++actor_reads > 1 && stale) ++out.serial;
        return true;
    }
    bool derives(const m::Identity& object, std::string_view expected) override
    {
        if (!step()) return false;
        for (auto& name : ancestors[object.address]) if (name == expected) return true;
        return false;
    }
    bool root(const m::Identity& object, m::View& out) override
    { if (!step()) return false; out = roots.at(object.address); return true; }
    bool field(const m::View& object, const wchar_t* name, m::Type type, const char* structure, m::View& out) override
    {
        if (!step()) return false;
        auto found = properties.find({object.data,name});
        if (found == properties.end() || type != found->second.type || (structure && structure != found->second.structure)) return false;
        out = found->second.view; return true;
    }
    bool object(const m::View& value, m::Identity& out) override
    {
        if (!step()) return false;
        if ((swap_presence && value.data==105 && actor_reads>1) || (swap_inventory && value.data==101 && actor_reads>1)) return false;
        return links.count(value.data) && identify(links.at(value.data),out);
    }
    bool outer(const m::Identity& object, m::Identity& out) override
    { return step() && outers.count(object.address) && identify(outers.at(object.address),out); }
    bool text(const m::View&,std::u16string& out) override
    { if (!step()) return false; out = invalid_name ? std::u16string(1,0xd800) : empty_name ? u"" : u"Патроны 🎯"; return true; }
    bool boolean(const m::View&,bool& out) override { out=floor_valid; return step(); }
    bool number(const m::View& value,double& out) override
    { out=nonfinite ? std::numeric_limits<double>::quiet_NaN() : value.data==404 ? location.x : value.data==405 ? location.y : location.z; return step(); }
    bool integer(const m::View&,std::int64_t& out) override { out=flag; return step(); }
    bool actor_location(const m::Identity&,m::Point& out) override { out=actor_point; return step() && !actor_location_failed; }
};
static void policies()
{
    for (const bool chest : {false,true})
    {
        const char* kind=chest ? "chest" : "item";
        Fixture clean(chest); auto request=clean.request(kind); auto good=m::read(clean,request);
        check(good.eligible && good.read_status=="ready","positive typed fixture");
        check(good.actor.versioned() && good.location_known,"positive receipt identity/location");
        check(!good.expected_provided && !good.expected_matched,"first read cannot invent expected identity");
        if(chest) check(good.name_known && good.inventory_owner_matches && good.protection_known && good.name==u"Патроны 🎯","chest name/ownership");
        else
        {
            check(good.presence_status=="floor" && good.presence_read_status=="ready" && !good.owner.versioned(),"floor proof does not invent inventory owner");
            check(good.location_source=="existing-native-actor-location" && good.location.x==110 && good.location.y==120 && good.location.z==130 && good.location.x!=clean.location.x,"receipt location uses distinct fresh actor point, not replicated floor position");
        }
        for(unsigned fail=1;fail<=clean.calls;++fail)
        {
            Fixture f(chest); f.fail_at=fail;
            auto bad=m::read(f,request);
            check(!bad.eligible && bad.read_status!="ready","every failing accessor/budget fails closed");
        }
        for(auto [key, property]:clean.properties)
        {
            Fixture missing(chest); missing.properties.erase(key);
            check(!m::read(missing,request).eligible,"missing reflected property fails closed");
            Fixture wrong(chest); wrong.properties[key].type = property.type==m::Type::object ? m::Type::real : m::Type::object;
            check(!m::read(wrong,request).eligible,"wrong reflected property type fails closed");
            if(!property.structure.empty())
            {
                Fixture wrong_struct(chest); wrong_struct.properties[key].structure="/Script/Unknown.Lookalike";
                check(!m::read(wrong_struct,request).eligible,"wrong struct identity fails closed");
            }
        }
        Fixture stale(chest); stale.stale=true;
        check(!m::read(stale,request).eligible,"changed serial during read fails closed");
        Fixture unversioned(chest); unversioned.objects[100].serial=0;
        check(m::read(unversioned,request).reason=="actor-identity-unversioned","zero serial not allocated or promoted");
        Fixture name(chest); request.full_name+="_other";
        check(!m::read(name,request).eligible,"exact full name required");
        request=clean.request(kind); request.expected_provided=true; request.expected_index=100; request.expected_serial=107;
        Fixture expected(chest); good=m::read(expected,request);
        check(good.eligible && good.expected_matched,"fresh matching receipt");
        ++request.expected_serial; Fixture bad_serial(chest);
        check(m::read(bad_serial,request).reason=="actor-identity-stale","stale expected serial");
        --request.expected_serial; ++request.expected_index; Fixture bad_index(chest);
        check(!m::read(bad_index,request).eligible,"stale expected registry index");
    }
    Fixture floor(false); floor.floor_valid=false; check(!m::read(floor,floor.request("item")).eligible,"invalid floor data");
    Fixture nan(false); nan.nonfinite=true; check(!m::read(nan,nan.request("item")).eligible,"nonfinite floor location");
    Fixture beyond(true); beyond.actor_point.x=1e8; check(!m::read(beyond,beyond.request("chest")).eligible,"coordinate sanity");
    Fixture actor_fail(false); actor_fail.actor_location_failed=true; check(m::read(actor_fail,actor_fail.request("item")).reason=="item-actor-location-unavailable","floor presence cannot bypass failed actor location");
    Fixture actor_nan(false); actor_nan.actor_point.x=std::numeric_limits<double>::quiet_NaN(); check(!m::read(actor_nan,actor_nan.request("item")).eligible,"invalid actor coordinate cannot reuse replicated floor coordinate");
    Fixture swapped(false); swapped.swap_presence=true; check(!m::read(swapped,swapped.request("item")).eligible,"presence pointer changed");
    Fixture swapped_inv(true); swapped_inv.swap_inventory=true; check(!m::read(swapped_inv,swapped_inv.request("chest")).eligible,"inventory pointer changed");
    Fixture named(true); named.empty_name=true; auto result=m::read(named,named.request("chest"));
    check(result.name_known && result.name.empty() && !result.eligible && result.reason=="chest-name-empty","empty name known but cannot sort");
    Fixture surrogate(true); surrogate.invalid_name=true; check(!m::read(surrogate,surrogate.request("chest")).eligible,"invalid name Unicode");
    Fixture unprotected(true); unprotected.flag=0; result=m::read(unprotected,unprotected.request("chest"));
    check(result.eligible && result.protection_known && result.protecting_flag_id==0 &&
        result.reason=="metadata-ready-not-access-authority","readable zero is not an access decision; caller must check squad and zone");
    Fixture negative_protection(true); negative_protection.flag=-1;
    check(!m::read(negative_protection,negative_protection.request("chest")).eligible,"negative protection remains unproven");
    Fixture wrong_owner(true); wrong_owner.outers[200]=300; check(!m::read(wrong_owner,wrong_owner.request("chest")).eligible,"inventory owner mismatch");
    Fixture bad_component(true); bad_component.outers[300]=200; check(!m::read(bad_component,bad_component.request("chest")).eligible,"name component owner mismatch");
    Fixture bad_presence(false); bad_presence.outers[400]=400; check(!m::read(bad_presence,bad_presence.request("item")).eligible,"presence outer mismatch");
    for(const char* klass : {"/Script/SCUM.ItemPresence_InTheInventory","/Script/SCUM.ItemPresence_Attachment","/Game/OnTheFloorLookalike_C"})
    {
        Fixture item(false); item.objects[400].class_name=klass;
        result=m::read(item,item.request("item"));
        check(!result.eligible && result.presence_status!="floor","nonfloor/lookalike cannot pass");
    }
}
static void parser()
{
    const std::string before="{\"id\":\"test\",\"command\":\"base_loot_target_metadata\",\"inlineGameThread\":true,\"payload\":";
    const std::string payload="{\"metadataVersion\":1,\"kind\":\"chest\",\"actorFullName\":\"Object /Map.Object100\",\"actorAddress\":\"0x64\"";
    m::Request request;
    check(m::parse_request(before+payload+"}}",request) && request.address==100 && !request.expected_provided,"valid exact command");
    check(m::parse_request(before+payload+",\"actorIndex\":100,\"actorSerial\":107}}",request) && request.expected_provided,"valid recheck pair");
    for(const auto* tail : {",\"actorIndex\":100",",\"actorSerial\":107",",\"actorIndex\":-1,\"actorSerial\":107",",\"actorIndex\":100,\"actorSerial\":0",",\"actorIndex\":100,\"actorSerial\":2147483648",",\"actorIndex\":\"100\",\"actorSerial\":107",",\"actorIndex\":100.0,\"actorSerial\":107",",\"actorIndex\":1e2,\"actorSerial\":107",",\"actorIndex\":null,\"actorSerial\":107",",\"kind\":\"item\"",",\"k\\u0069nd\":\"item\"",",\"nested\":{}",",\"actorAddress\":\"0x64oops\""})
        check(!m::parse_request(before+payload+tail+"}}",request),"malformed/duplicate/partial input rejected");
    for(const auto& value : {before+payload+"}} trailing",before+payload+"}",before+payload+",}}",payload+"}",std::string(32769,' ')})
        check(!m::parse_request(value,request),"complete bounded envelope required");
    std::uint64_t number{};
    for(const auto* value : {"+100","-100"," 100","100 ","0x64!","18446744073709551616",""})
        check(!m::unsigned_text(value,UINT64_MAX,number),"address integer whole string");
}
static void primitives()
{
    struct Comma : std::numpunct<char> { char do_decimal_point() const override { return ','; } };
    const auto previous = std::locale();
    std::locale::global(std::locale(previous,new Comma));
    auto json=m::json_stream(); json << 1.25 << ',' << true;
    std::locale::global(previous);
    check(json.str()=="1.25,true","production metadata stream is classic under comma locale");
    std::uintptr_t result{};
    for(std::int32_t offset=-2;offset<=66;++offset)
        for(std::int32_t size=-1;size<=66;++size)
        {
            const bool expected=offset>=0 && size>0 && offset<=64 && size<=64-offset;
            check(m::field_range(1000,64,offset,size,1,result)==expected,"reflected field containment");
        }
    check(!m::field_range(UINTPTR_MAX-4,8,2,4,1,result),"pointer wrap rejected");
    check(!m::field_range(100,64,0,4,2,result),"fixed array not scalar");
    check(!m::field_range(100,1024*1024+1,0,4,1,result),"oversized schema rejected");
    check(m::valid_utf16(u"Патроны 🎯") && m::valid_utf16(u""),"valid name UTF16");
    check(m::valid_utf16(std::u16string(256,u'a')) && !m::valid_utf16(std::u16string(257,u'a')),"name bound");
    check(!m::valid_utf16(std::u16string(1,0xdc00)) && !m::valid_utf16(u"a\nb") && !m::valid_utf16(std::u16string(1,0)),"unpaired surrogate/control rejected");
    check(m::valid_utf8("ASCII") && m::valid_utf8("\xD0\xAF\xF0\x9F\x8E\xAF"),"valid request UTF8");
    for(const auto* text : {"\x80","\xC0\xAF","\xE0\x80\x80","\xED\xA0\x80","\xF4\x90\x80\x80","\xF0\x9F"})
        check(!m::valid_utf8(text),"malformed request UTF8 rejected");
}
int main()
{
    try { policies(); parser(); primitives(); std::cout<<checks<<" actual metadata policy checks PASS; inert fixtures, not game ABI proof\n"; }
    catch(const std::exception& e) { std::cerr<<"FAIL: "<<e.what()<<" after "<<checks<<" checks\n"; return 1; }
}
