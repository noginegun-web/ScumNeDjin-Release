#pragma once
#include <cstdint>
namespace recovery {
inline constexpr bool stranded(unsigned stage,bool handle,int completed,int requested) {
    return stage==2 && !handle && completed>=0 && requested>completed;
}
inline constexpr std::uint64_t delay(unsigned failures) {
    constexpr std::uint64_t times[]{5000,15000,30000,60000,120000,300000};
    return times[failures > 5 ? 5 : failures];
}
struct Attempt {
    std::uint64_t id{}, due{};
    unsigned failures{};
    bool waiting{}, cancelled{};
    void failed(std::uint64_t now) { due=now+delay(failures++);waiting=true; }
    bool retry(std::uint64_t now,bool same_identity,bool actor_absent) const {
        return !cancelled && waiting && same_identity && actor_absent && now>=due;
    }
    void queued() { waiting=false; }
    void cancel() { cancelled=true;waiting=false; }
};
}
