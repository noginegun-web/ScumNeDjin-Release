#define MIDWAY_CONTAINER_TEST
#include "guard.cpp"
#include <cassert>
#include <iostream>

using namespace container_cleanup;
namespace {
volatile Address captured{}, arg1{}, arg2{};
volatile unsigned times{};
__declspec(noinline) int __fastcall model(Address list,Address owner) {
    captured=reinterpret_cast<Address>(_ReturnAddress());
    arg1=list;
    arg2=owner;
    times=times+1;
    return static_cast<int>((list^owner)&0x7fff);
}
Remove volatile mock=model;
__declspec(noinline) int end_play(Address container,Address owner) {
    return mock(container+missing_delegate,owner)+10;
}
__declspec(noinline) int other(Address list,Address owner) {
    return mock(list,owner)+20;
}
void consent_tests() {
    namespace fs=std::filesystem;
    constexpr auto born=1798063200ULL;
    const std::string accept(consent::agree);
#ifdef CONTAINER_BUILD_R10
    assert(!consent::allowed("I_ACCEPT_CONTAINER_GUARD_STOCK_FC5F704C 1798063080",born));
    assert(consent::profile=="r10");
#else
    assert(!consent::allowed("I_ACCEPT_CONTAINER_GUARD_R10 1798063080",born));
    assert(consent::profile=="stock-fc5f704c");
#endif
    for (auto ending:{"","\n","\r\n"})
        assert(consent::allowed(accept+"1798063080"+ending,born));
    for (auto t:{"","0","1798063080 bad","1798063200","1798063201","1798063079",
                 "1798063080\n\n","-1798063080","179806308O","4102444801"," 1798063080"})
        assert(!consent::allowed(accept+t,born));
    assert(!consent::allowed("1798063080",born));
    assert(!consent::allowed("I_ACCEPT_OTHER 1798063080",born));
    assert(!consent::allowed(accept+"4102444801",4200000000ULL));
    const auto bin=fs::current_path();
    const auto image=bin/L"SCUMServer.exe";
    assert(!guard::loader_ok(image));
    assert(consent::loader_path(image,bin/L"ue4ss"/L"UE4SS.dll"));
    assert(consent::loader_path(image,bin/L"UE4SS.dll"));
    assert(!consent::loader_path(image,bin/L"Mods"/L"UE4SS.dll"));
    const auto direct=bin/L"Mods"/consent::mod_name;
    const auto nested=bin/L"ue4ss"/L"Mods"/consent::mod_name;
    const auto library=direct/consent::library;
    assert(fs::create_directories(direct));
    assert(fs::create_directories(nested));
    assert(consent::placement(image,library));
    assert(consent::placement(image,nested/consent::library));
    assert(!consent::placement(image,bin/consent::library));
    assert(!consent::placement(image,bin/L"Mods"/L"AnotherMod"/consent::library));
    { std::ofstream out(library); out<<"inert duplicate"; }
    assert(!consent::placement(image,nested/consent::library));
    assert(fs::remove(library));

    guard::root=direct;
    assert(std::string_view(guard::attach(image))=="not_armed");
    const auto path=direct/L"guard.flag";
    { std::ofstream out(path); out<<accept<<"1798063080"; }
    assert(!consent::flag(direct,born));
    assert(consent::flag(direct,4102444800ULL));
    assert(!consent::flag(nested,4102444800ULL));
    FILETIME old{};
    const auto ticks=116444736000000000ULL+1700000000ULL*10000000ULL;
    old.dwLowDateTime=static_cast<DWORD>(ticks);
    old.dwHighDateTime=static_cast<DWORD>(ticks>>32);
    const auto f=CreateFileW(path.c_str(),FILE_WRITE_ATTRIBUTES,0,nullptr,OPEN_EXISTING,0,nullptr);
    assert(f!=INVALID_HANDLE_VALUE && SetFileTime(f,nullptr,nullptr,&old));
    assert(CloseHandle(f));
    assert(consent::flag(direct,born));
    // No executable is launched here. A missing or unrelated image must fail.
    const std::string_view refused=guard::attach(image);
    assert(refused=="game_mismatch" || (guard::born<=1798063080ULL && refused=="not_armed"));
    assert(!enabled && !original);
    { std::ofstream out(path); out<<std::string(65,'X'); }
    assert(!consent::flag(direct,4102444800ULL));
    assert(fs::remove(path));
    assert(!consent::flag(direct,4102444800ULL));
    assert(!guard::matches(reinterpret_cast<Address>(GetModuleHandleW(nullptr)),0,1,guard::helper));
}
}
int main() {
    consent_tests();
    assert(std::string_view(guard::attach(L"probe.exe"))=="wrong_process");
    assert(end_play(0,7)==static_cast<int>(missing_delegate^7)+10);
    const auto caller=captured;
    assert(caller!=0 && times==1);
    auto target=reinterpret_cast<void*>(&model);
    assert(std::string_view(install(target,caller))=="active");
    assert(std::string_view(install(target,caller))=="bad_target");
    for (Address i=0;i<4096;++i) {
        auto list=0x100000+0x100*i;
        const auto owner=0x500000+i;
        const auto result=end_play(list,owner);
        assert(result==static_cast<int>(((list+missing_delegate)^owner)&0x7fff)+10);
        assert(arg1==list+missing_delegate && arg2==owner && times==2+i);
    }
    assert(end_play(0,7)==10 && times==4097);
    assert(checked==4097 && skipped==1);
    assert(other(missing_delegate,7)==static_cast<int>(missing_delegate^7)+20 && times==4098);
    assert(checked==4097 && skipped==1);
    enabled=false;
    assert(end_play(0,7)==static_cast<int>(missing_delegate^7)+10 && times==4099);
    assert(checked==4097 && skipped==1);
    assert(MH_Uninitialize()==MH_OK);
    std::cout<<"4096 passthroughs, absent container, different caller, one-way bypass, consent, image and layout checks passed\n";
}
