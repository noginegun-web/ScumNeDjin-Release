// Local discovery. Version 2 unions all 32 object channels in one bounded call.
// Version 1 accepts one object channel per call.
namespace
{
    auto base_loot_local_query(const std::string& command) -> std::pair<bool, std::string>
    {
        const auto started = std::chrono::steady_clock::now();
        const auto version = regex_number(command, "localQueryVersion", 0);
        const bool all_channels = version == 2;
        auto elapsed = [&]() { return std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::steady_clock::now() - started).count(); };
        auto fail = [&](const char* stage) -> std::pair<bool, std::string> {
            return {false, std::string("{\"ok\":false,\"localQueryVersion\":") + std::to_string(all_channels ? 2 : 1) + ",\"stage\":\"" + stage +
                "\",\"elapsedMs\":" + std::to_string(elapsed()) + "}"};
        };
        std::string gate;
        if (!base_loot_verified_server_binary(gate, true)) return fail("unsupported-server-build");
        const auto nonce = first_regex_value(command, {"requestId"});
        const auto pawn_name = first_regex_value(command, {"pawnFullName"});
        const auto channel = regex_number(command, "objectType", -1);
        const auto radius = regex_number(command, "radiusCm", 0);
        const auto x = regex_number(command, "centerX", std::numeric_limits<double>::quiet_NaN());
        const auto y = regex_number(command, "centerY", std::numeric_limits<double>::quiet_NaN());
        const auto z = regex_number(command, "centerZ", std::numeric_limits<double>::quiet_NaN());
        const auto limit = regex_number(command, "maxActors", 0);
        if ((version != 1 && version != 2) || nonce.empty() || nonce.size() > 96 ||
            pawn_name.empty() || !std::isfinite(channel) ||
            (all_channels ? channel != -1 : (channel < 0 || channel > 31 || channel != std::floor(channel))) ||
            !std::isfinite(radius) || radius < 500 || radius > 8000 ||
            !std::isfinite(x) || !std::isfinite(y) || !std::isfinite(z) ||
            !std::isfinite(limit) || limit < 1 || limit > 1000 || limit != std::floor(limit))
            return fail("invalid-local-query-request");

        // Never dereference an unverified Lua address for its name/vtable.
        // Check the live UObject slot, pointer equality and validity first.
        auto resolve = [&](const char* key, const std::string& name, const char* type, bool inherited) {
            const auto address = parse_uobject_address(first_regex_value(command, {key}));
            LootMetadataAccess access; loot_meta::Identity identity;
            if (!access.identify(address, identity) || identity.full_name != name ||
                (inherited ? !access.derives(identity, type) : identity.class_name != type))
                return static_cast<RC::Unreal::UObject*>(nullptr);
            return reinterpret_cast<RC::Unreal::UObject*>(address);
        };
        auto* pawn = resolve("pawnAddress", pawn_name, "/Script/SCUM.Prisoner", true);
        auto* kismet = resolve("kismetAddress", "KismetSystemLibrary /Script/Engine.Default__KismetSystemLibrary",
            "/Script/Engine.KismetSystemLibrary", false);
        auto* item_class = resolve("itemClassAddress", "Class /Script/SCUM.Item", "/Script/CoreUObject.Class", false);
        auto* function = resolve("functionAddress", "Function /Script/Engine.KismetSystemLibrary:SphereOverlapActors",
            "/Script/CoreUObject.Function", false);
        if (!pawn || !kismet || !item_class || !function) return fail("local-query-identity-rejected");

        // Verify the reflected offsets and element sizes, not just a function
        // name or the fact that ProcessEvent returned. No property writes.
        static const LootMetadataExports api;
        bool abi_ok = false;
        if (!loot_metadata_guard([&] {
            struct Field { const wchar_t* name; int offset; int size; };
            const Field expected[] = {{L"WorldContextObject",0,8},{L"SpherePos",8,12},
                {L"SphereRadius",20,4},{L"ObjectTypes",24,16},{L"ActorClassFilter",40,8},
                {L"ActorsToIgnore",48,16},{L"OutActors",64,16},{L"ReturnValue",80,1}};
            if (!api.ready) return;
            const auto size = *api.properties_size(function);
            if (size < 81 || size > 88) return;
            std::unordered_set<std::wstring> found;
            void* field = *api.children(function);
            for (unsigned count = 0; field && count < 32; ++count) {
                if (!committed_readable_address(reinterpret_cast<std::uintptr_t>(field), sizeof(void*))) return;
                const auto name = LootMetadataExports::name(api.field_name, field);
                for (const auto& spec : expected) if (name == spec.name) {
                    if (*api.offset(field) != spec.offset || *api.element_size(field) != spec.size ||
                        *api.dimension(field) != 1 || !found.insert(name).second) return;
                }
                field = *api.next(field);
            }
            abi_ok = field == nullptr && found.size() == 8;
        }) || !abi_ok) return fail("local-query-abi-rejected");
        std::string detail;
        auto* process_event = process_event_from_ue4ss_export(pawn, detail);
        if (!process_event) return fail("local-query-process-event-unavailable");
        const auto resolve_ms = elapsed();
        if (resolve_ms >= 80) return fail("local-query-resolve-budget");

