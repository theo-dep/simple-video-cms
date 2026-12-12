#include "admin_api_env.h"
#include "database_seeding.h"
#include "front_bundle.h"
#include "request_builders.h"

#include <database.h>
#include <filesystem.h>
#include <modules/admin/stats.h>
#include <modules/admin/tags.h>
#include <modules/auth.h>
#include <modules/front.h>
#include <modules/video_user.h>
#include <session.h>
#include <videosession.h>

#include <catch2/catch_test_macros.hpp>
#include <httplib.h>
#include <nlohmann/json.hpp>

#include <chrono>
#include <string>
#include <thread>

// Integration test of the route wiring: the real *_routes() registrations
// mounted on a live httplib server backed by the in-memory Database, the
// real Session and VideoSession, exercised through a real HTTP client.
TEST_CASE("server::routes wiring")
{
    st::AdminApiEnv env;
    st::TestBundle bundle;
    VideoSession video_session;

    const int video_id{ st::add_video(env.db(), "Video") };
    env.files().write_file(env.db().hls_video_path(video_id) / (Database::hls_video_name(video_id) + ".m3u8"), "#EXTM3U\nseg_000.ts\n");
    env.files().write_file(env.db().hls_video_path(video_id) / "seg_000.ts", "segment-0");
    const std::filesystem::path sw_path{ bundle.dir() / "sw.js" };
    filesystem::write_file(sw_path, "self.addEventListener('install');");

    // session persistence wired like server.cpp: login writes the session row
    env.session().add_insert_function([&db = env.db()](const std::string& session_id, int user_id, const std::string& creation_date, const std::string& max_age_time) {
        db.add_session(session_id, user_id, creation_date, max_age_time);
    });

    httplib::Server server;
    server::front_routes(server, bundle.bundle(), sw_path, env.db());
    server::auth_routes(server, env.session(), env.db());
    server::video_user_routes(server, env.session(), env.db(), video_session);
    server::stats_routes(server, env.session(), env.db());
    server::tags_routes(server, env.session(), env.db());

    const int port{ server.bind_to_any_port("127.0.0.1") };
    REQUIRE(port > 0);
    std::thread server_thread([&server] { std::ignore = server.listen_after_bind(); });

    httplib::Client client("127.0.0.1", port);
    client.set_connection_timeout(std::chrono::seconds(5));
    client.set_read_timeout(std::chrono::seconds(5));

    const std::string video_url{ "https://video.example.com/video/" + std::to_string(video_id) };

    SECTION("an anonymous user refreshes the public videos")
    {
        const httplib::Result result{ client.Get("/api/refresh") };
        REQUIRE(result);
        REQUIRE(result->status == httplib::StatusCode::OK_200);

        const nlohmann::json connected_user = nlohmann::json::parse(result->body);
        REQUIRE(connected_user.at("id") == 0);
        REQUIRE(connected_user.at("videos").size() == 1);
        REQUIRE(connected_user.at("videos").at(0).at("title") == "Video");
    }

    SECTION("an admin logs in and reaches the admin routes")
    {
        std::ignore = st::add_admin(env.db(), "boss", "boss-password");

        const httplib::Params login_params{ { "username", "boss" }, { "password", "boss-password" } };
        const httplib::Result login{ client.Post("/api/login", login_params) };
        REQUIRE(login);
        REQUIRE(login->status == httplib::StatusCode::OK_200);

        const std::string session_id{ Session::extract_session_id_from_cookie(login->get_header_value("Set-Cookie")) };
        REQUIRE_FALSE(session_id.empty());
        // the login wrote the session row through the insert function
        REQUIRE(env.db().session(session_id).has_value());

        const httplib::Headers cookie{ { "Cookie", st::cookie_header(session_id) } };
        const httplib::Result stats{ client.Get("/api/admin/stats", cookie) };
        REQUIRE(stats);
        REQUIRE(stats->status == httplib::StatusCode::OK_200);
        const nlohmann::json counts = nlohmann::json::parse(stats->body);
        REQUIRE(counts.at("userCount") == 3);

        const httplib::Result tags{ client.Get("/api/admin/tag-list", cookie) };
        REQUIRE(tags);
        REQUIRE(tags->status == httplib::StatusCode::OK_200);
    }

    SECTION("the video session flow serves the playlist and a segment")
    {
        client.set_default_headers({ { "Referer", video_url } });

        const std::string add_session_path{ "/api/add-video-session/" + std::to_string(video_id) };
        const httplib::Result add_session{ client.Post(add_session_path, httplib::Params{}) };
        REQUIRE(add_session);
        REQUIRE(add_session->status == httplib::StatusCode::OK_200);
        const std::string video_session_id{ nlohmann::json::parse(add_session->body).at("session").get<std::string>() };
        REQUIRE_FALSE(video_session_id.empty());

        const std::string playlist_path{ "/api/video/" + std::to_string(video_id) + "/playlist?session=" + video_session_id };
        const httplib::Result playlist{ client.Get(playlist_path) };
        REQUIRE(playlist);
        REQUIRE(playlist->status == httplib::StatusCode::OK_200);
        REQUIRE(playlist->body.contains("seg_000.ts?session=" + video_session_id));

        const std::string segment_path{ "/api/video/" + std::to_string(video_id) + "/seg_000.ts?session=" + video_session_id };
        const httplib::Result segment{ client.Get(segment_path) };
        REQUIRE(segment);
        REQUIRE(segment->status == httplib::StatusCode::OK_200);
        REQUIRE(segment->body == "segment-0");
    }

    server.stop();
    server_thread.join();
}
