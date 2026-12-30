#pragma once
#include "flags.hpp"
#include "taxes.hpp"

namespace balance::mines {
using sql::Connection;
using View = std::string_view;
// Entity names in a save are not arbitrary Blueprint paths. Keep the four
// persisted spellings distinct from the user-facing name of a C4 pack.
constexpr std::array<View,14> kinds{
    "ImprovisedMine","Mine_01","Mine_02","ImprovisedClaymore","Claymore",
    "PressureCookerBomb","PipeBomb","PromTrap","CartridgeTrap","StakePitTrap",
    "BarbedSpikeTrap","FlareTrap","SilentAlarm","C4_Pack"};

inline std::string query() {
    std::string q=R"sql(
        SELECT e.id,e.class,e.location_x,e.location_y,e.location_z,e.parent_entity_id,
               CASE WHEN length(CAST(i.xml AS BLOB)) BETWEEN 1 AND 65536 THEN i.xml END
        FROM main.entity e LEFT JOIN main.item_entity i ON i.entity_id=e.id
        WHERE e.class IN ()sql";
    for (const auto name:kinds) for (const auto suffix:{"","_C","_ES","_ES_C"})
        q+="'"+std::string(name)+suffix+"',";
    q.back()=')';
    return q+" ORDER BY e.id LIMIT 4097";
}

struct Trap { bool armed{}; Number owner{}; };
// Read the armer from the item itself. Burial, inventory and player IDs are
// different identities. Reject duplicate attributes or conflicting triggers.
inline std::optional<Trap> parse_item(View raw) {
    taxes::Item reader(raw);
    taxes::Item::Tag root;
    if (!reader.open(root) || root.name!="Item") return {};
    const auto armed=root.get("_isArmed");
    if (armed!="true" && armed!="false") return {};
    Trap result{armed=="true",0};
    if (result.armed && (!flags::parse_value(root.get("_currentArmer"),result.owner) || result.owner<=0))
        return {};
    std::vector<View> stack;
    if (!root.leaf) stack.push_back(root.name);
    bool trigger=false,burial=false;
    unsigned nodes=0;
    while (!stack.empty()) {
        reader.space();
        if (reader.input.starts_with("</")) {
            if (!reader.close(stack.back())) return {};
            stack.pop_back();
            continue;
        }
        taxes::Item::Tag child;
        if (++nodes>1024 || stack.size()>=32 || !reader.open(child) || child.name=="Item") return {};
        if (child.name=="TriggerComponent") {
            if (trigger || stack.size()!=1 || child.get("_isArmed")!=armed) return {};
            trigger=true;
        }
        if (child.name=="Component" && child.get("Name")=="BuriableComponent") {
            const auto v=child.get("_isBuried");
            if (burial || stack.size()!=2 || stack.back()!="ItemComponents" || (v!="true" && v!="false")) return {};
            burial=true;
        }
        if (!child.leaf) stack.push_back(child.name);
    }
    reader.space();
    if (!reader.input.empty()) return {};
    return result;
}

struct Player { std::string steam,name; Number squad{}; };
struct Area { Number owner{}; double x0{},y0{},x1{},y1{}; bool usable{}; };
using Roster=std::unordered_map<Number,Player>;

inline bool players(Connection& c,Roster& roster) {
    std::unordered_set<std::string> duplicate;
    std::unordered_set<std::string> accounts;
    if (!taxes::rows(c,R"sql(
        SELECT p.id,p.user_id,p.name,m.user_profile_id,m.squad_id,s.id
        FROM main.user_profile p LEFT JOIN main.squad_member m ON p.id=m.user_profile_id
        LEFT JOIN main.squad s ON m.squad_id=s.id ORDER BY p.id LIMIT 4097
    )sql",[&]{
        Player player;
        Number id{},member{},team{};
        if (!c.number(0,id) || !taxes::text(c,1,player.steam,true) || !taxes::text(c,2,player.name))
            return false;
        if (id<=0 || player.steam.size()!=17 || !player.steam.starts_with("7656119") ||
            player.steam.find_first_not_of("0123456789")!=std::string::npos) return true;
        if (!accounts.insert(player.steam).second) duplicate.insert(player.steam);
        if (c.column_type(c.stmt,3)!=SQLITE_NULL &&
            (!c.number(3,member) || member!=id || !c.number(4,player.squad) || player.squad<=0 ||
             !c.number(5,team) || team!=player.squad)) return false;
        return roster.emplace(id,player).second;
    })) return false;
    std::erase_if(roster,[&](const auto& entry){return duplicate.contains(entry.second.steam);});
    return true;
}

