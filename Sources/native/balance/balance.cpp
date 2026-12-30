#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "snapshot.hpp"
#include "vehicles.hpp"
#include "flags.hpp"
#include "taxes.hpp"
#include "raid.hpp"
#include "mines.hpp"
#include "../garage/hash_identity.hpp"
#include <atomic>
#include <cstring>
#include <vector>

namespace balance {
constexpr char stock[] = "fc5f704c0ebf4fcb02e186360482f7c9ed4de7c253c847c74e1e0748970d6ed5";
constexpr char loader[] = "3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba";
constexpr wchar_t request_name[] = L"balance-request.txt";
constexpr wchar_t answer_name[] = L"balance-answer.txt";
constexpr wchar_t vehicle_request_name[] = L"vehicle-request.txt";
constexpr wchar_t vehicle_answer_name[] = L"vehicle-answer.txt";
constexpr wchar_t flag_request_name[] = L"flag-request.txt";
constexpr wchar_t flag_answer_name[] = L"flag-answer.txt";
constexpr wchar_t tax_request_name[] = L"vehicle-tax-request.txt";
constexpr wchar_t tax_answer_name[] = L"vehicle-tax-answer.json";
constexpr wchar_t raid_request_name[] = L"raid-request.txt";
constexpr wchar_t raid_answer_name[] = L"raid-answer.txt";
constexpr wchar_t mine_request_name[] = L"mine-request.txt";
constexpr wchar_t mine_answer_name[] = L"mine-answer.txt";
constexpr std::size_t tax_limit=4*1024*1024;
enum class Channel { Money, Vehicle, Flag, Tax, Raid, Mine };

struct Endpoints {
    const wchar_t* request;
    const wchar_t* answer;
    DWORD input;
    std::size_t output;
};
constexpr Endpoints endpoints(Channel kind) {
    switch (kind) {
    case Channel::Money: return {request_name,answer_name,512,512};
    case Channel::Vehicle: return {vehicle_request_name,vehicle_answer_name,512,56};
    case Channel::Flag: return {flag_request_name,flag_answer_name,512,512};
    case Channel::Tax: return {tax_request_name,tax_answer_name,512,tax_limit};
    case Channel::Raid: return {raid_request_name,raid_answer_name,4096,4096};
    case Channel::Mine: return {mine_request_name,mine_answer_name,120,2*1024*1024};
    }
    return {};
}

struct File {
    HANDLE handle;
    ~File() { if (handle != INVALID_HANDLE_VALUE) CloseHandle(handle); }
    bool regular() const noexcept {
        BY_HANDLE_FILE_INFORMATION info{};
        return handle != INVALID_HANDLE_VALUE && GetFileType(handle) == FILE_TYPE_DISK &&
               GetFileInformationByHandle(handle,&info) && info.nNumberOfLinks == 1 &&
               !(info.dwFileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT));
    }
};

static bool directory(fs::path p) {
    if (!p.is_absolute() || p.root_name().native().size() != 2 ||
        GetDriveTypeW(p.root_path().c_str()) != DRIVE_FIXED) return false;
    while (p.has_relative_path()) {
        const auto attr = GetFileAttributesW(p.c_str());
        if (attr == INVALID_FILE_ATTRIBUTES || !(attr & FILE_ATTRIBUTE_DIRECTORY) ||
            (attr & FILE_ATTRIBUTE_REPARSE_POINT)) return false;
        p = p.parent_path();
    }
    return true;
}

static bool absent(const fs::path& path) {
    if (GetFileAttributesW(path.c_str()) != INVALID_FILE_ATTRIBUTES) return false;
    const auto error = GetLastError();
    return error == ERROR_FILE_NOT_FOUND || error == ERROR_PATH_NOT_FOUND;
}

static bool regular(const fs::path& path) {
    File f{CreateFileW(path.c_str(),FILE_READ_ATTRIBUTES,FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                       nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr)};
    return f.regular();
}

static bool same(const fs::path& a, const fs::path& b) {
    return _wcsicmp(a.c_str(), b.c_str()) == 0;
}

static fs::path module_path(HMODULE module) {
    wchar_t buffer[32768];
    const auto n = GetModuleFileNameW(module,buffer,32768);
    if (!n || n >= 32768) return {};
    return fs::path(buffer);
}

