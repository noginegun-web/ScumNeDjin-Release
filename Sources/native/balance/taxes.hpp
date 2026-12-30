#pragma once
#include "snapshot.hpp"
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace balance::taxes {
constexpr std::size_t max_rows = 4096; // Lua JSON codec limit per array
constexpr std::size_t max_bytes = 4 * 1024 * 1024;
using Reader = sql::Connection;

inline std::string quoted_text(std::string_view value) {
    std::string out = "\"";
    constexpr char digits[] = "0123456789abcdef";
    for (const char raw : value) {
        const auto ch = static_cast<unsigned char>(raw);
        if (ch < 32) {
            out += "\\u00";
            out += digits[ch >> 4];
            out += digits[ch & 15];
        } else {
            if (ch == '"' || ch == '\\') out += '\\';
            out += raw;
        }
    }
    out += '"';
    return out;
}

inline bool text(Reader& c, int column, std::string& out, bool integer = false, int limit = 512) {
    const auto kind = c.column_type(c.stmt, column);
    if (kind == SQLITE_NULL) { out.clear(); return true; }
    if (kind != SQLITE_TEXT && !(integer && kind == SQLITE_INTEGER)) return false;
    const auto* raw = reinterpret_cast<const char*>(c.column_text(c.stmt, column));
    const int size = c.column_bytes(c.stmt, column);
    if (!raw || size < 0 || size > limit ||
        (size && !MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, raw, size, nullptr, 0))) return false;
    out.assign(raw, static_cast<std::size_t>(size));
    return out.find('\0') == out.npos;
}

// Finalize only after SQLITE_DONE. An interrupted or oversized result never
// becomes a partial census that would change a group's free allowance.
template<class Row>
inline bool rows(Reader& c, const char* query, Row take, std::size_t limit=max_rows) {
    if (!c.query(query)) return false;
    int rc{};
    std::size_t count{};
    while ((rc = c.step(c.stmt)) == SQLITE_ROW) {
        if (++count > limit || sql::expired(&c.deadline) || !take()) return false;
    }
    const int finished = c.finalize(c.stmt);
    c.stmt = nullptr;
    return rc == SQLITE_DONE && finished == SQLITE_OK && !sql::expired(&c.deadline);
}

struct Array {
    std::string value = "[";
    bool add(const std::string& row) {
        if (value.size() + row.size() + 2 > max_bytes) return false;
        if (value.size() != 1) value += ',';
        value += row;
        return true;
    }
};

struct Schema {
    bool bases{}, base_name{}, base_owner{}, base_user{}, containers{};
};

inline bool schema(Reader& c, Schema& s, bool require_vehicles=true) {
    Number n{};
    if (!c.query("PRAGMA query_only") || c.step(c.stmt) != SQLITE_ROW ||
        !c.number(0,n) || n != 1 || !c.done()) return false;
    std::unordered_set<std::string> tables;
    if (!rows(c, "SELECT name FROM main.sqlite_master WHERE type='table' AND "
        "sql NOT LIKE 'CREATE VIRTUAL TABLE%' AND name IN "
        "('user_profile','squad_member','squad','base','base_element','base_element_flag','vehicle_spawner',"
        "'vehicle_entity','item_entity')",
        [&] {
            std::string name;
            return text(c,0,name) && tables.insert(name).second;
        })) return false;
    for (const char* name : {"user_profile","squad_member","squad"})
        if (!tables.contains(name)) return false;
    if (require_vehicles && !tables.contains("vehicle_spawner")) return false;
    s.bases = tables.contains("base") && tables.contains("base_element") && tables.contains("base_element_flag");
    s.containers = tables.contains("vehicle_entity") && tables.contains("item_entity");
    if (!s.bases) return true;
    return rows(c, "SELECT name FROM pragma_table_info('base')", [&] {
        std::string name;
        if (!text(c,0,name)) return false;
        if (name == "name") s.base_name = true;
        if (name == "owner_user_profile_id") s.base_owner = true;
        if (name == "user_profile_id") s.base_user = true;
        return true;
    });
}

