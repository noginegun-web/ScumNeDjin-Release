// Included after the existing native helpers. No engine call runs on startup.
namespace
{
    namespace loot_meta = midway::loot::metadata;

    // Keep SEH outside a frame containing C++ destructors. UE4SS's layout
    // wrappers can also throw ordinary C++ exceptions on an unknown version.
    bool loot_metadata_seh(void (*call)(void*), void* context)
    {
        __try { call(context); return true; }
        __except (GetExceptionCode() == 0xe06d7363 ? EXCEPTION_CONTINUE_SEARCH : EXCEPTION_EXECUTE_HANDLER) { return false; }
    }
    template<class F> bool loot_metadata_guard(F&& call)
    {
        using Function = std::remove_reference_t<F>;
        try { return loot_metadata_seh([](void* p) { (*static_cast<Function*>(p))(); }, &call); }
        catch (...) { return false; }
    }

    struct LootMetadataExports
    {
        // These signatures follow the pinned UE4SS v4 exports for UE4. On x64
        // a returned T& is its address. Never infer a UE property offset here.
        using RefInt = std::int32_t* (*)(void*);
        using RefPointer = void** (*)(void*);
        using GetPointer = void* (*)(void*);
        using GetInt = std::int32_t (*)(void*);
        // MSVC x64 member return ABI: RCX=this, RDX=wstring return storage.
        // A free function declared wstring(void*) swaps those registers.
        // Both GetName exports in the pinned UE4SS DLL use member sret.
        using GetName = void* (*)(void*, std::wstring*);
        static std::wstring name(GetName getter, void* object)
        {
            std::wstring result;
            getter(object, &result);
            return result;
        }
        using GetBool = bool (*)(void*, const void*);
        using ItemValid = bool (*)(void*, bool);
        RefInt dimension{}, element_size{}, offset{}, properties_size{};
        RefPointer structure{}, children{}, next{}, super{}, field_class{}, object_class{}, outer{};
        GetName field_name{}, field_class_name{};
        GetBool boolean{};
        GetPointer characters{}, object_item{};
        GetInt internal_index{};
        ItemValid item_valid{};
        bool ready{};
        explicit LootMetadataExports(bool bind_runtime = true)
        {
            if (!bind_runtime) return; // Inert test injection; production uses default.
            const auto dll = GetModuleHandleW(L"UE4SS.dll");
            if (!dll) return;
            auto bind = [&](auto& fn, const char* name)
            {
                fn = reinterpret_cast<std::remove_reference_t<decltype(fn)>>(GetProcAddress(dll, name));
                return fn != nullptr;
            };
            ready =
                bind(dimension, "?GetArrayDim@FProperty@Unreal@RC@@QEAAAEAHXZ") &&
                bind(element_size, "?GetElementSize@FProperty@Unreal@RC@@QEAAAEAHXZ") &&
                bind(offset, "?GetOffset_Internal@FProperty@Unreal@RC@@QEAAAEAHXZ") &&
                bind(properties_size, "?GetPropertiesSize@UStruct@Unreal@RC@@QEAAAEAHXZ") &&
                bind(structure, "?GetStruct@FStructProperty@Unreal@RC@@QEAAAEAV?$TObjectPtr@VUScriptStruct@Unreal@RC@@@23@XZ") &&
                bind(children, "?GetChildProperties@UStruct@Unreal@RC@@QEAAAEAPEAVFField@23@XZ") &&
                bind(next, "?GetNext@FField@Unreal@RC@@AEAAAEAPEAV123@XZ") &&
                bind(super, "?GetSuperStruct@UStruct@Unreal@RC@@QEAAAEAPEAV123@XZ") &&
                bind(field_class, "?GetClassPrivate@FField@Unreal@RC@@AEAAAEAPEAVFFieldClass@23@XZ") &&
                bind(object_class, "?GetClassPrivate@UObjectBase@Unreal@RC@@QEAAAEAPEAVUClass@23@XZ") &&
                bind(outer, "?GetOuterPrivate@UObjectBase@Unreal@RC@@QEAAAEAPEAVUObject@23@XZ") &&
                bind(field_name, "?GetName@FField@Unreal@RC@@QEAA?AV?$basic_string@_WU?$char_traits@_W@std@@V?$allocator@_W@2@@std@@XZ") &&
                bind(field_class_name, "?GetName@FFieldClass@Unreal@RC@@QEBA?AV?$basic_string@_WU?$char_traits@_W@std@@V?$allocator@_W@2@@std@@XZ") &&
                bind(boolean, "?GetPropertyValue@FBoolProperty@Unreal@RC@@QEAA_NPEBX@Z") &&
                bind(characters, "?GetCharTArray@FString@Unreal@RC@@QEBAAEBV?$TArray@_WV?$TSizedDefaultAllocator@$0CA@@Unreal@RC@@@23@XZ") &&
                bind(object_item, "?GetObjectItem@UObjectBase@Unreal@RC@@QEAAPEAUFUObjectItem@23@XZ") &&
                bind(internal_index, "?GetInternalIndex@UObjectBase@Unreal@RC@@QEAAHXZ") &&
                bind(item_valid, "?IsValid@FUObjectArray@Unreal@RC@@SA_NPEAUFUObjectItem@23@_N@Z");
        }
    };

