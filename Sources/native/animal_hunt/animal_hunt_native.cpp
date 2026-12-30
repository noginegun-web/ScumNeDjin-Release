// Windows x64 stock animal death observer. No Lua hooks, scans, commands or game writes.
// Detours forward stock calls unchanged. Flock birds use a separate RPC and
// accepted per-instance removal; they are not AAnimal death notifications.
#define NOMINMAX
#include <windows.h>
#include <psapi.h>
#include <tlhelp32.h>
#include <bcrypt.h>
#include <intrin.h>
#include <array>
#include <atomic>
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <cwchar>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <mutex>
#include "MinHook.h"
#include "animal_hunt_profile.h"
#include "animal_hunt_bird_profile.h"
namespace fs=std::filesystem;
namespace {
struct Weak {int index{-1},serial{};};static_assert(sizeof(Weak)==8);
struct Event {std::uint64_t sequence{},time{},controller{},pawn{};Weak victim{},killer{},character{};unsigned species{};int bird{-1};};
using Notify=void(__fastcall*)(void*,void*,void*,void*,void*);
using Retain=void(__fastcall*)(Weak*,void*);using Resolve=void*(__fastcall*)(Weak*);
Notify original{};Retain retain{};Resolve resolve{};
struct EngineString{wchar_t* data{};int count{},capacity{};};
using NameText=EngineString*(__fastcall*)(EngineString*,std::uint64_t);
using Free=void(__fastcall*)(void*);
using BirdRpc=void(__fastcall*)(void*,void*,int,const void*,bool);
using BirdRemove=void(__fastcall*)(void*,int,const void*,bool);
NameText nameText{};Free engineFree{};BirdRpc originalBirdRpc{};BirdRemove originalBirdRemove{};
struct BirdContext{void* flock{};Event event;bool accepted{};};
// Accessed only by the game thread, and restored across nested stock calls.
BirdContext* birdContext{};std::atomic<unsigned long long> unknownBirdClass{},observedBirds{};
std::uintptr_t image{};DWORD gameThread{};std::atomic<bool> ready{};
std::atomic<unsigned long long> dropped{};std::uint64_t sequence{},read{},written{},checked{};
constexpr std::size_t capacity=512;std::array<Event,capacity> ring{};
SRWLOCK ringLock=SRWLOCK_INIT;std::mutex worker;bool attempted{};std::string error,boot;
fs::path directory;
static_assert(sizeof(void*)==8 && std::size(hunt_profile::witnesses)==6 &&
              std::size(hunt_bird_profile::witnesses)==8);
// The return PCs restrict admission to stock death notifications. Reject a
// profile assembled from mismatched call sites even before compiling the DLL.
constexpr bool Calls(const hunt_profile::Witness& w,std::uintptr_t next,std::uintptr_t target){
 if(next<w.rva+5||next>w.rva+w.size)return false;
 const auto p=w.bytes+(next-w.rva-5);
 const auto displacement=std::uint32_t(p[1])|(std::uint32_t(p[2])<<8)|
                         (std::uint32_t(p[3])<<16)|(std::uint32_t(p[4])<<24);
 return p[0]==0xe8&&displacement==std::uint32_t(target-next);
}
static_assert(hunt_profile::witnesses[0].rva==hunt_profile::notify &&
              hunt_profile::witnesses[4].rva==hunt_profile::retain &&
              hunt_profile::witnesses[5].rva==hunt_profile::resolve &&
              Calls(hunt_profile::witnesses[1],hunt_profile::caller,hunt_profile::notify));
namespace bird=hunt_bird_profile;
static_assert(bird::witnesses[0].rva==bird::rpc && bird::witnesses[2].rva==bird::remove &&
              bird::witnesses[4].rva==bird::nameText && bird::witnesses[6].rva==bird::free &&
              bird::controllerClass+sizeof(void*)<=hunt_profile::imageSize &&
              Calls(bird::witnesses[3],bird::removeCaller,bird::remove) &&
              Calls(bird::witnesses[5],bird::witnesses[5].rva+0x79,bird::nameText) &&
              Calls(bird::witnesses[5],bird::witnesses[5].rva+0x8e,bird::free) &&
              Calls(bird::witnesses[5],bird::witnesses[5].rva+0xb6,bird::free));
constexpr std::array<unsigned char,7> virtualCall{0x41,0xff,0x92,0x28,0x04,0,0};
static_assert(bird::rpcCaller==bird::witnesses[1].rva+0x51 &&
              std::equal(virtualCall.begin(),virtualCall.end(),bird::w1+0x51-virtualCall.size()));
constexpr std::string_view runtimeHash="3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba";
void Require(bool ok,const char* why){if(!ok)throw std::runtime_error(why);}
template<class T>T Read(void* object,std::size_t offset){T value;memcpy(&value,static_cast<unsigned char*>(object)+offset,sizeof(T));return value;}
std::string Hash(const fs::path& path){
 BCRYPT_ALG_HANDLE alg{};BCRYPT_HASH_HANDLE hash{};std::array<unsigned char,32> digest{};
 Require(BCryptOpenAlgorithmProvider(&alg,BCRYPT_SHA256_ALGORITHM,nullptr,0)>=0,"sha_provider");
 try{
  Require(BCryptCreateHash(alg,&hash,nullptr,0,nullptr,0,0)>=0,"sha_create");
  std::ifstream f(path,std::ios::binary);Require(bool(f),"image_read");std::array<char,65536> block{};
  while(f){f.read(block.data(),block.size());auto n=f.gcount();if(n)Require(BCryptHashData(hash,reinterpret_cast<PUCHAR>(block.data()),static_cast<ULONG>(n),0)>=0,"sha_update");}
  Require(f.eof()&&!f.bad()&&BCryptFinishHash(hash,digest.data(),static_cast<ULONG>(digest.size()),0)>=0,"sha_finish");
 }catch(...){if(hash)BCryptDestroyHash(hash);BCryptCloseAlgorithmProvider(alg,0);throw;}
 BCryptDestroyHash(hash);BCryptCloseAlgorithmProvider(alg,0);
 std::string out;constexpr char hex[]="0123456789abcdef";for(auto c:digest){out+=hex[c>>4];out+=hex[c&15];}return out;
}
DWORD FindGameThread(){
 using Query=LONG(NTAPI*)(HANDLE,ULONG,PVOID,ULONG,PULONG);
 auto query=reinterpret_cast<Query>(GetProcAddress(GetModuleHandleW(L"ntdll.dll"),"NtQueryInformationThread"));if(!query)return 0;
 auto dos=reinterpret_cast<IMAGE_DOS_HEADER*>(image);auto nt=reinterpret_cast<IMAGE_NT_HEADERS64*>(image+dos->e_lfanew);
 const auto entry=reinterpret_cast<void*>(image+nt->OptionalHeader.AddressOfEntryPoint);
 HANDLE snapshot=CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD,0);if(snapshot==INVALID_HANDLE_VALUE)return 0;
 THREADENTRY32 t{sizeof(t)};DWORD found{};bool ambiguous=false;
 if(Thread32First(snapshot,&t))do{if(t.th32OwnerProcessID!=GetCurrentProcessId())continue;
  HANDLE h=OpenThread(THREAD_QUERY_INFORMATION,FALSE,t.th32ThreadID);if(!h)continue;void* start{};
  const auto status=query(h,9,&start,sizeof(start),nullptr);CloseHandle(h);
  if(status>=0&&start==entry){if(found)ambiguous=true;found=t.th32ThreadID;}
 }while(Thread32Next(snapshot,&t));CloseHandle(snapshot);return ambiguous?0:found;
}
std::uint64_t Utc(){FILETIME f;GetSystemTimeAsFileTime(&f);ULARGE_INTEGER n;n.LowPart=f.dwLowDateTime;n.HighPart=f.dwHighDateTime;return (n.QuadPart-116444736000000000ULL)/10000000ULL;}
void Enqueue(Event e){
 if(!TryAcquireSRWLockExclusive(&ringLock)){dropped.fetch_add(1);return;}
 if(written-read>=capacity){dropped.fetch_add(1);ReleaseSRWLockExclusive(&ringLock);return;}
 e.sequence=++sequence;ring[written%capacity]=e;++written;ReleaseSRWLockExclusive(&ringLock);
}
bool IsController(void* object){
 auto type=Read<void*>(reinterpret_cast<void*>(image),hunt_bird_profile::controllerClass);
 if(!object||!type)return false;
 auto klass=Read<void*>(object,0x10);if(!klass)return false;
 auto index=Read<int>(type,0x38),count=Read<int>(klass,0x38);
 if(index<0||index>4096||count<index||count>4096)return false;
 auto chain=Read<void**>(klass,0x30);
 return chain&&chain[index]==static_cast<char*>(type)+0x30;
}
unsigned FlockSpecies(void* flock){
 auto klass=Read<void*>(flock,0x10);if(!klass)return 0;
 EngineString text;nameText(&text,Read<std::uint64_t>(klass,0x18));unsigned result=0;
 if(text.data&&text.count>1&&text.count<=128&&text.capacity>=text.count&&text.data[text.count-1]==0){
  if(std::wstring_view(text.data,text.count-1)==L"BP_BirdFlock_Crow_C")result=6;
  else if(std::wstring_view(text.data,text.count-1)==L"BP_BirdFlock_Seagull_C")result=13;
 }
 if(text.data)engineFree(text.data);return result;
}
void ObserveBirdRemovalFrom(std::uintptr_t caller,void* flock,int index,const void* location,bool corpse){
 auto context=GetCurrentThreadId()==gameThread?birdContext:nullptr;
 bool accepted=false;
 if(ready.load(std::memory_order_acquire)&&context&&context->flock==flock&&
    caller==image+hunt_bird_profile::removeCaller&&flock&&Read<unsigned char>(flock,0xf0)==3){
  const auto count=Read<int>(flock,0x300);auto entries=Read<unsigned char*>(flock,0x2f8);
  if(index>=0&&index<count&&count<=4096&&entries){
   auto bird=Read<void*>(entries,static_cast<std::size_t>(index)*16);
   accepted=bird&&Read<int>(bird,0x10)==context->event.bird;
  }
 }
 originalBirdRemove(flock,index,location,corpse);
 // This exact stock caller removes the validated entry after this returns.
 // Queue only after the encompassing stock RPC has also returned successfully.
 if(accepted)context->accepted=true;
}
void __fastcall ObserveBirdRemoval(void* flock,int index,const void* location,bool corpse){
 ObserveBirdRemovalFrom(reinterpret_cast<std::uintptr_t>(_ReturnAddress()),flock,index,location,corpse);
}
void ObserveBirdRpcFrom(std::uintptr_t caller,void* channel,void* flock,int index,const void* location,bool corpse){
 BirdContext context;bool admitted=ready.load(std::memory_order_acquire)&&GetCurrentThreadId()==gameThread&&
  caller==image+hunt_bird_profile::rpcCaller&&channel&&flock&&index>=0&&index<=65535&&Read<unsigned char>(flock,0xf0)==3;
 if(admitted){
  auto controller=Read<void*>(channel,0xa0);
  admitted=IsController(controller);
  if(admitted){
   auto pawn=Read<void*>(controller,0x250);admitted=pawn!=nullptr;
   if(admitted){
    auto& e=context.event;e.species=FlockSpecies(flock);
    if(!e.species){unknownBirdClass.fetch_add(1);admitted=false;}
    else{context.flock=flock;e.bird=index;retain(&e.victim,flock);retain(&e.killer,controller);retain(&e.character,pawn);
     e.controller=reinterpret_cast<std::uintptr_t>(controller);e.pawn=reinterpret_cast<std::uintptr_t>(pawn);e.time=Utc();
     admitted=e.victim.serial>0&&e.killer.serial>0&&e.character.serial>0;}
   }
  }
 }
 // An inadmissible nested RPC must not borrow the outer player's identity.
 const bool onGameThread=GetCurrentThreadId()==gameThread;auto previous=onGameThread?birdContext:nullptr;
 if(onGameThread)birdContext=admitted?&context:nullptr;
 originalBirdRpc(channel,flock,index,location,corpse);
 if(onGameThread)birdContext=previous;
 if(admitted&&context.accepted){observedBirds.fetch_add(1);Enqueue(context.event);}
}
void __fastcall ObserveBirdRpc(void* channel,void* flock,int index,const void* location,bool corpse){
 ObserveBirdRpcFrom(reinterpret_cast<std::uintptr_t>(_ReturnAddress()),channel,flock,index,location,corpse);
}
void ObserveFrom(std::uintptr_t caller,void* service,void* animal,void* damage,void* controller,void* causer){
 // Capture before the original delegate can destroy/unpossess these objects.
 Event e;bool admissible=ready.load(std::memory_order_acquire)&&GetCurrentThreadId()==gameThread&&
  caller==image+hunt_profile::caller&&animal&&controller;
 if(admissible){
  e.species=Read<unsigned char>(animal,0x8a8);
  const float health=Read<float>(animal,0x95c);
  auto pawn=Read<void*>(controller,0x250);
  admissible=e.species>=1&&e.species<=15&&health<=0&&Read<unsigned char>(animal,0x9f8)!=0&&pawn;
  if(admissible){retain(&e.victim,animal);retain(&e.killer,controller);retain(&e.character,pawn);
   e.controller=reinterpret_cast<std::uintptr_t>(controller);e.pawn=reinterpret_cast<std::uintptr_t>(pawn);e.time=Utc();
   admissible=e.victim.serial>0&&e.killer.serial>0&&e.character.serial>0;}
 }
 original(service,animal,damage,controller,causer);
 if(!admissible)return;
 Enqueue(e);
}
void __fastcall Observe(void* service,void* animal,void* damage,void* controller,void* causer){
 ObserveFrom(reinterpret_cast<std::uintptr_t>(_ReturnAddress()),service,animal,damage,controller,causer);
}
bool SamePath(fs::path a,fs::path b){
 return _wcsicmp(a.make_preferred().c_str(),b.make_preferred().c_str())==0;
}
fs::path ModulePath(HMODULE module){
 std::wstring name(32768,L'\0');
 const auto n=GetModuleFileNameW(module,name.data(),static_cast<DWORD>(name.size()));
 Require(n&&n<name.size(),"image_path");
 name.resize(n);
 return fs::path(name);
}
fs::path BridgeRoot(const fs::path& exe,const fs::path& dll,const fs::path& runtime){
 const auto win=exe.parent_path();
 Require(exe.is_absolute()&&SamePath(exe.filename(),L"SCUMServer.exe")&&
         SamePath(win.filename(),L"Win64"),"server_path");
 const auto nested=win/L"ue4ss";
 Require(SamePath(runtime,win/L"UE4SS.dll")||SamePath(runtime,nested/L"UE4SS.dll"),"runtime_path");
 // Resolve state next to the library actually opened by the Lua bridge.
 // Never choose by which directory exists or by the process working directory.
 for(const auto& parent:{win,nested}){
  const auto root=parent/L"Mods"/L"ScumNeDjinBridge";
  if(SamePath(dll,root/L"native"/L"ScumAnimalHunt.dll"))return root;
 }
 throw std::runtime_error("bridge_path");
}
void CheckPath(const fs::path& path,bool folder){
 const auto flags=GetFileAttributesW(path.c_str());
 Require(flags!=INVALID_FILE_ATTRIBUTES && !(flags&FILE_ATTRIBUTE_REPARSE_POINT) &&
         bool(flags&FILE_ATTRIBUTE_DIRECTORY)==folder,"unsafe_path");
}
fs::path StateDirectory(const fs::path& root){
 auto state=root/L"state";
 for(const auto& folder:{state,state/L"animal-hunt",state/L"animal-hunt"/L"receipts"}){
  fs::create_directory(folder);
  CheckPath(folder,true);
 }
 return state/L"animal-hunt";
}
bool MatchesWitness(const hunt_profile::Witness& w,std::size_t size){
 if(w.rva>=size||w.size>size-w.rva)return false;
 __try{return std::memcmp(reinterpret_cast<const void*>(image+w.rva),w.bytes,w.size)==0;}
 __except(EXCEPTION_EXECUTE_HANDLER){return false;}
}
void Initialize(){
 if(attempted)return;attempted=true;
 HMODULE self{};
 const auto location=reinterpret_cast<LPCWSTR>(&Initialize);
 Require(GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                            location,&self)!=0,"observer_path");
 const auto process=GetModuleHandleW(nullptr),loader=GetModuleHandleW(L"UE4SS.dll");
 Require(process&&loader,"runtime_missing");
 const auto path=ModulePath(process),dll=ModulePath(self),runtime=ModulePath(loader);
 const auto root=BridgeRoot(path,dll,runtime);
 CheckPath(path.parent_path(),true);CheckPath(runtime.parent_path(),true);
 CheckPath(root.parent_path().parent_path(),true);CheckPath(root.parent_path(),true);
 CheckPath(root,true);CheckPath(dll.parent_path(),true);
 CheckPath(path,false);CheckPath(runtime,false);CheckPath(dll,false);
 directory=StateDirectory(root);
 FILETIME created,exit,kernel,user;Require(GetProcessTimes(GetCurrentProcess(),&created,&exit,&kernel,&user)!=0,"process_time");
 boot=std::to_string(GetCurrentProcessId())+"-"+std::to_string((std::uint64_t(created.dwHighDateTime)<<32)|created.dwLowDateTime);
 Require(Hash(path)==hunt_profile::sha,"unsupported_game_sha256");
 Require(Hash(runtime)==runtimeHash,"unsupported_runtime_sha256");
 MODULEINFO info{};
 Require(GetModuleInformation(GetCurrentProcess(),process,&info,sizeof(info))&&info.lpBaseOfDll==process&&
         info.SizeOfImage==hunt_profile::imageSize,"image_bounds");
 image=reinterpret_cast<std::uintptr_t>(process);gameThread=FindGameThread();
 Require(gameThread&&GetCurrentThreadId()!=gameThread,"worker_thread_required");
 for(const auto& w:hunt_profile::witnesses)Require(MatchesWitness(w,info.SizeOfImage),"code_witness_mismatch");
 for(const auto& w:hunt_bird_profile::witnesses)Require(MatchesWitness(w,info.SizeOfImage),"bird_code_witness_mismatch");
 // A Lua reload must not unload code that the game's callbacks still reference.
 HMODULE pinned{};
 Require(GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_PIN,
                            location,&pinned)&&pinned==self,"observer_lifetime");
 retain=reinterpret_cast<Retain>(image+hunt_profile::retain);resolve=reinterpret_cast<Resolve>(image+hunt_profile::resolve);
 nameText=reinterpret_cast<NameText>(image+hunt_bird_profile::nameText);engineFree=reinterpret_cast<Free>(image+hunt_bird_profile::free);
 Require(MH_Initialize()==MH_OK,"hook_initialize");
 struct Hook{void* target;void* detour;void** trampoline;};
 const Hook hooks[]={
  {reinterpret_cast<void*>(image+hunt_profile::notify),reinterpret_cast<void*>(&Observe),reinterpret_cast<void**>(&original)},
  {reinterpret_cast<void*>(image+hunt_bird_profile::rpc),reinterpret_cast<void*>(&ObserveBirdRpc),reinterpret_cast<void**>(&originalBirdRpc)},
  {reinterpret_cast<void*>(image+hunt_bird_profile::remove),reinterpret_cast<void*>(&ObserveBirdRemoval),reinterpret_cast<void**>(&originalBirdRemove)}};
 try{
  for(const auto& h:hooks)Require(MH_CreateHook(h.target,h.detour,h.trampoline)==MH_OK,"hook_create");
  for(const auto& h:hooks)Require(MH_QueueEnableHook(h.target)==MH_OK,"hook_queue");
  Require(MH_ApplyQueued()==MH_OK,"hook_enable");
 }catch(...){for(const auto& h:hooks){MH_DisableHook(h.target);MH_RemoveHook(h.target);}throw;}
 ready.store(true,std::memory_order_release);
}
// Worker only. Keep polling every 100 ms. UTC, counters, boot and event
// sequence are all in the serialized bytes. A changed field always publishes.
bool PublishSnapshot(const fs::path& folder,const std::string& bytes){
 const auto tmp=folder/L"native.json.tmp",dest=folder/L"native.json";
 CheckPath(folder,true);
 if(GetFileAttributesW(dest.c_str())!=INVALID_FILE_ATTRIBUTES)CheckPath(dest,false);
 // Compare the actual file, not a remembered success. Also repair missing,
 // truncated or externally changed files with the normal atomic replacement.
 {
  std::ifstream current(dest,std::ios::binary|std::ios::ate);
  if(current && current.tellg()==static_cast<std::streamoff>(bytes.size())){
   std::string previous(bytes.size(),'\0');
   current.seekg(0);
   if(current.read(previous.data(),static_cast<std::streamsize>(previous.size())) &&
      previous==bytes && current.peek()==std::char_traits<char>::eof() && !current.bad())return false;
  }
 }
 // A pre-existing link at the temporary filename cannot be a write target.
 const auto file=CreateFileW(tmp.c_str(),GENERIC_WRITE,0,nullptr,OPEN_ALWAYS,
                            FILE_ATTRIBUTE_NORMAL|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 Require(file!=INVALID_HANDLE_VALUE,"snapshot_open");
 BY_HANDLE_FILE_INFORMATION info{};DWORD writtenBytes{};
 const bool ok=GetFileInformationByHandle(file,&info)&&info.nNumberOfLinks==1&&
     !(info.dwFileAttributes&(FILE_ATTRIBUTE_REPARSE_POINT|FILE_ATTRIBUTE_DIRECTORY))&&
     WriteFile(file,bytes.data(),static_cast<DWORD>(bytes.size()),&writtenBytes,nullptr)&&
     writtenBytes==bytes.size()&&SetEndOfFile(file);
 CloseHandle(file);
 Require(ok,"snapshot_write");
 Require(MoveFileExW(tmp.c_str(),dest.c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH)!=0,"snapshot_replace");
 return true;
}
void Poll(){
 if(directory.empty())return;
 std::array<Event,capacity> copy{};std::size_t count{};
 AcquireSRWLockExclusive(&ringLock);for(auto i=read;i<written;++i)copy[count++]=ring[i%capacity];ReleaseSRWLockExclusive(&ringLock);
 std::ostringstream s;s<<"{\"protocol\":\"animal-hunt/1\",\"boot\":\""<<boot<<"\",\"updated\":"<<Utc()
  <<",\"observerVersion\":2,\"flockDeaths\":"<<observedBirds.load()<<",\"unknownFlockClass\":"<<unknownBirdClass.load()
  <<",\"ready\":"<<(ready.load()?"true":"false")<<",\"dropped\":"<<dropped.load()<<",\"error\":\""<<error<<"\",\"events\":[";
 for(std::size_t i=0;i<count;++i){const auto& e=copy[i];if(i)s<<',';
  s<<"{\"sequence\":"<<e.sequence<<",\"time\":"<<e.time<<",\"species\":"<<e.species<<",\"confirmed\":true"
   <<",\"controller\":\""<<e.controller<<"\",\"pawn\":\""<<e.pawn<<"\",\"victim\":\""<<e.victim.index<<':'<<e.victim.serial<<"\"";
  if(e.bird>=0)s<<",\"birdInstance\":"<<e.bird;
  s<<'}';
 }s<<"]}";
 PublishSnapshot(directory,s.str());
}
}
extern "C" __declspec(dllexport) int AnimalHuntWorker(void*)noexcept{
 std::unique_lock lock(worker,std::try_to_lock);if(!lock.owns_lock())return 0;
 try{Initialize();}catch(const std::exception& e){error=e.what();for(auto& c:error)if(c<' '||c=='"'||c=='\\')c='_';}
 try{Poll();}catch(...){}return 0;
}
// Lua invokes fixed exports with one existing boolean argument. Returning one
// returns that token; no private Lua API/state layout is used.
extern "C" __declspec(dllexport) int AnimalHuntReady(void*)noexcept{return ready.load()&&GetCurrentThreadId()==gameThread?1:0;}
extern "C" __declspec(dllexport) int AnimalHuntValidate(void*)noexcept{
 if(!ready.load()||GetCurrentThreadId()!=gameThread)return 0;
 AcquireSRWLockExclusive(&ringLock);checked=0;bool valid=false;
 if(read<written){const auto& e=ring[read%capacity];auto killer=e.killer,character=e.character;
  valid=resolve(&killer)==reinterpret_cast<void*>(e.controller)&&resolve(&character)==reinterpret_cast<void*>(e.pawn);
  if(valid)valid=Read<void*>(reinterpret_cast<void*>(e.controller),0x250)==reinterpret_cast<void*>(e.pawn);
  checked=e.sequence;}
 ReleaseSRWLockExclusive(&ringLock);return valid?1:0;
}
extern "C" __declspec(dllexport) int AnimalHuntConsume(void*)noexcept{
 if(!ready.load()||GetCurrentThreadId()!=gameThread)return 0;
 AcquireSRWLockExclusive(&ringLock);bool consumed=false;
 if(read<written&&checked==ring[read%capacity].sequence){++read;checked=0;consumed=true;}
 ReleaseSRWLockExclusive(&ringLock);return consumed?1:0;
}
