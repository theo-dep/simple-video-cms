#pragma once

// IFileStore fake for the database tests: a (path -> content) map and a
// directory set. Paths are opaque keys, nothing touches the disk: with the
// in-memory database URI, Database::base_path() is empty and every key is
// relative ("videos/3", "thumbnails/3", "videos/hls_3/3.m3u8").

#include <database.h>

#include <filesystem>
#include <map>
#include <set>
#include <string>

namespace st
{
    class FakeFileStore final : public IFileStore
    {
    public:
        [[nodiscard]] bool create(const std::filesystem::path& path) const override;
        [[nodiscard]] bool remove(const std::filesystem::path& path) const override;
        [[nodiscard]] bool remove_directory(const std::filesystem::path& path) const override;
        [[nodiscard]] int file_size(const std::filesystem::path& path) const override;
        [[nodiscard]] std::string read_file(const std::filesystem::path& path, std::size_t offset, std::size_t length) const override;
        [[nodiscard]] std::string read_file(const std::filesystem::path& path) const override;
        void write_file(const std::filesystem::path& path, const std::string& content) const override;

        // Test inspection
        [[nodiscard]] bool contains_file(const std::filesystem::path& path) const;
        [[nodiscard]] bool contains_directory(const std::filesystem::path& path) const;
        [[nodiscard]] std::string content(const std::filesystem::path& path) const;

        // Test knobs: the next operation on one of these paths fails, like a
        // broken disk, then the path is removed from the set. Mutable like
        // the virtual disk of the fake behind the all-const interface.
        mutable std::set<std::filesystem::path> create_failures;
        mutable std::set<std::filesystem::path> remove_failures;
        mutable std::set<std::filesystem::path> remove_directory_failures;

    private:
        // The virtual disk of the fake: external state behind the all-const interface,
        // like the real disk behind FileStore
        mutable std::map<std::filesystem::path, std::string> _files;
        mutable std::set<std::filesystem::path> _directories;
    };
}