inline bool areas(Connection& c,const Roster& people,std::vector<Area>& result) {
    std::unordered_set<Number> bases,flagsSeen;
    return taxes::rows(c,R"sql(
        SELECT b.id,f.element_id,e.owner_profile_id,b.owner_user_profile_id,b.user_profile_id,
               b.bounds_min_x,b.bounds_min_y,b.bounds_max_x,b.bounds_max_y,
               f.overtaker_user_profile_id,f.overtake_end_time
        FROM main.base_element_flag f LEFT JOIN main.base_element e ON e.element_id=f.element_id
        LEFT JOIN main.base b ON e.base_id=b.id ORDER BY b.id LIMIT 4097
    )sql",[&] {
        Area a;
        Number base{},element{};
        if (!c.number(0,base) || base<=0 || !bases.insert(base).second ||
            !c.number(1,element) || element<=0 || !flagsSeen.insert(element).second ||
            !flags::coordinate(c,5,a.x0) || !flags::coordinate(c,6,a.y0) ||
            !flags::coordinate(c,7,a.x1) || !flags::coordinate(c,8,a.y1) ||
            a.x0>=a.x1 || a.y0>=a.y1) return false;
        a.usable=c.number(2,a.owner) && people.contains(a.owner) &&
            flags::no_takeover(c,9) && flags::no_takeover(c,10);
        for (const int col:{3,4}) {
            Number other{};
            if (c.column_type(c.stmt,col)!=SQLITE_NULL &&
                (!c.number(col,other) || (other!=0 && other!=-1 && other!=a.owner))) a.usable=false;
        }
        result.push_back(a);
        return true;
    });
}

inline std::string read(const fs::path& db,double margin) {
    const auto now=std::chrono::system_clock::now().time_since_epoch();
    const auto captured=std::chrono::duration_cast<std::chrono::seconds>(now).count();
    Connection c;
    Roster roster;
    std::vector<Area> zones;
    std::unordered_set<Number> ids;
    Number count{};
    if (!c.open(db,sql::Clock::now()+std::chrono::milliseconds(1200)) ||
        !c.query("SELECT COUNT(*) FROM main.sqlite_master WHERE type='table' AND "
                 "sql NOT LIKE 'CREATE VIRTUAL TABLE%' AND name IN "
                 "('entity','item_entity','base','base_element','base_element_flag','user_profile','squad_member','squad')") ||
        c.step(c.stmt)!=SQLITE_ROW || !c.number(0,count) || count!=8 || !c.done() ||
        !players(c,roster) || !areas(c,roster,zones)) return {};
    taxes::Array traps;
    const auto statement=query();
    if (!taxes::rows(c,statement.c_str(),[&] {
        Number id{},parent{};
        std::string type,xml;
        double x{},y{},z{};
        if (!c.number(0,id) || id<=0 || !ids.insert(id).second || !taxes::text(c,1,type)) return false;
        if (type.ends_with("_C")) type.resize(type.size()-2);
        if (type.ends_with("_ES")) type.resize(type.size()-3);
        if (type=="C4_Pack") type="C4";
        const auto row="{\"id\":\""+std::to_string(id)+"\",\"type\":"+taxes::quoted_text(type);
        const auto skip=[&]{return traps.add(row+",\"unknown\":true}");};
        if (!taxes::text(c,6,xml,false,65536)) return skip();
        const auto trap=parse_item(xml);
        if (!trap) return skip();
        if (!trap->armed) return true;
        if ((c.column_type(c.stmt,5)!=SQLITE_NULL && (!c.number(5,parent) || parent>0)) ||
            !flags::coordinate(c,2,x) || !flags::coordinate(c,3,y) || !flags::coordinate(c,4,z) ||
            !roster.contains(trap->owner)) return skip();
        const auto& player=roster.at(trap->owner);
        bool allowed=false;
        for (const auto& area:zones) {
            if (x<area.x0-margin || x>area.x1+margin || y<area.y0-margin || y>area.y1+margin) continue;
            if (!area.usable) return skip();
            if (area.owner==trap->owner || (player.squad && player.squad==roster.at(area.owner).squad))
                allowed=true;
        }
        return traps.add(row+",\"armed\":true,\"ownerId\":\""+std::to_string(trap->owner)+
            "\",\"steamId\":\""+player.steam+"\",\"placerName\":"+taxes::quoted_text(player.name)+
            ",\"x\":"+flags::decimal(x)+",\"y\":"+flags::decimal(y)+",\"z\":"+flags::decimal(z)+
            ",\"inArea\":"+(allowed?"true":"false")+"}");
    }) || sql::expired(&c.deadline)) return {};
    return "{\"source\":\"mine-protection-snapshot-v2\",\"ready\":true,\"capturedAt\":"+
           std::to_string(captured)+",\"traps\":"+traps.value+"]}";
}
}

namespace balance {
inline std::string mine_answer(const fs::path& db,const std::string& line) noexcept {
    try {
        const auto token=nonce_of(line);
        if (token.empty()) return {};
        double margin{};
        if (line.size()>=35 && line.size()<=120 && line.back()=='\n' &&
            flags::parse_value(std::string_view(line).substr(33,line.size()-34),margin) && margin>=0) {
            const auto result=mines::read(db,margin);
            if (!result.empty() && result.size()+34<=2097152) return token+" "+result+"\n";
        }
        return token+" ERROR\n";
    } catch (...) { return {}; }
}
}
