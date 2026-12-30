    auto base_loot_target_metadata(const std::string& command_text) -> std::pair<bool, std::string>
    {
        const auto started = std::chrono::steady_clock::now();
        loot_meta::Request request;
        loot_meta::Result result;
        std::string binary_detail;
        if (!loot_meta::parse_request(command_text, request)) result.reason = "invalid-request";
        else if (!base_loot_verified_server_binary(binary_detail, true)) result.reason = "unsupported-server-build";
        else
        {
            LootMetadataAccess access;
            // The wrapper is read-only even if an SDK getter throws. No RPC,
            // scan, serial allocation or property assignment is a fallback.
            if (!loot_metadata_guard([&] { result = loot_meta::read(access, request); }))
            {
                result = {}; result.kind = request.kind;
                result.reason = "metadata-accessor-failed";
            }
        }
        const auto elapsed = std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - started).count();
        if (elapsed > 10000) { result.read_status = "unknown"; result.eligible = false; result.reason = "metadata-call-budget-exhausted"; }
        auto out = loot_meta::json_stream();
        auto string = [&](const std::string& value) { out << '"' << json_escape(value) << '"'; };
        auto nullable = [&](const std::string& value) { if (value.empty()) out << "null"; else string(value); };
        auto identity = [&](const char* prefix, const loot_meta::Identity& value)
        {
            out << ",\"" << prefix << "FullName\":"; nullable(value.full_name);
            out << ",\"" << prefix << "Address\":"; if (value.address) string(hex_address(value.address)); else out << "null";
            out << ",\"" << prefix << "Class\":"; nullable(value.class_name);
            out << ",\"" << prefix << "Index\":"; if (value.index >= 0) out << value.index; else out << "null";
            out << ",\"" << prefix << "Serial\":"; if (value.address) out << value.serial; else out << "null";
        };
        out << "{\"metadataVersion\":1,\"kind\":"; string(result.kind.empty() ? request.kind : result.kind);
        out << ",\"readStatus\":"; string(result.read_status);
        out << ",\"eligible\":" << result.eligible;
        out << ",\"expectedIdentityProvided\":" << result.expected_provided << ",\"expectedIdentityMatched\":" << result.expected_matched;
        identity("actor", result.actor); identity("inventory", result.inventory); identity("owner", result.owner);
        out << ",\"nameKnown\":" << result.name_known << ",\"name\":";
        if (result.name_known) string(narrow(std::wstring(result.name.begin(), result.name.end()))); else out << "null";
        out << ",\"nameSource\":"; nullable(result.name_source);
        out << ",\"inventoryOwnerMatches\":" << result.inventory_owner_matches;
        out << ",\"presenceStatus\":"; string(result.presence_status);
        out << ",\"presenceClass\":"; nullable(result.presence_class);
        out << ",\"presenceReadStatus\":"; string(result.presence_read_status);
        out << ",\"protectingFlagId\":"; if (result.protection_known) string(std::to_string(result.protecting_flag_id)); else out << "null";
        out << ",\"protectionKnown\":" << result.protection_known;
        out << ",\"locationKnown\":" << result.location_known << ",\"locationSource\":"; nullable(result.location_source);
        out << ",\"x\":"; if (result.location_known) out << result.location.x; else out << "null";
        out << ",\"y\":"; if (result.location_known) out << result.location.y; else out << "null";
        out << ",\"z\":"; if (result.location_known) out << result.location.z; else out << "null";
        out << ",\"elapsedUs\":" << elapsed << ",\"reason\":"; string(result.reason);
        out << "}";
        return {result.read_status == "ready", out.str()};
    }
