#include <cassert>
#include <iostream>
#include "garage.hpp"
#include "fleet.hpp"
using namespace garage;
struct Map {
    int total=3, current=-1, firstCalls=0, next=2;
    Id keys[4]{4,0,8,7};
    Id live[4]{404,0,0,707};
    bool mismatch=false;
    int bucketCount() const {return 4;}
    int population() const {return total;}
    bool containsIndex(int pos) const {return pos>=0 && pos<4;}
    int first(int index) {++firstCalls;return index==0 ? 0 : index==3 ? 3 : -1;}
    int link(int pos) const {return pos==0 ? next : -1;}
    Id key(int pos) const {assert(pos!=1);return keys[pos];}
    bool find(Id id){
        for(int i:{0,2,3}) if(keys[i]==id){current=i;return true;}
        return false;
    }
    bool matchesIndex(int pos) const {return current==pos;}
    Id actor() const {return live[current];}
    bool bound(Id id,Id obj) const {return !mismatch && keys[current]==id && live[current]==obj;}
};
void fleetTests(){
    Fleet f;Map m;
    assert(f.begin(m,0,2) && f.ids==std::vector<Id>({4,7}));
    auto old=f.generation;
    m.live[0]=505;
    assert(f.resolve(m,old)==505);
    m.live[3]=0;
    assert(!f.resolve(m,old));
    m.firstCalls=0;
    assert(f.begin(m,4,1) && !m.firstCalls && !f.resolve(m,old));
    assert(f.resolve(m,f.generation)==505 && !f.resolve(m,f.generation));
    assert(!f.begin(m,99,1));
    m.live[3]=707;
    assert(!f.begin(m,0,1));
    m.mismatch=true;assert(!f.begin(m,0,2));
    m.mismatch=false;m.total=4;assert(!f.begin(m,0,2));
    m.total=3;m.next=0;assert(!f.begin(m,0,10));
    m.next=4;assert(!f.begin(m,0,2));
    m.next=2;m.keys[2]=9;assert(!f.begin(m,0,2));
}
struct World {
    Holds held;
    bool found=true,busy=false,near=true,good=true,allow=true,broken=false;
    Id current=277;
    int saves{},loads{};
    bool find(Id id) const {return found && id==55;}
    bool idle() const {return !busy;}
    bool relevant() const {return near;}
    bool same(Id,Id) const {return good;}
    Id actor() const {return current;}
    bool commit(Holds& h){if(!allow)return false; held=h; return true;}
    void unload(){++saves;if(!broken)current=0;}
    void load(){++loads;busy=!broken;}
};
int main(){
    fleetTests();
    World w;
    assert(!act(w,1,55,1,278) && !act(w,1,54,1,277));
    for(bool* field:{&w.good,&w.found,&w.near,&w.allow}){
        *field=false;assert(act(w,1,55,1,277)!=1);*field=true;
    }
    assert(act(w,5,55,1,277)==1 && !act(w,5,55,1,278));
    assert(!w.saves && !w.loads && w.held.slots.empty());
    assert(act(w,1,55,1,277)==1 && w.saves==1);
    assert(!act(w,5,55,1,277));
    assert(!act(w,1,55,2,277) && !act(w,2,55,2,0));
    const auto saved=w.held.encode();
    World fresh;
    fresh.current=0;
    for(const auto& bad:{std::string{},saved+"x",saved.substr(0,saved.size()-1),std::string{"MIDWAY1 2\n55 1\n55 1\n"}})
        assert(!fresh.held.decode(bad));
    assert(fresh.held.decode(saved) && act(fresh,3,55,1,0)==1);
    fresh.allow=false;
    assert(act(fresh,2,55,1,0)<0 && !fresh.loads);
    fresh.allow=true;
    assert(act(fresh,2,55,1,0)==1 && fresh.loads==1 && !fresh.held.contains(55));
    assert(!act(fresh,2,55,1,0) && !act(fresh,4,55,1,0));
    fresh.current=278;fresh.busy=false;
    assert(act(fresh,4,55,1,0)==1 && !act(fresh,2,55,1,0));
    fresh.broken=true;
    assert(act(fresh,1,55,3,278)<0 && fresh.held.contains(55));
    assert(!act(fresh,2,55,3,0) && fresh.loads==1);
    std::cout<<"Garage lifecycle and recovery OK\n";
}
