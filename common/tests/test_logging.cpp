#include "temp_dir.h"

#include <logging.h>

#include <catch2/catch_test_macros.hpp>

#include <chrono>
#include <filesystem>
#include <format>
#include <fstream>
#include <iterator>
#include <regex>
#include <set>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

static std::string file_content(const std::filesystem::path& path)
{
    std::ifstream file{ path, std::ios::in | std::ios::binary };
    return { std::istreambuf_iterator<char>{ file }, std::istreambuf_iterator<char>{} };
}

// The flush thread of the global logger ticks every 3 seconds
static void wait_for_flush_tick()
{
    using namespace std::chrono_literals;
    std::this_thread::sleep_for(3500ms);
}

// The log files of a directory: <name>.<id>. The file id of the global
// logger is shared for the whole process, the ids cannot be guessed
static std::vector<std::filesystem::path> log_files(const std::filesystem::path& dir, const std::string& name)
{
    std::vector<std::filesystem::path> files;
    for (const auto& entry : std::filesystem::directory_iterator(dir)) {
        if (entry.path().filename().string().starts_with(name + ".")) {
            files.push_back(entry.path());
        }
    }
    return files;
}

static void write_global_logger_lines()
{
    logging::raw_log("raw log line");
    logging::info{ "info line" };
    logging::error{ "error line" };
}

static void check_log_lines(const std::filesystem::path& log_file)
{
    const std::string content{ file_content(log_file) };

    // the opening of the global logger is logged there
    CHECK(content.contains("Log open at"));

    // raw_log writes the message alone on its line
    CHECK(content.contains("\nraw log line\n"));

    // info and error prefix the message with their type
    CHECK(content.contains("MSG - "));
    CHECK(content.contains("info line"));
    CHECK(content.contains("ERR - "));
    CHECK(content.contains("error line"));
}

static void forge_full_log_file(const std::filesystem::path& log_file)
{
    // a 500 MB log file last written 12 hours ago: over both rotation gates
    // of is_max_log_reached, the elapsed time and the size. The resize is
    // done first, it resets the last write time.
    const std::uintmax_t full_log_size{ 500ULL * 1024 * 1024 };
    std::filesystem::resize_file(log_file, full_log_size);
    const std::chrono::hours late{ 13 };
    std::filesystem::last_write_time(log_file, std::filesystem::file_time_type::clock::now() + late);
}

// concurrent single-<< writes from many threads do not corrupt the stream
static void check_concurrent_writes(const std::filesystem::path& log_dir)
{
    const std::filesystem::path log_file_path{ log_dir / "unit-tests.log" };
    constexpr int thread_count{ 8 };
    constexpr int lines_per_thread{ 200 };
    {
        logging::Logger logger;
        logger.open(log_file_path);
        std::vector<std::thread> threads;
        threads.reserve(thread_count);
        for (int t = 0; t < thread_count; ++t) {
            threads.emplace_back([&logger, t]() {
                for (int i = 0; i < lines_per_thread; ++i) {
                    // one single << call per line: the lock is taken per call, not per chain
                    logger << std::format("thread {} line {}\n", t, i);
                }
            });
        }
        for (auto& thread : threads) {
            thread.join();
        }
    } // the destructor flushes before joining the flush thread

    const std::string content{ file_content(log_dir / "unit-tests.log.1") };
    // every line landed exactly once, intact (a data race corrupts the stream)
    for (int t = 0; t < thread_count; ++t) {
        for (int i = 0; i < lines_per_thread; ++i) {
            CHECK(content.contains(std::format("thread {} line {}\n", t, i)));
        }
    }
}

// logging::info from many threads must produce intact, non-interleaved lines
static void check_concurrent_info_lines(const std::filesystem::path& log_dir)
{
    constexpr int thread_count{ 4 };
    constexpr int lines_per_thread{ 50 };
    logging::init(log_dir / "concurrent.log");
    {
        std::vector<std::thread> threads;
        threads.reserve(thread_count);
        for (int t = 0; t < thread_count; ++t) {
            threads.emplace_back([t]() {
                for (int i = 0; i < lines_per_thread; ++i) {
                    logging::info{ "thread {} line {}", t, i };
                }
            });
        }
        for (auto& thread : threads) {
            thread.join();
        }
    }
    wait_for_flush_tick(); // the global logger is flushed by its flush thread, not by a destructor

    const auto files{ log_files(log_dir, "concurrent.log") };
    REQUIRE(files.size() == 1);
    const std::string content{ file_content(files.at(0)) };

    // a full log line as built by logging::log: interleaving between two
    // concurrent lines would break this match
    const std::regex line_regex{ R"(^MSG - \d{2}/[A-Za-z]{3}/\d{4}:\d{2}:\d{2}:\d{2} [+-]\d{4} - thread \d+ line \d+ - .+ \(.+\)$)" };
    const std::regex message_regex{ R"(thread (\d+) line (\d+))" };
    std::set<std::string> messages;
    std::istringstream lines{ content };
    std::string line;
    while (std::getline(lines, line)) {
        if (!line.contains("thread"))
            continue;
        REQUIRE(std::regex_match(line, line_regex));
        std::smatch match;
        std::regex_search(line, match, message_regex);
        messages.insert(match.str(1) + ',' + match.str(2));
    }
    CHECK(messages.size() == static_cast<std::size_t>(thread_count * lines_per_thread));
}

TEST_CASE("logging::Logger")
{
    const st::TempDir dir;
    const std::filesystem::path log_file_path{ dir.path() / "unit-tests.log" };

    SECTION("open appends to <file>.<id> and flushes on destruction")
    {
        {
            logging::Logger logger;
            logger.open(log_file_path);
            logger << "raw line\n";
        } // the destructor flushes before joining the flush thread

        const std::string content{ file_content(dir.path() / "unit-tests.log.1") };
        CHECK(content.contains("raw line"));
    }

    SECTION("concurrent writes from many threads do not corrupt the log")
    {
        check_concurrent_writes(dir.path());
    }

    SECTION("concurrent logging::info calls from many threads produce intact lines")
    {
        check_concurrent_info_lines(dir.path());
    }
}

// The global logger is a process-wide singleton opened once: init, its
// message formats and the rotation are one single linear scenario.
TEST_CASE("logging::init")
{
    const st::TempDir dir;
    const std::string name{ "init.log" };

    logging::init(dir.path() / name);
    write_global_logger_lines();
    wait_for_flush_tick();

    // the opened file, <name>.<id>
    const auto files{ log_files(dir.path(), name) };
    REQUIRE(files.size() == 1);
    check_log_lines(files.at(0));

    // the flush thread closes the full file and reopens the next one, with an
    // incremented file id
    forge_full_log_file(files.at(0));
    wait_for_flush_tick();

    const auto rotated{ log_files(dir.path(), name) };
    REQUIRE(rotated.size() == 2);
    const std::filesystem::path second_file{ rotated.at(0) == files.at(0) ? rotated.at(1) : rotated.at(0) };

    // the messages after the rotation land in the new file
    logging::info{ "after rotation" };
    wait_for_flush_tick();

    CHECK(file_content(second_file).contains("after rotation"));
}

TEST_CASE("logging::time_local")
{
    // "%d/%b/%Y:%H:%M:%S %z": the format of the NGINX logs, reused by sc::log
    const std::string time{ logging::time_local() };

    CHECK(std::regex_search(time, std::regex{ R"(^\d{2}/[A-Za-z]{3}/\d{4}:\d{2}:\d{2}:\d{2} [+-]\d{4}$)" }));
}
