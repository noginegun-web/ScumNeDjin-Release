#pragma once

#include <cmath>
#include <cstdint>
#include <limits>
#include <map>
#include <locale>
#include <sstream>
#include <iomanip>
#include <string>
#include <string_view>

// No Unreal layout is represented here. The platform adapter supplies typed,
// bounded reflected views; this policy is also executed by the inert tests.
namespace midway::loot::metadata
{
    inline std::ostringstream json_stream()
    {
        std::ostringstream out;
        out.imbue(std::locale::classic());
        out << std::boolalpha << std::setprecision(17);
        return out;
    }
    enum class Type { object, structure, string, boolean, real, integer64 };
    struct Identity
    {
        std::uintptr_t address{}, class_address{};
        std::int32_t index{-1}, serial{};
        std::string full_name, class_name;
        bool versioned() const { return address && index >= 0 && serial > 0; }
        bool same(const Identity& b) const
        {
            return versioned() && b.versioned() && address == b.address && index == b.index && serial == b.serial &&
                class_address == b.class_address && full_name == b.full_name && class_name == b.class_name;
        }
    };
    struct View { std::uintptr_t data{}, schema{}, property{}; std::uint32_t size{}; };
    struct Point { double x{}, y{}, z{}; };
    inline bool finite(const Point& p)
    {
        return std::isfinite(p.x) && std::isfinite(p.y) && std::isfinite(p.z) &&
            std::abs(p.x) < 100000000 && std::abs(p.y) < 100000000 && std::abs(p.z) < 100000000;
    }
    inline bool field_range(std::uintptr_t container, std::uint32_t container_size,
        std::int32_t offset, std::int32_t size, std::int32_t dimension, std::uintptr_t& result)
    {
        result = 0;
        if (!container || !container_size || container_size > 1024 * 1024 || offset < 0 || size <= 0 || dimension != 1 ||
            static_cast<std::uint32_t>(offset) > container_size || static_cast<std::uint32_t>(size) > container_size - offset ||
            container > std::numeric_limits<std::uintptr_t>::max() - static_cast<unsigned>(offset) ||
            container + offset > std::numeric_limits<std::uintptr_t>::max() - static_cast<unsigned>(size)) return false;
        result = container + offset;
        return true;
    }
    inline bool valid_utf16(std::u16string_view value)
    {
        if (value.size() > 256) return false;
        for (std::size_t i = 0; i < value.size(); ++i)
        {
            const auto c = value[i];
            if (c < 0x20 || c == 0x7f) return false;
            if (c >= 0xd800 && c <= 0xdbff)
            {
                if (++i == value.size() || value[i] < 0xdc00 || value[i] > 0xdfff) return false;
            }
            else if (c >= 0xdc00 && c <= 0xdfff) return false;
        }
        return true;
    }
    struct Request
    {
        std::uintptr_t address{};
        std::string full_name, kind;
        bool expected_provided{};
        std::int32_t expected_index{-1}, expected_serial{};
    };
    // The dedicated read-only command accepts one small, complete envelope,
    // not a regex match from an arbitrary nested object or string.
    struct Atom
    {
        char type{};
        std::string text;
        std::map<std::string, Atom> members;
    };
    inline bool valid_utf8(std::string_view text)
    {
        for(std::size_t i=0;i<text.size();)
        {
            const unsigned char lead=text[i++];
            if(lead<0x80) continue;
            unsigned remaining{}, code{}, minimum{};
            if(lead>=0xc2 && lead<=0xdf) { remaining=1; code=lead&31; minimum=0x80; }
            else if(lead>=0xe0 && lead<=0xef) { remaining=2; code=lead&15; minimum=0x800; }
            else if(lead>=0xf0 && lead<=0xf4) { remaining=3; code=lead&7; minimum=0x10000; }
            else return false;
            if(remaining>text.size()-i) return false;
            while(remaining--)
            {
                const unsigned char next=text[i++];
                if((next&0xc0)!=0x80) return false;
                code=(code<<6)|(next&63);
            }
            if(code<minimum || code>0x10ffff || (code>=0xd800 && code<=0xdfff)) return false;
        }
        return true;
    }
    class RequestParser
    {
        std::string_view input;
        std::size_t at{};
        const std::size_t max_members;
        void space() { while (at < input.size() && (input[at] == ' ' || input[at] == '\n' || input[at] == '\r' || input[at] == '\t')) ++at; }
        bool take(char ch) { space(); if (at == input.size() || input[at] != ch) return false; ++at; return true; }
        bool hex4(unsigned& value)
        {
            value = 0;
            for (unsigned i = 0; i < 4; ++i)
            {
                if (at == input.size()) return false;
                const auto c = input[at++];
                const int digit = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1;
                if (digit < 0) return false;
                value = value * 16 + digit;
            }
            return true;
        }
        bool string(std::string& out)
        {
            if (!take('"')) return false;
            out.clear();
            while (at < input.size())
            {
                const unsigned char c = input[at++];
                if (c == '"') return out.size() <= 4096 && valid_utf8(out);
                if (c < 0x20) return false;
                if (c != '\\') { out += static_cast<char>(c); continue; }
                if (at == input.size()) return false;
                const auto escape = input[at++];
                if (escape == '"' || escape == '\\' || escape == '/') { out += escape; continue; }
                if (escape != 'u') return false; // names/IDs never require control characters
                unsigned code{};
                if (!hex4(code) || code < 0x20 || (code >= 0xdc00 && code <= 0xdfff)) return false;
                if (code >= 0xd800 && code <= 0xdbff)
                {
                    if (at + 2 > input.size() || input[at++] != '\\' || input[at++] != 'u') return false;
                    unsigned low{};
                    if (!hex4(low) || low < 0xdc00 || low > 0xdfff) return false;
                    code = 0x10000 + ((code - 0xd800) << 10) + low - 0xdc00;
                }
                if (code < 0x80) out += static_cast<char>(code);
                else if (code < 0x800) { out += static_cast<char>(0xc0 | (code >> 6)); out += static_cast<char>(0x80 | (code & 63)); }
                else if (code < 0x10000) { out += static_cast<char>(0xe0 | (code >> 12)); out += static_cast<char>(0x80 | ((code >> 6) & 63)); out += static_cast<char>(0x80 | (code & 63)); }
                else { out += static_cast<char>(0xf0 | (code >> 18)); out += static_cast<char>(0x80 | ((code >> 12) & 63)); out += static_cast<char>(0x80 | ((code >> 6) & 63)); out += static_cast<char>(0x80 | (code & 63)); }
            }
            return false;
        }
        bool value(Atom& out, unsigned depth)
        {
            space(); if (at == input.size()) return false;
            if (input[at] == '"') { out.type = 's'; return string(out.text); }
            if (input[at] == '{')
            {
                if (depth > 1) return false;
                out.type = 'o'; ++at;
                if (take('}')) return true;
                do
                {
                    std::string key; Atom child;
                    if (!string(key) || key.size() > 64 || !take(':') || !value(child, depth + 1) || out.members.size() >= max_members ||
                        !out.members.emplace(key, std::move(child)).second) return false;
                    if (take('}')) return true;
                } while (take(','));
                return false;
            }
            if (input.substr(at, 4) == "true") { at += 4; out.type = 'b'; out.text = "true"; return true; }
            if (input.substr(at, 5) == "false") { at += 5; out.type = 'b'; out.text = "false"; return true; }
            out.type = 'n';
            const auto begin = at;
            while (at < input.size() && input[at] >= '0' && input[at] <= '9') ++at;
            out.text = input.substr(begin, at - begin);
            return !out.text.empty() && out.text.size() <= 20 && (out.text.size() == 1 || out.text[0] != '0');
        }
    public:
        explicit RequestParser(std::string_view text, std::size_t object_member_limit = 12) : input(text), max_members(object_member_limit) {}
        bool parse(Atom& out) { if (input.size() > 32768 || !value(out, 0)) return false; space(); return at == input.size(); }
    };
    inline bool unsigned_text(std::string_view text, std::uint64_t maximum, std::uint64_t& out, unsigned base = 10)
    {
        if (text.empty()) return false;
        out = 0;
        for (const auto c : text)
        {
            const int digit = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1;
            if (digit < 0 || static_cast<unsigned>(digit) >= base || static_cast<unsigned>(digit) > maximum || out > (maximum - digit) / base) return false;
            out = out * base + digit;
        }
        return true;
    }
    inline bool parse_request(std::string_view text, Request& out)
    {
        out = {}; Atom root;
        if (!RequestParser(text).parse(root) || root.type != 'o') return false;
        for (const auto& [key, _] : root.members)
            if (key != "id" && key != "command" && key != "inlineGameThread" && key != "payload") return false;
        auto& fields = root.members;
        if (fields["id"].type != 's' || fields["id"].text.empty() || fields["command"].type != 's' ||
            fields["command"].text != "base_loot_target_metadata" || fields["inlineGameThread"].type != 'b' ||
            fields["inlineGameThread"].text != "true" || fields["payload"].type != 'o') return false;
        auto& data = fields["payload"].members;
        for (const auto& [key, _] : data)
            if (key != "metadataVersion" && key != "kind" && key != "actorFullName" && key != "actorAddress" && key != "actorIndex" && key != "actorSerial") return false;
        if (data["metadataVersion"].type != 'n' || data["metadataVersion"].text != "1" || data["kind"].type != 's' ||
            data["actorFullName"].type != 's' || data["actorFullName"].text.empty() || data["actorAddress"].type != 's') return false;
        out.kind = data["kind"].text; out.full_name = data["actorFullName"].text;
        if (out.kind != "item" && out.kind != "chest") return false;
        std::string_view address = data["actorAddress"].text; unsigned base = 10;
        if (address.starts_with("0x") || address.starts_with("0X")) { base = 16; address.remove_prefix(2); }
        std::uint64_t parsed{};
        if (!unsigned_text(address, std::numeric_limits<std::uintptr_t>::max(), parsed, base) || !parsed) return false;
        out.address = static_cast<std::uintptr_t>(parsed);
        const auto index = data.find("actorIndex"), serial = data.find("actorSerial");
        if ((index == data.end()) != (serial == data.end())) return false;
        if (index != data.end())
        {
            if (index->second.type != 'n' || serial->second.type != 'n' ||
                !unsigned_text(index->second.text, INT32_MAX, parsed)) return false;
            out.expected_index = static_cast<std::int32_t>(parsed);
            if (!unsigned_text(serial->second.text, INT32_MAX, parsed) || !parsed) return false;
            out.expected_serial = static_cast<std::int32_t>(parsed); out.expected_provided = true;
        }
        return true;
    }
    struct Result
    {
        std::string kind, read_status{"unknown"}, reason{"metadata-unavailable"};
        bool eligible{}, expected_provided{}, expected_matched{}, name_known{}, inventory_owner_matches{},
            protection_known{}, location_known{};
        Identity actor, inventory, owner;
        std::u16string name;
        std::string name_source, presence_status{"unknown"}, presence_class, presence_read_status{"unknown"}, location_source;
        std::int64_t protecting_flag_id{};
        Point location;
    };
    class Access
    {
    public:
        virtual ~Access() = default;
        virtual bool budget() = 0;
        virtual bool identify(std::uintptr_t address, Identity&) = 0;
        virtual bool derives(const Identity&, std::string_view exact_class) = 0;
        virtual bool root(const Identity&, View&) = 0;
        virtual bool field(const View&, const wchar_t* name, Type, const char* struct_path, View&) = 0;
        virtual bool object(const View&, Identity&) = 0;
        virtual bool outer(const Identity&, Identity&) = 0;
        virtual bool text(const View&, std::u16string&) = 0;
        virtual bool boolean(const View&, bool&) = 0;
        virtual bool number(const View&, double&) = 0;
        virtual bool integer(const View&, std::int64_t&) = 0;
        virtual bool actor_location(const Identity&, Point&) = 0;
    };
    inline Result read(Access& a, const Request& q)
    {
        Result r;
        r.kind = q.kind; r.expected_provided = q.expected_provided;
        auto fail = [&](const char* reason) { r.eligible = false; r.reason = reason; return r; };
        if ((q.kind != "item" && q.kind != "chest") || !q.address || q.full_name.empty()) return fail("invalid-request");
        if (!a.budget() || !a.identify(q.address, r.actor) || r.actor.full_name != q.full_name) return fail("actor-identity-unavailable");
        if (!r.actor.versioned()) return fail("actor-identity-unversioned");
        if (q.expected_provided)
        {
            r.expected_matched = r.actor.index == q.expected_index && r.actor.serial == q.expected_serial;
            if (!r.expected_matched || q.expected_serial <= 0) return fail("actor-identity-stale");
        }
        if (!a.derives(r.actor, "/Script/SCUM.Item")) return fail("actor-not-item");
        const bool is_chest = a.derives(r.actor, "/Script/SCUM.ChestItem");
        if (!a.budget() || (q.kind == "chest") != is_chest) return fail("actor-kind-mismatch-or-unavailable");
        View actor;
        if (!a.root(r.actor, actor)) return fail("actor-schema-unavailable");
        Identity related, related_owner, name_component;
        View property, related_view, data, value;
        if (is_chest)
        {
            if (!a.field(actor, L"_inventory", Type::object, nullptr, property) || !a.object(property, r.inventory) ||
                !r.inventory.versioned() || !a.derives(r.inventory, "/Script/SCUM.ChestInventoryComponent") ||
                !a.outer(r.inventory, r.owner)) return fail("chest-inventory-unavailable");
            r.inventory_owner_matches = r.owner.same(r.actor);
            if (!r.inventory_owner_matches) return fail("chest-inventory-owner-mismatch");
            if (!a.field(actor, L"_nameableItemComponent", Type::object, nullptr, property) || !a.object(property, name_component) ||
                !name_component.versioned() || !a.derives(name_component, "/Script/SCUM.NameableItemComponent") ||
                !a.outer(name_component, related_owner) || !related_owner.same(r.actor) || !a.root(name_component, related_view) ||
                !a.field(related_view, L"_nameData", Type::structure, "/Script/SCUM.ItemNameReplicationData", data) ||
                !a.field(data, L"Name", Type::string, nullptr, value) || !a.text(value, r.name) || !valid_utf16(r.name))
                return fail("chest-name-unavailable");
            r.name_known = true; r.name_source = "reflected:_nameableItemComponent._nameData.Name";
            if (!a.field(actor, L"_protectingFlagId", Type::structure, "/Script/SCUM.DbIntegerId", data) ||
                !a.field(data, L"Value", Type::integer64, nullptr, value) || !a.integer(value, r.protecting_flag_id))
                return fail("chest-protection-unavailable");
            r.protection_known = true;
            if (!a.actor_location(r.actor, r.location) || !finite(r.location)) return fail("chest-location-unavailable");
            r.location_known = true; r.location_source = "existing-native-actor-location";
        }
        else
        {
            if (!a.field(actor, L"_serverPresence", Type::object, nullptr, property)) return fail("item-presence-schema-unavailable");
            if (!a.object(property, related)) return fail("item-presence-pointer-unavailable");
            r.presence_class = related.class_name;
            if (!related.versioned()) return fail("item-presence-unversioned");
            if (!a.derives(related, "/Script/SCUM.ItemPresence")) return fail("item-presence-type-unavailable");
            if (!a.outer(related, related_owner) || !related_owner.same(r.actor)) return fail("item-presence-owner-mismatch");
            // Exact presence classes only. An arbitrary subclass/name substring
            // must not be promoted to floor; a future class needs its own proof.
            if (r.presence_class == "/Script/SCUM.ItemPresence_InTheInventory") r.presence_status = "inventory";
            else if (r.presence_class == "/Script/SCUM.ItemPresence_Attachment") r.presence_status = "attachment";
            else if (r.presence_class != "/Script/SCUM.ItemPresence_OnTheFloor") return fail("item-presence-kind-unproven");
            if (r.presence_status != "unknown")
            {
                r.presence_read_status = "ready";
                // A network GUID is not an inventory UObject or owner proof.
                r.read_status = "ready";
                return fail("item-not-floor");
            }
            bool floor_valid{};
            if (!a.root(related, related_view) ||
                !a.field(related_view, L"Data", Type::structure, "/Script/SCUM.ItemPresence_OnTheFloor_RepData", data) ||
                !a.field(data, L"IsValid", Type::boolean, nullptr, value) || !a.boolean(value, floor_valid) || !floor_valid)
                return fail("item-floor-data-unavailable");
            View position;
            Point floor_position;
            if (!a.field(data, L"Location", Type::structure, "/Script/Engine.Vector_NetQuantize10", position) ||
                !a.field(position, L"X", Type::real, nullptr, value) || !a.number(value, floor_position.x) ||
                !a.field(position, L"Y", Type::real, nullptr, value) || !a.number(value, floor_position.y) ||
                !a.field(position, L"Z", Type::real, nullptr, value) || !a.number(value, floor_position.z) || !finite(floor_position))
                return fail("item-floor-location-unavailable");
            // Presence Data is a replicated snapshot, not proven current
            // physics position. A fresh actor read supplies the zone point.
            if (!a.actor_location(r.actor, r.location) || !finite(r.location)) return fail("item-actor-location-unavailable");
            r.presence_status = "floor"; r.presence_read_status = "ready";
            r.location_known = true; r.location_source = "existing-native-actor-location";
        }
        // A read receipt is per-call, not a lifetime pin. Validate identities and
        // mutable relation pointers again before issuing the positive receipt.
        Identity fresh;
        if (!a.budget() || !a.identify(r.actor.address, fresh) || !fresh.same(r.actor)) return fail("actor-changed-during-read");
        if (is_chest)
        {
            if (!a.field(actor, L"_inventory", Type::object, nullptr, property) || !a.object(property, fresh) || !fresh.same(r.inventory) ||
                !a.outer(fresh, related_owner) || !related_owner.same(r.actor) ||
                !a.field(actor, L"_nameableItemComponent", Type::object, nullptr, property) || !a.object(property, fresh) || !fresh.same(name_component))
                return fail("chest-relation-changed-during-read");
        }
        else if (!a.field(actor, L"_serverPresence", Type::object, nullptr, property) || !a.object(property, fresh) || !fresh.same(related))
            return fail("item-presence-changed-during-read");
        if (!a.budget()) return fail("metadata-budget-exhausted");
        r.read_status = "ready";
        // A live named chest inside its owner's squad flag area can report 0
        // here (local 2026-09-07 capture). This is a readable opaque relation,
        // not the authorization decision. Keep the value unchanged; callers
        // must independently authorize squad membership and recheck the zone.
        // Missing/negative protection is still not promoted to usable metadata.
        r.eligible = !is_chest || (!r.name.empty() && r.protecting_flag_id >= 0);
        r.reason = r.eligible ? "metadata-ready-not-access-authority" : (r.name.empty() ? "chest-name-empty" : "chest-not-protected");
        return r;
    }
}