// ScumDatabaseReader.ReadSquads, starting at user_profile to include solo players.
// The same Steam account may have two profiles: preserve both so the calculator
// blocks the account. Duplicate membership for one profile invalidates the read.
inline bool players(Reader& c, Array& list, std::unordered_set<Number>& known) {
    constexpr char query[] = R"sql(
        SELECT p.id,p.user_id,p.name,m.squad_id,s.id,s.name,m.rank,m.user_profile_id
        FROM main.user_profile AS p
        LEFT JOIN main.squad_member AS m ON m.user_profile_id=p.id
        LEFT JOIN main.squad AS s ON s.id=m.squad_id
        ORDER BY p.id LIMIT 4097
    )sql";
    std::unordered_set<Number> profiles;
    return rows(c,query,[&] {
        Number profile{},team{},verified{},rank{},membership{};
        std::string steam,name,group;
        if (!c.number(0,profile) || !profiles.insert(profile).second || !text(c,1,steam,true)) return false;
        if (profile <= 0 || steam.size() != 17 || !steam.starts_with("7656119") ||
            steam.find_first_not_of("0123456789") != steam.npos) return true;
        if (!text(c,2,name) || !text(c,5,group)) return false;
        if (c.column_type(c.stmt,7) != SQLITE_NULL &&
            (!c.number(7,membership) || membership != profile || !c.number(3,team) || team <= 0 ||
             !c.number(4,verified) || team != verified || !c.number(6,rank) || rank < 0 || rank > 4))
            return false;
        known.insert(profile);
        return list.add("{\"profileId\":\"" + std::to_string(profile) + "\",\"steamId\":\"" + steam +
            "\",\"name\":" + quoted_text(name) + ",\"squadId\":\"" + (team ? std::to_string(team) : "") +
            "\",\"squadName\":" + quoted_text(group) + ",\"rank\":" + std::to_string(rank) + "}");
    });
}

inline bool clear_marker(Reader& c,int column) {
    const int kind = c.column_type(c.stmt,column);
    if (kind == SQLITE_NULL) return true;
    if (kind == SQLITE_INTEGER) return c.column_int64(c.stmt,column) == 0;
    if (kind != SQLITE_TEXT) return false;
    std::string marker;
    return text(c,column,marker) && marker == "0";
}

struct Base {
    Number id{},flag{},owner{},elements{};
    std::string name;
    bool verified{},contested{};
};

// Match garage/flag_reader.hpp: never infer a flag owner from a nearby
// foundation or a squad leader. A second flag or conflicting profile blocks it.
inline bool bases(Reader& c, const Schema& s, const std::unordered_set<Number>& known, Array& list) {
    if (!s.bases) return true;
    std::string query = R"sql(
        WITH inventory AS (
            SELECT base_id,COUNT(*) AS elements,COUNT(DISTINCT element_id) AS unique_elements
            FROM main.base_element WHERE base_id>0 GROUP BY base_id
        )
        SELECT b.id,f.element_id,e.owner_profile_id,f.overtaker_user_profile_id,
               f.overtake_end_time,i.elements,i.unique_elements,
    )sql";
    query += s.base_name ? "b.name," : "NULL,";
    query += s.base_owner ? "b.owner_user_profile_id," : "NULL,";
    query += s.base_user ? "b.user_profile_id " : "NULL ";
    query += R"sql(
        FROM main.base_element_flag AS f
        LEFT JOIN main.base_element AS e ON e.element_id=f.element_id
        LEFT JOIN main.base AS b ON b.id=e.base_id
        LEFT JOIN inventory AS i ON i.base_id=b.id
        ORDER BY b.id,f.element_id LIMIT 4097
    )sql";
    std::unordered_set<Number> flags;
    std::vector<Base> values;
    if (!rows(c,query.c_str(),[&] {
        Base row;
        Number unique{};
        if (!c.number(0,row.id) || row.id <= 0 || !c.number(1,row.flag) || row.flag <= 0 ||
            !flags.insert(row.flag).second || !c.number(5,row.elements) || row.elements <= 0 ||
            row.elements > 10000000 || !c.number(6,unique) || unique != row.elements ||
            !text(c,7,row.name)) return false;
        row.verified = c.number(2,row.owner) && known.contains(row.owner);
        for (const int column : {8,9}) {
            if (c.column_type(c.stmt,column) == SQLITE_NULL) continue;
            Number other{};
            if (!c.number(column,other) || (other != -1 && other != 0 && other != row.owner))
                row.verified = false;
        }
        row.contested = !clear_marker(c,3) || !clear_marker(c,4);
        if (!values.empty() && values.back().id == row.id) {
            auto& previous = values.back();
            previous.verified = false;
            previous.contested = previous.contested || row.contested;
        } else values.push_back(row);
        return true;
    })) return false;
    for (const auto& v : values) {
        if (!list.add("{\"baseId\":\"" + std::to_string(v.id) + "\",\"flagId\":\"" + std::to_string(v.flag) +
            "\",\"ownerProfileId\":\"" + (v.verified ? std::to_string(v.owner) : "") +
            "\",\"ownershipVerified\":" + (v.verified ? "true" : "false") +
            ",\"overtakePending\":" + (v.contested ? "true" : "false") +
            ",\"elementCount\":" + std::to_string(v.elements) + ",\"name\":" + quoted_text(v.name) + "}"))
            return false;
    }
    return true;
}

