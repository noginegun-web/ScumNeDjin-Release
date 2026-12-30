#pragma once
#include <array>
#include <bit>
#include <cstddef>
#include <cstdint>
#include <cstring>

namespace open_loader::detail {
// UE4SS v4.0.0, Game__Shipping__Win64, verified by verify_release.py.
using Word = std::int64_t;
using Address = std::uintptr_t;
using Weak = std::uint64_t;
inline constexpr std::size_t lua_bytes = 168;
struct WeakFields {
    std::int32_t index;
    std::int32_t serial;
};
static_assert(sizeof(WeakFields) == 8 && offsetof(WeakFields, serial) == 4);
static_assert(sizeof(void*) == 8 && sizeof(Address) == 8);

// Keep the R12 allocation. Bytes outside the pinned PDB type must not
// change, even during construction/destruction. Never own the Lua state.
struct alignas(16) Frame {
    std::array<unsigned char, 16> prefix{};
    alignas(16) unsigned char storage[256]{};
    Frame() {
        prefix.fill(0x5a);
        std::memset(storage + lua_bytes, 0xa5, sizeof(storage) - lua_bytes);
    }
    bool intact() const noexcept {
        for (auto v : prefix) if (v != 0x5a) return false;
        for (auto i = lua_bytes; i < sizeof(storage); ++i) if (storage[i] != 0xa5) return false;
        return true;
    }
    bool points_to(void* state) const noexcept {
        void* original = nullptr;
        std::memcpy(&original, storage, sizeof(original));
        return original == state;
    }
};
static_assert(offsetof(Frame, storage) == 16);

// Access only from the game thread. Only two consecutive calls on the
// same Lua state can complete the round trip. No state is ever dereferenced
// after its callback returns.
class Session {
    enum class Phase { cold, echo, checked, failed };
    Phase phase = Phase::cold;
    void* pending = nullptr;
    Weak manager{};

    template<class Api>
    static int exchange(Frame& frame, Api& lua, bool second) {
        constexpr std::array<Word, 3> question{12, 9007199254740993LL, -4294967297LL};
        constexpr std::array<Word, 3> reply{question[2], question[1], question[0]};
        const auto& expected = second ? reply : question;
        auto* stack = frame.storage;
        if (lua.size(stack) != 3) return 0;
        for (int i = 1; i <= 3; ++i) if (!lua.integer(stack, i)) return 0;
        int remaining = 3;
        for (auto value : expected) {
            if (lua.pop(stack, 1) != value || lua.size(stack) != --remaining) return 0;
        }
        if (second) lua.push(stack, 1);
        else for (auto value : reply) lua.push(stack, value);
        const int outputs = second ? 1 : 3;
        if (lua.size(stack) != outputs) return 0;
        for (int i = 1; i <= outputs; ++i) if (!lua.integer(stack, i)) return 0;
        return outputs;
    }

public:
    bool checked() const noexcept { return phase == Phase::checked; }
    void stop() noexcept { phase = Phase::failed; pending = nullptr; manager = 0; }

    template<class Api>
    int probe(void* state, Api& lua) noexcept {
        const bool second = phase == Phase::echo;
        const bool invalid = !state || phase == Phase::failed || (second && state != pending);
        stop(); // Any failure, including a C++ exception, leaves the gate closed.
        if (invalid) return 0;
        try {
            Frame frame;
            lua.construct(frame.storage, state);
            int count = 0;
            try {
                if (frame.intact() && frame.points_to(state)) count = exchange(frame, lua, second);
            } catch (...) { count = 0; }
            if (!frame.intact() || !frame.points_to(state)) return 0;
            lua.destroy(frame.storage);
            if (!count || !frame.intact()) return 0;
            pending = second ? nullptr : state;
            phase = second ? Phase::checked : Phase::echo;
            return count;
        } catch (...) { return 0; }
    }

    // The candidate comes from the original R12 native check, never from
    // a Lua-supplied weak handle. Store no raw manager address. Re-resolve
    // that exact serial before each use, including a new world at the same address.
    template<class Api>
    bool bind(Address observed, Weak candidate, Api& lua) noexcept {
        manager = 0;
        const auto fields = std::bit_cast<WeakFields>(candidate);
        if (!checked() || !observed || fields.index < 0 || fields.serial <= 0) return false;
        try {
            if (lua.weakGet(&candidate) != observed) return false;
            Weak echo{};
            lua.weakAssign(&echo, reinterpret_cast<void*>(observed));
            if (echo != candidate || lua.weakGet(&echo) != observed) return false;
            manager = candidate;
            return true;
        } catch (...) { stop(); return false; }
    }

    template<class Api>
    bool permits(Address observed, Api& lua) noexcept {
        try {
            if (checked() && observed && manager && lua.weakGet(&manager) == observed) return true;
        } catch (...) { stop(); }
        manager = 0;
        return false;
    }
};
}
