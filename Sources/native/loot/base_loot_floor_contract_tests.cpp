#include "base_loot_floor_contract.hpp"
#include <iostream>
#include <iterator>
#include <stdexcept>

namespace m = midway::loot::metadata;
namespace f = midway::loot::floor_contract;
static unsigned checks{};
static void check(bool ok, const char* label) { ++checks; if (!ok) throw std::runtime_error(label); }
static bool valid(const std::string& text)
{ m::Atom root; std::string nonce; const char* stage{}; return f::parse(text, root, nonce, stage); }
int main(int argc, char** argv)
{
    try {
        if (argc == 2 && std::string(argv[1]) == "--stdin") {
            const std::string input{std::istreambuf_iterator<char>(std::cin), {}};
            m::Atom root; std::string nonce; const char* stage{};
            const bool ok = f::parse(input, root, nonce, stage);
            std::cout << (ok ? "request-validated" : stage) << '\n';
            return ok ? 0 : 1; // Parser only; no game or mutation stub hidden here.
        }
        const std::string payload = R"({"floorMoveVersion":"1","requestId":"floor-1-1","itemAddress":"0x1000","itemFullName":"Item /Map.Apple","itemIndex":"1","itemSerial":"2","chestAddress":"0x2000","chestFullName":"Chest /Map.Chest","chestIndex":"3","chestSerial":"4","pawnAddress":"0x3000","pawnFullName":"Prisoner /Map.Pawn","centerX":"-1.25","centerY":"0","extent":"5000","shape":"square","targetX":"123.25","targetY":"0","targetZ":"80"})";
        auto envelope = [](const std::string& p) { return "{\"id\":\"inline-1\",\"command\":\"base_loot_floor_relocate\",\"inlineGameThread\":true,\"payload\":"+p+"}"; };
        const auto wire = envelope(payload);
        check(valid(wire), "production floor envelope (19 fields) must parse");
        m::Atom legacy;
        check(!m::RequestParser(wire).parse(legacy), "other metadata command retains its 12-member bound");
        check(!valid(envelope(payload.substr(0,payload.size()-1)+",\"extra\":\"1\"}")), "reject twentieth field");
        check(!valid(envelope(payload.substr(0,payload.size()-1)+",\"requestId\":\"duplicate\"}")), "duplicate field");
        for (const auto& [key, value] : [&] { m::Atom r; std::string n; const char* s{}; f::parse(wire,r,n,s); return r.members.at("payload").members; }()) {
            const std::string pair="\""+key+"\":\""+value.text+"\"";
            const auto pos=payload.find(pair); check(pos!=std::string::npos,"fixture pair exists");
            auto malformed=payload; malformed.replace(pos,pair.size(),"\""+key+"\":true");
            check(!valid(envelope(malformed)),"reject non-string field");
            malformed=payload; malformed.replace(pos,pair.size(),"\""+key+"\":\"\"");
            check(!valid(envelope(malformed)),"reject empty field");
        }
        auto bad=wire; bad.replace(bad.find("true"),4,"false"); check(!valid(bad),"GameThread gate");
        check(!valid(wire+"{}"),"trailing object");
        check(!valid("{\"payload\":{"+payload+"}}"),"nested object");
        std::cout << "PASS floor wire contract: " << checks << " checks; no game calls\n";
    } catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
}
