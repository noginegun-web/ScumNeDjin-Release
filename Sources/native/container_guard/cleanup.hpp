#pragma once
#include <atomic>
#include <cstdint>
#include <intrin.h>
#include "MinHook.h"

namespace container_cleanup {
using Address = std::uintptr_t;
using Remove = int(__fastcall*)(Address,Address);
static_assert(sizeof(Address)==8);
inline constexpr Address remove_rva = 0x921980, end_play_rva = 0x26a87e0;
inline constexpr Address return_rva = 0x26a8849, missing_delegate = 0x810;

inline Address expected_return{};
inline Remove original{};
inline std::atomic<bool> enabled{};
inline std::atomic<std::uint64_t> checked{}, skipped{};

__declspec(noinline) inline int __fastcall remove_bindings(Address list,Address owner) {
    // AVehicle::EndPlay passes &container->delegate even when container is absent.
    // The delegate has no bindings to remove in that case. Do not touch the actor.
    if (reinterpret_cast<Address>(_ReturnAddress())==expected_return &&
        enabled.load(std::memory_order_relaxed)) {
        checked.fetch_add(1,std::memory_order_relaxed);
        if (list==missing_delegate) {
            skipped.fetch_add(1,std::memory_order_relaxed);
            return 0;
        }
    }
    return original(list,owner);
}
inline const char* install(void* target, Address caller) {
    if (!target || !caller || original) return "bad_target";
    if (MH_Initialize()!=MH_OK) return "init_failed";
    if (MH_CreateHook(target,reinterpret_cast<void*>(&remove_bindings),
                      reinterpret_cast<void**>(&original))!=MH_OK) {
        MH_Uninitialize();
        return "create_failed";
    }
    expected_return=caller;
    if (MH_QueueEnableHook(target)!=MH_OK) {
        MH_Uninitialize();
        return "queue_failed";
    }
    enabled.store(true);
    if (MH_ApplyQueued()!=MH_OK) {
        enabled.store(false);
        MH_Uninitialize();
        return "apply_failed";
    }
    return "active";
}
}
