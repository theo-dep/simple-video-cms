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
    void admin_location_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_add_location(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_update_location(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_delete_location(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);

    // Route registration, assembled in server.cpp
    void locations_routes(httplib::Server& server, Session& session, const Database& db);
}