    class LootMetadataAccess final : public loot_meta::Access
    {
        const LootMetadataExports& api;
        std::chrono::steady_clock::time_point started{std::chrono::steady_clock::now()};
        bool fault{};
        unsigned fields{};
        static constexpr unsigned max_fields = 512, max_parents = 24;
        static constexpr std::int64_t max_us = 5000;

        bool reject() { fault = true; return false; }
        template<class Function> bool invoke(Function&& f)
        {
            if (!budget() || !loot_metadata_guard(std::forward<Function>(f))) return reject();
            return budget();
        }
        template<class Getter, class T> bool reference(Getter getter, std::uintptr_t object, T& value)
        {
            void* pointer{};
            if (!object || !committed_readable_address(object, sizeof(void*)) ||
                !invoke([&] { pointer = static_cast<void*>(getter(reinterpret_cast<void*>(object))); }) ||
                !safe_read(reinterpret_cast<std::uintptr_t>(pointer), value)) return reject();
            return true;
        }
        bool registry(std::uintptr_t address, std::int32_t& index, FUObjectItemAbi& item)
        {
            void* slot{}; bool valid{};
            if (!address || !committed_readable_address(address, 0x18) ||
                !invoke([&] { index = api.internal_index(reinterpret_cast<void*>(address)); }) || index < 0 ||
                !invoke([&] { slot = api.object_item(reinterpret_cast<void*>(address)); }) ||
                !safe_read(reinterpret_cast<std::uintptr_t>(slot), item) || item.object != address ||
                !invoke([&] { valid = api.item_valid(slot, false); }) || !valid) return reject();
            return true;
        }
        bool object_name(std::uintptr_t address, std::string& value)
        {
            value.clear();
            if (!invoke([&] {
                const auto name = reinterpret_cast<RC::Unreal::UObject*>(address)->GetFullName();
                if (!name.empty() && name.size() <= 4096) value = narrow(name);
            }) || value.empty()) return reject();
            return true;
        }
        bool schema(std::uintptr_t address, std::uint32_t& size, std::string* path = nullptr)
        {
            std::int32_t index{}, count{}; FUObjectItemAbi item{};
            if (!registry(address, index, item) || !reference(api.properties_size, address, count) ||
                count <= 0 || count > 1024 * 1024) return reject();
            if (path)
            {
                std::string name;
                if (!object_name(address, name)) return false;
                *path = object_path_from_full_name(name);
            }
            size = static_cast<std::uint32_t>(count);
            return true;
        }
    public:
        LootMetadataAccess() : api([]() -> const LootMetadataExports& { static const LootMetadataExports exports; return exports; }()) {}
        explicit LootMetadataAccess(const LootMetadataExports& exports) : api(exports) {}
        bool budget() override { return !fault && api.ready && elapsed_us() <= max_us; }
        std::int64_t elapsed_us() const
        { return std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - started).count(); }
        bool identify(std::uintptr_t address, loot_meta::Identity& out) override
        {
            out = {}; FUObjectItemAbi item{}, class_item{}; std::int32_t class_index{};
            if (!registry(address, out.index, item) || !reference(api.object_class, address, out.class_address) ||
                !registry(out.class_address, class_index, class_item)) return false;
            out.address = address; out.serial = item.serial_number;
            std::string class_name;
            if (!object_name(address, out.full_name) || !object_name(out.class_address, class_name)) return false;
            out.class_name = object_path_from_full_name(class_name);
            return !out.class_name.empty() && budget();
        }
        bool derives(const loot_meta::Identity& object, std::string_view expected) override
        {
            auto current = object.class_address;
            std::unordered_set<std::uintptr_t> seen;
            for (unsigned depth = 0; current && depth < max_parents; ++depth)
            {
                std::uint32_t size{}; std::string path;
                if (!seen.insert(current).second || !schema(current, size, &path)) return reject();
                if (path == expected) return true;
                if (!reference(api.super, current, current)) return false;
            }
            return current ? reject() : false; // false is proven only at chain end
        }
        bool root(const loot_meta::Identity& object, loot_meta::View& out) override
        {
            out = {object.address, object.class_address};
            return schema(out.schema, out.size) && committed_readable_address(out.data, out.size);
        }
        bool field(const loot_meta::View& container, const wchar_t* name, loot_meta::Type type,
            const char* exact_structure, loot_meta::View& out) override
        {
            out = {};
            auto current = container.schema;
            std::unordered_set<std::uintptr_t> schemas, visited;
            for (unsigned depth = 0; current && depth < max_parents; ++depth)
            {
                std::uint32_t schema_size{}; std::uintptr_t property{};
                if (!schemas.insert(current).second || !schema(current, schema_size) || schema_size > container.size ||
                    !reference(api.children, current, property)) return reject();
                while (property)
                {
                    if (++fields > max_fields || !visited.insert(property).second || !budget() ||
                        !committed_readable_address(property, sizeof(void*))) return reject();
                    std::wstring property_name;
                    if (!invoke([&] { property_name = LootMetadataExports::name(api.field_name, reinterpret_cast<void*>(property)); }) || property_name.size() > 128) return reject();
                    if (property_name == name)
                    {
                        std::uintptr_t property_class{};
                        std::wstring class_name;
                        std::int32_t dimension{}, element{}, offset{};
                        if (!reference(api.field_class, property, property_class) || !property_class ||
                            !committed_readable_address(property_class, sizeof(void*)) ||
                            !invoke([&] { class_name = LootMetadataExports::name(api.field_class_name, reinterpret_cast<void*>(property_class)); }) ||
                            !reference(api.dimension, property, dimension) || !reference(api.element_size, property, element) ||
                            !reference(api.offset, property, offset) ||
                            !loot_meta::field_range(container.data, container.size, offset, element, dimension, out.data) ||
                            !committed_readable_address(out.data, element)) return reject();
                        out.property = property; out.size = static_cast<std::uint32_t>(element);
                        switch (type)
                        {
                        case loot_meta::Type::object: return class_name == L"ObjectProperty" && element == sizeof(void*);
                        case loot_meta::Type::string: return class_name == L"StrProperty" && element == sizeof(TArrayAbi);
                        case loot_meta::Type::boolean: return class_name == L"BoolProperty" && element == 1;
                        case loot_meta::Type::real: return class_name == L"FloatProperty" && element == sizeof(float);
                        case loot_meta::Type::integer64: return class_name == L"Int64Property" && element == sizeof(std::int64_t);
                        case loot_meta::Type::structure:
                        {
                            std::uint32_t actual_size{}; std::string path;
                            if (class_name != L"StructProperty" || !exact_structure ||
                                !reference(api.structure, property, out.schema) || !schema(out.schema, actual_size, &path) ||
                                path != exact_structure || actual_size != out.size) return reject();
                            return true;
                        }
                        }
                    }
                    if (!reference(api.next, property, property)) return false;
                }
                if (!reference(api.super, current, current)) return false;
            }
            return reject(); // missing, cyclic or unfinished is unknown
        }
        bool object(const loot_meta::View& value, loot_meta::Identity& out) override
        {
            std::uintptr_t address{};
            return budget() && value.size == sizeof(void*) && safe_read(value.data, address) && identify(address, out);
        }
        bool outer(const loot_meta::Identity& object, loot_meta::Identity& out) override
        {
            std::uintptr_t address{};
            return reference(api.outer, object.address, address) && identify(address, out);
        }
        bool text(const loot_meta::View& value, std::u16string& out) override
        {
            void* characters{}; TArrayAbi array{}; out.clear();
            if (value.size != sizeof(TArrayAbi) || !invoke([&] { characters = api.characters(reinterpret_cast<void*>(value.data)); }) ||
                !safe_read(reinterpret_cast<std::uintptr_t>(characters), array) || array.count < 0 || array.count > 257 ||
                array.max < array.count || array.max > 4096) return reject();
            if (!array.count) return true;
            std::array<char16_t, 257> buffer{};
            if (!array.data || !safe_copy_from_address(buffer.data(), reinterpret_cast<std::uintptr_t>(array.data), array.count * sizeof(char16_t)) ||
                buffer[array.count - 1] != 0) return reject();
            out.assign(buffer.data(), array.count - 1);
            return loot_meta::valid_utf16(out) && budget();
        }
        bool boolean(const loot_meta::View& value, bool& out) override
        { return value.size == 1 && invoke([&] { out = api.boolean(reinterpret_cast<void*>(value.property), reinterpret_cast<void*>(value.data)); }); }
        bool number(const loot_meta::View& value, double& out) override
        {
            float number{};
            if (!budget() || value.size != sizeof(float) || !safe_read(value.data, number) || !std::isfinite(number)) return reject();
            out = number; return true;
        }
        bool integer(const loot_meta::View& value, std::int64_t& out) override
        { return budget() && value.size == sizeof(out) && safe_read(value.data, out); }
        bool actor_location(const loot_meta::Identity& object, loot_meta::Point& out) override
        {
            RC::Unreal::FVector position{}; bool valid{};
            if (!invoke([&] { valid = actor_location_noexcept(reinterpret_cast<RC::Unreal::UObject*>(object.address), position); }) || !valid) return reject();
            out = {position.x, position.y, position.z}; return loot_meta::finite(out);
        }
    };
}
