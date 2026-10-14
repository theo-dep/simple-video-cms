#include "fake_file_store.h"

namespace st
{
    bool FakeFileStore::create(const std::filesystem::path& path) const
    {
        if (create_failures.erase(path) > 0) {
            return false;
        }
        _directories.insert(path);
        return true;
    }

    bool FakeFileStore::remove(const std::filesystem::path& path) const
    {
        if (remove_failures.erase(path) > 0) {
            return false;
        }
        // true when the file does not exist, like filesystem::remove
        _files.erase(path);
        return true;
    }

    bool FakeFileStore::remove_directory(const std::filesystem::path& path) const
    {
        if (remove_directory_failures.erase(path) > 0) {
            return false;
        }
        // erase the directory and every file under it, like filesystem::remove_directory
        _directories.erase(path);
        const std::string prefix{ (path / "").string() };
        std::erase_if(_files, [&prefix](const auto& file) {
            return file.first.string().starts_with(prefix);
        });
        return true;
    }

    int FakeFileStore::file_size(const std::filesystem::path& path) const
    {
        const auto file{ _files.find(path) };
        return file != _files.end() ? static_cast<int>(file->second.size()) : -1;
    }

    std::string FakeFileStore::read_file(const std::filesystem::path& path, std::size_t offset, std::size_t length) const
    {
        const auto file{ _files.find(path) };
        if (file == _files.end() || offset >= file->second.size()) {
            return {};
        }
        return file->second.substr(offset, length);
    }

    std::string FakeFileStore::read_file(const std::filesystem::path& path) const
    {
        const auto file{ _files.find(path) };
        return file != _files.end() ? file->second : std::string{};
    }

    void FakeFileStore::write_file(const std::filesystem::path& path, const std::string& content) const
    {
        _files.insert_or_assign(path, content);
    }

    bool FakeFileStore::contains_file(const std::filesystem::path& path) const
    {
        return _files.contains(path);
    }

    bool FakeFileStore::contains_directory(const std::filesystem::path& path) const
    {
        return _directories.contains(path);
    }

    std::string FakeFileStore::content(const std::filesystem::path& path) const
    {
        const auto file{ _files.find(path) };
        return file != _files.end() ? file->second : std::string{};
    }
}