// Deliberately recognize a small, tested subset of the saved Item format.
// No DTD, namespace, entity expansion, text content, recursion or arbitrary
// descendants. Anything outside the known grammar remains unconfirmed.
struct Item {
    using View = std::string_view;
    struct Tag {
        View name;
        std::unordered_map<View,View> attrs;
        bool leaf{};
        View get(View key) const {
            const auto it=attrs.find(key);
            return it==attrs.end() ? View{} : it->second;
        }
    };
    View input;
    explicit Item(View xml): input(xml) {}

    bool space() {
        const auto n=input.find_first_not_of(" \t\r\n");
        if (n==0) return false;
        input.remove_prefix(n==input.npos ? input.size() : n);
        return true;
    }
    bool eat(View token) {
        if (!input.starts_with(token)) return false;
        input.remove_prefix(token.size());
        return true;
    }
    View word() {
        const auto n=input.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_0123456789");
        if (!n || n==input.npos || n>64) return {};
        const auto result=input.substr(0,n);
        input.remove_prefix(n);
        return result;
    }
    static bool value(View v, bool display) {
        while (!v.empty()) {
            if (v.front()=='<' || static_cast<unsigned char>(v.front())<32) return false;
            if (v.front()!='&') { v.remove_prefix(1); continue; }
            if (!display) return false;
            const auto end=v.find(';');
            if (end==v.npos) return false;
            const auto ref=v.substr(0,end+1);
            if (ref!="&amp;" && ref!="&lt;" && ref!="&gt;" && ref!="&quot;" && ref!="&apos;") return false;
            v.remove_prefix(end+1);
        }
        return true;
    }
    bool open(Tag& tag) {
        space();
        if (!eat("<") || (tag.name=word()).empty()) return false;
        for (;;) {
            const bool separated=space();
            if (eat(">")) return true;
            if (eat("/>")) { tag.leaf=true; return true; }
            if (!separated || tag.attrs.size()>=(tag.name=="Item" ? 11u : 4u)) return false;
            const auto key=word();
            space();
            if (key.empty() || !eat("=")) return false;
            space();
            if (input.empty() || (input.front()!='"' && input.front()!='\'')) return false;
            const char quote=input.front();
            input.remove_prefix(1);
            const auto end=input.find(quote);
            if (end==input.npos) return false;
            const auto attr=input.substr(0,end);
            if (!value(attr,key=="_name") || !tag.attrs.emplace(key,attr).second) return false;
            input.remove_prefix(end+1);
        }
    }
    bool close(View name) {
        space();
        return eat("</") && eat(name) && eat(">");
    }
    static bool decimal(View v,bool positive=false) {
        if (v.empty() || v.size()>32) return false;
        double result{};
        const auto end=v.data()+v.size();
        const auto r=std::from_chars(v.data(),end,result);
        return r.ec==std::errc{} && r.ptr==end && std::isfinite(result) && (positive ? result>0 : result>=0);
    }
    bool heat() {
        for (int i=0;i<2;++i) {
            space();
            if (i && input.starts_with("</")) break;
            Tag t;
            if (!open(t) || !t.leaf || t.name!=(i ? "HeatSource_1" : "HeatSource_0") ||
                t.attrs.size()!=3 || !decimal(t.get("FuelMass"))) return false;
            auto id=t.get("HeatSourceID");
            if (id.starts_with("-")) id.remove_prefix(1);
            if (id.empty() || id.size()>20 || id.find_first_not_of("0123456789")!=id.npos ||
                (t.get("IsBurning")!="true" && t.get("IsBurning")!="false")) return false;
        }
        return close("Component");
    }
    bool components() {
        std::unordered_set<View> seen;
        for (;;) {
            space();
            if (input.starts_with("</")) return close("ItemComponents");
            Tag t;
            if (!open(t) || t.name!="Component") return false;
            const auto kind=t.get("Name");
            if (!seen.insert(kind).second) return false;
            if (kind=="HeatSourceItemComponent") {
                if (t.attrs.size()!=1 || t.leaf || !heat()) return false;
                continue;
            }
            if (kind!="NameableComponent" && kind!="BuriableComponent") return false;
            for (const auto& pair:t.attrs) {
                const auto key=pair.first;
                if (key=="Name") continue;
                if (kind=="NameableComponent") {
                    if (key!="_name" && key!="_netId") return false;
                } else if (key!="_isBuried" && key!="_userId" && key!="_storedAutoDestructTime") return false;
            }
            if (!t.leaf && !close("Component")) return false;
        }
    }
    // nullopt = unknown. Zero = proven empty Locks. Positive = profile
    // identified by exactly one verified physical LockSlot.
    std::optional<Number> owner() {
        Tag root;
        if (!open(root) || root.name!="Item" || root.leaf) return {};
        // Stock CL182282 serializes ten fields in addition to the owner.
        // Accept this entire layout or the compact layout. A foreign key,
        // partial row or invalid scalar must not silently change the payer.
        if (root.attrs.size()!=1) {
            if (root.attrs.size()!=11) return {};
            for (const auto key:{"_bloodStage","_dryBloodStage","_uncraftTime","_lastAccessTime",
                                 "_healthRatioWhenCrafted","_activeAccessLevel",
                                 "_pendingContainedItemsRadiationAmount","_protectingFlagId"})
                if (!decimal(root.get(key))) return {};
            const auto crafted=root.get("_isCrafted");
            if (crafted!="true" && crafted!="false") return {};
            auto timestamp=root.get("_forbiddenZoneEnterTimestamp");
            if (timestamp.starts_with('-')) timestamp.remove_prefix(1);
            if (!decimal(timestamp)) return {};
        }
        const auto id=root.get("_owningUserProfileId");
        if (id.empty() || id.size()>19 || (id.size()>1 && id.front()=='0')) return {};
        Number profile{};
        const auto end=id.data()+id.size();
        const auto r=std::from_chars(id.data(),end,profile);
        if (r.ec!=std::errc{} || r.ptr!=end || profile<0 || id.front()=='-') return {};
        space();
        if (input.starts_with("<ItemComponents")) {
            Tag t;
            if (!open(t) || t.name!="ItemComponents" || !t.attrs.empty() || (!t.leaf && !components())) return {};
        }
        Tag locks;
        if (!open(locks) || locks.name!="Locks" || !locks.attrs.empty()) return {};
        bool locked=false;
        if (!locks.leaf) {
            space();
            if (!input.starts_with("</")) {
                Tag slot;
                if (!open(slot) || slot.name!="LockSlot" || !slot.leaf || slot.attrs.size()!=2 ||
                    !decimal(slot.get("LockHP"),true) || !profile) return {};
                // Only these two physical classes are confirmed in saved XML.
                // In particular a BCU lock needs a separate profile binding.
                const auto asset=slot.get("_assetId");
                if (asset!="Item:Lock_Item_Basic" && asset!="Item:Lock_Item_Medium") return {};
                locked=true;
            }
            if (!close("Locks")) return {};
        }
        if (!close("Item")) return {};
        space();
        if (!input.empty() || (!locked && profile)) return {};
        return locked ? profile : 0;
    }
};

