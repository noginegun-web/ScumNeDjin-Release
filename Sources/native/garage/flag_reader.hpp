#pragma once
#include <windows.h>
#include <winsqlite/winsqlite3.h>
#include <bit>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <filesystem>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace garage::territory {
struct Flag {
    std::int64_t element{}, base{}, x100{}, y100{}, owner{}, squad{}, leader{}, steam{}, contested{};
    bool operator==(const Flag&) const = default;
};

// Coordinates and extents below use hundredths of a centimetre.
inline const Flag* covering(const std::vector<Flag>& flags, std::int64_t original,
                            std::int64_t x, std::int64_t y, std::int64_t extent, bool circle) {
    const Flag* found{};
    for (const auto& f : flags) {
        if (f.element == original) return nullptr;
        const auto dx = std::abs(f.x100-x), dy = std::abs(f.y100-y);
        if (dx > extent || dy > extent || (circle && dx*dx+dy*dy > extent*extent)) continue;
        if (found || f.contested || f.owner <= 0 || f.base <= 0 || (!f.squad && f.owner != f.leader) ||
            f.leader <= 0 || f.steam <= 0) return nullptr;
        found = &f;
    }
    return found;
}

namespace detail {
using Clock = std::chrono::steady_clock;
inline int SQLITE_CALLBACK expired(void* deadline) noexcept {
    return Clock::now() >= *static_cast<Clock::time_point*>(deadline);
}

// Keep the SDK signatures without importing a DLL through the game's search path.
struct Reader {
    HMODULE module = LoadLibraryExW(L"winsqlite3.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
    sqlite3* db{};
    sqlite3_stmt* statement{};
    Reader() = default;
    Reader(const Reader&) = delete;
    Reader& operator=(const Reader&) = delete;
    template<class T> T lookup(const char* name) const noexcept {
        return module ? std::bit_cast<T>(GetProcAddress(module, name)) : nullptr;
    }
#define GARAGE_SQL_FN(name) decltype(&sqlite3_##name) name = lookup<decltype(&sqlite3_##name)>("sqlite3_" #name)
    GARAGE_SQL_FN(open_v2);
    GARAGE_SQL_FN(close);
    GARAGE_SQL_FN(db_readonly);
    GARAGE_SQL_FN(busy_timeout);
    GARAGE_SQL_FN(progress_handler);
    GARAGE_SQL_FN(exec);
    GARAGE_SQL_FN(prepare_v2);
    GARAGE_SQL_FN(step);
    GARAGE_SQL_FN(finalize);
    GARAGE_SQL_FN(column_type);
    GARAGE_SQL_FN(column_int64);
    GARAGE_SQL_FN(column_double);
    GARAGE_SQL_FN(column_text);
    GARAGE_SQL_FN(column_bytes);
#undef GARAGE_SQL_FN
    ~Reader() {
        if (statement) finalize(statement);
        if (db) close(db);
        if (module) FreeLibrary(module);
    }
    bool available() const noexcept {
        return open_v2 && close && db_readonly && busy_timeout && progress_handler &&
               exec && prepare_v2 && step && finalize && column_type && column_int64 &&
               column_double && column_text && column_bytes;
    }
    std::int64_t positive(int i) const {
        if (column_type(statement, i) != SQLITE_INTEGER) return 0;
        const auto v = column_int64(statement, i);
        return v > 0 ? v : 0;
    }
    bool coordinate(int i, std::int64_t& result) const {
        const int type = column_type(statement, i);
        if (type != SQLITE_INTEGER && type != SQLITE_FLOAT) return false;
        const double scaled = column_double(statement, i) * 100.0;
        // Keep integer precision and leave room for the caller's signed deltas.
        if (!std::isfinite(scaled) || std::abs(scaled) >= 0x1p53) return false;
        result = std::llround(scaled);
        return true;
    }
    std::int64_t steamId(int i) const {
        const int type = column_type(statement, i);
        if (type != SQLITE_INTEGER && type != SQLITE_TEXT) return 0;
        const auto* p = column_text(statement, i);
        if (!p || column_bytes(statement, i) != 17 || *p == '0') return 0;
        std::int64_t value = 0;
        for (int j = 0; j < 17; ++j) {
            if (p[j] < '0' || p[j] > '9') return 0;
            value = value * 10 + (p[j] - '0');
        }
        return value;
    }
};

// One statement fixes the read snapshot. Never filter flags on eligibility:
// even an unclaimed or ambiguous territory must participate in overlap checks.
inline constexpr char query[] = R"sql(
WITH members AS (
    SELECT user_profile_id AS profile, MIN(squad_id) AS team
    FROM squad_member GROUP BY user_profile_id HAVING COUNT(*) = 1
), bosses AS (
    SELECT squad_id AS team, MIN(user_profile_id) AS boss
    FROM squad_member WHERE rank = 4 GROUP BY squad_id HAVING COUNT(*) = 1
), profiles AS (
    SELECT id, MIN(user_id) AS steam FROM user_profile
    WHERE id IN (SELECT profile FROM members UNION SELECT e.owner_profile_id
                 FROM base_element_flag f JOIN base_element e ON e.element_id=f.element_id)
    GROUP BY id HAVING COUNT(*) = 1
)
SELECT f.element_id, b.id, e.location_x, e.location_y, e.owner_profile_id,
       s.id, leader.id, leader.steam,
       (COALESCE(NULLIF(f.overtaker_user_profile_id, '0'), 0) > 0 OR
        COALESCE(NULLIF(f.overtake_end_time, '0'), 0) > 0),
       CASE WHEN member.team IS NULL AND NOT EXISTS (
           SELECT 1 FROM squad_member sm WHERE sm.user_profile_id=owner.id
       ) THEN owner.steam END
FROM base_element_flag AS f
LEFT JOIN base_element AS e ON e.element_id = f.element_id
LEFT JOIN base AS b ON b.id = e.base_id
LEFT JOIN profiles AS owner ON owner.id = e.owner_profile_id
LEFT JOIN members AS member ON member.profile = owner.id
LEFT JOIN squad AS s ON s.id = member.team
LEFT JOIN bosses AS boss ON boss.team = s.id
LEFT JOIN members AS verified ON verified.profile = boss.boss AND verified.team = boss.team
LEFT JOIN profiles AS leader ON leader.id = verified.profile
LIMIT 8193
)sql";
} // namespace detail

