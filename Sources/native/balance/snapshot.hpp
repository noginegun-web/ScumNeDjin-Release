#pragma once
#include "protocol.hpp"
#include <windows.h>
#include <winsqlite/winsqlite3.h>
#include <bit>
#include <chrono>
#include <cmath>
#include <filesystem>

namespace balance {
namespace fs = std::filesystem;
namespace sql {
using Clock = std::chrono::steady_clock;
inline int SQLITE_CALLBACK expired(void* end) noexcept {
    return Clock::now() >= *static_cast<Clock::time_point*>(end);
}

// Use only the system WinSQLite3, not an adjacent game's SQLite DLL.
struct Connection {
    HMODULE library = LoadLibraryExW(L"winsqlite3.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
    sqlite3* db{};
    sqlite3_stmt* stmt{};
    Clock::time_point deadline{};
    Connection() = default;
    Connection(const Connection&) = delete;
    Connection& operator=(const Connection&) = delete;
    template<class T> T lookup(const char* name) const noexcept {
        return library ? std::bit_cast<T>(GetProcAddress(library, name)) : nullptr;
    }
#define BALANCE_FN(name) decltype(&sqlite3_##name) name = lookup<decltype(&sqlite3_##name)>("sqlite3_" #name)
    BALANCE_FN(open_v2);
    BALANCE_FN(db_readonly);
    BALANCE_FN(close);
    BALANCE_FN(prepare_v2);
    BALANCE_FN(stmt_readonly);
    BALANCE_FN(step);
    BALANCE_FN(finalize);
    BALANCE_FN(bind_int64);
    BALANCE_FN(bind_text);
    BALANCE_FN(column_type);
    BALANCE_FN(column_bytes);
    BALANCE_FN(column_int64);
    BALANCE_FN(column_double);
    BALANCE_FN(column_text);
    BALANCE_FN(exec);
    BALANCE_FN(busy_timeout);
    BALANCE_FN(progress_handler);
#undef BALANCE_FN
    ~Connection() {
        if (stmt) finalize(stmt);
        if (db) close(db); // Also rolls back a failed read transaction.
        if (library) FreeLibrary(library);
    }
    bool available() const noexcept {
        return open_v2 && db_readonly && close && prepare_v2 && stmt_readonly && step &&
               finalize && bind_int64 && bind_text && column_type && column_bytes &&
               column_int64 && column_double && column_text && exec && busy_timeout && progress_handler;
    }
    bool open(const fs::path& path, Clock::time_point end) {
        if (!available() || !path.is_absolute()) return false;
        const auto file = path.u8string();
        deadline = end;
        if (file.find(char8_t{}) != file.npos ||
            open_v2(reinterpret_cast<const char*>(file.c_str()), &db,
                    SQLITE_OPEN_READONLY | SQLITE_OPEN_PRIVATECACHE, nullptr) != SQLITE_OK ||
            db_readonly(db, "main") != 1 || busy_timeout(db, 20) != SQLITE_OK) return false;
        progress_handler(db, 500, expired, &deadline);
        return !expired(&deadline) &&
            exec(db, "PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; BEGIN;",
                 nullptr, nullptr, nullptr) == SQLITE_OK;
    }
    bool query(const char* text) {
        return !stmt && !expired(&deadline) &&
               prepare_v2(db, text, -1, &stmt, nullptr) == SQLITE_OK && stmt && stmt_readonly(stmt) == 1;
    }
    bool bind(Number id, int position = 1) const {
        return bind_int64(stmt, position, id) == SQLITE_OK;
    }
    bool number(int column, Number& value) const {
        if (column_type(stmt, column) != SQLITE_INTEGER) return false;
        value = column_int64(stmt, column);
        return true;
    }
    bool same_user(const std::string& steam) const {
        int type = column_type(stmt, 1);
        if (type != SQLITE_TEXT && type != SQLITE_INTEGER) return false;
        const auto* raw = column_text(stmt, 1);
        return raw && column_bytes(stmt, 1) == 17 &&
               std::string_view(reinterpret_cast<const char*>(raw), 17) == steam;
    }
    bool fame(std::string& text) const {
        const auto type = column_type(stmt,3);
        if (type == SQLITE_NULL) return true;
        if (type == SQLITE_INTEGER) {
            text = std::to_string(column_int64(stmt,3)) + ".0";
            return true;
        }
        if (type != SQLITE_FLOAT) return false;
        const double value = column_double(stmt,3);
        if (!std::isfinite(value)) return false;
        char buffer[352];
        const auto r = std::to_chars(buffer,buffer+sizeof(buffer),value,std::chars_format::fixed);
        if (r.ec != std::errc{}) return false;
        text.assign(buffer,r.ptr);
        if (text.find('.') == text.npos) text += ".0";
        return true;
    }
    bool done() {
        if (step(stmt) != SQLITE_DONE) return false;
        const int result = finalize(stmt);
        stmt = nullptr;
        return result == SQLITE_OK && !expired(&deadline);
    }
};

inline std::optional<Account> read(Connection& c, const Request& req) {
    Number id{}, owner{}, context{}, steamNumber{};
    const auto last = req.steam.data() + req.steam.size();
    const auto digits = std::from_chars(req.steam.data(), last, steamNumber);
    if (digits.ec != std::errc{} || digits.ptr != last || req.steam.size() != 17 ||
        !req.steam.starts_with("7656119") || req.profile <= 0) return {};
    Account out{};
    // Both sides must resolve uniquely, not just the intersection. No newest-
    // profile heuristic, no MAX, and never fall back to a wallet or zero.
    if (!c.query("PRAGMA query_only") || c.step(c.stmt) != SQLITE_ROW ||
        !c.number(0, id) || id != 1 || !c.done()) return {};
    if (!c.query("SELECT COUNT(*) FROM main.sqlite_master WHERE type='table' AND "
                 "name IN ('user_profile','bank_account_registry','bank_account_registry_currencies') "
                 "AND sql NOT LIKE 'CREATE VIRTUAL TABLE%'") ||
        c.step(c.stmt) != SQLITE_ROW || !c.number(0,id) || id != 3 || !c.done()) return {};
    if (!c.query("SELECT COUNT(*) FROM pragma_table_info('user_profile') WHERE name='fame_points'") ||
        c.step(c.stmt) != SQLITE_ROW || !c.number(0,id) || (id != 0 && id != 1) || !c.done()) return {};
    constexpr char withFame[] = "SELECT id,user_id,money_balance,fame_points FROM main.user_profile "
                                "WHERE id=?1 OR user_id=?2 OR user_id=?3 LIMIT 2";
    constexpr char plain[] = "SELECT id,user_id,money_balance,NULL FROM main.user_profile "
                             "WHERE id=?1 OR user_id=?2 OR user_id=?3 LIMIT 2";
    if (!c.query(id ? withFame : plain) ||
        !c.bind(req.profile) || c.bind_text(c.stmt,2,req.steam.c_str(),17,SQLITE_STATIC) != SQLITE_OK ||
        !c.bind(steamNumber,3) || c.step(c.stmt) != SQLITE_ROW ||
        !c.number(0,id) || id != req.profile || !c.same_user(req.steam) ||
        !c.number(2,out.wallet) || !c.fame(out.fame) || !c.done()) return {};
    if (!c.query("SELECT id,account_owner_user_profile_id,user_profile_id FROM main.bank_account_registry "
                 "WHERE account_owner_user_profile_id=?1 OR user_profile_id=?1 LIMIT 2") ||
        !c.bind(req.profile) || c.step(c.stmt) != SQLITE_ROW || !c.number(0,out.id) || out.id <= 0 ||
        !c.number(1,owner) || owner != req.profile ||
        (c.column_type(c.stmt,2) != SQLITE_NULL &&
         (!c.number(2,context) || (context != 0 && context != req.profile))) || !c.done()) return {};
    // A duplicated registry ID would let another account share these balances.
    if (!c.query("SELECT id FROM main.bank_account_registry WHERE id=?1 LIMIT 2") ||
        !c.bind(out.id) || c.step(c.stmt) != SQLITE_ROW || !c.number(0,id) || id != out.id || !c.done())
        return {};
    if (!c.query("SELECT bank_account_id,currency_type,account_balance "
                 "FROM main.bank_account_registry_currencies "
                 "WHERE bank_account_id=?1 AND currency_type IN (1,2) LIMIT 3") ||
        !c.bind(out.id)) return {};
    bool normal = false, gold = false;
    for (int i = 0; i != 2; ++i) {
        Number kind{}, value{};
        if (c.step(c.stmt) != SQLITE_ROW || !c.number(0,id) || id != out.id ||
            !c.number(1,kind) || !c.number(2,value)) return {};
        if (kind == 1 && !normal) { normal = true; out.normal = value; }
        else if (kind == 2 && !gold) { gold = true; out.gold = value; }
        else return {};
    }
    if (!normal || !gold || !c.done() ||
        c.exec(c.db, "COMMIT", nullptr, nullptr, nullptr) != SQLITE_OK || expired(&c.deadline)) return {};
    return out;
}
}

inline std::optional<Account> snapshot(const fs::path& path, const Request& request) noexcept {
    try {
        auto until = sql::Clock::now() + std::chrono::milliseconds(200);
        sql::Connection reader;
        if (reader.open(path, until)) return sql::read(reader, request);
    } catch (...) {}
    return {};
}
}