static bool placement(const fs::path& exe, const fs::path& runtime, const fs::path& self) {
    const auto bin = exe.parent_path();
    const auto rel = fs::path(L"Mods/ScumNeDjinBridge/native/balance-stock.dll").make_preferred();
    const auto direct = bin / rel, nested = bin / L"ue4ss" / rel;
    if ((!same(self,direct) && !same(self,nested)) ||
        (!same(runtime,bin/L"UE4SS.dll") && !same(runtime,bin/L"ue4ss"/L"UE4SS.dll"))) return false;
    return same(exe.filename(),L"SCUMServer.exe") && same(bin.filename(),L"Win64") &&
           same(bin.parent_path().filename(),L"Binaries") && directory(self.parent_path()) &&
           directory(runtime.parent_path()) && regular(self) && regular(exe) && regular(runtime) &&
           absent(same(self,direct) ? nested : direct);
}

static bool fingerprint(const fs::path& path, const char* expected) {
    const auto result = activation_guard::identity::hash_file(path);
    return result.ok() && result.sha == expected;
}

static std::string read_line(const fs::path& file,DWORD limit=512) {
    File f{CreateFileW(file.c_str(),GENERIC_READ,FILE_SHARE_READ | FILE_SHARE_DELETE,nullptr,
                       OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr)};
    char data[4097];
    DWORD count{};
    if (!limit || limit>=sizeof(data) || !f.regular() || !ReadFile(f.handle,data,limit+1,&count,nullptr)) return {};
    return {data,count}; // An oversized request stays oversized and is rejected.
}

static bool publish(const fs::path& state, const std::string& line, Channel kind,const std::string& nonce) {
    const auto files=endpoints(kind);
    if (nonce_of(nonce+" ")!=nonce || nonce.empty() || line.empty() ||
        line.size() > files.output || !directory(state)) return false;
    const auto answer = state / files.answer;
    if (!absent(answer) && !regular(answer)) return false;
    const auto temp = state / (answer.filename().string()+"-"+nonce+".tmp");
    const auto bytes = answer.native().size()*sizeof(wchar_t);
    if (bytes > 65534) return false;
    std::vector<unsigned char> storage(sizeof(FILE_RENAME_INFO)+bytes);
    auto* rename = reinterpret_cast<FILE_RENAME_INFO*>(storage.data());
    rename->ReplaceIfExists = TRUE;
    rename->FileNameLength = static_cast<DWORD>(bytes);
    std::memcpy(rename->FileName,answer.c_str(),bytes);
    File f{CreateFileW(temp.c_str(),GENERIC_WRITE | DELETE,0,nullptr,CREATE_NEW,
                       FILE_FLAG_WRITE_THROUGH | FILE_FLAG_OPEN_REPARSE_POINT,nullptr)};
    if (!f.regular()) return false;
    DWORD written{};
    if (WriteFile(f.handle,line.data(),static_cast<DWORD>(line.size()),&written,nullptr) &&
        written == line.size() && FlushFileBuffers(f.handle) &&
        SetFileInformationByHandle(f.handle,FileRenameInfo,rename,static_cast<DWORD>(storage.size()))) return true;
    FILE_DISPOSITION_INFO remove{TRUE};
    SetFileInformationByHandle(f.handle,FileDispositionInfo,&remove,sizeof(remove));
    return false;
}

template<class Read>
static auto with_database(const fs::path& path, Read&& read) -> decltype(read()) {
    if (!directory(path.parent_path())) return {};
    File handle{CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ | FILE_SHARE_WRITE,nullptr,
                            OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr)};
    unsigned char header[20]{};
    DWORD n{};
    if (!handle.regular() || !ReadFile(handle.handle,header,sizeof(header),&n,nullptr) || n != sizeof(header) ||
        std::memcmp(header,"SQLite format 3\0",16) != 0) return {};
    // A read-only WAL connection must have existing sidecars. Never request
    // immutable mode against a live database or try to recover a missing log.
    for (auto suffix : {L"-shm",L"-wal",L"-journal"}) {
        const fs::path file = path.native() + suffix;
        if (absent(file)) {
            if ((header[18] == 2 || header[19] == 2) && std::wcscmp(suffix,L"-journal") != 0) return {};
        } else if (!regular(file)) return {};
    }
    return read();
}

static std::optional<Account> read_db(const fs::path& path, const Request& req) {
    return with_database(path,[&] { return snapshot(path,req); });
}