// Worker only. Failure leaves no partial or stale census for the caller.
inline bool snapshot(const std::filesystem::path& db, std::vector<Flag>& out) noexcept {
    out.clear();
    try {
        auto deadline = detail::Clock::now() + std::chrono::milliseconds(250);
        if (!db.is_absolute()) return false;
        const auto file = db.u8string();
        detail::Reader r;
        if (!r.available() || file.find(char8_t{}) != std::u8string::npos ||
            r.open_v2(reinterpret_cast<const char*>(file.c_str()), &r.db,
                      SQLITE_OPEN_READONLY | SQLITE_OPEN_PRIVATECACHE, nullptr) != SQLITE_OK ||
            r.db_readonly(r.db, "main") != 1 || r.busy_timeout(r.db, 0) != SQLITE_OK) return false;
        r.progress_handler(r.db, 1000, detail::expired, &deadline);
        if (detail::expired(&deadline) ||
            r.exec(r.db, "PRAGMA query_only=ON; PRAGMA temp_store=MEMORY;", nullptr, nullptr, nullptr) != SQLITE_OK ||
            r.prepare_v2(r.db, detail::query, -1, &r.statement, nullptr) != SQLITE_OK) return false;
        std::vector<Flag> rows;
        std::unordered_set<std::int64_t> seen;
        std::unordered_map<std::int64_t, std::size_t> firstFlag;
        int rc{};
        while ((rc = r.step(r.statement)) == SQLITE_ROW) {
            Flag item;
            item.element = r.positive(0);
            if (detail::expired(&deadline) || rows.size() >= 8192 || !item.element ||
                !seen.insert(item.element).second || !r.coordinate(2, item.x100) ||
                !r.coordinate(3, item.y100)) return false;
            item.base = r.positive(1);
            // A second flag for the same base invalidates both destinations,
            // even if only one flag covers this particular parking point.
            if (item.base) {
                const auto [it, unique] = firstFlag.emplace(item.base, rows.size());
                if (!unique) {
                    auto& first = rows[it->second];
                    first.base = first.leader = first.steam = 0;
                    item.base = 0;
                }
            }
            item.owner = r.positive(4);
            item.squad = item.owner ? r.positive(5) : 0;
            item.leader = item.squad && item.base ? r.positive(6) : 0;
            item.steam = item.leader ? r.steamId(7) : 0;
            if (!item.steam) item.leader = 0;
            item.contested = r.positive(8);
            // A confirmed solo owner is eligible only to rebind their own
            // personal parking. Lua also requires the stored profile AND Steam.
            if (!item.contested && item.owner && item.base && !item.squad) {
                item.steam = r.steamId(9);
                if (item.steam) item.leader = item.owner;
            }
            rows.push_back(item);
        }
        if (rc != SQLITE_DONE || detail::expired(&deadline)) return false;
        out.swap(rows);
        return true;
    } catch (...) {
        return false;
    }
}
} // namespace garage::territory
