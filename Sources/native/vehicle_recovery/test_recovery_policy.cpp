#include "recovery_policy.h"
#include "activation.h"
#include <cassert>
#include <cstdio>
#include <cstdlib>
int main(){
    unsigned checks=0;
    const auto check=[&](bool result){++checks;if(!result)std::abort();};
    using namespace recovery;
    check(enabled("ENABLE_VEHICLE_RECOVERY=1"));
    check(enabled("ENABLE_VEHICLE_RECOVERY=1\r\n"));
    check(enabled("ENABLE_VEHICLE_RECOVERY=1\n"));
    check(!enabled("ENABLE_VEHICLE_RECOVERY=0"));
    check(!enabled("ENABLE_VEHICLE_RECOVERY=1\r\nX"));
    check(!enabled("\xEF\xBB\xBF" "ENABLE_VEHICLE_RECOVERY=1"));
    check(!enabled("ENABLE_VEHICLE_RECOVERY=1\nENABLE_VEHICLE_RECOVERY=1"));
    check(!enabled(""));
    check(supported_images(vehicle_profile::game_hash,ue4ss_hash));
    check(!supported_images("",ue4ss_hash));
    check(!supported_images(vehicle_profile::game_hash,""));
    auto modified=std::string(vehicle_profile::game_hash);
    modified[0]^=1;
    check(!supported_images(modified,ue4ss_hash));
    const fs::path win=L"C:/SCUM/Binaries/Win64";
    const auto exe=win/L"SCUMServer.exe",runtime=win/L"ue4ss"/L"UE4SS.dll";
    const fs::path dll=L"Mods/MidwayVehicleRecovery/native/vehicle_recovery.dll";
    check(valid_layout(exe,runtime,win/dll));
    check(valid_layout(exe,runtime,win/L"ue4ss"/dll));
    check(valid_layout(exe,win/L"UE4SS.dll",win/dll));
    check(!valid_layout(win/L"SCUM.exe",runtime,win/dll));
    check(!valid_layout(exe,win/L"other"/L"UE4SS.dll",win/dll));
    check(!valid_layout(exe,runtime,win/L"other"/dll));
    check(!valid_layout(exe,runtime,dll));
    recovery::Attempt a{123}; a.failed(100);
    check(recovery::stranded(2,false,5,6));check(!recovery::stranded(2,true,5,6));
    check(!recovery::stranded(2,false,6,6));check(!recovery::stranded(2,false,-1,6));
    check(!recovery::stranded(4,false,5,6));check(!recovery::stranded(1,false,0,1));
    check(!a.retry(5099,true,true));check(a.retry(5100,true,true));
    check(!a.retry(5100,false,true));check(!a.retry(5100,true,false));
    a.queued();check(!a.retry(100000,true,true));
    a.failed(6000);check(a.due==21000);a.cancel();check(!a.retry(999999,true,true));
    recovery::Attempt b{456};for(unsigned i=0;i<1000;++i){b.failed(0);check(b.due<=300000&&b.due>=5000);}
    check(b.id==456);std::printf("{\"policy_assertions\":%u,\"runtime_verified\":false}\n",checks);
}
