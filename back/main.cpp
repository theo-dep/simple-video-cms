#include "server.h"

#include "env.h"

#include <filesystem.h>
#include <logging.h>

int main(int argc, const char** argv)
{
    filesystem::set_current_path({ argv, static_cast<std::size_t>(argc) });
    const std::filesystem::path data_path{ filesystem::data_path(env::data_dir) };
    logging::init(filesystem::logs_path(data_path) / "back.log");
    return server::start();
}
