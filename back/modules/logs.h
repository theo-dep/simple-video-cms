#pragma once

namespace httplib
{
    class Server;
    struct Request;
    struct Response;
}

namespace logging
{
    class Logger;
}

namespace server
{
    // Handler
    void logs(const httplib::Request& req, httplib::Response& res, logging::Logger& logger);

    // Route registration, assembled in server.cpp
    void logs_routes(httplib::Server& server, logging::Logger& logger);
}
