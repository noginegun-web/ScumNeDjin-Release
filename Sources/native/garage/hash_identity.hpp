#pragma once
#include <windows.h>
#include <bcrypt.h>
#include <array>
#include <cstdint>
#include <filesystem>
#include <iomanip>
#include <sstream>
#include <string>

namespace activation_guard::identity {
struct HashResult {
    std::string sha;
    const char* error="";
    DWORD win32_error{};
    NTSTATUS crypto_error{};
    std::uint64_t bytes{};
    bool ok() const noexcept { return error[0]=='\0' && sha.size()==64; }
};
class Hasher {
    BCRYPT_ALG_HANDLE alg{};
    BCRYPT_HASH_HANDLE hash{};
public:
    HashResult result;
    Hasher() {
        auto code=BCryptOpenAlgorithmProvider(&alg,BCRYPT_SHA256_ALGORITHM,nullptr,0);
        if(code<0){result.error="algorithm_open";result.crypto_error=code;return;}
        code=BCryptCreateHash(alg,&hash,nullptr,0,nullptr,0,0);
        if(code<0){result.error="hash_create";result.crypto_error=code;}
    }
    ~Hasher(){if(hash)BCryptDestroyHash(hash);if(alg)BCryptCloseAlgorithmProvider(alg,0);}
    Hasher(const Hasher&)=delete;
    Hasher& operator=(const Hasher&)=delete;
    bool add(const void* data,ULONG size) {
        if(result.error[0])return false;
        const auto code=BCryptHashData(hash,reinterpret_cast<PUCHAR>(const_cast<void*>(data)),size,0);
        if(code<0){result.error="hash_update";result.crypto_error=code;return false;}
        result.bytes+=size;return true;
    }
    HashResult finish() {
        if(result.error[0])return result;
        unsigned char digest[32]{};
        const auto code=BCryptFinishHash(hash,digest,32,0);
        if(code<0){result.error="hash_finish";result.crypto_error=code;return result;}
        std::ostringstream s;
        for(auto c:digest)s<<std::hex<<std::setw(2)<<std::setfill('0')<<int(c);
        result.sha=s.str();return result;
    }
};
inline HashResult hash_memory(const void* data,ULONG size) {
    Hasher h;h.add(data,size);return h.finish();
}
inline HashResult hash_file(const std::filesystem::path& path) {
    struct File {HANDLE value{INVALID_HANDLE_VALUE};~File(){if(value!=INVALID_HANDLE_VALUE)CloseHandle(value);}};
    File f{CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,
        nullptr,OPEN_EXISTING,FILE_FLAG_SEQUENTIAL_SCAN,nullptr)};
    HashResult failure;
    if(f.value==INVALID_HANDLE_VALUE){failure.error="file_open";failure.win32_error=GetLastError();return failure;}
    BY_HANDLE_FILE_INFORMATION before{},after{};
    if(!GetFileInformationByHandle(f.value,&before)){failure.error="file_info";failure.win32_error=GetLastError();return failure;}
    Hasher h;std::array<unsigned char,65536> buffer;
    for(;;) {
        DWORD count{};
        if(!ReadFile(f.value,buffer.data(),static_cast<DWORD>(buffer.size()),&count,nullptr)) {
            failure.error="file_read";failure.win32_error=GetLastError();failure.bytes=h.result.bytes;return failure;
        }
        if(!count)break;
        if(!h.add(buffer.data(),count))return h.result;
    }
    if(!GetFileInformationByHandle(f.value,&after)){failure.error="file_info_after";failure.win32_error=GetLastError();return failure;}
    const auto size=(std::uint64_t{before.nFileSizeHigh}<<32)|before.nFileSizeLow;
    if(before.nFileSizeHigh!=after.nFileSizeHigh || before.nFileSizeLow!=after.nFileSizeLow ||
       before.ftLastWriteTime.dwHighDateTime!=after.ftLastWriteTime.dwHighDateTime ||
       before.ftLastWriteTime.dwLowDateTime!=after.ftLastWriteTime.dwLowDateTime || h.result.bytes!=size) {
        failure.error="file_changed";failure.bytes=h.result.bytes;return failure;
    }
    return h.finish();
}
}
