#pragma once

namespace httplib
{
    class Server;
    struct Request;
    struct Response;
}

class Session;
class Database;

namespace server
{
    // Handlers
    void refresh(const httplib::Request& req, httplib::Response& res, Session& session, const Database& db);
    void login(const httplib::Request& req, httplib::Response& res, Session& session, const Database& db);
    void logout(const httplib::Request& req, httplib::Response& res, Session& session);
    void add_password(const httplib::Request& req, httplib::Response& res, const Database& db);
    void update_username(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void update_password(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);

    // Route registration, assembled in server.cpp
    void auth_routes(httplib::Server& server, Session& session, const Database& db);
}
