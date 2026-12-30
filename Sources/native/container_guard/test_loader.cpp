#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <cassert>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include "consent.hpp"

int wmain(int argc,wchar_t**argv) {
    if (argc!=2) return 2;
    const auto root=std::filesystem::path(argv[1]).parent_path();
    if (std::filesystem::exists(root/"status-r1.json")) return 3;
    const auto module=LoadLibraryW(argv[1]);
    if (!module) return 4;
    auto init=reinterpret_cast<int(*)(void*)>(GetProcAddress(module,"vehicle_container_init"));
    if (!init || init(nullptr)!=0 || init(nullptr)!=0) return 5;
    for (int i=0;i<100;++i) {
        Sleep(30);
        std::string text;
        {std::ifstream s(root/"status-r1.json");std::getline(s,text);}
        if (text.empty()) continue;
        assert(text.find("\"phase\":\"wrong_process\"")!=std::string::npos);
        assert(text.find("\"enabled\":false")!=std::string::npos);
        assert(text.find("\"profile\":\""+std::string(consent::profile)+"\"")!=std::string::npos);
        assert(text.find("\"pid\":"+std::to_string(GetCurrentProcessId())+",")!=std::string::npos);
        std::cout<<"DLL refused foreign process, status verified\n";
        return 0;
    }
    return 6;
}
