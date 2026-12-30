#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "adapter.hpp"
#include <cassert>
#include <cstdio>
#include <vector>
#ifdef NDEBUG
#error Keep assertions enabled for this self-test
#endif

using namespace open_loader::detail;
// Exercise the state machine only. Never mark a real module qualified.
struct Model {
    Address live = 0x1234;
    Weak identity = (Weak(9) << 32) | 7;
    std::vector<Word> stack;
    bool fractional{}, bad_state{}, excess{}, corrupt_push{}, fail_read{};
    int calls{};
    void construct(void* out, void* state) {
        ++calls;
        if (bad_state) state = nullptr;
        std::memcpy(out, &state, sizeof(state));
        if (excess) static_cast<unsigned char*>(out)[lua_bytes] = 0;
    }
    void destroy(void*) {}
    int size(const void*) const { return static_cast<int>(stack.size()); }
    bool integer(const void*, int i) const { return !fractional && i > 0 && i <= size(nullptr); }
    Word pop(const void*, int i) {
        if (fail_read) throw 1;
        assert(i == 1 && !stack.empty());
        auto value = stack.front();
        stack.erase(stack.begin());
        return value;
    }
    void push(const void*, Word n) { stack.push_back(corrupt_push ? 0 : n); }
    void weakAssign(void* dst, void* p) const {
        *static_cast<Weak*>(dst) = Address(p) == live ? identity : 0;
    }
    Address weakGet(const void* ptr) const {
        return *static_cast<const Weak*>(ptr) == identity ? live : 0;
    }
};

struct EmptyBinding {
    void (*construct)(void*,void*){};
    void (*destroy)(void*){};
    int (*size)(const void*){};
    bool (*integer)(const void*,int){};
    Word (*pop)(const void*,int){};
    void (*push)(const void*,Word){};
    void (*wrap)(const void*,void*){};
    void (*weakAssign)(void*,void*){};
    Address (*weakGet)(const void*){};
};

int main() {
    const std::vector<Word> hello{12,9007199254740993LL,-4294967297LL};
    Model lua;
    Session s;
    assert(!open_loader::matches(nullptr, open_loader::sha256, EmptyBinding{}));
    assert(!open_loader::matches(GetModuleHandleW(nullptr), open_loader::sha256, EmptyBinding{}));
    assert(!open_loader::matches(GetModuleHandleW(nullptr), "wrong", EmptyBinding{}));
    assert(!open_loader::check_stack(&lua, lua) && !open_loader::stack_ready() && !lua.calls);
    assert(!open_loader::check_manager(lua.live, lua.identity, lua));
    assert(!open_loader::permitted(lua.live, lua));
    assert(!s.bind(lua.live,lua.identity,lua) && !s.permits(lua.live,lua));
    lua.stack = hello;
    assert(s.probe(&lua,lua) == 3 && !s.checked());
    assert(lua.stack == std::vector<Word>(hello.rbegin(),hello.rend()));
    assert(!s.bind(lua.live,lua.identity,lua));
    assert(s.probe(&lua,lua) == 1 && s.checked() && lua.stack == std::vector<Word>{1});
    assert(!s.permits(lua.live,lua));
    assert(!s.bind(0,lua.identity,lua) && !s.bind(lua.live,0,lua));
    assert(!s.bind(lua.live,7,lua) && !s.bind(lua.live,lua.identity+1,lua));
    assert(!s.bind(lua.live+1,lua.identity,lua));
    assert(s.bind(lua.live,lua.identity,lua) && s.permits(lua.live,lua));
    assert(!s.permits(lua.live+1,lua) && !s.permits(lua.live,lua));
    assert(s.bind(lua.live,lua.identity,lua));
    lua.identity += Weak(1) << 32;
    assert(!s.permits(lua.live,lua));
    assert(s.bind(lua.live,lua.identity,lua));
    lua.stack = hello;
    assert(s.probe(&lua,lua) == 3 && !s.permits(lua.live,lua));
    assert(!s.probe(&s,lua) && !s.checked());
    for (int fault=0; fault<9; ++fault) {
        Session bad;
        Model test;
        test.stack = hello;
        if (fault == 0) test.stack.pop_back();
        if (fault == 1) test.fractional = true;
        if (fault == 2) test.stack[1] -= 1;
        if (fault == 3) test.bad_state = true;
        if (fault == 4) test.excess = true;
        if (fault == 5) test.fail_read = true;
        if (fault == 6) test.corrupt_push = true;
        if (fault >= 6) {
            assert(bad.probe(&test,test) == 3);
            if (fault == 7) test.stack = hello;
            if (fault == 8) test.stack[2] = 0;
        }
        assert(!bad.probe(&test,test) && !bad.checked());
        test.stack = hello;
        assert(!bad.probe(&test,test) && !bad.bind(test.live,test.identity,test));
    }
    std::puts("UE4SS R12 offline model: two calls, malformed data, weak identity, world change, closed gate OK");
}
