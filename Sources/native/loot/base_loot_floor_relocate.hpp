// Use the checked SCUM server floor placement path. No inventory RPC.
namespace
{
    bool loot_floor_snapshot(const loot_meta::Identity& item, loot_meta::Point& position, loot_meta::Point& rotation)
    {
        LootMetadataAccess access;
        loot_meta::View root, prop, data, view, scalar;
        loot_meta::Identity presence, owner;
        bool valid{};
        if (!access.root(item, root) || !access.field(root, L"_serverPresence", loot_meta::Type::object, nullptr, prop) ||
            !access.object(prop, presence) || presence.class_name != "/Script/SCUM.ItemPresence_OnTheFloor" ||
            !access.outer(presence, owner) || !owner.same(item) || !access.root(presence, root) ||
            !access.field(root, L"Data", loot_meta::Type::structure, "/Script/SCUM.ItemPresence_OnTheFloor_RepData", data) ||
            !access.field(data, L"IsValid", loot_meta::Type::boolean, nullptr, scalar) || !access.boolean(scalar, valid) || !valid)
            return false;
        auto triple = [&](const wchar_t* field, const char* type, const wchar_t* x, const wchar_t* y, const wchar_t* z, loot_meta::Point& point) {
            return access.field(data, field, loot_meta::Type::structure, type, view) &&
                access.field(view, x, loot_meta::Type::real, nullptr, scalar) && access.number(scalar, point.x) &&
                access.field(view, y, loot_meta::Type::real, nullptr, scalar) && access.number(scalar, point.y) &&
                access.field(view, z, loot_meta::Type::real, nullptr, scalar) && access.number(scalar, point.z) && loot_meta::finite(point);
        };
        return triple(L"Location", "/Script/Engine.Vector_NetQuantize10", L"X", L"Y", L"Z", position) &&
            triple(L"Rotation", "/Script/CoreUObject.Rotator", L"Pitch", L"Yaw", L"Roll", rotation);
    }