struct Mailbox {
    Requests requests;
    std::string pending,source;
    const Channel kind;
    explicit Mailbox(Channel channel=Channel::Money) : kind(channel) {}
    bool poll(const fs::path& state, const fs::path& db) {
        if (!directory(state)) return false;
        const auto files=endpoints(kind);
        if (!files.input) return false;
        const auto path = state / files.request;
        const auto line = read_line(path,files.input);
        const auto nonce = nonce_of(line);
        if (nonce.empty()) return false;
        if (kind==Channel::Money) {
            auto result = requests.take(line,[&](const Request& req){ return read_db(db,req); });
            if (!result.empty()) { pending = std::move(result); source=line; }
        } else if (requests.claim(nonce)) {
            source=line;
            if (kind==Channel::Tax) {
                pending = line==nonce+" snapshot\n" ? with_database(db,[&] {return tax_answer(db,line);}) : "";
                if (!pending.starts_with("{\"nonce\":\""+nonce+"\",") || pending.size()>tax_limit ||
                    !pending.ends_with("}\n"))
                    pending="{\"nonce\":\""+nonce+"\",\"complete\":false}\n";
            } else {
                auto result = line.size()>files.input ? std::string{} : with_database(db,[&] {
                    if (kind==Channel::Raid) return raid_answer(db,line);
                    if (kind==Channel::Mine) return mine_answer(db,line);
                    return kind==Channel::Flag ? flag_answer(db,line) : vehicle_answer(db,line);
                });
                if (nonce_of(result) != nonce || result.size() > files.output ||
                    result.back() != '\n')
                    result = nonce + " ERROR\n";
                pending = std::move(result);
            }
        }
        if (pending.empty() || source != line) return false;
        if (read_line(path,files.input) == line && publish(state,pending,kind,nonce)) pending.clear();
        return true;
    }
};

static DWORD WINAPI worker(void* opaque) noexcept {
    try {
        SetThreadPriority(GetCurrentThread(),THREAD_PRIORITY_BELOW_NORMAL);
        const auto ue = GetModuleHandleW(L"UE4SS.dll");
        if (!ue) return 0;
        const auto exe = module_path(nullptr), runtime = module_path(ue);
        if (!placement(exe,runtime,module_path(static_cast<HMODULE>(opaque))) ||
            !fingerprint(exe,stock) || !fingerprint(runtime,loader)) return 0;
        const auto saved = exe.parent_path().parent_path().parent_path() / L"Saved";
        const auto state = saved / L"ScumNeDjin" / L"state";
        const auto db = saved / L"SaveFiles" / L"SCUM.db";
        if (!directory(state)) return 0;
        Mailbox box, vehicles(Channel::Vehicle), flags(Channel::Flag), taxes(Channel::Tax);
        Mailbox raids(Channel::Raid), mines(Channel::Mine);
        box.requests.resume(read_line(state / answer_name));
        vehicles.requests.resume(read_line(state / vehicle_answer_name));
        flags.requests.resume(read_line(state / flag_answer_name));
        raids.requests.resume(read_line(state / raid_answer_name));
        mines.requests.resume(read_line(state / mine_answer_name));
        const auto previous=read_line(state / tax_answer_name);
        if (previous.starts_with("{\"nonce\":\"") && previous.size()>42 && previous[42]=='"')
            taxes.requests.resume(previous.substr(10,32)+" ");
        unsigned idle = 0;
        for (;;) {
            const bool money = box.poll(state,db);
            const bool vehicle = vehicles.poll(state,db);
            const bool flag = flags.poll(state,db);
            const bool raid = raids.poll(state,db);
            const bool mine = mines.poll(state,db);
            const bool tax = taxes.poll(state,db);
            if (money || vehicle || flag || raid || mine || tax) idle = 0;
            else if (idle < 40) ++idle;
            Sleep(idle < 12 ? 125 : idle < 40 ? 250 : 400);
        }
    } catch (...) { return 0; }
}
}

extern "C" __declspec(dllexport) int balance_start(void*) noexcept {
    static std::atomic<bool> started{};
    if (started.exchange(true)) return 0;
    HMODULE self{};
    if (GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_PIN,
                           reinterpret_cast<LPCWSTR>(&balance_start), &self)) {
        if (const auto thread = CreateThread(nullptr,0,balance::worker,self,0,nullptr)) CloseHandle(thread);
    }
    return 0;
}