        SphereOverlapActorsParams params{};
        std::uint8_t types[32]{};
        const int type_count = all_channels ? 32 : 1;
        for (int i = 0; i < type_count; ++i) types[i] = static_cast<std::uint8_t>(all_channels ? i : channel);
        params.world_context_object = pawn;
        params.sphere_pos = make_vector(x, y, z);
        params.sphere_radius = static_cast<float>(radius);
        params.object_types.data = types;
        params.object_types.count = params.object_types.max = type_count;
        params.actor_class_filter = reinterpret_cast<RC::Unreal::UClass*>(item_class);
        unsigned long exception{};
        const auto invoked = invoke_process_event_noexcept(process_event, kismet, function, &params, exception);
        const auto query_ms = elapsed() - resolve_ms;
        const auto& array = params.out_actors;
        const bool array_ok = array.count >= 0 && array.max >= array.count && array.max <= 1000000 &&
            (array.data ? committed_readable_address(reinterpret_cast<std::uintptr_t>(array.data),
                static_cast<std::size_t>(std::max(1, array.max)) * sizeof(void*)) : array.max == 0);
        std::vector<std::string> paths, chest_paths;
        std::string failure = !invoked ? "invocation-fault" : !array_ok ? "invalid-array" :
            array.count > limit ? "candidate-limit" : elapsed() >= 80 ? "budget-exceeded" : "";
        bool complete = failure.empty();
        const int raw_count = array_ok ? array.count : -1;
        if (complete) {
            std::unordered_set<std::string> seen;
            for (int i = 0; i < array.count; ++i) {
                if (elapsed() >= 80) { complete = false; failure = "budget-exceeded"; break; }
                auto* actor = read_uobject_array_item_noexcept(&array, i);
                LootMetadataAccess access; loot_meta::Identity identity;
                if (!access.identify(reinterpret_cast<std::uintptr_t>(actor), identity) ||
                    !access.derives(identity, "/Script/SCUM.Item")) { complete = false; failure = "candidate-identity-unavailable"; break; }
                const bool chest = access.derives(identity, "/Script/SCUM.ChestItem");
                if (!access.budget()) { complete = false; failure = "candidate-metadata-unavailable"; break; }
                if (seen.insert(identity.full_name).second) {
                    paths.push_back(identity.full_name);
                    if (chest) chest_paths.push_back(identity.full_name);
                }
            }
        }
        // Valid empty overlap is successful even when ReturnValue=false.
        // On invalid ABI/fault we never free an untrusted pointer.
        bool released = !array.data;
        if (invoked && array_ok && array.data)
            released = loot_metadata_guard([&] { RC::Unreal::FMemory::Realloc(array.data, 0, alignof(void*)); });
        if (!released) failure = "array-release-failed";
        complete = complete && released;
        if (complete && elapsed() >= 80) { complete = false; failure = "budget-exceeded"; }
        if (!complete) { paths.clear(); chest_paths.clear(); }
        std::ostringstream data;
        data << "{\"ok\":" << (complete ? "true" : "false") << ",\"localQueryVersion\":" << (all_channels ? 2 : 1) << ","
             << "\"stage\":\"" << (complete ? "local-query-complete" : "local-query-incomplete") << "\","
             << "\"requestId\":\"" << json_escape(nonce) << "\",\"pawnFullName\":\"" << json_escape(pawn_name) << "\","
             << "\"objectType\":" << channel << ",\"rawCount\":" << raw_count << ",\"complete\":" << (complete ? "true" : "false")
             << ",\"elapsedMs\":" << elapsed() << ",\"resolveMs\":" << resolve_ms << ",\"queryMs\":" << query_ms
             << ",\"failureKind\":\"" << failure << "\",\"invocationConfirmed\":" << (invoked ? "true" : "false")
             << ",\"arrayValid\":" << (array_ok ? "true" : "false")
             << ",\"arrayReleased\":" << (released ? "true" : "false") << ",\"candidatePaths\":";
        append_json_string_array(data, paths);
        data << ",\"chestPaths\":"; append_json_string_array(data, chest_paths);
        data << "}";
        return {complete, data.str()};
    }
}
