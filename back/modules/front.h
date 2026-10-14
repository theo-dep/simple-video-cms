#pragma once

namespace httplib
{
    class Server;
    struct Request;
    struct Response;
}

class Database;

#include <filesystem>
#include <string>

namespace server
{
    // Handlers
    void video(const httplib::Request& req, httplib::Response& res, const std::filesystem::path& bundle_dir, const Database& db);
    void static_file(const httplib::Request& req, httplib::Response& res, const std::filesystem::path& bundle_dir);
    void sw(const httplib::Request& req, httplib::Response& res, const std::filesystem::path& sw_path);
    void index(const httplib::Request& req, httplib::Response& res, const std::filesystem::path& bundle_dir);
    void manifest(const httplib::Request& req, httplib::Response& res, const std::filesystem::path& bundle_dir);

    // Route registration, assembled in server.cpp
    void front_routes(httplib::Server& server, const std::filesystem::path& bundle_dir, const std::filesystem::path& sw_path, const Database& db);

    // Social media bots
    bool is_bot(const std::string& user_agent);

    struct IndexMetaData
    {
        std::string title;
        std::string description;
        std::string image;
        std::string url;
    };

    void serve_index(const httplib::Request& req, httplib::Response& res, const std::filesystem::path& bundle_dir, const IndexMetaData& metadata);
}