inline bool vehicles(Reader& c,const Schema& s,const std::unordered_set<Number>& known,
                     Array& list,Number& unknown,Number& unlocked) {
    if (!s.containers) {
        return c.query("SELECT COUNT(*) FROM main.vehicle_spawner") && c.step(c.stmt)==SQLITE_ROW &&
               c.number(0,unknown) && unknown>=0 && unknown<=2147483647 && c.done();
    }
    // Only the main container carries the vehicle lock. No joins through
    // cargo, registry ownership, or other components. Keep missing links.
    constexpr char query[] = R"sql(
        WITH refs AS (
            SELECT item_container_entity_id,COUNT(*) AS n FROM main.vehicle_entity
            GROUP BY item_container_entity_id
        )
        SELECT s.vehicle_entity_id,s.vehicle_asset_id,v.entity_id,v.item_container_entity_id,
               i.entity_id,r.n,CASE WHEN length(CAST(i.xml AS BLOB)) BETWEEN 1 AND 16384 THEN i.xml END
        FROM main.vehicle_spawner AS s
        LEFT JOIN main.vehicle_entity AS v ON v.entity_id=s.vehicle_entity_id
        LEFT JOIN main.item_entity AS i ON i.entity_id=v.item_container_entity_id
        LEFT JOIN refs AS r ON r.item_container_entity_id=v.item_container_entity_id
        ORDER BY s.vehicle_entity_id LIMIT 4097
    )sql";
    std::unordered_set<Number> seen;
    return rows(c,query,[&] {
        Number id{},vehicle{},container{},item{},refs{};
        std::string asset,xml;
        if (!c.number(0,id) || id<=0 || !seen.insert(id).second) return false;
        if (!text(c,1,asset) || !asset.starts_with("Vehicle:") || asset.size()<=8 || asset.size()>158 ||
            asset.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-",8)!=asset.npos ||
            !c.number(2,vehicle) || vehicle!=id || !c.number(3,container) || container<=0 || container==id ||
            !c.number(4,item) || item!=container || !c.number(5,refs) || refs!=1 ||
            !text(c,6,xml,false,16384) || xml.empty()) { ++unknown; return true; }
        const auto owner=Item(xml).owner();
        if (!owner || (*owner && !known.contains(*owner))) { ++unknown; return true; }
        if (!*owner) { ++unlocked; return true; }
        return list.add("{\"entityId\":\""+std::to_string(id)+"\",\"assetId\":\""+asset+
                        "\",\"ownerProfileId\":\""+std::to_string(*owner)+"\",\"lockCount\":1}");
    });
}

