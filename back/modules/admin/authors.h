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
    void admin_author_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_add_author(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_update_author(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_delete_author(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);

    // Route registration, assembled in server.cpp
    void authors_routes(httplib::Server& server, Session& session, const Database& db);
}
