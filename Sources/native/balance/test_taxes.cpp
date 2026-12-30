// Only this fixture builder opens a writable database, under AGENT_TEST_TEMP.
#include "taxes.hpp"
#include <cassert>
#include <fstream>
#include <iostream>
#include <iterator>
#ifdef NDEBUG
#error Keep assertions enabled
#endif

using namespace balance;

static std::string contents(const fs::path& path) {
    std::ifstream input(path, std::ios::binary);
    assert(input);
    return std::string(std::istreambuf_iterator<char>(input), {});
}

static void check_xml() {
    using taxes::Item;
    const std::string basic="<LockSlot _assetId='Item:Lock_Item_Basic' LockHP='1'/>";
    const std::string bury="<Component Name='BuriableComponent' _isBuried='false'/>";
    const std::string display="<Component Name='NameableComponent' _name='A &amp; B' _netId='0'/>";
    const std::string heater="<Component Name='HeatSourceItemComponent'>";
    const std::string one="<HeatSource_0 FuelMass='400' IsBurning='true' HeatSourceID='-1234567890'/>";
    const std::string two="<HeatSource_1 IsBurning='false' HeatSourceID='0' FuelMass='0'/>";
    const std::string stock="<Item _bloodStage='0' _dryBloodStage='0' _isCrafted='false' _uncraftTime='0'"
        " _lastAccessTime='0' _healthRatioWhenCrafted='0' _activeAccessLevel='0'"
        " _pendingContainedItemsRadiationAmount='0' _forbiddenZoneEnterTimestamp='-1.0'"
        " _protectingFlagId='0'";
    const auto body="<ItemComponents>"+bury+display+"</ItemComponents>";
    const std::string freeXml=" _owningUserProfileId='0'>"+body+"<Locks/></Item>";
    const std::string lockedXml=" _owningUserProfileId='7'>"+body+"<Locks>"+basic+"</Locks></Item>";
    assert(Item(stock+freeXml).owner()==0);
    assert(Item(stock+lockedXml).owner()==7);
    assert(!Item(stock+" _owningUserProfileId='9'"+lockedXml).owner());
    assert(!Item(stock+" _untrusted='1'"+freeXml).owner());
    for (const auto bad : {"_bloodStage='0'","_activeAccessLevel='0'","_isCrafted='false'"}) {
        std::string row=stock+lockedXml;
        const auto start=row.find(bad);
        assert(start!=std::string::npos);
        assert(!Item(row.replace(start,std::string_view(bad).size(),"_bad='9'")).owner());
    }
    const auto parse=[&](const std::string& extra,const std::string& slots,const std::string& id="7") {
        return Item("<Item _owningUserProfileId='"+id+"'><ItemComponents>"+bury+extra+
                    "</ItemComponents><Locks>"+slots+"</Locks></Item>").owner();
    };
    for (const auto& source : {one,one+two}) {
        const auto side=display+heater+source+"</Component>";
        assert(parse(side,basic)==7);
        assert(parse(side,"","0")==0);
        assert(!parse(side,basic,"0"));
        assert(!parse(side+side,basic));
        assert(!parse(side+"<Component Name='Mystery'/>",basic));
    }
    assert(parse(display,basic)==7);
    for (const auto& invalid : std::vector<std::string>{
        heater+"</Component>",heater+two+"</Component>",heater+one+one+"</Component>",
        heater+one+two+two+"</Component>",heater+one+basic+"</Component>",
        "<Component Name='HeatSourceItemComponent' _owningUserProfileId='3'>"+one+"</Component>",
        "<Component Name='NameableComponent'>"+one+"</Component>",
        "<Component Name='NameableComponent' _profileId='99'/>",
        "<Component Name='HeatSourceItemComponent'/>",heater+one+"</Component><Component Name='x'/>",
        heater+"<HeatSource_0 HeatSourceID='0' FuelMass='1' IsBurning='false'>"+basic+"</HeatSource_0></Component>"
    }) assert(!parse(invalid,basic));
    for (const auto attrs : {"HeatSourceID='0'","HeatSourceID='0' FuelMass='1' IsBurning='0'",
        "HeatSourceID='0' IsBurning='true' FuelMass='1' owner='2'", "HeatSourceID='0' IsBurning='false' FuelMass='-1'",
        "HeatSourceID='1' IsBurning='true' FuelMass='nan'", "HeatSourceID='&#49;' IsBurning='false' FuelMass='1'"})
        assert(!parse(heater+"<HeatSource_0 "+attrs+"/></Component>",basic));
    for (const auto bad : {"","0","-1","+1","01","&#49;","9223372036854775808","1' _owningUserProfileId='1"})
        assert(!parse("",basic,bad));
    for (const auto& slots : std::vector<std::string>{
        basic+basic,"<LockSlot _assetId='other' LockHP='1'/>","<LockSlot _assetId='Item:BCULock_Item' LockHP='1'/>",
        "<LockSlot _assetId='Item:Lock_Item_Basic' LockHP='0'/>","<LockSlot _assetId='Item:Lock_Item_Basic'/>",
        "<LockSlot _assetId='Item:Lock_Item_Basic' LockHP='1' LockHP='1'/>",
        "<LockSlot _assetId='Item:Lock_Item_Basic' LockHP='nan'/>","<Other>"+basic+"</Other>",
        "<!--"+basic+"-->","</Locks><Locks>"+basic,"<LockSlot _assetId='Item:Lock_Item_Basic' LockHP='-1'/>"
    }) assert(!parse("",slots));
    assert(Item(" <Item _owningUserProfileId='0'> <Locks/> </Item> \n").owner()==0);
    assert(!Item("<Item _owningUserProfileId='1'/>").owner());
    assert(!Item("<Item _owningUserProfileId='1'><Locks/></Item>").owner());
    assert(!Item("<Item _owningUserProfileId='1'><Locks>"+basic+"</Locks></Item><Item/>").owner());
    assert(!Item("<!DOCTYPE Item><Item _owningUserProfileId='1'><Locks>"+basic+"</Locks></Item>").owner());
}

