#include "logs.h"

#include <logging.h>

#include <servercommon.h>

#include <httplib.h>
#include <nlohmann/json.hpp>

#include <format>
#include <string>

void server::logs(const httplib::Request& req, httplib::Response& res, logging::Logger& logger)
{
    const nlohmann::json json = nlohmann::json::parse(req.body);
    if (!json.is_array()) {
        res.status = httplib::StatusCode::BadRequest_400;
        return;
    }

    for (const auto& log_entry : json) {
        const std::string level{ log_entry.value("level", "log") };
        const std::string message{ log_entry.value("message", "") };
        const std::string timestamp{ log_entry.value("timestamp", "") };
        const std::string host{ log_entry.value("host", "?") };
        const std::string user_agent{ log_entry.value("userAgent", "?") };
        const std::string path{ log_entry.value("path", "/") };

        std::string log_message{ std::format("{} - {} - {} - {} - {} - {}", level, timestamp, host, path, message, user_agent) };
        if (level == "error") {
            const std::string function{ log_entry.value("function", "anonymous_function") };
            const std::string file{ log_entry.value("file", "?") };
            const int line{ log_entry.value("line", 0) };
            log_message += std::format(" - {} ({}:{})", function, file, line);
        }

        // one single << call per line: each operator<< takes the lock separately,
        // chaining them would let concurrent requests interleave their lines
        logger << log_message + '\n';
    }
}

void server::logs_routes(httplib::Server& server, logging::Logger& logger)
{
    server
        .Post("/api/logs", sc::serve(logs, std::ref(logger)));
}
