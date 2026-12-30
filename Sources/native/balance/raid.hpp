#pragma once
#include "flags.hpp"
#include "taxes.hpp"

// Only the decisions for the requested page leave the SQLite reader.
// The request and bit vector use the same order, including the actor when
// present. No base coordinates, owner roster or account values in the reply.
namespace balance::raid {
using View=std::string_view;
struct Query {
    bool solo{},zone{},circle{},kill{};
    Number profile{},radius{};
    double x{},y{};
    View actor;
    std::vector<View> ids;
};

inline bool steam(View s) {
    return s.size()==17 && s.starts_with("7656119") && s.find_first_not_of("0123456789")==s.npos;
}

inline bool parse_query(View line,Query& q) {
    if (line.size()>4096 || !line.ends_with('\n')) return false;
    line.remove_suffix(1);
    if (line.empty() || line.back()==' ') return false;
    auto take=[&]() {
        const auto i=line.find(' ');
        const auto field=line.substr(0,i);
        line.remove_prefix(i==line.npos?line.size():i+1);
        return field;
    };
    const auto kind=take(),policy=take();
    if (policy!="1" && policy!="0") return false;
    q.solo=policy=="1";
    if (kind=="buy") {
        if (!flags::parse_value(take(),q.profile) || q.profile<=0) return false;
    } else if (kind=="kill") {
        q.kill=true; q.actor=take();
        if (!steam(q.actor)) return false;
    } else if (kind=="zone") {
        q.zone=true;
        const auto shape=take();
        if (shape!="square" && shape!="circle") return false;
        q.circle=shape=="circle";
        if (!flags::parse_value(take(),q.x) || !flags::parse_value(take(),q.y) ||
            !flags::parse_value(take(),q.radius) || q.radius<100 || q.radius>100000) return false;
        q.actor=take();
        if (q.actor=="-") q.actor={};
        else if (!steam(q.actor)) return false;
    } else return false;
    std::unordered_set<View> seen;
    while (!line.empty()) {
        const auto id=take();
        if (q.ids.size()>=128 || !steam(id) || !seen.insert(id).second) return false;
        q.ids.push_back(id);
    }
    if (!q.zone) return q.ids.size()==1 && q.actor!=q.ids.front();
    return !q.ids.empty() && (q.actor.empty() || (q.ids.size()>1 && q.ids.back()==q.actor));
}

struct Member {
    std::string steam_id;
    Number team{};
    bool valid{};
};
struct Registry {
    std::unordered_map<Number,Member> members;
    std::unordered_map<std::string,Number> accounts;
    const Member* find(Number profile) const {
        const auto item=members.find(profile);
        if (item==members.end() || !item->second.valid) return nullptr;
        const auto id=accounts.find(item->second.steam_id);
        return id!=accounts.end() && id->second==profile ? &item->second : nullptr;
    }
    const Member* find(View id) const {
        const auto row=accounts.find(std::string(id));
        return row!=accounts.end()?find(row->second):nullptr;
    }
    bool load(sql::Connection& c) {
        // Avoid one query per recipient. Bound the join even on damaged saves.
        // Duplicate accounts, orphaned squads or ambiguous membership cannot
        // become evidence for either a recipient or a solo-owner exception.
        constexpr char query[]=R"sql(
            SELECT u.id,u.user_id,m.user_profile_id,m.squad_id,s.id
            FROM main.user_profile u LEFT JOIN main.squad_member m ON m.user_profile_id=u.id
            LEFT JOIN main.squad s ON s.id=m.squad_id LIMIT 32769
        )sql";
        return taxes::rows(c,query,[&] {
            Member row;
            Number profile{},member{},team{};
            if (!c.number(0,profile) || !taxes::text(c,1,row.steam_id,true)) return false;
            row.valid=profile>0 && steam(row.steam_id);
            if (c.column_type(c.stmt,2)!=SQLITE_NULL &&
                (!c.number(2,member) || member!=profile || !c.number(3,row.team) || row.team<=0 ||
                 !c.number(4,team) || team!=row.team)) row.valid=false;
            if (steam(row.steam_id)) {
                auto [it,unique]=accounts.emplace(row.steam_id,profile);
                if (!unique) it->second=0;
            }
            auto [it,unique]=members.emplace(profile,std::move(row));
            if (!unique) it->second.valid=false;
            return true;
        },32768);
    }
};

