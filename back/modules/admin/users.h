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
    void admin_user_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_user(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_add_user(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_update_user(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_deactivate_user(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_reset_user_password(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_delete_user(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);

    // Route registration, assembled in server.cpp
    void users_routes(httplib::Server& server, Session& session, const Database& db);
}
