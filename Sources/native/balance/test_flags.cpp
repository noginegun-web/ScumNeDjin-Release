#include "flags.hpp"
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
    assert(home==fs::current_path() && db==home/"test-flags.dat" && !fs::exists(db));
    const auto steam=std::string("7656119")+std::string(10,'1');
    const auto prefix=std::string(32,'a')+" ";
    const auto player=prefix+steam+" 42 ";
    const auto find=player+"-1.42e6 3.75e+5 square 5000 0 0 1\n";
    const auto exact=player+"-1420000 375000 circle 5000 17 3 1\n";
    const auto deny=prefix+"ERROR\n";
    const auto ask=[&](const std::string& line) {return flag_answer(db,line);};
    assert(ask(find)==deny && !fs::exists(db));
    sql::Connection w;
    const auto path=db.u8string();
    assert(w.available() && w.open_v2(reinterpret_cast<const char*>(path.c_str()),&w.db,
           SQLITE_OPEN_READWRITE|SQLITE_OPEN_CREATE,nullptr)==SQLITE_OK);
    const auto exec=[&](const std::string& query){
        assert(w.exec(w.db,query.c_str(),nullptr,nullptr,nullptr)==SQLITE_OK);
    };
    exec("CREATE TABLE user_profile(id INTEGER,user_id TEXT);"
         "CREATE TABLE squad_member(user_profile_id INTEGER,squad_id INTEGER);"
         "CREATE TABLE squad(id INTEGER);CREATE TABLE base(id INTEGER);"
         "CREATE TABLE base_element(element_id INTEGER,base_id INTEGER,location_x,location_y,location_z,owner_profile_id INTEGER);"
         "CREATE TABLE base_element_flag(element_id INTEGER,overtaker_user_profile_id,overtake_end_time);"
         "INSERT INTO base VALUES(17);INSERT INTO base_element VALUES(3,17,-1420000,375000,10.5,42);"
         "INSERT INTO base_element_flag VALUES(3,0,NULL);"
         "INSERT INTO user_profile VALUES(42,'"+steam+"'),(43,'another');");
    assert(ask(find).starts_with(player+"-1.42e6 3.75e+5 square 5000 1 17 3 -1420000 375000 10.5 42 0 0 owner "));
    assert(ask(exact).find(" owner ")!=std::string::npos);
    assert(ask(player+"-1420000 375000 square 5000 17 3 0\n").find(" not_squad_member ")!=std::string::npos);
    assert(ask(player+"-1415000 380000 square 5000 0 0 1\n").find(" owner ")!=std::string::npos);
    assert(ask(player+"-1415000 380000 circle 5000 0 0 1\n")==prefix+"NONE\n");
    for(const auto* fields:{"nan 3 square 5000 0 0 1","1e999 0 circle 5000 0 0 1","-1420000 375000 circle 5000 41 3 1",
        "-1420000 375000 square 5000 17 4 1","1 0 square 5000 0 4 1","1 0 square 5000 0 0 2",
        "0 0 circle 5000 0 0 1 ","1 0 square -1 0 0 1","1 0 square 22000 0 0 1"})
        assert(ask(player+fields+"\n")==deny);
    for(const auto* change:{"UPDATE base_element_flag SET overtaker_user_profile_id=43",
        "UPDATE base_element_flag SET overtake_end_time=1","DELETE FROM base","DELETE FROM user_profile",
        "INSERT INTO squad_member VALUES(42,19)","INSERT INTO user_profile SELECT 44,user_id FROM user_profile WHERE id=42",
        "INSERT INTO base_element_flag VALUES(4,0,0); INSERT INTO base_element VALUES(4,17,0,0,0,42)",
        "INSERT INTO base_element_flag VALUES(4,0,0); INSERT INTO base VALUES(18);"
        "INSERT INTO base_element VALUES(4,18,-1420000,375000,900,42)",
        "UPDATE base_element SET location_x='nan'","UPDATE base_element SET owner_profile_id=55"}) {
        // The reader opens its own connection and sees committed rows only.
        exec(change);
        assert(ask(find)==deny && ask(exact)==deny);
        exec("DELETE FROM base_element;DELETE FROM base_element_flag;DELETE FROM base;"
             "DELETE FROM user_profile;DELETE FROM squad_member;"
             "INSERT INTO base VALUES(17);INSERT INTO base_element VALUES(3,17,-1420000,375000,10.5,42);"
             "INSERT INTO base_element_flag VALUES(3,0,NULL);"
             "INSERT INTO user_profile VALUES(42,'"+steam+"'),(43,'another');");
    }
    exec("INSERT INTO squad VALUES(22); INSERT INTO squad_member VALUES(42,22),(43,22);"
         "UPDATE base_element SET owner_profile_id=43");
    assert(ask(exact).find(" 43 22 22 squad ")!=std::string::npos);
    exec("INSERT INTO squad_member VALUES(43,22)");
    assert(ask(exact)==deny);
    std::cout << "Flag identity, remote coordinates, zone boundaries, changed ownership, overlap and ambiguity OK\n";
}
