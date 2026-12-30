// Standalone MSVC C++20 test. Run through Invoke-AgentWork.ps1 -TestRun
// -TestGenerated flags.dat,flags.bin with /Fe:flags.bin in AGENT_TEST_TEMP.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "flag_reader.hpp"
#include <algorithm>
#include <cstdio>

#define CHECK(expr) do { if (!(expr)) { std::printf("Failed at line %d\n", __LINE__); return 1; } } while (false)

int main() {
    using namespace garage::territory;
    std::vector<Flag> candidates{{7, 8, 200, 300, 10, 11, 12, 70000000000000002LL, 0}};
    CHECK(covering(candidates, 1, 200, 300, 50, true));
    CHECK(!covering(candidates, 7, 200, 300, 50, false));
    CHECK(covering(candidates, 1, 250, 350, 50, false));
    CHECK(!covering(candidates, 1, 250, 350, 50, true));
    candidates.front().contested = 1;
    CHECK(!covering(candidates, 1, 200, 300, 50, false));
    candidates.front().contested = 0;
    candidates.push_back({6, 9, 200, 300, 0, 0, 0, 0, 0});
    CHECK(!covering(candidates, 1, 200, 300, 50, false));
    candidates.back().x100 = 600;
    CHECK(!covering(candidates, 6, 200, 300, 50, false));
    wchar_t temp[32768]{};
    const auto n = GetEnvironmentVariableW(L"AGENT_TEST_TEMP", temp, 32768);
    CHECK(n > 0 && n < 32768);
    const auto path = std::filesystem::path(temp) / L"flags.dat";
    CHECK(!std::filesystem::exists(path));
    std::vector<Flag> rows(1);
    auto reject = [&]() {
        rows.emplace_back();
        return !snapshot(path, rows) && rows.empty();
    };
    CHECK(reject() && !std::filesystem::exists(path));
    HANDLE created = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
    CHECK(created != INVALID_HANDLE_VALUE);
    CloseHandle(created);
    detail::Reader fixture;
    const auto file = path.u8string();
    CHECK(fixture.available() && fixture.open_v2(reinterpret_cast<const char*>(file.c_str()),
                                                &fixture.db, SQLITE_OPEN_READWRITE, nullptr) == SQLITE_OK);
    auto sql = [&](const char* q) {
        return fixture.exec(fixture.db, q, nullptr, nullptr, nullptr) == SQLITE_OK;
    };
    CHECK(reject());
    CHECK(sql(R"sql(
        CREATE TABLE base_element_flag(element_id INTEGER, overtaker_user_profile_id, overtake_end_time);
        CREATE TABLE base_element(element_id INTEGER, base_id INTEGER, location_x REAL, location_y REAL, owner_profile_id INTEGER);
        CREATE TABLE base(id INTEGER PRIMARY KEY);
        CREATE TABLE squad(id INTEGER PRIMARY KEY);
        CREATE TABLE squad_member(user_profile_id INTEGER, squad_id INTEGER, rank INTEGER);
        CREATE TABLE user_profile(id INTEGER, user_id);
    )sql"));
    CHECK(snapshot(path, rows) && rows.empty());
    constexpr char seed[] = R"sql(
        BEGIN;
        DELETE FROM base_element;
        DELETE FROM base_element_flag;
        DELETE FROM user_profile;
        DELETE FROM squad_member;
        DELETE FROM base;
        DELETE FROM squad;
        INSERT INTO base VALUES(1),(2),(3);
        INSERT INTO squad VALUES(99);
        INSERT INTO user_profile VALUES(11,'70000000000000001'),(12,'70000000000000002'),(13,'70000000000000003');
        INSERT INTO squad_member VALUES(11,99,1),(12,99,4);
        INSERT INTO base_element VALUES(42,1,-1.125,2.125,11),(43,2,0,0,13),(44,3,1,1,NULL);
        INSERT INTO base_element_flag VALUES(42,NULL,'0'),(43,1,0),(44,0,4);
        COMMIT;
    )sql";
    CHECK(sql(seed));
    auto read = [&]() {
        if (!snapshot(path, rows) || rows.size() != 3) return false;
        std::sort(rows.begin(), rows.end(), [](const Flag& a, const Flag& b) { return a.element < b.element; });
        return true;
    };
    CHECK(read());
    CHECK(rows[0].element == 42 && rows[0].base == 1 && rows[0].owner == 11 && rows[0].squad == 99);
    CHECK(rows[0].x100 == -113 && rows[0].y100 == 213 && !rows[0].contested);
    CHECK(rows[0].leader == 12 && rows[0].steam == 70000000000000002LL);
    CHECK(rows[1].contested && !rows[1].squad && !rows[1].leader && !rows[1].steam);
    CHECK(rows[2].contested && !rows[2].owner && !rows[2].steam);
    CHECK(sql("UPDATE base_element_flag SET overtaker_user_profile_id=NULL WHERE element_id=43"));
    CHECK(read() && rows[1].leader == 13 && !rows[1].squad && rows[1].steam == 70000000000000003LL);
    CHECK(sql("UPDATE base_element_flag SET overtaker_user_profile_id=-1, overtake_end_time=NULL WHERE element_id=42"));
    CHECK(read() && !rows[0].contested);
    CHECK(sql("UPDATE user_profile SET user_id=70000000000000002 WHERE id=12"));
    CHECK(read() && rows[0].steam == 70000000000000002LL);
    CHECK(sql("BEGIN EXCLUSIVE") && reject() && sql("ROLLBACK"));
    CHECK(sql("BEGIN; DELETE FROM squad_member") && read() && rows[0].leader == 12 && sql("ROLLBACK"));
    CHECK(sql("DELETE FROM base WHERE id=1") && read());
    CHECK(!rows[0].base && !rows[0].leader && !rows[0].steam && rows[0].x100 == -113);
    CHECK(sql(seed) && sql("DELETE FROM squad WHERE id=99") && read());
    CHECK(!rows[0].squad && !rows[0].leader && !rows[0].steam && rows[0].y100 == 213);
    CHECK(sql(seed) && sql(R"sql(
        UPDATE base_element SET owner_profile_id=11;
        UPDATE base_element_flag SET overtaker_user_profile_id=0, overtake_end_time=0;
        UPDATE base_element SET base_id=1, location_x=100000 WHERE element_id=43;
    )sql") && read());
    CHECK(!rows[0].base && !rows[0].leader && !rows[0].steam);
    CHECK(!rows[1].base && !rows[1].leader && !rows[1].steam && rows[1].x100 == 10000000);
    CHECK(rows[2].base == 3 && rows[2].leader == 12 && rows[2].steam == 70000000000000002LL);
    CHECK(sql("UPDATE base_element SET base_id=1") && read());
    for (const auto& f : rows) CHECK(!f.base && !f.leader && !f.steam);
    for (const char* invalid : {
        "INSERT INTO squad_member VALUES(13,99,4)",
        "INSERT INTO squad_member VALUES(11,100,2)",
        "INSERT INTO squad_member VALUES(12,101,2)",
        "INSERT INTO user_profile VALUES(12,'70000000000000002')",
        "DELETE FROM user_profile WHERE id=11",
        "DELETE FROM squad_member WHERE rank=4",
        "UPDATE user_profile SET user_id='07000000000000001'",
        "UPDATE user_profile SET user_id='7000000000000000x'",
        "UPDATE user_profile SET user_id='7000000000000000'"
    }) {
        CHECK(sql(seed) && sql(invalid));
        CHECK(read() && !rows[0].steam && !rows[0].leader);
    }
    for (const char* invalid : {
        "INSERT INTO base_element_flag VALUES(42,NULL,NULL)",
        "INSERT INTO base_element SELECT * FROM base_element WHERE element_id=43",
        "UPDATE base_element SET location_y=NULL WHERE element_id=44",
        "UPDATE base_element SET location_x='nan' WHERE element_id=44",
        "UPDATE base_element SET location_x=-9.22337203685477e16 WHERE element_id=44",
        "DELETE FROM base_element WHERE element_id=44"
    }) {
        CHECK(sql(seed) && sql(invalid) && reject());
    }
    CHECK(sql(R"sql(
        DELETE FROM base_element; DELETE FROM base_element_flag;
        DELETE FROM base;
        WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<8192)
        INSERT INTO base_element SELECT i,i,i,i,11 FROM seq;
        INSERT INTO base SELECT base_id FROM base_element;
        INSERT INTO base_element_flag SELECT element_id,0,0 FROM base_element;
    )sql"));
    CHECK(snapshot(path, rows) && rows.size() == 8192);
    for (const auto& f : rows) CHECK(f.base == f.element && f.leader == 12 && f.steam == 70000000000000002LL);
    CHECK(sql("INSERT INTO base_element VALUES(8193,8193,0,0,11); INSERT INTO base_element_flag VALUES(8193,0,0)") && reject());
    CHECK(sql(R"sql(
        ALTER TABLE base_element_flag RENAME TO original;
        CREATE VIEW base_element_flag AS
        WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<10000000)
        SELECT 1 AS element_id, 0 AS overtaker_user_profile_id, 0 AS overtake_end_time
        FROM (SELECT SUM(n) AS total FROM seq) WHERE total > 0;
    )sql"));
    const auto start = detail::Clock::now();
    CHECK(reject());
    const auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(detail::Clock::now()-start).count();
    std::printf("Interrupted expensive query after %lld ms\n", static_cast<long long>(elapsed));
    CHECK(elapsed >= 249 && elapsed < 1500);
    std::puts("WinSQLite3 flag snapshot checks passed");
    return 0;
}
