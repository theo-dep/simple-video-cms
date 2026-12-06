#pragma once

namespace httplib
{
    class Server;
    struct Request;
    struct Response;
}

class Database;

#include <filesystem>
#include <map>
#include <string>

#ifdef _DEBUG
#include <mutex>
#endif

namespace server
{
    struct StaticFile
    {
        std::string path;
        std::string cache_control;
    };

    // The artifacts of the front bundle (static file map, manifest and index),
    // computed from the bundle directory. In release builds the members computed
    // at construction are immutable for the whole process life (the instance
    // lives in server.cpp): the accessors return const references, no lock and
    // no per-request copy. In debug builds the reads recompute on every call to
    // allow the dev reload of the bundle; the accessors then return copies and
    // lock _mutex, because request threads call them concurrently and the debug
    // re-scan must never race with a reader (heap corruption under parallel
    // static requests).
    class FrontBundle
    {
    public:
        explicit FrontBundle(std::filesystem::path bundle_dir);

#ifdef _DEBUG
        [[nodiscard]] std::map<std::string, StaticFile> files() const;
        [[nodiscard]] std::string manifest() const;
        [[nodiscard]] std::string index() const;
#else
        [[nodiscard]] const std::map<std::string, StaticFile>& files() const;
        [[nodiscard]] const std::string& manifest() const;
        [[nodiscard]] const std::string& index() const;
#endif

    private:
        [[nodiscard]] std::map<std::string, StaticFile> scan_files() const;
        [[nodiscard]] std::string read_manifest() const;
        [[nodiscard]] std::string read_index() const;

        const std::filesystem::path _bundle_dir;
#ifdef _DEBUG
        mutable std::mutex _mutex;
        mutable std::map<std::string, StaticFile> _files;
        mutable std::string _manifest;
        mutable std::string _index;
#else
        const std::map<std::string, StaticFile> _files;
        const std::string _manifest;
        const std::string _index;
#endif
    };

    // Handlers
    void video(const httplib::Request& req, httplib::Response& res, const FrontBundle& bundle, const Database& db);
    void static_file(const httplib::Request& req, httplib::Response& res, const FrontBundle& bundle);
    void sw(const httplib::Request& req, httplib::Response& res, const std::filesystem::path& sw_path);
    void index(const httplib::Request& req, httplib::Response& res, const FrontBundle& bundle);
    void manifest(const httplib::Request& req, httplib::Response& res, const FrontBundle& bundle);

    // Route registration, assembled in server.cpp
    void front_routes(httplib::Server& server, const FrontBundle& bundle, const std::filesystem::path& sw_path, const Database& db);

    // Social media bots
    bool is_bot(const std::string& user_agent);

    struct IndexMetaData
    {
        std::string title;
        std::string description;
        std::string image;
        std::string url;
    };

    void serve_index(const httplib::Request& req, httplib::Response& res, const FrontBundle& bundle, const IndexMetaData& metadata);
}
