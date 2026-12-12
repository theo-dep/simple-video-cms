#pragma once

// Front bundle for the front route tests: a temporary directory with the
// bundle files and a FrontBundle instance on it. One instance per test
// case, the process shares no bundle state.

#include "temp_dir.h"

#include <modules/front.h>

#include <filesystem>

namespace st
{
    class TestBundle
    {
    public:
        TestBundle();

        [[nodiscard]] const std::filesystem::path& dir() const { return _dir.path(); }
        [[nodiscard]] const server::FrontBundle& bundle() const { return _bundle; }

    private:
        TempDir _dir;
        server::FrontBundle _bundle;
    };
}
