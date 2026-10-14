#include "temp_dir.h"

#include <logging.h>
#include <modules/logs.h>

#include <sstream>

#include <catch2/catch_test_macros.hpp>
#include <httplib.h>

namespace
{
    // The front logger mirrors everything it writes to std::clog
    class ClogCapture
    {
    public:
        ClogCapture()
            : _old{ std::clog.rdbuf(_captured.rdbuf()) }
        {
        }

        ~ClogCapture() { std::clog.rdbuf(_old); }

        // prevent copy/move
        ClogCapture(const ClogCapture&) = delete;
        ClogCapture& operator=(const ClogCapture&) = delete;
        ClogCapture(ClogCapture&&) = delete;
        ClogCapture& operator=(ClogCapture&&) = delete;

        [[nodiscard]] std::string content() const { return _captured.str(); }

    private:
        std::stringstream _captured;
        std::streambuf* _old;
    };
}

TEST_CASE("server::logs")
{
    st::TempDir dir;
    logging::Logger logger;
    logger.open(dir.path() / "front.log");

    SECTION("rejects a non array body")
    {
        httplib::Request req;
        req.body = R"({"level":"log"})";
        httplib::Response res;
        server::logs(req, res, logger);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("writes each entry with level, timestamp, host, path, message and user agent")
    {
        httplib::Request req;
        req.body = R"([{"level":"log","message":"hello","timestamp":"2026-10-12T10:00:00Z","host":"client","userAgent":"UA","path":"/video"}])";
        httplib::Response res;

        ClogCapture capture;
        server::logs(req, res, logger);

        REQUIRE(res.status == -1);
        REQUIRE(capture.content().find("log - 2026-10-12T10:00:00Z - client - /video - hello - UA") != std::string::npos);
    }

    SECTION("error entries also contain the function and file location")
    {
        httplib::Request req;
        req.body = R"([{"level":"error","message":"crash","timestamp":"2026-10-12T10:00:00Z","host":"client","userAgent":"UA","path":"/",
                      "function":"error_handler","file":"app.js","line":42}])";
        httplib::Response res;

        ClogCapture capture;
        server::logs(req, res, logger);

        REQUIRE(res.status == -1);
        REQUIRE(capture.content().find("error_handler (app.js:42)") != std::string::npos);
    }

    SECTION("uses fallback values for missing fields")
    {
        httplib::Request req;
        req.body = R"([{}])";
        httplib::Response res;

        ClogCapture capture;
        server::logs(req, res, logger);

        REQUIRE(res.status == -1);
        REQUIRE(capture.content().find("log -  - ? - / -  - ?") != std::string::npos);
    }
}
