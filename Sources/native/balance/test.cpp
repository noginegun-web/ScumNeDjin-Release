// This executable is compiled only for the temporary, generated SQLite fixtures.
#include "balance.cpp"
#include <cassert>
#include <iostream>
#include <fstream>
#ifdef NDEBUG
#error Keep assertions enabled
#endif

using namespace balance;

int main() {
    wchar_t buffer[32768];
    auto length = GetEnvironmentVariableW(L"AGENT_TEST_TEMP",buffer,32768);
    assert(length && length < 32768);
    const fs::path home(buffer);
    assert(home == fs::current_path());
    const std::string nonce(32,'a'), next(32,'b'), last(32,'c');
    const auto steam = std::string("7656119") + std::string(10,'0');
    const auto tail = " " + steam + " 42\n";
    const auto line = nonce + tail;
    const auto req = parse(line);
    assert(req && req->profile == 42 && req->steam == steam);
    assert(parse(nonce+" "+steam+" 9223372036854775807\n"));
    for (auto bad : {"0","-1","+1","01"," 1","1 ","1\r","1\n","1e4","9223372036854775808"})
        assert(!parse(nonce+" "+steam+" "+bad+"\n"));
    assert(!parse(std::string(32,'F')+tail) && !parse(std::string(31,'0')+tail));
    assert(!parse(line+"\n") && !parse(line.substr(0,line.size()-1)));
    assert(!parse(nonce+" 0"+steam+" 42\n") && !parse(nonce+" 80000000000000000 42\n"));
    assert(!parse(line + std::string(1,'\0')));
    const auto ok = home/"test-0.dat";
    const auto account = read_db(ok,*req);
    assert(account && account->id == 7 && account->normal == -100 && account->gold == 99 &&
           account->wallet == -3 && account->fame.empty());
    const auto expected = line.substr(0,line.size()-1) + " 7 -100 99 -3\n";
    assert(response(*req,*account) == expected);
    assert(!read_db(home/"missing.dat",*req) && !fs::exists(home/"missing.dat"));
    for (int i = 1; i <= 16; ++i) {
        const auto file = home / ("test-" + std::to_string(i) + ".dat");
        assert(fs::is_regular_file(file) && !read_db(file,*req));
    }
    for (const auto& pair : {std::pair{17,"12.5"}, {18,""}, {19,"-0.0000005"}, {20,"18.0"}}) {
        const auto row = read_db(home / ("test-" + std::to_string(pair.first) + ".dat"),*req);
        assert(row && row->fame == pair.second);
    }
    {
        sql::Connection c;
        assert(c.open(ok,sql::Clock::now()+std::chrono::milliseconds(1000)));
        assert(c.db_readonly(c.db,"main") == 1);
        assert(c.query("WITH RECURSIVE v(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM v WHERE i<100000000) "
                       "SELECT SUM(i) FROM v"));
        c.deadline = sql::Clock::now() + std::chrono::milliseconds(15);
        assert(c.step(c.stmt) == SQLITE_INTERRUPT);
    }
    const auto state = home / "state";
    auto request = [&](const std::string& payload) {
        std::ofstream f(state / request_name,std::ios::binary);
        assert(f << payload);
    };
    Mailbox box;
    request(line);
    assert(box.poll(state,ok));
    assert(read_line(state / answer_name) == expected && !box.poll(state,ok));
    request(next + tail);
    assert(box.poll(state,home/"test-1.dat"));
    assert(read_line(state / answer_name) == next+" ERROR\n");
    request(line);
    assert(!box.poll(state,ok));
    request(last + " invalid\n");
    assert(box.poll(state,ok));
    assert(read_line(state / answer_name) == last+" ERROR\n");
    Mailbox fresh;
    fresh.requests.resume(read_line(state / answer_name));
    assert(!fresh.poll(state,ok));
    Mailbox vehicles(Channel::Vehicle);
    {
        std::ofstream f(state / vehicle_request_name,std::ios::binary);
        assert(f << line);
    }
    assert(vehicles.poll(state,ok) && !vehicles.poll(state,ok));
    assert(read_line(state / vehicle_answer_name) == nonce+" ERROR\n");
    Mailbox flags(Channel::Flag),taxes(Channel::Tax);
    { std::ofstream f(state / flag_request_name,std::ios::binary); assert(f << line); }
    { std::ofstream f(state / tax_request_name,std::ios::binary); assert(f << nonce+" snapshot\n"); }
    assert(flags.poll(state,ok) && !flags.poll(state,ok));
    assert(taxes.poll(state,ok) && !taxes.poll(state,ok));
    assert(read_line(state / flag_answer_name)==nonce+" ERROR\n");
    assert(read_line(state / tax_answer_name)=="{\"nonce\":\""+nonce+"\",\"complete\":false}\n");
    // The same token on a different channel is isolated from other replies.
    Mailbox raids(Channel::Raid), mines(Channel::Mine);
    { std::ofstream f(state / raid_request_name,std::ios::binary); assert(f << line); }
    { std::ofstream f(state / mine_request_name,std::ios::binary); assert(f << line); }
    assert(raids.poll(state,ok) && !raids.poll(state,ok));
    assert(mines.poll(state,ok) && !mines.poll(state,ok));
    assert(read_line(state / raid_answer_name)==nonce+" ERROR\n");
    assert(read_line(state / mine_answer_name)==nonce+" ERROR\n");
    const auto large=next+" "+std::string(3200,'1')+"\n";
    { std::ofstream f(state / raid_request_name,std::ios::binary); assert(f << large); }
    assert(read_line(state / raid_request_name,endpoints(Channel::Raid).input)==large);
    assert(raids.poll(state,ok) && read_line(state / raid_answer_name)==next+" ERROR\n");
    assert(!publish(state,next+" "+std::string(4096,'0')+"\n",Channel::Raid,next));
    assert(!publish(state,next+" "+std::string(2*1024*1024,'0')+"\n",Channel::Mine,next));
    Mailbox resumed(Channel::Raid);
    resumed.requests.resume(read_line(state / raid_answer_name));
    assert(!resumed.poll(state,ok) && read_line(state / mine_answer_name)==nonce+" ERROR\n");
    assert(read_line(state / answer_name) == last+" ERROR\n");
    const auto win = home / "Binaries" / "Win64";
    const auto exe = win / "SCUMServer.exe";
    assert(!placement(exe,win/L"UE4SS.dll",home/L"balance-stock.dll"));
    assert(!fingerprint(ok,stock) && !fingerprint(ok,loader));
    std::cout << "Protocol, snapshots (21 fixtures), precision, timeout, replay and atomic response OK\n";
}
