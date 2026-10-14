#include <servercommon.h>

#include <catch2/catch_test_macros.hpp>

#include <httplib.h>

#include <cstdlib>
#include <string>

static httplib::Request log_request()
{
    httplib::Request req;
    req.remote_addr = "10.0.0.1";
    req.method = "GET";
    req.path = "/api/video/7";
    req.version = "HTTP/1.1";
    return req;
}

static httplib::Response log_response()
{
    httplib::Response res;
    res.status = httplib::StatusCode::OK_200;
    res.set_header("Content-Length", "1234");
    return res;
}

TEST_CASE("sc::log")
{
    SECTION("formats the request like an NGINX combined access log")
    {
        const std::string line{ sc::log(log_request(), log_response()) };

        // <remote_addr> - <remote_user> [<time_local>] "<request>" <status> <bytes> "<referer>" "<user agent>"
        CHECK(line.starts_with("10.0.0.1 - - ["));
        CHECK(line.ends_with(R"("GET /api/video/7 HTTP/1.1" 200 1234 "-" "-")"));
    }

    SECTION("prefers the X-Forwarded-For header")
    {
        httplib::Request req{ log_request() };
        req.set_header("X-Forwarded-For", "203.0.113.5");

        const std::string line{ sc::log(req, log_response()) };

        CHECK(line.starts_with("203.0.113.5 - - ["));
    }

    SECTION("keeps the given Referer and User-Agent")
    {
        httplib::Request req{ log_request() };
        req.set_header("Referer", "https://video.example.com/video/7");
        req.set_header("User-Agent", "Mozilla/5.0");

        const std::string line{ sc::log(req, log_response()) };

        CHECK(line.ends_with(R"("https://video.example.com/video/7" "Mozilla/5.0")"));
    }
}

TEST_CASE("sc::get_env")
{
    const std::string key{ "SVC_TEST_GET_ENV" };

    SECTION("returns the environment value")
    {
        ::setenv(key.c_str(), "value", 1);

        CHECK(sc::get_env(key, "default") == "value");
    }

    SECTION("returns the default value without the variable")
    {
        ::unsetenv(key.c_str());

        CHECK(sc::get_env(key, "default") == "default");
    }
}
