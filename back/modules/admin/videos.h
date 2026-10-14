#pragma once

namespace httplib
{
    class Server;
    struct Request;
    struct Response;
}

class Database;
class Session;

namespace server
{
    // Handlers
    void admin_video_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_add_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_update_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_delete_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_download_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);

    // Route registration, assembled in server.cpp
    void videos_routes(httplib::Server& server, Session& session, const Database& db);
}
