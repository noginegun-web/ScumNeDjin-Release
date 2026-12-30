// Standalone test. Only this fixture builder opens a writable database.
#include "vehicles.hpp"
#include <cassert>
#include <fstream>
#include <iostream>
#include <iterator>
#ifdef NDEBUG
#error Keep assertions enabled
#endif

using namespace balance;

static std::string contents(const fs::path& path) {
    std::ifstream input(path, std::ios::binary);
    assert(input);
    return std::string(std::istreambuf_iterator<char>(input), {});
}

int wmain(int argc, wchar_t** argv) {
    wchar_t buffer[32768];
    const auto length = GetEnvironmentVariableW(L"AGENT_TEST_TEMP", buffer, 32768);
    assert(length && length < 32768 && argc == 2);
    const fs::path home(buffer), db(argv[1]);
    assert(home == fs::current_path() && db == home / "test-vehicles.dat" && !fs::exists(db));
    const auto missing = home / "missing-vehicles.dat";
    const std::string nonce = "fedcba9876543210fedcba9876543210";
    const std::string prefix = nonce + " ", error = prefix + "ERROR\n";
    const auto ask = [&](const std::string& line) { return vehicle_answer(db, prefix + line); };
    const auto ok = [&](const std::string& line, Number value) {
        assert(ask(line) == prefix + "OK " + std::to_string(value) + "\n");
    };
    assert(vehicle_answer(missing, prefix + "latest A 0\n") == error && !fs::exists(missing));
    assert(vehicle_answer("relative.dat", prefix + "exists - 9\n") == error);
    for (const auto& bad : {std::string(32,'A'), std::string(32,'g'), std::string(31,'0'),
                            std::string(33,'b'), std::string(32,'\0'), std::string()})
        assert(vehicle_answer(db, bad + " latest Car 0\n").empty());
    const std::string longest(96, 'Z');
    const std::string top = "9223372036854775807";
    sql::Connection fixture;
    const auto path = db.u8string();
    assert(fixture.available() && fixture.open_v2(reinterpret_cast<const char*>(path.c_str()),
           &fixture.db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, nullptr) == SQLITE_OK);
    const auto setup = [&](const std::string& query) {
        assert(fixture.exec(fixture.db, query.c_str(), nullptr, nullptr, nullptr) == SQLITE_OK);
    };
    setup("CREATE TABLE vehicle_spawner(vehicle_asset_id TEXT COLLATE NOCASE,vehicle_entity_id,"
          "is_vehicle_functional INTEGER);"
          "INSERT INTO vehicle_spawner VALUES ('Vehicle:Car_1',2,1),('Vehicle:Car_1',9,0),"
          "('Vehicle:car_1',10,1),('Vehicle:Car_10',15,1),('Vehicle:CarX1',16,1),"
          "('Vehicle:Other',32,0),('Vehicle:Other',32,1),('Vehicle:Invalid','bad',1),"
          "('Vehicle:Fraction',1.25,1),('Vehicle:Empty',NULL,0),('Vehicle:" + longest + "'," +
          top + ",0);");
    const auto before = contents(db);
    ok("latest Car_1 0\n", 9);
    ok("latest car_1 0\n", 10);
    ok("latest Missing 0\n", 0);
    ok("latest Empty 0\n", 0);
    ok("after Car_1 2\n", 9);
    ok("after Car_1 9\n", 0);
    ok("after Car_1 12\n", 0);
    ok("after Missing 0\n", 0);
    ok("exists - 9\n", 1);
    ok("exists - 90\n", 0);
    assert(ask("latest " + longest + " 0\n") == prefix + "OK " + top + "\n");
    assert(ask("after " + longest + " 9223372036854775806\n") == prefix + "OK " + top + "\n");
    ok("exists - " + top + "\n", 1);
    for (const auto bad : {"after Car_1 0\n", "after Other 1\n", "exists - 32\n",
                           "latest Invalid 0\n", "after Fraction 0\n", "exists - 0\n",
                           "exists Car_1 9\n", "after - 7\n", "latest Car_1 1\n", "after  0\n",
                           "latest Car% 0\n", "latest Car' 0\n", "latest Vehicle:Car 0\n",
                           "after Car -1\n", "after Car +1\n", "after Car 01\n", "exists - 1e1\n",
                           "after Car 9223372036854775808\n", "latest Car 0", "latest Car 0\r\n",
                           "latest Car 0\n\n", "exists - 1\nexists - 2\n", "exists - 1 \n",
                           "latest\tCar 0\n", "drop Car 0\n", " ", ""}) assert(ask(bad) == error);
    assert(ask("latest " + longest + "A 0\n") == error);
    assert(ask(std::string("after C") + '\0' + "ar 2\n") == error);
    assert(contents(db) == before);
    setup("BEGIN EXCLUSIVE;");
    assert(ask("exists - 9\n") == error);
    setup("ROLLBACK;");
    ok("exists - 9\n", 1);
    setup("DROP TABLE vehicle_spawner;");
    assert(ask("latest Car_1 0\n") == error);
    setup("CREATE VIEW vehicle_spawner AS SELECT 'Vehicle:Car_1' vehicle_asset_id,9 vehicle_entity_id;");
    assert(ask("exists - 9\n") == error);
    std::cout << "Vehicle reads, identity, ambiguity, invalid requests, locking and schema checks OK\n";
    return 0;
}
