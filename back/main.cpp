#include "server.h"

#include "env.h"

#include <filesystem.h>
#include <logging.h>

#ifdef COVERAGE_BUILD
#include <csignal>
#include <unistd.h>

// clang source-based coverage runtime entry point (only linked in instrumented builds, see CMakeLists)
extern "C" void __llvm_profile_write_file();

static void flush_profile_and_exit(int)
{
    // a coverage-instrumented back must write its .profraw on termination: SIGTERM/SIGKILL do not
    // run atexit handlers, so the CI e2e job sends SIGTERM before merging the profraw
    __llvm_profile_write_file();
    _exit(0);
}
#endif

int main(int argc, const char** argv)
{
    filesystem::set_current_path({ argv, static_cast<std::size_t>(argc) });
    const std::filesystem::path data_path{ filesystem::data_path(env::data_dir) };
    logging::init(filesystem::logs_path(data_path) / "back.log");
#ifdef COVERAGE_BUILD
    std::signal(SIGTERM, flush_profile_and_exit);
    std::signal(SIGINT, flush_profile_and_exit);
#endif
    return server::start();
}
