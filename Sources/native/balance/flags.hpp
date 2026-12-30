#pragma once
#include "snapshot.hpp"
#include <array>
#include <limits>
#include <type_traits>
#include <stdexcept>

namespace balance::flags {
using sql::Connection;
using sql::Clock;

template<class T> inline bool parse_value(std::string_view s, T& v) {
    if (s.empty() || s.size()>32) return false;
    const auto end=s.data()+s.size();
    const auto r=std::from_chars(s.data(),end,v);
    if (r.ec!=std::errc{} || r.ptr!=end) return false;
    if constexpr (std::is_integral_v<T>) return v>=0 && s==std::to_string(v);
    else return std::isfinite(v) && std::abs(v)<=10000000;
}

inline bool coordinate(Connection& c,int i,double& n) {
    const auto kind=c.column_type(c.stmt,i);
    if (kind!=SQLITE_FLOAT && kind!=SQLITE_INTEGER) return false;
    n=c.column_double(c.stmt,i);
    return std::isfinite(n) && std::abs(n)<=10000000;
}

inline std::string decimal(double v) {
    char buf[64];
    const auto r=std::to_chars(buf,buf+sizeof(buf),v,std::chars_format::general,
                               std::numeric_limits<double>::max_digits10);
    if (r.ec!=std::errc{}) throw std::invalid_argument("coordinate");
    return {buf,r.ptr};
}

// The profile must exist exactly once and any squad must be real and unique.
// An orphaned membership must never be treated as a solo owner.
inline bool membership(Connection& c,Number profile,Number& team,std::string_view steam={}) {
    if (!c.query("SELECT u.id,u.user_id,m.squad_id,s.id,m.user_profile_id "
                 "FROM main.user_profile u LEFT JOIN main.squad_member m ON m.user_profile_id=u.id "
                 "LEFT JOIN main.squad s ON s.id=m.squad_id "
                 "WHERE u.id=?1 OR (?2>0 AND (u.user_id=?2 OR u.user_id=?3)) LIMIT 2") ||
        !c.bind(profile)) return false;
    Number uid=0;
    if (!steam.empty() && !parse_value(steam,uid)) return false;
    const auto text=std::string(steam);
    if (!c.bind(uid,2) || c.bind_text(c.stmt,3,text.c_str(),static_cast<int>(text.size()),SQLITE_TRANSIENT)!=SQLITE_OK ||
        c.step(c.stmt)!=SQLITE_ROW) return false;
    Number id{},squad{},member{};
    if (!c.number(0,id) || id!=profile || (!steam.empty() && !c.same_user(text))) return false;
    team=0;
    if (c.column_type(c.stmt,4)!=SQLITE_NULL) {
        if (!c.number(4,member) || member!=profile || !c.number(2,team) || team<1 ||
            !c.number(3,squad) || team!=squad) return false;
    }
    return c.done();
}

inline bool no_takeover(Connection& c,int col) {
    if (c.column_type(c.stmt,col)==SQLITE_NULL) return true;
    Number n{};
    if (c.number(col,n)) return n==0;
    if (c.column_type(c.stmt,col)!=SQLITE_TEXT) return false;
    const auto p=c.column_text(c.stmt,col);
    return p && c.column_bytes(c.stmt,col)==1 && *p=='0';
}

struct Candidate { Number base{},element{},owner{}; double x{},y{},z{}; };

inline std::string read(const fs::path& db,std::string_view input) {
    if (input.size()>260 || !input.ends_with('\n')) return {};
    input.remove_suffix(1);
    std::array<std::string_view,9> a;
    for (auto& field:a) {
        const auto sep=input.find(' ');
        field=input.substr(0,sep);
        if (field.empty() || (sep==input.npos)!=(&field==&a.back())) return {};
        if (sep!=input.npos) input.remove_prefix(sep+1);
    }
    Number profile{},extent{},base{},element{};
    double x{},y{};
    if (a[0].size()!=17 || !a[0].starts_with("7656119") || !parse_value(a[1],profile) ||
        profile<=0 || !parse_value(a[2],x) || !parse_value(a[3],y) ||
        (a[4]!="square" && a[4]!="circle") || !parse_value(a[5],extent) ||
        extent<500 || extent>20000 || !parse_value(a[6],base) || !parse_value(a[7],element) ||
        (base==0)!=(element==0) || (a[8]!="1" && a[8]!="0")) return {};
    const auto start=Clock::now();
    Connection c;
    Number v{},playerTeam{},ownerTeam{};
    if (!c.open(db,start+std::chrono::milliseconds(200)) || !c.query("PRAGMA query_only") ||
        c.step(c.stmt)!=SQLITE_ROW || !c.number(0,v) || v!=1 || !c.done() ||
        !c.query("SELECT COUNT(*) FROM main.sqlite_master WHERE type='table' AND "
                 "name IN ('user_profile','squad_member','squad','base','base_element','base_element_flag') "
                 "AND sql NOT LIKE 'CREATE VIRTUAL TABLE%'") ||
        c.step(c.stmt)!=SQLITE_ROW || !c.number(0,v) || v!=6 || !c.done() ||
        !membership(c,profile,playerTeam,a[0])) return {};
    if (!c.query("SELECT f.element_id,b.id,e.location_x,e.location_y,e.location_z,e.owner_profile_id,"
                 "f.overtaker_user_profile_id,f.overtake_end_time FROM main.base_element_flag f "
                 "LEFT JOIN main.base_element e ON e.element_id=f.element_id "
                 "LEFT JOIN main.base b ON b.id=e.base_id LIMIT 8193")) return {};
    Candidate hit{};
    int count=0;
    const auto radius=static_cast<double>(extent);
    for (;;) {
        const auto rc=c.step(c.stmt);
        if (rc==SQLITE_DONE) break;
        Candidate p;
        if (rc!=SQLITE_ROW || ++count>8192 || !coordinate(c,2,p.x) ||
            !coordinate(c,3,p.y) || !coordinate(c,4,p.z)) return {};
        const auto dx=std::abs(p.x-x),dy=std::abs(p.y-y);
        if (dx>radius || dy>radius || (a[4]=="circle" && dx*dx+dy*dy>radius*radius)) continue;
        if (hit.element || !c.number(0,p.element) || p.element<=0 || !c.number(1,p.base) ||
            p.base<=0 || !c.number(5,p.owner) || p.owner<=0 || !no_takeover(c,6) ||
            !no_takeover(c,7) || (base && (p.base!=base || p.element!=element))) return {};
        hit=p;
    }
    const auto done=c.finalize(c.stmt);
    c.stmt=nullptr;
    if (done!=SQLITE_OK) return {};
    if (hit.element && (!membership(c,hit.owner,ownerTeam) ||
        !c.query("SELECT COUNT(*) FROM main.base_element_flag f "
                 "JOIN main.base_element e ON e.element_id=f.element_id WHERE e.base_id=?1") ||
        !c.bind(hit.base) || c.step(c.stmt)!=SQLITE_ROW || !c.number(0,v) || v!=1 || !c.done())) return {};
    if (c.exec(c.db,"COMMIT",nullptr,nullptr,nullptr)!=SQLITE_OK || sql::expired(&c.deadline)) return {};
    if (!hit.element) return "NONE";
    const auto elapsed=std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now()-start).count();
    const auto reason=hit.owner==profile && a[8]=="1" ? "owner" :
        playerTeam && playerTeam==ownerTeam ? "squad" : "not_squad_member";
    std::string answer;
    for (auto i:{0,1,2,3,4,5,8}) { answer+=a[i]; answer+=' '; }
    return answer+std::to_string(hit.base)+" "+std::to_string(hit.element)+" "+
        decimal(hit.x)+" "+decimal(hit.y)+" "+decimal(hit.z)+" "+std::to_string(hit.owner)+" "+
        std::to_string(playerTeam)+" "+std::to_string(ownerTeam)+" "+reason+" "+std::to_string(elapsed);
}
}

namespace balance {
inline std::string flag_answer(const fs::path& db,const std::string& line) {
    const auto nonce=nonce_of(line);
    if (nonce.empty()) return {};
    try {
        const auto result=flags::read(db,std::string_view(line).substr(33));
        if (!result.empty() && result.size()<470) return nonce+" "+result+"\n";
    } catch (...) {}
    return nonce+" ERROR\n";
}
}
