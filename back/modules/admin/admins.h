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
    void admin_admin_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_admin(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_add_admin(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_update_admin(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);

    // Route registration, assembled in server.cpp
    void admins_routes(httplib::Server& server, Session& session, const Database& db);
}
