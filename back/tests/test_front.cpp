#include "server_test.hpp"

#include <env.h>
#include <modules/front.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

TEST_CASE("server::is_bot")
{
    SECTION("detects social media bots")
    {
        REQUIRE(server::is_bot("Mozilla/5.0 (compatible; Twitterbot/1.0)"));
        REQUIRE(server::is_bot("facebookexternalhit/1.1"));
        REQUIRE(server::is_bot("WhatsApp/2.19"));
    }

    SECTION("ignores normal user agents")
    {
        REQUIRE_FALSE(server::is_bot("Mozilla/5.0 (X11; Linux x86_64) Firefox/141.0"));
        REQUIRE_FALSE(server::is_bot(""));
    }
}

TEST_CASE("server::serve_index")
{
    const std::filesystem::path& bundle{ st::bundle_dir() };

    SECTION("replaces the env placeholder for normal users")
    {
        httplib::Request req;
        httplib::Response res;
        server::serve_index(req, res, bundle, { .title = "t", .description = "d", .image = "/i.png", .url = "/u" });

        REQUIRE(res.body.find("__ENV_PLACEHOLDER__") == std::string::npos);
        REQUIRE(res.body.find(env::website_name) != std::string::npos);
        REQUIRE(res.get_header_value("Cache-Control") == "no-cache");
        REQUIRE(res.get_header_value("Content-Type") == "text/html");
    }

    SECTION("serves OpenGraph metadata to bots")
    {
        httplib::Request req;
        st::set_header(req, "User-Agent", "Twitterbot/1.0");
        st::set_header(req, "Host", "video.example.com");
        httplib::Response res;
        server::serve_index(req, res, bundle, { .title = "My Title", .description = "My Desc", .image = "/api/thumbnail/1", .url = "/video/1" });

        REQUIRE(res.body.find("og:title") != std::string::npos);
        REQUIRE(res.body.find("My Title") != std::string::npos);
        REQUIRE(res.body.find("og:description") != std::string::npos);
#ifdef _DEBUG
        const std::string base_url{ "http://video.example.com" };
#else
        const std::string base_url{ "https://video.example.com" };
#endif
        REQUIRE(res.body.find(base_url + "/api/thumbnail/1") != std::string::npos);
        REQUIRE(res.body.find(base_url + "/video/1") != std::string::npos);
        REQUIRE(res.get_header_value("Cache-Control") == "no-cache");
    }
}

TEST_CASE("server::video")
{
    st::TestEnv env;
    const int video_id{ st::add_video(env, "Kata 2026") };
    const std::filesystem::path& bundle{ st::bundle_dir() };

    SECTION("returns 404 for an unknown video")
    {
        httplib::Request req;
        st::set_path_param(req, "id", "999");
        httplib::Response res;
        server::video(req, res, bundle, env.db());

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
        REQUIRE(res.body == "Unknown video");
    }

    SECTION("serves OpenGraph metadata to bots")
    {
        httplib::Request req;
        st::set_path_param(req, "id", std::to_string(video_id));
        st::set_header(req, "User-Agent", "Discordbot/2.0");
        st::set_header(req, "Host", "video.example.com");
        httplib::Response res;
        server::video(req, res, bundle, env.db());

        REQUIRE(res.body.find("og:title") != std::string::npos);
        REQUIRE(res.body.find("Kata 2026") != std::string::npos);
        REQUIRE(res.body.find("Watch Kata 2026 video") != std::string::npos);
        REQUIRE(res.body.find("/api/thumbnail/" + std::to_string(video_id)) != std::string::npos);
    }

    SECTION("serves the index to normal users")
    {
        httplib::Request req;
        st::set_path_param(req, "id", std::to_string(video_id));
        httplib::Response res;
        server::video(req, res, bundle, env.db());

        REQUIRE(res.body.find("__ENV_PLACEHOLDER__") == std::string::npos);
        REQUIRE(res.body.find(env::website_name) != std::string::npos);
    }
}

TEST_CASE("server::static_file")
{
    const std::filesystem::path& bundle{ st::bundle_dir() };

    SECTION("serves hashed bundle files as immutable")
    {
        httplib::Request req;
        req.path = "/main-abcdefgh.js";
        httplib::Response res;
        server::static_file(req, res, bundle);

        REQUIRE(res.status == -1);
        REQUIRE(res.get_header_value("Cache-Control") == "public, max-age=31536000, immutable");
    }

    SECTION("serves plain bundle files without cache header")
    {
        httplib::Request req;
        req.path = "/app.css";
        httplib::Response res;
        server::static_file(req, res, bundle);

        REQUIRE(res.status == -1);
        REQUIRE(res.get_header_value("Cache-Control").empty());
    }

    SECTION("returns 404 for a file outside the bundle")
    {
        httplib::Request req;
        req.path = "/missing.js";
        httplib::Response res;
        server::static_file(req, res, bundle);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }
}

TEST_CASE("server::sw")
{
    st::TempDir dir;
    const std::filesystem::path sw_path{ dir.path() / "sw.js" };
    filesystem::write_file(sw_path, "self.addEventListener('install');");

    httplib::Request req;
    httplib::Response res;
    server::sw(req, res, sw_path);

    SECTION("serves the service worker without cache")
    {
        REQUIRE(res.status == -1);
        REQUIRE(res.get_header_value("Cache-Control") == "no-cache");
    }
}

TEST_CASE("server::index")
{
    const std::filesystem::path& bundle{ st::bundle_dir() };

    SECTION("serves the index with website metadata to normal users")
    {
        httplib::Request req;
        httplib::Response res;
        server::index(req, res, bundle);

        REQUIRE(res.body.find("__ENV_PLACEHOLDER__") == std::string::npos);
        REQUIRE(res.body.find(env::website_name) != std::string::npos);
    }

    SECTION("serves OpenGraph metadata to bots")
    {
        httplib::Request req;
        st::set_header(req, "User-Agent", "Slackbot-LinkExpanding 1.0");
        st::set_header(req, "Host", "video.example.com");
        httplib::Response res;
        server::index(req, res, bundle);

        REQUIRE(res.body.find("og:title") != std::string::npos);
        REQUIRE(res.body.find("Welcome to " + env::website_name + " home") != std::string::npos);
    }
}

TEST_CASE("server::manifest")
{
    const std::filesystem::path& bundle{ st::bundle_dir() };

    httplib::Request req;
    httplib::Response res;
    server::manifest(req, res, bundle);

    SECTION("updates the manifest with the website names")
    {
        const nlohmann::json manifest = nlohmann::json::parse(res.body);
        REQUIRE(manifest.at("name") == env::website_name);
        REQUIRE(manifest.at("short_name") == env::short_website_name);
        REQUIRE(res.get_header_value("Content-Type") == "application/json");
    }
}