inline std::string read(const fs::path& db,const std::string& nonce) {
    const auto now = std::chrono::system_clock::now().time_since_epoch();
    const auto captured = std::chrono::duration_cast<std::chrono::seconds>(now).count();
    const auto deadline = sql::Clock::now()+std::chrono::milliseconds(1200);
    Reader c;
    Schema s;
    Array people,properties,cars;
    std::unordered_set<Number> known;
    Number unknown{},unlocked{};
    if (!c.open(db,deadline) || !schema(c,s) || !players(c,people,known) ||
        !bases(c,s,known,properties) || !vehicles(c,s,known,cars,unknown,unlocked) ||
        c.exec(c.db,"COMMIT",nullptr,nullptr,nullptr)!=SQLITE_OK || sql::expired(&c.deadline)) return {};
    auto output = "{\"nonce\":\"" + nonce + "\",\"schema\":\"midway.vehicle-tax.snapshot.v1\","
                  "\"complete\":true,\"live\":false,\"readOnly\":true,\"capturedAt\":" +
                  std::to_string(captured) + ",\"players\":" + people.value +
                  "],\"vehicles\":" + cars.value + "],\"unknownLocks\":" + std::to_string(unknown) +
                  ",\"unlocked\":" + std::to_string(unlocked) + ",\"basesComplete\":" + (s.bases ? "true" : "false") +
                  ",\"bases\":" + properties.value + "]}\n";
    if (output.size()>max_bytes) return {};
    return output;
}
}

namespace balance {
inline std::string tax_answer(const fs::path& db, const std::string& line) noexcept {
    try {
        const auto token = nonce_of(line);
        if (!token.empty() && std::string_view(line).substr(33)=="snapshot\n") return taxes::read(db,token);
    } catch (...) {}
    return {};
}
}
