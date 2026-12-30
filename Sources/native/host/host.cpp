// Load only the .NET runtime published beside this module. No Lua calls are made
// by either worker. The process owns the CLR and the host module until exit.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <process.h>
#include <atomic>
#include <bit>
#include <cstdio>
#include <string>
#include <hostfxr.h>
#include <coreclr_delegates.h>

// MSVC bakes the source path into RTTI for anonymous exception types.
// Keep the thrown type stable when the kit is rebuilt from a fork.
namespace scumned_host {
struct Failure {
    const char* stage;
    unsigned code;
};
}

namespace {
using scumned_host::Failure;
static_assert(sizeof(void*) == 8 && sizeof(wchar_t) == 2);
using entry = int(__stdcall*)(const wchar_t*, int);
enum class Phase { cold, loading, dispatch, finished };
std::atomic<Phase> phase{Phase::cold};
std::atomic<bool> closing{false};
HMODULE self;
entry stop_fn;
constexpr wchar_t type[] = L"ScumNeDjin.Host.Bridge, ScumNeDjin.Host";

std::wstring filename(HMODULE module) {
    std::wstring path(32768, L'\0');
    DWORD n = GetModuleFileNameW(module, path.data(), static_cast<DWORD>(path.size()));
    if (n == 0 || n >= path.size()) return {};
    path.resize(n);
    return path;
}

std::wstring folder() {
    auto path = filename(self);
    auto pos = path.find_last_of(L'\\');
    if (pos == std::wstring::npos) return {};
    path.resize(pos);
    return path;
}

// Never log runtime messages, assembly paths, credentials, or command lines.
void log_event(const wchar_t* root, const char* stage, unsigned code = 0) noexcept {
    try {
        if (!root || !*root) return;
        const auto path = std::wstring(root) + L"\\host-start.log";
        HANDLE file = CreateFileW(path.c_str(), FILE_APPEND_DATA | FILE_READ_ATTRIBUTES,
            FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_ALWAYS, FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
        if (file == INVALID_HANDLE_VALUE) return;
        BY_HANDLE_FILE_INFORMATION info{};
        if (GetFileInformationByHandle(file, &info) && info.nNumberOfLinks == 1 &&
            !(info.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY)) &&
            !info.nFileSizeHigh && info.nFileSizeLow < 1024 * 1024) {
            SYSTEMTIME t{};
            GetSystemTime(&t);
            char line[160]{};
            const int len = std::snprintf(line, sizeof(line),
                "%04d-%02d-%02dT%02d:%02d:%02dZ pid=%lu %s code=0x%08X\r\n",
                t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond, GetCurrentProcessId(), stage, code);
            if (len > 0 && static_cast<size_t>(len) < sizeof(line)) {
                DWORD written{};
                WriteFile(file, line, static_cast<DWORD>(len), &written, nullptr);
            }
        }
        CloseHandle(file);
    } catch (...) {}
}

// Per-module atomics handle repeated Lua calls. A separately mapped second
// copy must also be excluded while the first one is still loading hostfxr.
struct ProcessGuard {
    HANDLE handle{};
    ProcessGuard() {
        wchar_t name[80]{};
        swprintf_s(name, L"Local\\ScumNeDjin.Host.%lu", GetCurrentProcessId());
        SetLastError(ERROR_SUCCESS);
        handle = CreateEventW(nullptr, TRUE, FALSE, name);
        const DWORD error = GetLastError();
        if (!handle || error == ERROR_ALREADY_EXISTS) {
            if (handle) CloseHandle(handle);
            throw Failure{"host-already-active", error};
        }
    }
    ~ProcessGuard() { CloseHandle(handle); }
    ProcessGuard(const ProcessGuard&) = delete;
    ProcessGuard& operator=(const ProcessGuard&) = delete;
};

template<typename T>
T proc(HMODULE dll, const char* name) {
    const auto p = GetProcAddress(dll, name);
    if (!p) throw Failure{"missing-hostfxr-export", GetLastError()};
    return std::bit_cast<T>(p);
}

void check(int result, const char* stage) {
    if (result != 0) throw Failure{stage, static_cast<unsigned>(result)};
}

bool regular(const std::wstring& path) {
    const DWORD flags = GetFileAttributesW(path.c_str());
    return flags != INVALID_FILE_ATTRIBUTES && !(flags & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT));
}

void check_local(const std::wstring& root, const wchar_t* name) {
    auto h = GetModuleHandleW(name);
    if (!h || _wcsicmp(filename(h).c_str(), (root + L"\\" + name).c_str()) != 0)
        throw Failure{"runtime-outside-package", 0};
}

void HOSTFXR_CALLTYPE quiet(const char_t*) {}
struct Context {
    hostfxr_close_fn close;
    hostfxr_set_error_writer_fn writer;
    hostfxr_error_writer_fn previous;
    hostfxr_handle value{};
    ~Context() {
        if (value) close(value);
        writer(previous);
    }
};

