#pragma once
#include "base_loot_metadata.hpp"
#include <array>
#include <algorithm>

namespace midway::loot::floor_contract
{
    // Shared by the real command and the wire test. No Unreal calls here.
    inline bool parse(std::string_view text, metadata::Atom& envelope, std::string& nonce, const char*& stage)
    {
        nonce.clear(); stage = "invalid-envelope";
        // This command has 19 string fields; metadata's default limit is 12.
        // Raise the bound only here; the exact allow-list below remains mandatory.
        if (!metadata::RequestParser(text, 19).parse(envelope) || envelope.type != 'o') return false;
        auto& env = envelope.members;
        for (const auto& [key, _] : env)
            if (key != "id" && key != "command" && key != "inlineGameThread" && key != "payload")
            { stage = "unknown-envelope-key"; return false; }
        if (env["id"].type != 's' || env["id"].text.empty() || env["command"].type != 's' ||
            env["command"].text != "base_loot_floor_relocate" || env["inlineGameThread"].type != 'b' ||
            env["inlineGameThread"].text != "true" || env["payload"].type != 'o') return false;
        auto& fields = env["payload"].members;
        constexpr std::array<std::string_view, 19> keys = {"floorMoveVersion","requestId","itemAddress","itemFullName","itemIndex","itemSerial",
            "chestAddress","chestFullName","chestIndex","chestSerial","pawnAddress","pawnFullName","centerX","centerY","extent","shape","targetX","targetY","targetZ"};
        stage = "invalid-fields";
        if (fields.size() != keys.size()) return false;
        stage = "invalid-field-type";
        for (const auto& [key, value] : fields)
            if (std::find(keys.begin(), keys.end(), key) == keys.end() || value.type != 's' || value.text.empty()) return false;
        nonce = fields["requestId"].text;
        stage = "invalid-version";
        if (nonce.size() > 96 || fields["floorMoveVersion"].text != "1") return false;
        stage = "request-validated";
        return true;
    }
}
