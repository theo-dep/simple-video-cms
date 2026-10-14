#include "temp_dir.h"

#include <atomic>
#include <chrono>
#include <format>
#include <system_error>

namespace st
{
    TempDir::TempDir()
    {
        static std::atomic<int> counter{ 0 };
        const std::filesystem::path path{
            std::filesystem::temp_directory_path() /
            std::format("svc-server-tests-{}-{}",
                        counter.fetch_add(1),
                        std::chrono::steady_clock::now().time_since_epoch().count())
        };
        std::filesystem::create_directories(path);
        _path = path;
    }

    TempDir::~TempDir()
    {
        std::error_code error_code;
        std::filesystem::remove_all(_path, error_code);
    }
}