entry initialize(const std::wstring& root) {
    for (auto file : {L"hostfxr.dll", L"hostpolicy.dll", L"coreclr.dll", L"clrjit.dll",
                      L"System.Private.CoreLib.dll", L"ScumNeDjin.Host.dll",
                      L"ScumNeDjin.Host.runtimeconfig.json", L"ScumNeDjin.Host.deps.json"}) {
        if (!regular(root + L"\\" + file))
            throw Failure{"incomplete-package", ERROR_FILE_NOT_FOUND};
    }
    // A second host would share process-global state and could bind to the
    // wrong runtime. Never adopt a CLR from a launcher or another mod.
    for (auto name : {L"coreclr.dll", L"hostpolicy.dll", L"hostfxr.dll"})
        if (GetModuleHandleW(name)) throw Failure{"runtime-already-loaded", ERROR_ALREADY_EXISTS};
    const auto lib = root + L"\\hostfxr.dll";
    HMODULE fxr = LoadLibraryExW(lib.c_str(), nullptr,
        LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!fxr) throw Failure{"load-hostfxr", GetLastError()};
    check_local(root, L"hostfxr.dll");
    auto init = proc<hostfxr_initialize_for_dotnet_command_line_fn>(fxr, "hostfxr_initialize_for_dotnet_command_line");
    auto get = proc<hostfxr_get_runtime_delegate_fn>(fxr, "hostfxr_get_runtime_delegate");
    auto writer = proc<hostfxr_set_error_writer_fn>(fxr, "hostfxr_set_error_writer");
    Context ctx{proc<hostfxr_close_fn>(fxr, "hostfxr_close"), writer, writer(quiet)};
    const auto app = root + L"\\ScumNeDjin.Host.dll";
    const auto host = filename(self);
    const hostfxr_initialize_parameters params{sizeof(params), host.c_str(), root.c_str()};
    // Select the app's dependency graph. This API only initializes a host
    // context. We never call run_app or invoke a managed Main.
    const char_t* argv[] = {app.c_str()};
    check(init(1, argv, &params, &ctx.value), "initialize-runtime");
    if (!ctx.value) throw Failure{"missing-context", 0};
    check_local(root, L"hostpolicy.dll");
    void* fn{};
    check(get(ctx.value, hdt_get_function_pointer, &fn), "get-runtime-delegate");
    if (!fn) throw Failure{"missing-runtime-delegate", 0};
    check_local(root, L"coreclr.dll");
    auto resolve = std::bit_cast<get_function_pointer_fn>(fn);
    auto bind = [&](const wchar_t* method, const char* error) {
        void* p{};
        check(resolve(type, method, UNMANAGEDCALLERSONLY_METHOD, nullptr, nullptr, &p), error);
        if (!p) throw Failure{error, 0};
        return std::bit_cast<entry>(p);
    };
    stop_fn = bind(L"Stop", "resolve-stop");
    return bind(L"Start", "resolve-start");
}

unsigned __stdcall start_worker(void*) noexcept {
    std::wstring root;
    try {
        root = folder();
        if (root.empty()) throw Failure{"module-path", 0};
        ProcessGuard guard;
        log_event(root.c_str(), "loading");
        if (!closing.load()) {
            auto start = initialize(root);
            phase.store(Phase::dispatch);
            if (!closing.load()) {
                log_event(root.c_str(), "calling-start");
                const int code = start(root.c_str(), static_cast<int>(root.size()));
                phase.store(Phase::finished);
                log_event(root.c_str(), code ? "start-error" : "stopped", static_cast<unsigned>(code));
                return 0;
            }
        }
        log_event(root.c_str(), "cancelled");
    } catch (const Failure& error) {
        log_event(root.c_str(), error.stage, error.code);
    } catch (...) {
        log_event(root.c_str(), "native-start-error");
    }
    phase.store(Phase::finished);
    return 0;
}

unsigned __stdcall stop_worker(void*) noexcept {
    std::wstring root;
    try {
        root = folder();
        if (root.empty()) return 0;
        // A stop can race the first instruction of managed Start. Retry only
        // "not started yet", never a failed Start or a completed Stop.
        for (int i = 0; i != 100; ++i) {
            if (phase.load() != Phase::dispatch) return 0;
            const int code = stop_fn(root.c_str(), static_cast<int>(root.size()));
            if (code != 3) {
                log_event(root.c_str(), code ? "stop-error" : "stop-requested", static_cast<unsigned>(code));
                return 0;
            }
            Sleep(50);
        }
        log_event(root.c_str(), "stop-timeout", WAIT_TIMEOUT);
    } catch (...) {
        log_event(root.c_str(), "native-stop-error");
    }
    return 0;
}

bool launch(unsigned (__stdcall *fn)(void*)) noexcept {
    const auto thread = _beginthreadex(nullptr, 0, fn, nullptr, 0, nullptr);
    if (!thread) return false;
    CloseHandle(reinterpret_cast<HANDLE>(thread));
    return true;
}
}

extern "C" __declspec(dllexport) int host_start(void*) noexcept {
    Phase expected = Phase::cold;
    if (phase.compare_exchange_strong(expected, Phase::loading)) {
        if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_PIN | GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS,
                reinterpret_cast<LPCWSTR>(&self), &self) || !launch(start_worker))
            phase.store(Phase::finished);
    }
    return 0;
}

extern "C" __declspec(dllexport) int host_stop(void*) noexcept {
    if (phase.load() != Phase::cold && !closing.exchange(true) && phase.load() == Phase::dispatch) {
        if (!launch(stop_worker)) closing.store(false);
    }
    return 0;
}