    auto base_loot_floor_relocate(const std::string& command) -> std::pair<bool, std::string>
    {
        const auto start = std::chrono::steady_clock::now();
        static bool uncertain = false; // Never replay an ambiguous mutation.
        bool invoked = false, returned = false;
        bool before_known = false, after_known = false;
        loot_meta::Point before_actor{}, before_floor{}, after_actor{}, readback_floor{};
        std::string nonce;
        auto elapsed = [&] { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now()-start).count(); };
        auto result = [&](const char* stage, bool confirmed, bool already = false) -> std::pair<bool, std::string> {
            auto out = loot_meta::json_stream();
            out << "{\"floorMoveVersion\":1,\"requestId\":\"" << json_escape(nonce) << "\",\"stage\":\"" << stage
                << "\",\"invoked\":" << invoked << ",\"confirmed\":" << confirmed << ",\"alreadyNear\":" << already
                << ",\"serverOwned\":true,\"inventoryInserted\":false,\"elapsedMs\":" << elapsed()
                << ",\"beforeKnown\":" << before_known << ",\"afterKnown\":" << after_known;
            auto point = [&](const char* prefix, const loot_meta::Point& p) {
                out << ",\"" << prefix << "X\":" << p.x << ",\"" << prefix << "Y\":" << p.y << ",\"" << prefix << "Z\":" << p.z;
            };
            if (before_known) { point("beforeActor",before_actor); point("beforeFloor",before_floor); }
            if (after_known) { point("afterActor",after_actor); point("afterFloor",readback_floor); }
            out << "}";
            return {confirmed, out.str()};
        };
        loot_meta::Atom envelope;
        const char* request_stage{};
        if (!midway::loot::floor_contract::parse(command, envelope, nonce, request_stage)) return result(request_stage, false);
        auto& f = envelope.members["payload"].members;
        if (uncertain) return result("previous-mutation-uncertain", false);
        std::string gate;
        if (!base_loot_verified_server_binary(gate, true)) return result("unsupported-server-build", false);
        auto request = [&](const std::string& prefix, const char* kind, loot_meta::Request& q) {
            q.kind = kind; q.address = parse_uobject_address(f[prefix+"Address"].text); q.full_name = f[prefix+"FullName"].text;
            std::uint64_t index{}, serial{};
            if (!q.address || !loot_meta::unsigned_text(f[prefix+"Index"].text, INT32_MAX, index) ||
                !loot_meta::unsigned_text(f[prefix+"Serial"].text, INT32_MAX, serial) || !serial) return false;
            q.expected_provided = true; q.expected_index = static_cast<int>(index); q.expected_serial = static_cast<int>(serial);
            return true;
        };
        loot_meta::Request iq, cq;
        if (!request("item", "item", iq) || !request("chest", "chest", cq) || iq.address == cq.address) return result("invalid-identities", false);
        auto read = [&](const loot_meta::Request& q) { LootMetadataAccess a; return loot_meta::read(a, q); };
        auto item = read(iq), chest = read(cq);
        if (!item.eligible || !chest.eligible || item.presence_status != "floor") return result("metadata-unavailable", false);
        LootMetadataAccess pawn_access;
        loot_meta::Identity pawn;
        loot_meta::Point pp;
        if (!pawn_access.identify(parse_uobject_address(f["pawnAddress"].text), pawn) || pawn.full_name != f["pawnFullName"].text ||
            !pawn_access.derives(pawn, "/Script/SCUM.Prisoner") || !pawn_access.actor_location(pawn, pp)) return result("requester-unavailable", false);
        // Lua holds the squad/flag lock and a <=2s saved-squad context lease.
        // Native independently checks every point against that same zone.
        double cx{}, cy{}, extent{}; loot_meta::Point target;
        auto number = [&](const char* key, double& value) {
            try { std::size_t end{}; value = std::stod(f[key].text, &end); return end == f[key].text.size() && std::isfinite(value) && std::abs(value) < 100000000; }
            catch (...) { return false; }
        };
        if (!number("centerX",cx) || !number("centerY",cy) || !number("extent",extent) || extent < 500 || extent > 20000 ||
            !number("targetX", target.x) || !number("targetY",target.y) || !number("targetZ",target.z) ||
            (f["shape"].text != "square" && f["shape"].text != "circle")) return result("invalid-zone", false);
        auto inside = [&](const loot_meta::Point& p) {
            const auto dx = std::abs(p.x-cx), dy = std::abs(p.y-cy);
            return loot_meta::finite(p) && (f["shape"].text == "square" ? std::max(dx,dy) <= extent : dx*dx+dy*dy <= extent*extent);
        };
        auto distance = [](const loot_meta::Point& a, const loot_meta::Point& b) { return std::hypot(a.x-b.x, a.y-b.y); };
        if (!inside(item.location) || !inside(chest.location) || !inside(pp) || !inside(target) ||
            distance(target,chest.location) < 80 || distance(target,chest.location) > 200 ||
            target.z-chest.location.z < 30 || target.z-chest.location.z > 150) return result("outside-authorized-area", false);
        loot_meta::Point floor, rotation;
        if (!loot_floor_snapshot(item.actor, floor, rotation) || !inside(floor)) return result("floor-state-unavailable", false);
        before_known = true; before_actor = item.location; before_floor = floor;
        if (distance(item.location,chest.location) <= 220 && distance(floor,chest.location) <= 220 &&
            std::abs(item.location.z-chest.location.z) <= 180 && std::abs(floor.z-chest.location.z) <= 180)
            return result("already-near", true, true);
        // Compatibility resolution is startup-only. Recheck the complete loaded
        // body before mutation; never scan or hash the executable on GameThread.
        const auto address = reinterpret_cast<std::uintptr_t>(GetModuleHandleW(nullptr)) + base_loot_floor_rva;
        if (!floor_body_matches(address) || elapsed() > 30)
            return result("route-proof-unavailable",false);
        struct Triple { float x,y,z; };
        static_assert(sizeof(Triple) == 12);
        const Triple point{static_cast<float>(target.x),static_cast<float>(target.y),static_cast<float>(target.z)};
        const Triple rot{static_cast<float>(rotation.x),static_cast<float>(rotation.y),static_cast<float>(rotation.z)};
        using DropAt = bool (*)(void*, void*, const Triple*, const Triple*);
        invoked = true;
        const bool safe = loot_metadata_guard([&] {
            // Null dropper: server operation, not a character pickup/drop RPC.
            returned = reinterpret_cast<DropAt>(address)(reinterpret_cast<void*>(iq.address), nullptr, &point, &rot);
        });
        if (!safe || !returned) { uncertain = true; return result("drop-call-unconfirmed", false); }
        auto after = read(iq);
        loot_meta::Point after_floor, after_rotation;
        after_known = after.eligible && after.actor.same(item.actor) && after.presence_status == "floor" &&
            loot_floor_snapshot(after.actor, after_floor, after_rotation);
        if (after_known) { after_actor = after.location; readback_floor = after_floor; }
        const bool confirmed = after_known && inside(after.location) && inside(after_floor) &&
            distance(after.location,target) <= 150 && distance(after_floor,target) <= 150 &&
            std::abs(after.location.z-target.z) <= 150 && std::abs(after_floor.z-target.z) <= 150 && elapsed() <= 80;
        if (!confirmed) uncertain = true;
        return result(confirmed ? "server-floor-confirmed" : "floor-readback-unconfirmed", confirmed);
    }
}
