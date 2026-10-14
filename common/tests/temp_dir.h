#pragma once

// Unique temporary directory, removed on destruction. Same idea as
// st::TempDir of the server tests, duplicated here because common
// cannot depend on back.

#include <filesystem>

namespace st
{
    class TempDir
    {
    public:
        TempDir();
        ~TempDir();

        // prevent copy/move
        TempDir(const TempDir&) = delete;
        TempDir& operator=(const TempDir&) = delete;
        TempDir(TempDir&&) = delete;
        TempDir& operator=(TempDir&&) = delete;

        [[nodiscard]] const std::filesystem::path& path() const { return _path; }

    private:
        std::filesystem::path _path;
    };
}
