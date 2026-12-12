#include "temp_dir.h"

#include <filesystem.h>

#include <catch2/catch_test_macros.hpp>

#include <array>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <stdexcept>
#include <string>
#include <system_error>

static std::string file_content(const std::filesystem::path& path)
{
    std::ifstream file{ path, std::ios::in | std::ios::binary };
    return { std::istreambuf_iterator<char>{ file }, std::istreambuf_iterator<char>{} };
}

TEST_CASE("filesystem::set_current_path")
{
    const std::filesystem::path origin{ std::filesystem::current_path() };
    const st::TempDir dir;
    const std::filesystem::path binary{ dir.path() / "binary" };
    std::array<const char*, 1> argv{ binary.c_str() };

    SECTION("sets the current path to the binary parent directory")
    {
        filesystem::set_current_path(argv);

        CHECK(std::filesystem::current_path() == dir.path());
    }

    SECTION("throws without argument")
    {
        CHECK_THROWS_AS(filesystem::set_current_path({}), std::out_of_range);
    }

    std::filesystem::current_path(origin);
}

TEST_CASE("filesystem::data_path")
{
    const std::filesystem::path base{ "/srv/app" };

    SECTION("the default data dir is next to the binary")
    {
        CHECK(filesystem::data_path("data", base) == base / "data");
    }

    SECTION("a relative data dir is resolved against the base directory")
    {
        CHECK(filesystem::data_path("store", base) == base / "store");
    }

    SECTION("an absolute data dir is used as-is")
    {
        CHECK(filesystem::data_path("/var/lib/simple-video-cms", base) == std::filesystem::path{ "/var/lib/simple-video-cms" });
    }
}

TEST_CASE("filesystem::logs_path")
{
    CHECK(filesystem::logs_path("/srv/app/data") == std::filesystem::path{ "/srv/app/data/logs" });
}

TEST_CASE("filesystem::create")
{
    const st::TempDir dir;

    SECTION("creates a directory and its parents")
    {
        const std::filesystem::path path{ dir.path() / "data" / "videos" };

        CHECK(filesystem::create(path));
        CHECK(std::filesystem::is_directory(path));
    }

    SECTION("succeeds on an existing directory")
    {
        const std::filesystem::path path{ dir.path() / "data" };
        std::filesystem::create_directories(path);

        CHECK(filesystem::create(path));
    }

    SECTION("fails when a parent is a regular file")
    {
        filesystem::write_file(dir.path() / "file", "content");

        CHECK_FALSE(filesystem::create(dir.path() / "file" / "sub"));
    }
}

TEST_CASE("filesystem::remove")
{
    const st::TempDir dir;

    SECTION("removes a file")
    {
        const std::filesystem::path path{ dir.path() / "file" };
        filesystem::write_file(path, "content");

        CHECK(filesystem::remove(path));
        CHECK_FALSE(std::filesystem::exists(path));
    }

    SECTION("removes an empty directory")
    {
        const std::filesystem::path path{ dir.path() / "data" };
        std::filesystem::create_directories(path);

        CHECK(filesystem::remove(path));
        CHECK_FALSE(std::filesystem::exists(path));
    }

    SECTION("succeeds on a missing path")
    {
        CHECK(filesystem::remove(dir.path() / "missing"));
    }

    SECTION("fails on a non empty directory")
    {
        const std::filesystem::path path{ dir.path() / "data" };
        std::filesystem::create_directories(path);
        filesystem::write_file(path / "file", "content");

        CHECK_FALSE(filesystem::remove(path));
    }
}

TEST_CASE("filesystem::remove_directory")
{
    const st::TempDir dir;

    SECTION("removes a directory and its content")
    {
        const std::filesystem::path path{ dir.path() / "data" };
        std::filesystem::create_directories(path / "videos");
        filesystem::write_file(path / "videos" / "file", "content");

        CHECK(filesystem::remove_directory(path));
        CHECK_FALSE(std::filesystem::exists(path));
    }

    SECTION("succeeds on a missing path")
    {
        CHECK(filesystem::remove_directory(dir.path() / "missing"));
    }
}

TEST_CASE("filesystem::file_size")
{
    const st::TempDir dir;
    const std::filesystem::path path{ dir.path() / "file" };
    filesystem::write_file(path, "0123456789");

    SECTION("returns the size of the file")
    {
        CHECK(filesystem::file_size(path) == 10);
    }

    SECTION("returns -1 for a missing file")
    {
        CHECK(filesystem::file_size(dir.path() / "missing") == -1);
    }
}

TEST_CASE("filesystem::read_file")
{
    const st::TempDir dir;
    const std::filesystem::path path{ dir.path() / "file" };
    filesystem::write_file(path, "0123456789");

    SECTION("reads the whole file")
    {
        CHECK(filesystem::read_file(path) == "0123456789");
    }

    SECTION("returns empty for a missing file")
    {
        CHECK(filesystem::read_file(dir.path() / "missing").empty());
    }

    SECTION("reads a slice from an offset")
    {
        CHECK(filesystem::read_file(path, 2, 3) == "234");
    }

    SECTION("truncates the slice past the end")
    {
        CHECK(filesystem::read_file(path, 8, 10) == "89");
    }

    SECTION("returns empty from an offset past the end")
    {
        CHECK(filesystem::read_file(path, 20, 3).empty());
    }

    SECTION("returns empty for a missing file")
    {
        CHECK(filesystem::read_file(dir.path() / "missing", 0, 3).empty());
    }
}

TEST_CASE("filesystem::write_file")
{
    const st::TempDir dir;
    const std::filesystem::path path{ dir.path() / "file" };

    SECTION("writes the content")
    {
        filesystem::write_file(path, "content");

        CHECK(file_content(path) == "content");
    }

    SECTION("truncates an existing file")
    {
        filesystem::write_file(path, "longer content");
        filesystem::write_file(path, "short");

        CHECK(file_content(path) == "short");
    }
}
