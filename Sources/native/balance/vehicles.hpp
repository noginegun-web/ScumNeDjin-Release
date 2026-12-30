#pragma once
#include "snapshot.hpp"

namespace balance {
namespace vehicle {
// One bounded read per request. A nonfunctional vehicle can still belong to
// a renter, so is_vehicle_functional must never decide existence or issuance.
inline std::optional<Number> lookup(const fs::path& db, std::string_view request) {
    if (request.size() > 123 || !request.ends_with('\n')) return {};
    request.remove_suffix(1);
    const auto first = request.find(' ');
    if (first == request.npos) return {};
    const auto op = request.substr(0, first);
    request.remove_prefix(first + 1);
    const auto second = request.find(' ');
    if (second == request.npos) return {};
    const auto token = request.substr(0, second);
    const auto digits = request.substr(second + 1);
    if (digits.empty() || digits.size() > 19 || digits.front() < '0' || digits.front() > '9' ||
        (digits.size() > 1 && digits.front() == '0')) return {};
    Number id{};
    const auto end = digits.data() + digits.size();
    const auto parsed = std::from_chars(digits.data(), end, id);
    if (parsed.ec != std::errc{} || parsed.ptr != end || id < 0) return {};
    const bool exists = op == "exists";
    if (exists) {
        if (token != "-" || id == 0) return {};
    } else {
        if ((op != "latest" && op != "after") || (op == "latest" && id != 0) ||
            token.empty() || token.size() > 96 ||
            token.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_")
                != token.npos) return {};
    }

    const auto asset = "Vehicle:" + std::string(token);
    const auto until = sql::Clock::now() + std::chrono::milliseconds(200);
    sql::Connection c;
    Number value{}, count{};
    if (!c.open(db, until) || !c.query("PRAGMA query_only") || c.step(c.stmt) != SQLITE_ROW ||
        !c.number(0, value) || value != 1 || !c.done()) return {};
    if (!c.query("SELECT 1 FROM main.sqlite_master WHERE type='table' AND name='vehicle_spawner' "
                 "AND sql NOT LIKE 'CREATE VIRTUAL TABLE%'") ||
        c.step(c.stmt) != SQLITE_ROW || !c.done()) return {};

    // LIMIT 2 detects competing spawns instead of choosing one for the renter.
    constexpr char latestSql[] =
        "SELECT COALESCE(MAX(vehicle_entity_id),0),0 FROM main.vehicle_spawner "
        "WHERE vehicle_asset_id COLLATE BINARY=?1";
    constexpr char afterSql[] =
        "SELECT COALESCE(MAX(vehicle_entity_id),0),COUNT(*) FROM "
        "(SELECT vehicle_entity_id FROM main.vehicle_spawner "
        "WHERE vehicle_asset_id COLLATE BINARY=?1 AND vehicle_entity_id>?2 LIMIT 2)";
    constexpr char existsSql[] =
        "SELECT COALESCE(MAX(vehicle_entity_id),0),COUNT(*) FROM "
        "(SELECT vehicle_entity_id FROM main.vehicle_spawner WHERE vehicle_entity_id=?1 LIMIT 2)";
    if (!c.query(exists ? existsSql : (op == "after" ? afterSql : latestSql))) return {};
    if (exists) {
        if (!c.bind(id)) return {};
    } else {
        if (c.bind_text(c.stmt, 1, asset.c_str(), static_cast<int>(asset.size()), SQLITE_STATIC)
            != SQLITE_OK || (op == "after" && !c.bind(id, 2))) return {};
    }
    if (c.step(c.stmt) != SQLITE_ROW || !c.number(0, value) || value < 0 ||
        !c.number(1, count) || count > 1 || !c.done() ||
        c.exec(c.db, "COMMIT", nullptr, nullptr, nullptr) != SQLITE_OK || sql::expired(&c.deadline))
        return {};
    if (count && (exists ? value != id : value <= id)) return {};
    return exists ? count : value;
}
}

inline std::string vehicle_answer(const fs::path& db, const std::string& line) {
    const auto nonce = nonce_of(line);
    if (nonce.empty()) return {};
    try {
        const auto result = vehicle::lookup(db, std::string_view(line).substr(33));
        if (result) return nonce + " OK " + std::to_string(*result) + "\n";
    } catch (...) {}
    return nonce + " ERROR\n";
}
}
