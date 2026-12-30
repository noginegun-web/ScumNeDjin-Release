#pragma once
#include "garage.hpp"
#include <vector>

namespace garage {
// A cursor contains only entity IDs. It never retains an actor, a spawner or
// a Lua wrapper. Starting a new lookup invalidates any incomplete previous one.
struct Fleet {
    std::vector<Id> ids;
    std::int64_t generation{};
    std::size_t next{};

    template<class Map>
    bool begin(Map& map, Id target, int limit) {
        ids.clear();
        next=0;
        generation=generation==INT64_MAX ? 1 : generation+1;
        if(limit<1 || limit>4096 || target>=0xffffffffffffULL) return false;
        if(target){
            // Same exact lookup as the guarded transition, one collision chain.
            if(!map.find(target)) return false;
            ids.push_back(target);
            return true;
        }
        // Walk only occupied manager chains. Never dereference a sparse hole.
        const auto n=map.bucketCount(), total=map.population();
        if(n<1 || n>65536 || (n&(n-1)) || total<0 || total>16384) return false;
        int seen=0;
        for(int bucket=0;bucket<n;++bucket){
            auto pos=map.first(bucket);
            for(int depth=0;pos!=-1;++depth){
                if(depth>=64 || ++seen>total || !map.containsIndex(pos)) return false;
                const auto id=map.key(pos);
                if(!id || id>=0xffffffffffffULL || int((id^(id>>32))&Id(n-1))!=bucket ||
                   !map.find(id) || !map.matchesIndex(pos)) return false;
                if(const auto actor=map.actor()){
                    if(!map.bound(id,actor) || int(ids.size())>=limit) return false;
                    ids.push_back(id);
                }
                pos=map.link(pos);
            }
        }
        return seen==total;
    }

    template<class Map>
    std::uintptr_t resolve(Map& map, std::int64_t token) {
        if(token!=generation || next>=ids.size()) return 0;
        const auto id=ids[next++];
        if(map.find(id)){
            const auto actor=map.actor();
            if(actor && map.bound(id,actor)) return actor;
        }
        next=ids.size();
        return 0;
    }
};
}
