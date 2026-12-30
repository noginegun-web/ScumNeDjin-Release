#include "raid.hpp"
#include <cassert>
#include <iostream>
#ifdef NDEBUG
#error Keep assertions enabled
#endif

using namespace balance;
int wmain(int argc,wchar_t** argv) {
    wchar_t buffer[32768];
    const auto length=GetEnvironmentVariableW(L"AGENT_TEST_TEMP",buffer,32768);
    assert(length && length<32768 && argc==2);
    const fs::path home(buffer), db(argv[1]);
    assert(home==fs::current_path() && db==home/"test-raid.dat" && !fs::exists(db));
    const auto steam=[](int n){ return std::string("7656119")+std::to_string(1000000000+n); };
    const auto owner=steam(1),member=steam(2),visitor=steam(3),other=steam(4);
    const auto prefix=std::string(32,'b')+" ";
    const auto purchase="buy 0 42 "+owner;
    const auto ids=owner+" "+member+" "+other+" "+visitor;
    const auto data="zone 0 square -1.42e6 3.75e+5 5000 "+visitor+" "+ids;
    const auto check=[&](const std::string& input,const std::string& bits="") {
        const auto expected=prefix+(bits.empty()?"ERROR":input+" "+bits)+"\n";
        assert(raid_answer(db,prefix+input+"\n")==expected);
    };
    check(purchase);
    assert(!fs::exists(db) && raid_answer(db,"invalid").empty());
    sql::Connection w;
    const auto path=db.u8string();
    assert(w.available() && w.open_v2(reinterpret_cast<const char*>(path.c_str()),&w.db,
           SQLITE_OPEN_READWRITE|SQLITE_OPEN_CREATE,nullptr)==SQLITE_OK);
    const auto exec=[&](const std::string& query){
        assert(w.exec(w.db,query.c_str(),nullptr,nullptr,nullptr)==SQLITE_OK);
    };
    exec("CREATE TABLE user_profile(id INTEGER,user_id);"
         "CREATE TABLE squad_member(user_profile_id INTEGER,squad_id INTEGER);CREATE TABLE squad(id INTEGER);"
         "CREATE TABLE base(id INTEGER,owner_user_profile_id INTEGER,user_profile_id INTEGER);"
         "CREATE TABLE base_element(element_id INTEGER,base_id INTEGER,location_x,location_y,location_z,owner_profile_id INTEGER);"
         "CREATE TABLE base_element_flag(element_id INTEGER,overtaker_user_profile_id,overtake_end_time);"
         "INSERT INTO base VALUES(17,-1,42);INSERT INTO base_element VALUES(3,17,-1420000,375000,10.5,42);"
         "INSERT INTO base_element_flag VALUES(3,0,NULL);"
         "INSERT INTO user_profile VALUES(42,'"+owner+"'),(43,"+member+"),(44,'"+visitor+"'),(45,'"+other+"');");
    check(purchase,"0"); check("buy 1 42 "+owner,"1"); check("buy 1 43 "+owner);
    check("zone 1 square -1415000 380000 5000 "+visitor+" "+ids,"1000");
    check("zone 1 circle -1415000 380000 5000 "+visitor+" "+ids,"0000");
    check("zone 1 circle -1415000 375000 5000 - "+ids,"1000");
    exec("INSERT INTO squad VALUES(22),(23); INSERT INTO squad_member VALUES(42,22),(43,22),(45,23);"
         "INSERT INTO base VALUES(18,NULL,45);INSERT INTO base_element VALUES(4,18,0,5000,10.5,45);"
         "INSERT INTO base_element_flag VALUES(4,'0',NULL);");
    check(purchase,"1"); check("buy 0 43 "+member,"1"); check("buy 1 44 "+visitor,"0");
    check("buy 0 45 "+other,"1"); check(data,"1100");
    check("zone 1 square -1420000 375000 5000 "+member+" "+owner+" "+member,"11");
    check("kill 1 "+member+" "+owner,"0"); check("kill 1 "+visitor+" "+owner,"1");
    check("kill 0 "+other+" "+member,"1"); check("kill 1 "+visitor+" "+visitor);
    check("kill 1 "+steam(5)+" "+owner);
    check("zone 1 square 0 5000 100 - "+ids,"0010");
    check("zone 1 square 10 5 1 - "+ids); check("zone 0 square 1 0 100001 - "+ids);
    check("zone 1 square 0 0 5000 "+member+" "+ids);
    check("zone 1 circle 1e999 0 1000 - "+ids); check("zone 1 circle -1.3e-700 0 1000 - "+ids);
    check("buy 1 42 "+owner+" "+member); check("buy 2 42 "+owner); check("buy 0 042 "+owner);
    check(data+" "); check(data+"\n"); check(data+" "+owner); check(data+" "+steam(5));
    check("zone 1 square -1420000 375000 100 - "+owner+" "+owner);
    std::string page="zone 1 square -1420000 375000 100 -";
    for (int i=1;i<=128;++i) page+=" "+steam(i);
    check(page,"11"+std::string(126,'0')); check(page+" "+steam(129));
    exec("UPDATE base_element_flag SET overtaker_user_profile_id=43 WHERE element_id=3");
    check(data,"0000"); check(purchase,"0");
    exec("UPDATE base_element_flag SET overtaker_user_profile_id=0,overtake_end_time=7 WHERE element_id=3");
    check(purchase,"0");
    exec("UPDATE base_element_flag SET overtake_end_time=NULL; UPDATE base SET owner_user_profile_id=43 WHERE id=17");
    check(data,"0000"); check(purchase,"0");
    exec("UPDATE base SET owner_user_profile_id=-1; UPDATE base_element SET location_x=-1420000,location_y=375000");
    check(data);
    exec("UPDATE base_element SET location_x=0,location_y=5000 WHERE element_id=4; BEGIN; DELETE FROM squad_member");
    check(data,"1100"); // committed snapshot, never the other connection's working rows
    exec("ROLLBACK; INSERT INTO squad_member VALUES(42,22)");
    check(purchase); check(data,"0000");
    exec("DELETE FROM squad_member WHERE user_profile_id=42;INSERT INTO squad_member VALUES(42,22);"
         "INSERT INTO user_profile VALUES(100,'"+visitor+"');");
    check(data);
    exec("DELETE FROM user_profile WHERE id=100; DELETE FROM squad WHERE id=22");
    check("buy 1 42 "+owner); check(data,"0000");
    exec("INSERT INTO squad VALUES(22);UPDATE base_element SET location_x='nan' WHERE element_id=4");
    check(data); check(purchase);
    std::cout << "Raid page, account and squad, purchase, private kill, overlap, takeover and snapshot OK\n";
}