int wmain(int argc, wchar_t** argv) {
    check_xml();
    wchar_t buffer[32768];
    const auto length = GetEnvironmentVariableW(L"AGENT_TEST_TEMP", buffer, 32768);
    assert(length && length < 32768 && argc == 2);
    const fs::path home(buffer), db(argv[1]);
    assert(home == fs::current_path() && db == home / "test-taxes.dat" && !fs::exists(db));
    const std::string nonce = "fedcba9876543210fedcba9876543210", line = nonce + " snapshot\n";
    const auto read = [&] { return tax_answer(db, line); };
    const auto expect = [&](const std::string& part) {
        const auto answer = read();
        assert(answer.starts_with("{\"nonce\":\"" + nonce + "\",\"schema\":\"midway.vehicle-tax.snapshot.v1\","
                                  "\"complete\":true,\"live\":false,\"readOnly\":true,\"capturedAt\":"));
        assert(answer.ends_with("}\n") && answer.find('\n') == answer.size() - 1);
        assert(answer.find(part) != answer.npos);
    };
    assert(read().empty() && !fs::exists(db));
    assert(tax_answer("relative.dat",line).empty());
    sql::Connection fixture;
    const auto path = db.u8string();
    assert(fixture.available() && fixture.open_v2(reinterpret_cast<const char*>(path.c_str()),
           &fixture.db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, nullptr) == SQLITE_OK);
    const auto setup = [&](const std::string& query) {
        assert(fixture.exec(fixture.db, query.c_str(), nullptr, nullptr, nullptr) == SQLITE_OK);
    };
    setup("CREATE TABLE user_profile(id INTEGER,user_id,name TEXT);"
          "CREATE TABLE squad_member(user_profile_id INTEGER,squad_id INTEGER,rank INTEGER);"
          "CREATE TABLE squad(id INTEGER,name TEXT);"
          "CREATE TABLE vehicle_spawner(vehicle_entity_id INTEGER,vehicle_asset_id TEXT);");
    expect(R"("players":[],"vehicles":[],"unknownLocks":0,"unlocked":0,"basesComplete":false,"bases":[])");
    for (const auto& bad : {std::string(32,'A'), std::string(32,'g'), std::string(31,'0'),
                            std::string(33,'b'), std::string(32,'\0'), std::string()})
        assert(tax_answer(db, bad + " snapshot\n").empty());
    for (const auto bad : {"snapshot\n", "  snapshot\n", " snapshot\r\n", " snapshot", " snapshot\n\n",
                           " snapshot \n", " snapshot\n snapshot\n", " drop\n", " "})
        assert(tax_answer(db,nonce+bad).empty());
    assert(tax_answer(db,line+'\0').empty());
    const std::string steam = "7656119" + std::string(9,'0');
    setup("INSERT INTO user_profile VALUES (1,'" + steam + "1','Волк \"А\"'||char(10)||'\\'),"
          "(9007199254740993," + steam + "2,'Solo'),(3,NULL,'No account');"
          "INSERT INTO squad VALUES(10,'Team');"
          "INSERT INTO squad_member VALUES(1,10,4);"
          "CREATE TABLE base(id INTEGER PRIMARY KEY,name TEXT,owner_user_profile_id INTEGER,user_profile_id INTEGER);"
          "CREATE TABLE base_element(element_id INTEGER,base_id INTEGER,owner_profile_id INTEGER);"
          "CREATE TABLE base_element_flag(element_id INTEGER,overtaker_user_profile_id,overtake_end_time);"
          "INSERT INTO base VALUES(7,'Home',1,1);"
          "INSERT INTO base_element VALUES(9007199254740995,7,1),(2,7,3),(3,7,NULL);"
          "INSERT INTO base_element_flag VALUES(9007199254740995,NULL,'0');"
          "INSERT INTO vehicle_spawner VALUES(100,'Vehicle:Car'),(101,'Vehicle:Car');"
          "CREATE TABLE item_entity(entity_id INTEGER,xml TEXT);"
          "INSERT INTO item_entity VALUES(100,'<Item _owningUserProfileId=\"1\"><Locks/></Item>');");
    const auto before = contents(db);
    expect("\"profileId\":\"1\",\"steamId\":\"" + steam + "1\","
           R"("name":"Волк \"А\"\u000a\\","squadId":"10","squadName":"Team","rank":4)");
    expect("\"profileId\":\"9007199254740993\",\"steamId\":\"" + steam + "2\","
           R"("name":"Solo","squadId":"","squadName":"","rank":0}],"vehicles":[],"unknownLocks":2)");
    expect(R"("basesComplete":true,"bases":[{"baseId":"7","flagId":"9007199254740995",)"
           R"("ownerProfileId":"1","ownershipVerified":true,"overtakePending":false,"elementCount":3,"name":"Home"}])");
    assert(contents(db) == before);
    setup("CREATE TABLE vehicle_entity(entity_id INTEGER,item_container_entity_id INTEGER);"
          "INSERT INTO vehicle_entity VALUES(100,200),(101,201);"
          "INSERT INTO item_entity VALUES"
          "(200,'<Item _owningUserProfileId=\"1\"><Locks><LockSlot _assetId=\"Item:Lock_Item_Basic\" LockHP=\"1\"/></Locks></Item>'),"
          "(201,'<Item _owningUserProfileId=\"0\"><Locks/></Item>'),"
          "(202,'<Item _owningUserProfileId=\"1\"><Locks><LockSlot _assetId=\"Item:Lock_Item_Medium\" LockHP=\"0.875\"/></Locks></Item>');");
    const auto withCars=contents(db);
    expect(R"("vehicles":[{"entityId":"100","assetId":"Vehicle:Car","ownerProfileId":"1","lockCount":1}],)"
           R"("unknownLocks":0,"unlocked":1)");
    assert(read().find("LockSlot")==std::string::npos && contents(db)==withCars);
    setup("UPDATE vehicle_entity SET item_container_entity_id=202 WHERE entity_id=101;");
    expect(R"("entityId":"101","assetId":"Vehicle:Car","ownerProfileId":"1","lockCount":1}],"unknownLocks":0,"unlocked":0)");
    setup("UPDATE vehicle_entity SET item_container_entity_id=200 WHERE entity_id=101;");
    expect(R"("vehicles":[],"unknownLocks":2,"unlocked":0)");
    setup("UPDATE vehicle_entity SET item_container_entity_id=999 WHERE entity_id=101;"
          "UPDATE item_entity SET xml=replace(xml,'\"1\"','\"3\"') WHERE entity_id=200;");
    expect(R"("vehicles":[],"unknownLocks":2,"unlocked":0)");
    setup("UPDATE vehicle_entity SET item_container_entity_id=100 WHERE entity_id=100;"
          "UPDATE item_entity SET xml=(SELECT xml FROM item_entity WHERE entity_id=202) WHERE entity_id=100;");
    expect(R"("vehicles":[],"unknownLocks":2,"unlocked":0)");
    setup("UPDATE vehicle_entity SET item_container_entity_id=200 WHERE entity_id=100;"
          "UPDATE item_entity SET xml=printf('%20000s',xml) WHERE entity_id=200;");
    expect(R"("vehicles":[],"unknownLocks":2,"unlocked":0)");
    setup("INSERT INTO item_entity SELECT * FROM item_entity WHERE entity_id=200;");
    assert(read().empty());
    setup("DELETE FROM item_entity WHERE entity_id=200;");
    setup("BEGIN EXCLUSIVE;");
    assert(read().empty());
    setup("ROLLBACK;");
    expect(R"("ownershipVerified":true)");
    setup("UPDATE base_element_flag SET overtaker_user_profile_id=3;");
    expect(R"("overtakePending":true)");
    setup("UPDATE base_element_flag SET overtaker_user_profile_id=0,overtake_end_time=1;");
    expect(R"("overtakePending":true)");
    setup("UPDATE base_element_flag SET overtake_end_time=NULL; UPDATE base SET user_profile_id=3;");
    expect(R"("ownerProfileId":"","ownershipVerified":false,"overtakePending":false)");
    setup("UPDATE base SET user_profile_id=NULL; UPDATE base_element SET owner_profile_id=3 WHERE element_id>3;"
          "UPDATE base SET owner_user_profile_id=3;");
    expect(R"("ownerProfileId":"","ownershipVerified":false)");
    setup("UPDATE base SET owner_user_profile_id=1; UPDATE base_element SET owner_profile_id=1;"
          "INSERT INTO base_element_flag VALUES(2,0,NULL);");
    expect(R"("ownerProfileId":"","ownershipVerified":false)");
    setup("DELETE FROM base_element_flag WHERE element_id=2; INSERT INTO base_element VALUES(2,7,1);");
    assert(read().empty());
    setup("DELETE FROM base_element WHERE element_id=2; INSERT INTO base_element_flag VALUES(77,0,NULL);");
    assert(read().empty());
    setup("DELETE FROM base_element_flag WHERE element_id=77; DROP TABLE base;"
          "CREATE TABLE base(id INTEGER PRIMARY KEY); INSERT INTO base VALUES(7);");
    expect(R"("ownershipVerified":true,"overtakePending":false,"elementCount":2,"name":"")");
    setup("INSERT INTO squad_member VALUES(1,10,4);");
    assert(read().empty());
    setup("DELETE FROM squad_member; INSERT INTO squad_member VALUES(1,99,4);");
    assert(read().empty());
    setup("UPDATE squad_member SET squad_id=10,rank=5;");
    assert(read().empty());
    setup("UPDATE squad_member SET rank=0; INSERT INTO user_profile SELECT * FROM user_profile WHERE id=1;");
    assert(read().empty());
    setup("DELETE FROM user_profile WHERE rowid=(SELECT MAX(rowid) FROM user_profile);"
          "INSERT INTO user_profile VALUES(4,'" + steam + "1','Second');");
    expect("\"profileId\":\"4\",\"steamId\":\"" + steam + "1\"");
    setup("UPDATE user_profile SET name=CAST(x'FF' AS TEXT) WHERE id=4;");
    assert(read().empty());
    setup("DELETE FROM user_profile WHERE id=4; INSERT INTO vehicle_spawner VALUES(100,'Vehicle:Car');");
    assert(read().empty());
    setup("DELETE FROM vehicle_spawner; WITH RECURSIVE n(i) AS (SELECT 10 UNION ALL SELECT i+1 FROM n WHERE i<4103)"
          " INSERT INTO user_profile SELECT i,NULL,NULL FROM n;");
    assert(read().empty());
    setup("DELETE FROM user_profile WHERE id BETWEEN 10 AND 4103;");
    expect(R"("vehicles":[],"unknownLocks":0)");
    setup("DROP TABLE squad; CREATE VIEW squad AS SELECT 10 id,'Team' name;");
    assert(read().empty());
    std::cout << "Tax snapshot: read-only, scope, identities, squads, flags, locks, limits and failure cases OK\n";
    return 0;
}
