#pragma once
#include "vehicle_profile.h"

#include <filesystem>
#include <fstream>
#include <iterator>
#include <cwchar>
#include <string_view>

namespace recovery {
namespace fs = std::filesystem;

// Same official Win64 UE4SS v4.0.0 runtime as the standalone installer.
inline constexpr std::string_view ue4ss_hash =
    "3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba";
inline constexpr std::string_view consent = "ENABLE_VEHICLE_RECOVERY=1";

inline bool enabled(std::string_view text) {
    return text == consent || text == "ENABLE_VEHICLE_RECOVERY=1\n" ||
           text == "ENABLE_VEHICLE_RECOVERY=1\r\n";
}
inline bool read_consent(const fs::path& path) {
    std::ifstream input(path, std::ios::binary);
    char bytes[consent.size() + 3]{};
    input.read(bytes, sizeof(bytes));
    return input.eof() && !input.bad() &&
           enabled({bytes, static_cast<std::size_t>(input.gcount())});
}
inline bool same_path(const fs::path& a, const fs::path& b) {
    return _wcsicmp(fs::path(a).make_preferred().c_str(), fs::path(b).make_preferred().c_str()) == 0;
}
inline bool valid_layout(const fs::path& exe, const fs::path& runtime, const fs::path& dll) {
    const auto win = exe.parent_path();
    if (!exe.is_absolute() || !same_path(win.filename(), L"Win64") ||
        !same_path(exe.filename(), L"SCUMServer.exe")) return false;
    const auto nested = win / L"ue4ss";
    const auto mod = fs::path(L"Mods") / L"MidwayVehicleRecovery" / L"native" / L"vehicle_recovery.dll";
    return (same_path(runtime, win / L"UE4SS.dll") || same_path(runtime, nested / L"UE4SS.dll")) &&
           (same_path(dll, win / mod) || same_path(dll, nested / mod));
}
inline bool supported_images(std::string_view game, std::string_view runtime) {
    return game == vehicle_profile::game_hash && runtime == ue4ss_hash;
}
static_assert(sizeof(void*) == 8);
static_assert(std::size(vehicle_profile::witnesses) == 13);
} // namespace recovery
