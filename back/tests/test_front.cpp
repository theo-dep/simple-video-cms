#include "database_seeding.h"
#include "front_bundle.h"
#include "memory_env.h"
#include "request_builders.h"
#include "temp_dir.h"

#include <database.h>
#include <env.h>
#include <filesystem.h>
#include <modules/front.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

#include <atomic>
#include <thread>
#include <vector>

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
    st::TestBundle bundle;

    SECTION("replaces the env placeholder for normal users")
    {
        httplib::Request req;
        httplib::Response res;
        server::serve_index(req, res, bundle.bundle(), { .title = "t", .description = "d", .image = "/i.png", .url = "/u" });

        REQUIRE_FALSE(res.body.contains("__ENV_PLACEHOLDER__"));
        REQUIRE(res.body.contains(env::website_name));
        REQUIRE(res.get_header_value("Cache-Control") == "no-cache");
        REQUIRE(res.get_header_value("Content-Type") == "text/html");
    }

    SECTION("serves OpenGraph metadata to bots")
    {
        httplib::Request req;
        st::set_header(req, "User-Agent", "Twitterbot/1.0");
        st::set_header(req, "Host", "video.example.com");
        httplib::Response res;
        server::serve_index(req, res, bundle.bundle(), { .title = "My Title", .description = "My Desc", .image = "/api/thumbnail/1", .url = "/video/1" });

        REQUIRE(res.body.contains("og:title"));
        REQUIRE(res.body.contains("My Title"));
        REQUIRE(res.body.contains("og:description"));
#ifdef _DEBUG
        const std::string base_url{ "http://video.example.com" };
#else
        const std::string base_url{ "https://video.example.com" };
#endif
        REQUIRE(res.body.contains(base_url + "/api/thumbnail/1"));
        REQUIRE(res.body.contains(base_url + "/video/1"));
        REQUIRE(res.get_header_value("Cache-Control") == "no-cache");
    }
}

TEST_CASE("server::video")
{
    st::TestBundle bundle;
    st::MemoryEnv env;
    const Database& db{ env.db() };
    const int video_id{ st::add_video(db, "Kata 2026") };

    SECTION("returns 404 for an unknown video")
    {
        httplib::Request req;
        st::set_path_param(req, "id", "999");
        httplib::Response res;
        server::video(req, res, bundle.bundle(), db);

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
        server::video(req, res, bundle.bundle(), db);

        REQUIRE(res.body.contains("og:title"));
        REQUIRE(res.body.contains("Kata 2026"));
        REQUIRE(res.body.contains("Watch Kata 2026 video"));
        REQUIRE(res.body.contains("/api/thumbnail/" + std::to_string(video_id)));
    }

    SECTION("serves the index to normal users")
    {
        httplib::Request req;
        st::set_path_param(req, "id", std::to_string(video_id));
        httplib::Response res;
        server::video(req, res, bundle.bundle(), db);

        REQUIRE_FALSE(res.body.contains("__ENV_PLACEHOLDER__"));
        REQUIRE(res.body.contains(env::website_name));
    }
}

TEST_CASE("server::static_file")
{
    st::TestBundle bundle;

    SECTION("serves hashed bundle files as immutable")
    {
        httplib::Request req;
        req.path = "/main-abcdefgh.js";
        httplib::Response res;
        server::static_file(req, res, bundle.bundle());

        REQUIRE(res.status == -1);
        REQUIRE(res.get_header_value("Cache-Control") == "public, max-age=31536000, immutable");
    }

    SECTION("serves plain bundle files without cache header")
    {
        httplib::Request req;
        req.path = "/app.css";
        httplib::Response res;
        server::static_file(req, res, bundle.bundle());

        REQUIRE(res.status == -1);
        REQUIRE(res.get_header_value("Cache-Control").empty());
    }

    SECTION("returns 404 for a file outside the bundle")
    {
        httplib::Request req;
        req.path = "/missing.js";
        httplib::Response res;
        server::static_file(req, res, bundle.bundle());

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }
}

TEST_CASE("server::FrontBundle")
{
    st::TestBundle bundle;

    SECTION("serves a file written after the construction in debug")
    {
        filesystem::write_file(bundle.dir() / "late.css", "body{}");

        httplib::Request req;
        req.path = "/late.css";
        httplib::Response res;
        server::static_file(req, res, bundle.bundle());

#ifdef _DEBUG
        // debug builds re-read the bundle directory on every call
        REQUIRE(res.status == -1);
#else
        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
#endif
    }
}

// Debug builds re-scan the bundle directory on every accessor call: concurrent requests must not race
// on the shared members (that was a "double free or corruption" under parallel static file requests).
TEST_CASE("server::FrontBundle concurrent accessors")
{
    st::TestBundle bundle;
    constexpr int thread_count{ 8 };
    constexpr int iterations{ 200 };

    std::atomic<int> mismatches{ 0 };
    std::vector<std::thread> threads;
    threads.reserve(thread_count);
    for (int t = 0; t < thread_count; ++t) {
        threads.emplace_back([&bundle, &mismatches] {
            for (int i = 0; i < iterations; ++i) {
                if (bundle.bundle().files().size() < 4 || bundle.bundle().manifest().empty() || bundle.bundle().index().empty()) {
                    ++mismatches;
                }
            }
        });
    }
    for (std::thread& thread : threads) {
        thread.join();
    }

    REQUIRE(mismatches == 0);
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
    st::TestBundle bundle;

    SECTION("serves the index with website metadata to normal users")
    {
        httplib::Request req;
        httplib::Response res;
        server::index(req, res, bundle.bundle());

        REQUIRE_FALSE(res.body.contains("__ENV_PLACEHOLDER__"));
        REQUIRE(res.body.contains(env::website_name));
    }

    SECTION("serves OpenGraph metadata to bots")
    {
        httplib::Request req;
        st::set_header(req, "User-Agent", "Slackbot-LinkExpanding 1.0");
        st::set_header(req, "Host", "video.example.com");
        httplib::Response res;
        server::index(req, res, bundle.bundle());

        REQUIRE(res.body.contains("og:title"));
        REQUIRE(res.body.contains("Welcome to " + env::website_name + " home"));
    }
}

TEST_CASE("server::manifest")
{
    st::TestBundle bundle;

    httplib::Request req;
    httplib::Response res;
    server::manifest(req, res, bundle.bundle());

    SECTION("updates the manifest with the website names")
    {
        const nlohmann::json manifest = nlohmann::json::parse(res.body);
        REQUIRE(manifest.at("name") == env::website_name);
        REQUIRE(manifest.at("short_name") == env::short_website_name);
        REQUIRE(res.get_header_value("Content-Type") == "application/json");
    }
}
