#include "logging.h"

#include "filesystem.h"
#include "stringutils.h"

#include <chrono>

namespace logging
{
    // only the name, without return type and parameters
    std::string light_function_name(const std::source_location& location);

    // two times a day, test if the file is more than 500 Mo
    constexpr std::int64_t hour_to_check{ 12 };
    constexpr std::uintmax_t bytes_to_check{ 500L * 1024L * 1024L };
    // then, open another log file in the limit of 5
    constexpr std::size_t max_log_file_id{ 5 };

    Logger& logger();
    void log(const std::string& type, const std::source_location& location, const std::string& message);
}

void logging::init(const std::filesystem::path& log_file_path)
{
    logger().open(log_file_path);
}

std::string logging::time_local()
{
    // C++20 chrono time zone database: thread-safe and standard, unlike std::localtime
    // (shared static buffer) or the POSIX-only localtime_r
    const std::chrono::zoned_time zt{ std::chrono::current_zone(), std::chrono::floor<std::chrono::seconds>(std::chrono::system_clock::now()) };
    return std::format("{:%d/%b/%Y:%H:%M:%S %z}", zt);
}

void logging::raw_log(const std::string& message)
{
    // one single << call per line: each operator<< takes the lock separately,
    // chaining them would let concurrent threads interleave their lines
    logger() << message + '\n';
}

logging::info<std::string>::info(const std::string& message, const std::source_location& location)
{
    log("MSG", location, message);
}

logging::error<std::string>::error(const std::string& message, const std::source_location& location)
{
    log("ERR", location, message);
}

logging::debug<std::string>::debug(const std::string& message, const std::source_location& location)
{
#ifdef DEBUG_LOG
    info<std::string>{ message, location };
#else
    std::ignore = message;
    std::ignore = location;
#endif
}

inline std::string logging::light_function_name(const std::source_location& location)
{
    const std::string function_name{ location.function_name() };
    const std::size_t start_index{ function_name.find_first_of(' ') + 1 };
    const std::size_t end_index{ function_name.find_first_of('(') };
    return std::string{ function_name, start_index, end_index - start_index };
}

logging::Logger::Logger()
    : _flush_thread{
        [&]() {
            while (_is_running) {
                flush();

                if (is_max_log_reached()) {
                    std::filesystem::path log_file_path;
                    {
                        const std::scoped_lock lock{ _mutex };
                        log_file_path = _log_file_path;
                    }
                    close();
                    open(log_file_path);
                }

                using namespace std::chrono_literals;
                std::this_thread::sleep_for(3s);
            }
        }
    }
{
}

logging::Logger::~Logger()
{
    if (_flush_thread.joinable()) {
        _is_running = false;
        _flush_thread.join();
    }

    flush(); // flush one more time for precaution
}

void logging::Logger::open(const std::filesystem::path& log_file_path)
{
    const std::filesystem::path log_file_dir{ log_file_path.parent_path() };
    if (!filesystem::create(log_file_dir)) {
        return;
    }

    std::filesystem::path id_file_path;
    {
        const std::scoped_lock lock{ _mutex };
        if (_log_file.is_open()) {
            _log_file.close();
        }
        _log_file_path = log_file_path;
        ++_log_file_id;

        if (_log_file_id > max_log_file_id)
            _log_file_id = 1;

        id_file_path = log_id_file_path_unlocked();
        _log_file.open(id_file_path);
        _latest_time_check = std::filesystem::file_time_type::clock::now();
    }

    logging::info{ R"(Log open at "{}")", id_file_path.c_str() };
}

std::filesystem::path logging::Logger::log_id_file_path() const
{
    const std::scoped_lock lock{ _mutex };
    return log_id_file_path_unlocked();
}

std::filesystem::path logging::Logger::log_id_file_path_unlocked() const
{
    return _log_file_path.string() + '.' + su::int_to_string(static_cast<int>(_log_file_id));
}

void logging::Logger::flush()
{
    const std::scoped_lock lock{ _mutex };
    if (_log_file.is_open()) {
        _log_file.flush();
    }

    std::clog.flush();
}

void logging::Logger::close()
{
    const std::scoped_lock lock{ _mutex };
    if (_log_file.is_open()) {
        _log_file.close();
    }
}

bool logging::Logger::is_max_log_reached()
{
    std::filesystem::path path;
    std::filesystem::file_time_type latest_time_check;
    {
        const std::scoped_lock lock{ _mutex };
        if (!_log_file.is_open())
            return false;
        path = log_id_file_path_unlocked();
        latest_time_check = _latest_time_check;
    }

    // the filesystem checks and the error logs run without the lock: they touch no shared state
    // (logging goes through operator<<, which takes the lock itself)
    std::error_code error_code;
    const std::filesystem::file_time_type last_log_written{ std::filesystem::last_write_time(path, error_code) };
    if (error_code) {
        logging::error{ R"(Fail to get the log last write time of "{}": {})", path.string(), error_code.message() };
        return false;
    }

    const std::chrono::duration elapsed{ last_log_written - latest_time_check };
    if (std::chrono::duration_cast<std::chrono::hours>(elapsed).count() < hour_to_check)
        return false;

    {
        const std::scoped_lock lock{ _mutex };
        _latest_time_check = last_log_written;
    }

    const std::uintmax_t log_bytes_size{ std::filesystem::file_size(path, error_code) };
    if (error_code) {
        logging::error{ R"(Fail to get the log size of "{}": {} ({}))", path.string(), error_code.message(), error_code.value() };
        return false;
    }

    return (log_bytes_size >= bytes_to_check);
}

inline logging::Logger& logging::logger()
{
    static Logger instance;
    return instance;
}

inline void logging::log(const std::string& type, const std::source_location& location, const std::string& message)
{
    // the whole line is built first and written with one single << call:
    // each operator<< takes the lock separately, chaining them would let
    // concurrent threads interleave their lines
    logger() << std::format("{} - {} - {} - {} ({}:{})\n", type, time_local(), message, light_function_name(location), location.file_name(), location.line());
}
