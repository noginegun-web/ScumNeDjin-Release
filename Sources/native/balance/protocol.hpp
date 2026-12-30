#pragma once
#include <charconv>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <unordered_set>

namespace balance {
using Number = std::int64_t;
struct Request {
    std::string nonce;
    std::string steam;
    Number profile{};
};
struct Account {
    Number id{}, normal{}, gold{}, wallet{};
    std::string fame;
};

inline std::string nonce_of(std::string_view input) {
    if (input.size() < 33 || input[32] != ' ') return {};
    for (char c : input.substr(0, 32))
        if (!(c >= '0' && c <= '9') && !(c >= 'a' && c <= 'f')) return {};
    return std::string(input.substr(0, 32));
}

inline std::optional<Request> parse(std::string_view input) {
    const auto nonce = nonce_of(input);
    if (nonce.empty() || input.size() < 53 || input.size() > 71 ||
        input[50] != ' ' || input.back() != '\n') return {};
    const auto steam = input.substr(33, 17);
    if (!steam.starts_with("7656119") || steam.find_first_not_of("0123456789") != steam.npos)
        return {};
    const auto digits = input.substr(51, input.size() - 52);
    if (digits.front() < '1' || digits.front() > '9') return {};
    Number id{};
    const auto last = digits.data() + digits.size();
    const auto read = std::from_chars(digits.data(), last, id);
    if (read.ptr != last || read.ec != std::errc{} || id <= 0) return {};
    return Request{nonce, std::string(steam), id};
}

inline std::string response(const Request& req, const Account& row) {
    return req.nonce + " " + req.steam + " " + std::to_string(req.profile) + " " +
           std::to_string(row.id) + " " + std::to_string(row.normal) + " " +
           std::to_string(row.gold) + " " + std::to_string(row.wallet) +
           (row.fame.empty() ? "" : " " + row.fame) + "\n";
}

class Requests {
    // A replay must never trigger a second read, even after an intervening
    // request. Bound memory and stop admitting requests instead of evicting.
    std::unordered_set<std::string> seen;
public:
    void resume(std::string_view answer) {
        const auto token = nonce_of(answer);
        if (!token.empty()) seen.insert(token);
    }

    bool claim(const std::string& nonce) {
        return !nonce.empty() && seen.size() < 262144 && seen.insert(nonce).second;
    }

    template<class Read>
    std::string take(std::string_view input, Read&& read) {
        const auto nonce = nonce_of(input);
        if (!claim(nonce)) return {};
        const auto request = parse(input);
        if (request) {
            const auto account = read(*request);
            if (account && account->id > 0) return response(*request, *account);
        }
        return nonce + " ERROR\n";
    }
};
}
