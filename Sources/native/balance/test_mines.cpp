#include "mines.hpp"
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
    assert(home==fs::current_path() && db==home/"test-mines.dat" && !fs::exists(db));
    const auto steam=std::string("7656119")+std::string(10,'1');
    const auto other=std::string("7656119")+std::string(10,'2');
    const auto token=std::string(32,'a')+" ";
    const auto deny=token+"ERROR\n";
    const auto read=[&]{return mine_answer(db,token+"0\n");};
    assert(read()==deny && !fs::exists(db));
    assert(mine_answer(db,"not a request").empty());
    sql::Connection w;
    const auto path=db.u8string();
    assert(w.available() && w.open_v2(reinterpret_cast<const char*>(path.c_str()),&w.db,
           SQLITE_OPEN_READWRITE|SQLITE_OPEN_CREATE,nullptr)==SQLITE_OK);
    const auto exec=[&](const std::string& query){
        assert(w.exec(w.db,query.c_str(),nullptr,nullptr,nullptr)==SQLITE_OK);
    };
    exec("CREATE TABLE user_profile(id INTEGER,user_id TEXT,name TEXT);"
         "CREATE TABLE squad_member(user_profile_id INTEGER,squad_id INTEGER);CREATE TABLE squad(id INTEGER);"
         "CREATE TABLE base(id,owner_user_profile_id,user_profile_id,bounds_min_x,bounds_min_y,bounds_max_x,bounds_max_y);"
         "CREATE TABLE base_element(element_id,base_id,owner_profile_id);"
         "CREATE TABLE base_element_flag(element_id,overtaker_user_profile_id,overtake_end_time);"
         "CREATE TABLE entity(id,class,location_x,location_y,location_z,parent_entity_id);"
         "CREATE TABLE item_entity(entity_id,xml);"
         "INSERT INTO base VALUES(1,17,-1,-1.421e6,100,-1.42e6,200);"
         "INSERT INTO base_element VALUES(9,1,17);INSERT INTO base_element_flag VALUES(9,0,NULL);"
         "INSERT INTO user_profile VALUES(17,'"+steam+"','Owner'),(18,'"+other+"','Partner');");
    const auto empty=read();
    assert(empty.starts_with(token+"{") && empty.ends_with("\"traps\":[]}\n"));
    exec(R"sql(
        INSERT INTO entity VALUES(10,'Mine_01_ES_C',-1.42e6,100,-90,NULL);
        INSERT INTO item_entity VALUES(10,'<Item _currentArmer="17" _isArmed="true">
            <TriggerComponent _isArmed="true"/><ItemComponents>
            <Component Name="BuriableComponent" _userId="18" _isBuried="true"/>
            </ItemComponents></Item>');
    )sql");
    auto answer=read();
    assert(answer.find(steam)!=answer.npos && answer.find(other)==answer.npos &&
           answer.find("\"type\":\"Mine_01\"")!=answer.npos && answer.find("\"inArea\":true")!=answer.npos);
    const auto has=[&](const char* text){assert(read().find(text)!=std::string::npos);};
    exec("UPDATE entity SET location_y=201");
    has("\"inArea\":false");
    assert(mine_answer(db,token+"1e0\n").find("\"inArea\":true")!=std::string::npos);
    for (const auto* input:{"-1\n","NaN\n","0","0\n1\n","1e999\n","1 2\n","10000001\n"})
        assert(mine_answer(db,token+input)==deny);
    exec("UPDATE entity SET location_y=120;"
         "UPDATE item_entity SET xml='<Item _currentArmer=\"18\" _isArmed=\"true\"/>';");
    has("\"inArea\":false");
    exec("INSERT INTO squad VALUES(2);INSERT INTO squad_member VALUES(17,2),(18,2)");
    has("\"inArea\":true");
    // The worker has its own read-only connection. Commit every fixture before
    // opening it, then restore the baseline using a writer-only temp table.
    const auto tables={"entity","item_entity","base","base_element_flag","squad","squad_member","user_profile"};
    for (const auto* t:tables) exec("CREATE TEMP TABLE original_"+std::string(t)+" AS SELECT * FROM main."+t);
    const auto restore=[&]{
        exec("BEGIN; CREATE TABLE IF NOT EXISTS item_entity(entity_id,xml)");
        for (const auto* t:tables)
            exec("DELETE FROM main."+std::string(t)+"; INSERT INTO main."+t+" SELECT * FROM original_"+t);
        exec("COMMIT");
    };
    for(const auto* change:{
        "UPDATE base_element_flag SET overtaker_user_profile_id=12",
        "UPDATE base SET owner_user_profile_id=18",
        "UPDATE entity SET parent_entity_id=3","UPDATE entity SET location_x='nan'",
        "UPDATE item_entity SET xml=NULL",
        "UPDATE item_entity SET xml='<Item _isArmed=\"true\"/>'",
        "UPDATE item_entity SET xml='<Item _currentArmer=\"18\" _isArmed=\"true\"><TriggerComponent _isArmed=\"false\"/></Item>'",
        "UPDATE item_entity SET xml='<Item _currentArmer=\"18\" _isArmed=\"true\" _isArmed=\"true\"/>'",
        "INSERT INTO user_profile SELECT 23,user_id,name FROM user_profile WHERE id=18"}){
        exec(change);
        answer=read();
        if (answer.find("\"unknown\":true")==answer.npos) std::cerr<<"Unexpected result on "<<change<<"\n";
        assert(answer.find("\"unknown\":true")!=answer.npos && answer.find("steamId")==answer.npos);
        restore();
    }
    for(const auto* change:{"INSERT INTO base_element_flag VALUES(9,0,NULL)",
        "INSERT INTO entity SELECT * FROM entity","DELETE FROM squad","INSERT INTO squad_member VALUES(17,2)",
        "UPDATE base SET bounds_min_x=5","DROP TABLE item_entity",
        "WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<4097) "
        "INSERT INTO entity SELECT 100+i,'Claymore',1,2,3,NULL FROM n"}){
        exec(change);assert(read()==deny);restore();
    }
    exec("UPDATE item_entity SET xml='<Item _isArmed=\"false\" _currentArmer=\"-1\"/>'");
    has("\"traps\":[]");
    std::cout<<"Mine snapshot: armer, squad, bounds, unknowns, conflicts and limits OK\n";
}