inline bool eligible(sql::Connection& c,const taxes::Schema& s,const Registry& r,const Query& q,std::string& bits) {
    const auto actor=r.find(q.actor);
    if (!q.actor.empty() && !actor) return false;
    if (q.profile && (!r.find(q.profile) || r.find(q.profile)!=r.find(q.ids.front()))) return false;
    const std::string query=std::string("SELECT b.id,f.element_id,e.owner_profile_id,f.overtaker_user_profile_id,"
        "f.overtake_end_time,e.location_x,e.location_y,e.location_z,")+
        (s.base_owner?"b.owner_user_profile_id,":"NULL,")+(s.base_user?"b.user_profile_id ":"NULL ")+
        "FROM main.base_element_flag f LEFT JOIN main.base_element e ON e.element_id=f.element_id "
        "LEFT JOIN main.base b ON b.id=e.base_id LIMIT 8193";
    std::unordered_set<Number> bases,flags_seen,teams;
    std::unordered_set<const Member*> owners;
    bool inside=false;
    if (!taxes::rows(c,query.c_str(),[&] {
        Number base{},element{},owner{};
        double x{},y{},z{};
        if (!c.number(0,base) || base<=0 || !bases.insert(base).second ||
            !c.number(1,element) || element<=0 || !flags_seen.insert(element).second ||
            !flags::coordinate(c,5,x) || !flags::coordinate(c,6,y) || !flags::coordinate(c,7,z)) return false;
        if (q.zone) {
            const auto dx=std::abs(q.x-x),dy=std::abs(q.y-y),radius=static_cast<double>(q.radius);
            if (dx>radius || dy>radius || (q.circle && dx*dx+dy*dy>radius*radius)) return true;
            // Never disclose a hit if the geometry points at two flags.
            if (inside) return false;
            inside=true;
        }
        if (!c.number(2,owner) || !taxes::clear_marker(c,3) || !taxes::clear_marker(c,4)) return true;
        for (const int column : {8,9}) {
            Number evidence{};
            if (c.column_type(c.stmt,column)!=SQLITE_NULL &&
                (!c.number(column,evidence) || (evidence!=-1 && evidence!=0 && evidence!=owner))) return true;
        }
        const auto member=r.find(owner);
        if (member && member->team) teams.insert(member->team);
        else if (member && q.solo) owners.insert(member);
        return true;
    },8192)) return false;
    for (const auto id:q.ids) {
        const auto p=r.find(id);
        const bool related=q.kill && p && p->team && p->team==actor->team;
        bits.push_back(p && !related && (owners.contains(p) || teams.contains(p->team))?'1':'0');
    }
    return true;
}

inline std::string read(const fs::path& db,const std::string& line) {
    Query request;
    if (line.size()>4096 || !parse_query(View(line).substr(33),request)) return {};
    sql::Connection c;
    taxes::Schema s;
    Registry r;
    std::string decisions;
    if (!c.open(db,sql::Clock::now()+std::chrono::milliseconds(350)) || !taxes::schema(c,s,false) ||
        !s.bases || !r.load(c) || !eligible(c,s,r,request,decisions) ||
        c.exec(c.db,"COMMIT",nullptr,nullptr,nullptr)!=SQLITE_OK || sql::expired(&c.deadline)) return {};
    return line.substr(0,line.size()-1)+" "+decisions+"\n";
}
}

namespace balance {
inline std::string raid_answer(const fs::path& db,const std::string& line) noexcept {
    const auto nonce=nonce_of(line);
    if (nonce.empty()) return {};
    try {
        const auto result=raid::read(db,line);
        if (!result.empty() && result.size()<=4096) return result;
    } catch (...) {}
    return nonce+" ERROR\n";
}
}
