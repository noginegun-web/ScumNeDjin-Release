#pragma once
#include <cstdint>
#include <map>
#include <sstream>
#include <string>

namespace garage {
using Id=std::uint64_t;
struct Holds {
    std::map<Id,Id> slots;
    bool contains(Id id) const {return slots.contains(id);}
    bool matches(Id id,Id slot) const {
        auto it=slots.find(id);
        return it!=slots.end() && it->second==slot;
    }
    std::string encode() const {
        std::ostringstream out;
        out<<"MIDWAY1 "<<slots.size()<<"\n";
        for(auto [id,slot]:slots) out<<id<<" "<<slot<<"\n";
        return out.str();
    }
    bool decode(const std::string& bytes) {
        std::istringstream input(bytes);
        std::string version;
        std::size_t count{};
        if(!(input>>version>>count) || version!="MIDWAY1" || count>4096) return false;
        Holds next;
        for(std::size_t i=0;i<count;++i){
            Id id{},slot{};
            if(!(input>>id>>slot) || !id || id>=0xffffffffffffULL || !slot ||
               slot>0x7fffffffffffffffULL || !next.slots.emplace(id,slot).second) return false;
        }
        if(next.encode()!=bytes) return false;
        slots.swap(next.slots);
        return true;
    }
};

// Exactly one live entity. Loading never creates an entity or a second spawner.
// Positive = accepted, zero = no mutation. Negative = reconcile manually.
template<class Engine>
int act(Engine& game,int command,Id id,Id slot,Id expected) {
    if(!id || id>=0xffffffffffffULL || !slot || !game.find(id)) return 0;
    const auto actor=game.actor();
    const bool own=game.held.matches(id,slot);
    if(command==3) return own && game.idle() && !actor ? 1:0;
    if(command==4) return !game.held.contains(id) && game.idle() && actor && game.same(id,actor) ? 1:0;
    if(!game.idle() || !game.relevant()) return 0;
    if(command==1 || command==5){
        if(!actor || actor!=expected || !game.same(id,actor) ||
           game.held.contains(id) || game.held.slots.size()>=4096) return 0;
        if(command==5) return 1; // Read-only preflight before billing. Check again at commit.
        auto next=game.held;
        next.slots.emplace(id,slot);
        if(!game.commit(next)) return -1;
        game.unload();
        return game.find(id) && game.idle() && !game.actor() ? 1:-1;
    }
    if(command==2 && own && !actor && !expected) {
        auto next=game.held;
        next.slots.erase(id);
        if(!game.commit(next)) return -1;
        game.load();
        return game.find(id) && !game.idle() ? 1:-1;
    }
    return 0;
}
}
