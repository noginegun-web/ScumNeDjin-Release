// Synthetic memory only: never load or invoke SCUM/UE4SS.
#include "animal_hunt_native.cpp"
#include <cassert>
#include <iostream>
#ifdef NDEBUG
#error Enable assertions for offline checks
#endif
namespace {int forwarded{};std::array<void*,5> args{};
void __fastcall Forward(void* a,void* b,void* c,void* d,void* e){++forwarded;args={a,b,c,d,e};}
void __fastcall FakeRetain(Weak* w,void* p){w->index=static_cast<int>(reinterpret_cast<std::uintptr_t>(p)&0x7fffffff);w->serial=17;}
template<class T>void Store(void* p,std::size_t offset,T value){memcpy(static_cast<char*>(p)+offset,&value,sizeof(value));}
const wchar_t* birdClass=L"BP_BirdFlock_Crow_C";int namesFreed{},rpcForwarded{},removeForwarded{};
std::uintptr_t removeCallerOverride{};bool skipRemove{},eraseFlock{};
void* rpcChannel{};const void* rpcLocation{};int rpcIndex{};bool rpcCorpse{};
EngineString* __fastcall FakeName(EngineString* text,std::uint64_t){text->data=const_cast<wchar_t*>(birdClass);text->count=int(wcslen(birdClass))+1;text->capacity=text->count;return text;}
void __fastcall FakeFree(void*){++namesFreed;}
void __fastcall ForwardRemove(void*,int,const void*,bool){++removeForwarded;}
void __fastcall ForwardRpc(void* channel,void* flock,int originalIndex,const void* location,bool corpse){
 ++rpcForwarded;rpcChannel=channel;rpcIndex=originalIndex;rpcLocation=location;rpcCorpse=corpse;
 if(skipRemove)return;
 auto entries=Read<unsigned char*>(flock,0x2f8);const auto count=Read<int>(flock,0x300);
 for(int i=0;i<count;++i){auto record=Read<void*>(entries,i*16);if(Read<int>(record,0x10)!=originalIndex)continue;
  ObserveBirdRemovalFrom(removeCallerOverride?removeCallerOverride:image+hunt_bird_profile::removeCaller,flock,i,location,corpse);
  Store(record,0x10,-1);if(eraseFlock)memset(flock,0,0x400);break;
 }
}
void BirdTests(){
 int checks=0;auto check=[&](bool value){++checks;if(!value)std::cerr<<"Bird check failed: "<<checks<<" written="<<written<<" namesFreed="<<namesFreed<<"\n";assert(value);};
 std::array<char,0x400> flock{},channel{},controller{},pawn{},klass{},record0{},record1{};
 std::array<void*,4> entries{record0.data(),nullptr,record1.data(),nullptr};
 void* controllerClass=klass.data();std::array<void*,1> inheritance{klass.data()+0x30};
 image=reinterpret_cast<std::uintptr_t>(&controllerClass)-hunt_bird_profile::controllerClass;
 nameText=FakeName;engineFree=FakeFree;originalBirdRpc=ForwardRpc;originalBirdRemove=ForwardRemove;
 ready=true;read=written=sequence=checked=0;gameThread=GetCurrentThreadId();birdContext=nullptr;
 auto reset=[&]{Store(flock.data(),0x10,(void*)klass.data());Store(flock.data(),0xf0,(unsigned char)3);
  Store(flock.data(),0x2f8,(void*)entries.data());Store(flock.data(),0x300,2);Store(record0.data(),0x10,7);Store(record1.data(),0x10,12);
  Store(channel.data(),0xa0,(void*)controller.data());Store(controller.data(),0x10,(void*)klass.data());
  Store(controller.data(),0x250,(void*)pawn.data());Store(klass.data(),0x30,inheritance.data());Store(klass.data(),0x38,0);
 };
 int location=91;auto call=[&](int index,bool corpse=true){ObserveBirdRpcFrom(image+hunt_bird_profile::rpcCaller,channel.data(),flock.data(),index,&location,corpse);};
 reset();call(7);check(written==1&&ring[0].species==6&&ring[0].bird==7);check(rpcChannel==channel.data()&&rpcLocation==&location&&rpcIndex==7&&rpcCorpse&&removeForwarded==1);
 call(7);check(written==1&&rpcForwarded==2);call(12,false);check(written==2&&ring[1].bird==12&&!rpcCorpse);
 check(ring[0].victim.index==ring[1].victim.index&&ring[0].victim.serial==ring[1].victim.serial);check(birdContext==nullptr);
 reset();birdClass=L"BP_BirdFlock_Seagull_C";call(7);check(written==3&&ring[2].species==13);
 reset();birdClass=L"BP_BirdFlock_Unknown_C";call(7);check(written==3&&unknownBirdClass==1);birdClass=L"BP_BirdFlock_Crow_C";
 reset();skipRemove=true;call(7);check(written==3);skipRemove=false;
 reset();removeCallerOverride=123;call(7);check(written==3);removeCallerOverride=0;
 reset();Store(channel.data(),0xa0,(void*)nullptr);call(7);check(written==3);
 reset();Store(controller.data(),0x250,(void*)nullptr);call(7);check(written==3);
 reset();inheritance[0]=nullptr;call(7);check(written==3);inheritance[0]=klass.data()+0x30;
 reset();gameThread=0;call(7);check(written==3);gameThread=GetCurrentThreadId();
 reset();ObserveBirdRpcFrom(0,channel.data(),flock.data(),7,&location,true);check(written==3);
 reset();Store(flock.data(),0xf0,(unsigned char)1);call(7);check(written==3);
 reset();eraseFlock=true;call(7);check(written==4&&ring[3].bird==7&&ring[3].controller==reinterpret_cast<std::uintptr_t>(controller.data()));eraseFlock=false;
 reset();BirdContext outer;outer.flock=flock.data();outer.event.bird=7;birdContext=&outer;
 ObserveBirdRpcFrom(0,channel.data(),flock.data(),7,&location,true);check(!outer.accepted&&birdContext==&outer);birdContext=nullptr;
 reset();BirdContext mismatched;mismatched.flock=flock.data();mismatched.event.bird=12;birdContext=&mismatched;
 ObserveBirdRemovalFrom(image+hunt_bird_profile::removeCaller,flock.data(),0,&location,true);check(!mismatched.accepted);birdContext=nullptr;
 reset();call(-1);call(65536);check(written==4);
 check(namesFreed==8);check(observedBirds==4);
 // Check MinHook can relocate the exact entry bytes; never execute them.
 check(MH_Initialize()==MH_OK);
 for(const auto& w:{hunt_profile::witnesses[0],hunt_bird_profile::witnesses[0],hunt_bird_profile::witnesses[2]}){
  auto mem=VirtualAlloc(nullptr,4096,MEM_COMMIT|MEM_RESERVE,PAGE_EXECUTE_READWRITE);
  check(mem!=nullptr);memcpy(mem,w.bytes,w.size);void* trampoline{};
  check(MH_CreateHook(mem,reinterpret_cast<void*>(&ForwardRemove),&trampoline)==MH_OK&&trampoline);check(MH_RemoveHook(mem)==MH_OK);VirtualFree(mem,0,MEM_RELEASE);
 }
 MH_Uninitialize();std::cout<<checks<<" bird attribution/instance/removal/forwarding/relocation checks passed; no game execution\n";
}
std::array<void*,2> resolved;
void* __fastcall FakeResolve(Weak* key){
 return key->serial==42 && key->index>=0 && key->index<2 ? resolved[key->index] : nullptr;
}
void ConsumptionTests(){
 std::array<char,0x300> controller{},pawn{},different{};
 image=0;gameThread=GetCurrentThreadId();resolve=FakeResolve;ready=true;
 resolved={controller.data(),pawn.data()};
 Store(controller.data(),0x250,resolved[1]);
 read=checked=0;written=3;
 for(unsigned i=0;i<3;i++){
  auto& e=ring[i];e={};e.sequence=i+1;e.killer={0,42};e.character={1,42};
  e.controller=reinterpret_cast<std::uintptr_t>(resolved[0]);
  e.pawn=reinterpret_cast<std::uintptr_t>(resolved[1]);
 }
 assert(AnimalHuntReady(nullptr)==1 && !AnimalHuntConsume(nullptr));
 assert(AnimalHuntValidate(nullptr)==1 && AnimalHuntConsume(nullptr)==1 && !AnimalHuntConsume(nullptr));
 // Stale identities may be explicitly discarded after validation, never approved.
 Store(controller.data(),0x250,(void*)different.data());
 assert(!AnimalHuntValidate(nullptr) && AnimalHuntConsume(nullptr)==1);
 Store(controller.data(),0x250,resolved[1]);
 ring[2].character.serial=43;
 assert(!AnimalHuntValidate(nullptr) && AnimalHuntConsume(nullptr)==1);
 assert(read==written && !AnimalHuntValidate(nullptr) && !AnimalHuntConsume(nullptr));
 gameThread=0;
 assert(!AnimalHuntReady(nullptr) && !AnimalHuntValidate(nullptr) && !AnimalHuntConsume(nullptr));
 ready=false;resolve=nullptr;
 std::cout<<"FIFO validation, stale identity, consumption and worker isolation passed\n";
}
}
void SnapshotTests(){
 auto folder=fs::current_path()/(L"test-hunt-"+std::to_wstring(GetCurrentProcessId()));
 assert(fs::create_directory(folder));
 const auto dest=folder/L"native.json";
 unsigned writes=0;
 for(int n=0;n<100;++n){
  std::string data="{\"updated\":"+std::to_string(n/10)+",\"events\":[]}";
  if(PublishSnapshot(folder,data))++writes;
 }
 assert(writes==10);
 const std::string event="{\"updated\":9,\"events\":[1]}";
 assert(PublishSnapshot(folder,event));
 assert(!PublishSnapshot(folder,event));
 {std::ofstream f(dest,std::ios::binary);f<<std::string(event.size(),'x');}
 assert(PublishSnapshot(folder,event));
 {std::ofstream f(dest,std::ios::binary);f<<"{";}
 assert(PublishSnapshot(folder,event));
 auto locked=CreateFileW(dest.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,0,nullptr);
 assert(locked!=INVALID_HANDLE_VALUE);
 bool rejected=false;
 try{PublishSnapshot(folder,"{}");}catch(const std::exception&){rejected=true;}
 assert(rejected);
 CloseHandle(locked);
 assert(PublishSnapshot(folder,"{}"));
 assert(fs::remove(dest));
 assert(PublishSnapshot(folder,"{}"));
 const auto tmp=folder/L"native.json.tmp";
 fs::create_hard_link(dest,tmp);
 rejected=false;
 try{PublishSnapshot(folder,"other");}catch(const std::exception&){rejected=true;}
 assert(rejected&&fs::file_size(dest)==2);
 assert(fs::remove(tmp));
 assert(fs::remove(dest));
 assert(fs::remove(folder));
 std::cout<<"100 idle polls, "<<writes<<" replacements. Same-second event, corruption, lock, retry and deletion OK\n";
}
void LayoutTests(){
 const fs::path win=L"C:/Example/SCUM/Binaries/Win64";
 const auto exe=win/L"SCUMServer.exe",runtime=win/L"ue4ss/UE4SS.dll";
 const auto root=win/L"Mods/ScumNeDjinBridge";
 const auto nested=win/L"ue4ss/Mods/ScumNeDjinBridge";
 const fs::path file=L"native/ScumAnimalHunt.dll";
 assert(BridgeRoot(exe,root/file,runtime)==root);
 assert(BridgeRoot(exe,nested/file,runtime)==nested);
 assert(BridgeRoot(exe,root/file,win/L"UE4SS.dll")==root);
 auto rejected=[](auto path,auto dll,auto loader){
  try{BridgeRoot(path,dll,loader);return false;}catch(const std::exception&){return true;}
 };
 assert(rejected(win/L"SCUM.exe",root/file,runtime));
 assert(rejected(exe,win/file,runtime));
 assert(rejected(exe,root/file,win/L"other/UE4SS.dll"));
 assert(rejected(exe,root/L"native/other.dll",runtime));
 unsigned char sample[]={1,2,3,4};
 unsigned char expected[]={2,3};
 image=reinterpret_cast<std::uintptr_t>(sample);
 assert(MatchesWitness({1,expected,2},sizeof(sample)));
 assert(!MatchesWitness({0,expected,2},sizeof(sample)));
 assert(!MatchesWitness({3,expected,2},sizeof(sample)));
 assert(!MatchesWitness({4,expected,2},sizeof(sample)));
 image=0;
 std::cout<<"11 layout and image boundary checks passed\n";
}
int main(){
 LayoutTests();
 SnapshotTests();
 std::array<char,0xc00> animal{},controller{},pawn{};image=0x1000;gameThread=GetCurrentThreadId();ready=true;retain=FakeRetain;original=Forward;
 Store(animal.data(),0x8a8,(unsigned char)7);Store(animal.data(),0x95c,0.0f);Store(animal.data(),0x9f8,(unsigned char)1);Store(controller.data(),0x250,(void*)pawn.data());
 auto call=[&](std::uintptr_t caller){ObserveFrom(caller,(void*)1,animal.data(),(void*)2,controller.data(),(void*)3);};
 call(image+hunt_profile::caller);assert(written==1&&ring[0].species==7&&ring[0].sequence==1);assert(forwarded==1&&args[1]==animal.data()&&args[3]==controller.data());
 call(0);assert(written==1&&forwarded==2);
 Store(animal.data(),0x95c,1.0f);call(image+hunt_profile::caller);assert(written==1&&forwarded==3);
 Store(animal.data(),0x95c,0.0f);Store(animal.data(),0x9f8,(unsigned char)0);call(image+hunt_profile::caller);assert(written==1);
 Store(animal.data(),0x9f8,(unsigned char)1);Store(animal.data(),0x8a8,(unsigned char)0);call(image+hunt_profile::caller);assert(written==1);
 Store(animal.data(),0x8a8,(unsigned char)7);gameThread=0;call(image+hunt_profile::caller);assert(written==1);gameThread=GetCurrentThreadId();
 Store(controller.data(),0x250,(void*)nullptr);call(image+hunt_profile::caller);assert(written==1);Store(controller.data(),0x250,(void*)pawn.data());
 AcquireSRWLockExclusive(&ringLock);call(image+hunt_profile::caller);ReleaseSRWLockExclusive(&ringLock);assert(written==1&&dropped==1);
 for(std::size_t i=1;i<capacity;++i)call(image+hunt_profile::caller);assert(written==capacity);
 call(image+hunt_profile::caller);assert(written==capacity&&dropped==2&&forwarded==int(capacity+8));
 ready=false;call(image+hunt_profile::caller);assert(written==capacity);
 std::cout<<"11 native admission/call-through/overflow checks passed; no game execution\n";
 BirdTests();
 ConsumptionTests();
}
