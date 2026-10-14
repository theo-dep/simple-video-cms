#include "admin_api_env.h"
#include "database_seeding.h"
#include "request_builders.h"

#include <database.h>
#include <modules/video_user.h>
#include <videosession.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

#include <chrono>

static std::string video_page_url(int video_id)
{
    return "https://video.example.com/video/" + std::to_string(video_id);
}

TEST_CASE("server::has_video_right")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };

    const st::TestUser outsider{ st::add_user(db, "outsider") };
    const int public_video_id{ st::add_video(db, "Public video") };
    const int restricted_video_id{ st::add_video(db, "Restricted video") };
    REQUIRE(db.add_video_user_rights(restricted_video_id, { outsider.id }));

    auto request = [&session](int video_id, int user_id) {
        httplib::Request req;
        st::authenticate(req, session, user_id);
        st::set_path_param(req, "video_id", std::to_string(video_id));
        return req;
    };

    SECTION("anonymous users can access public videos only")
    {
        httplib::Request public_req;
        st::set_path_param(public_req, "video_id", std::to_string(public_video_id));
        REQUIRE(server::has_video_right(public_req, session, db));

        httplib::Request restricted_req;
        st::set_path_param(restricted_req, "video_id", std::to_string(restricted_video_id));
        REQUIRE_FALSE(server::has_video_right(restricted_req, session, db));
    }

    SECTION("users can access the videos they have a right on")
    {
        REQUIRE(server::has_video_right(request(restricted_video_id, outsider.id), session, db));
        REQUIRE_FALSE(server::has_video_right(request(restricted_video_id, env.user.id), session, db));
    }

    SECTION("admins can access every video")
    {
        REQUIRE(server::has_video_right(request(restricted_video_id, env.admin.id), session, db));
    }
}

TEST_CASE("server::request_from_video")
{
    SECTION("accepts the referer of the video page")
    {
        httplib::Request req;
        st::set_header(req, "Referer", "https://video.example.com/video/5");
        REQUIRE(server::request_from_video(req, 5));
    }

    SECTION("rejects any other referer")
    {
        httplib::Request req;
        st::set_header(req, "Referer", "https://video.example.com/video/6");
        REQUIRE_FALSE(server::request_from_video(req, 5));

        httplib::Request no_referer_req;
        REQUIRE_FALSE(server::request_from_video(no_referer_req, 5));
    }
}

TEST_CASE("server::request_from_sw")
{
    httplib::Request req;
    st::set_header(req, "Referer", "https://video.example.com/sw.js");
    REQUIRE(server::request_from_sw(req));

    httplib::Request no_referer_req;
    REQUIRE_FALSE(server::request_from_sw(no_referer_req));
}

TEST_CASE("server::playlist_with_session")
{
    SECTION("appends the session to each segment uri")
    {
        const std::string playlist{ "#EXTM3U\n#EXT-X-VERSION:3\nseg_000.ts\nseg_001.ts" };
        REQUIRE(server::playlist_with_session(playlist, "abc") ==
                "#EXTM3U\n#EXT-X-VERSION:3\nseg_000.ts?session=abc\nseg_001.ts?session=abc");
    }

    SECTION("keeps the playlist unchanged without session")
    {
        const std::string playlist{ "#EXTM3U\nseg_000.ts" };
        REQUIRE(server::playlist_with_session(playlist, "") == playlist);
    }

    SECTION("handles a last line without trailing newline")
    {
        REQUIRE(server::playlist_with_session("seg_000.ts", "abc") == "seg_000.ts?session=abc");
    }
}

TEST_CASE("server::bookmark")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };
    const int video_id{ st::add_video(db, "Video") };

    auto request = [&session, &env, video_id](bool bookmarked) {
        httplib::Request req;
        st::authenticate(req, session, env.user.id);
        st::set_path_param(req, "video_id", std::to_string(video_id));
        st::set_param(req, "bookmarked", bookmarked ? "true" : "false");
        return req;
    };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(video_id));
        st::set_param(req, "bookmarked", "true");
        httplib::Response res;
        server::bookmark(req, res, session, db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
        REQUIRE_FALSE(db.bookmarked(env.user.id, video_id));
    }

    SECTION("stores and removes the bookmark flag")
    {
        httplib::Response store_res;
        server::bookmark(request(true), store_res, session, db);
        REQUIRE(store_res.status == httplib::StatusCode::OK_200);
        REQUIRE(db.bookmarked(env.user.id, video_id));

        httplib::Response remove_res;
        server::bookmark(request(false), remove_res, session, db);
        REQUIRE(remove_res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(db.bookmarked(env.user.id, video_id));
    }

    SECTION("returns 500 when the bookmark state does not change")
    {
        REQUIRE(db.set_bookmark(env.user.id, video_id, true));

        httplib::Response res;
        server::bookmark(request(true), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}

TEST_CASE("server::video_playlist")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };
    VideoSession video_session;

    const int video_id{ st::add_video(db, "Video") };
    const std::string video_id_str{ std::to_string(video_id) };
    const std::string playlist{ "#EXTM3U\nseg_000.ts\nseg_001.ts" };
    env.files().write_file(db.hls_video_path(video_id) / (Database::hls_video_name(video_id) + ".m3u8"), playlist);

    auto request = [&](const std::string& video_session_id, const char* referer = nullptr, int requested_video_id = -1) {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(requested_video_id == -1 ? video_id : requested_video_id));
        if (!video_session_id.empty()) {
            st::set_param(req, "session", video_session_id);
        }
        if (referer != nullptr) {
            st::set_header(req, "Referer", referer);
        }
        return req;
    };

    SECTION("returns 401 for an unauthorized video")
    {
        const st::TestUser outsider{ st::add_user(db, "outsider") };
        const int restricted_video_id{ st::add_video(db, "Restricted video") };
        REQUIRE(db.add_video_user_rights(restricted_video_id, { outsider.id }));

        httplib::Response res;
        server::video_playlist(request("", video_page_url(restricted_video_id).c_str(), restricted_video_id), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 403 without a video or sw referer")
    {
        const std::string video_session_id{ video_session.add_session(video_id_str) };

        httplib::Response res;
        server::video_playlist(request(video_session_id), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Forbidden_403);
    }

    SECTION("serves the playlist with the video session from the video page")
    {
        const std::string video_session_id{ video_session.add_session(video_id_str) };

        httplib::Response res;
        server::video_playlist(request(video_session_id, video_page_url(video_id).c_str()), res, session, db, video_session);

        REQUIRE(res.status == -1);
        REQUIRE(res.body.contains("seg_000.ts?session=" + video_session_id));
        REQUIRE(res.body.contains("seg_001.ts?session=" + video_session_id));
        REQUIRE(res.get_header_value("Content-Type") == "application/vnd.apple.mpegurl");
    }

    SECTION("serves the playlist from the service worker")
    {
        const std::string video_session_id{ video_session.add_session(video_id_str) };

        httplib::Response res;
        server::video_playlist(request(video_session_id, "https://video.example.com/sw.js"), res, session, db, video_session);

        REQUIRE(res.status == -1);
    }

    SECTION("returns 404 for a video without playlist")
    {
        const int playlist_less_video_id{ st::add_video(db, "Playlist-less video") };
        const std::string playlist_less_session{ video_session.add_session(std::to_string(playlist_less_video_id)) };

        httplib::Response res;
        server::video_playlist(request(playlist_less_session, video_page_url(playlist_less_video_id).c_str(), playlist_less_video_id), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("returns 400 without a session param")
    {
        httplib::Response res;
        server::video_playlist(request("", video_page_url(video_id).c_str()), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 401 for an unknown video session")
    {
        httplib::Response res;
        server::video_playlist(request("wrong-session", video_page_url(video_id).c_str()), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for an empty session param")
    {
        httplib::Request req{ request("", video_page_url(video_id).c_str()) };
        st::set_param(req, "session", "");
        httplib::Response res;
        server::video_playlist(req, res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::thumbnail")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    const int video_id{ st::add_video(db, "Video") };

    auto request = [video_id] {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(video_id));
        return req;
    };

    SECTION("returns 404 for a video without thumbnail")
    {
        httplib::Response res;
        server::thumbnail(request(), res, db);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("serves the thumbnail")
    {
        env.files().write_file(std::filesystem::path{ "thumbnails" } / std::to_string(video_id), "jpeg-content");

        httplib::Response res;
        server::thumbnail(request(), res, db);

        REQUIRE(res.status == -1);
        REQUIRE(res.body == "jpeg-content");
        REQUIRE(res.get_header_value("Content-Type") == "image/jpeg");
    }
}

TEST_CASE("server::video_segment")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };
    VideoSession video_session;

    const int video_id{ st::add_video(db, "Video") };
    const std::string video_id_str{ std::to_string(video_id) };
    env.files().write_file(db.hls_video_path(video_id) / "seg_000.ts", "segment-0");

    auto request = [&](const std::string& segment, const std::string& video_session_id, const char* referer = nullptr) {
        httplib::Request req;
        st::set_path_param(req, "video_id", video_id_str);
        st::set_path_param(req, "segment", segment);
        if (!video_session_id.empty()) {
            st::set_param(req, "session", video_session_id);
        }
        st::set_header(req, "Referer", referer != nullptr ? referer : video_page_url(video_id));
        return req;
    };

    SECTION("serves a segment of a valid session")
    {
        const std::string video_session_id{ video_session.add_session(video_id_str) };

        httplib::Response res;
        server::video_segment(request("seg_000.ts", video_session_id), res, session, db, video_session);

        REQUIRE(res.status == -1);
        REQUIRE(res.body == "segment-0");
        REQUIRE(res.get_header_value("Content-Type") == "video/mp2t");
    }

    SECTION("returns 401 for an invalid video session")
    {
        httplib::Response res;
        server::video_segment(request("seg_000.ts", "wrong-session"), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 403 without a video or sw referer")
    {
        const std::string video_session_id{ video_session.add_session(video_id_str) };

        httplib::Response res;
        server::video_segment(request("seg_000.ts", video_session_id, "https://elsewhere.com/page"), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Forbidden_403);
    }

    SECTION("returns 403 for a ranged request: a player never sends Range on a segment")
    {
        const std::string video_session_id{ video_session.add_session(video_id_str) };

        httplib::Request req{ request("seg_000.ts", video_session_id) };
        st::set_header(req, "Range", "bytes=0-1");
        httplib::Response res;
        server::video_segment(req, res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Forbidden_403);
    }

    SECTION("returns 400 without a session param")
    {
        httplib::Response res;
        server::video_segment(request("seg_000.ts", ""), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 404 for an unknown segment")
    {
        const std::string video_session_id{ video_session.add_session(video_id_str) };

        httplib::Response res;
        server::video_segment(request("seg_999.ts", video_session_id), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }
}

TEST_CASE("server::add_video_session")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };
    VideoSession video_session;

    const int video_id{ st::add_video(db, "Video") };
    const std::string video_id_str{ std::to_string(video_id) };

    auto request = [&video_id_str](const char* referer = nullptr) {
        httplib::Request req;
        st::set_path_param(req, "video_id", video_id_str);
        if (referer != nullptr) {
            st::set_header(req, "Referer", referer);
        }
        return req;
    };

    SECTION("returns 403 without a video or sw referer")
    {
        httplib::Response res;
        server::add_video_session(request(), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Forbidden_403);
    }

    SECTION("creates a session usable to fetch segments")
    {
        httplib::Response res;
        server::add_video_session(request(video_page_url(video_id).c_str()), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        const std::string video_session_id{ nlohmann::json::parse(res.body).at("session").get<std::string>() };
        REQUIRE_FALSE(video_session_id.empty());
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_000.ts"));
    }
}

TEST_CASE("server::start_video_session")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };
    VideoSession video_session;

    const int video_id{ st::add_video(db, "Video") };
    const std::string video_id_str{ std::to_string(video_id) };

    auto request = [&video_id_str](const std::string& video_session_id, const std::string& referer) {
        httplib::Request req;
        st::set_path_param(req, "video_id", video_id_str);
        if (!video_session_id.empty()) {
            st::set_param(req, "session", video_session_id);
        }
        st::set_header(req, "Referer", referer);
        return req;
    };

    SECTION("returns 403 without a video or sw referer")
    {
        httplib::Response res;
        server::start_video_session(request(video_session.add_session(video_id_str), ""), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Forbidden_403);
    }

    SECTION("returns 400 without a session param")
    {
        httplib::Response res;
        server::start_video_session(request("", video_page_url(video_id)), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 401 for an empty session param")
    {
        httplib::Request req{ request("", video_page_url(video_id)) };
        st::set_param(req, "session", "");
        httplib::Response res;
        server::start_video_session(req, res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("started sessions tolerate segment jumps")
    {
        const std::string video_session_id{ video_session.add_session(video_id_str) };

        httplib::Response res;
        server::start_video_session(request(video_session_id, video_page_url(video_id)), res, session, db, video_session);
        REQUIRE(res.status == httplib::StatusCode::OK_200);

        // jumps are allowed while the sink counter is not exhausted
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_000.ts"));
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_010.ts"));
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_020.ts"));
        REQUIRE_FALSE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_030.ts"));
    }
}

TEST_CASE("server::reset_video_session")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };
    VideoSession video_session;

    const int video_id{ st::add_video(db, "Video") };
    const std::string video_id_str{ std::to_string(video_id) };

    auto request = [&video_id_str](const std::string& video_session_id, const std::string& referer) {
        httplib::Request req;
        st::set_path_param(req, "video_id", video_id_str);
        if (!video_session_id.empty()) {
            st::set_param(req, "session", video_session_id);
        }
        st::set_header(req, "Referer", referer);
        return req;
    };

    SECTION("returns 403 for a sw referer: only the video page can reset")
    {
        httplib::Response res;
        server::reset_video_session(request(video_session.add_session(video_id_str), "https://video.example.com/sw.js"), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Forbidden_403);
    }

    SECTION("returns 400 without a session param")
    {
        httplib::Response res;
        server::reset_video_session(request("", video_page_url(video_id).c_str()), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 401 for an empty session param")
    {
        httplib::Request req{ request("", video_page_url(video_id).c_str()) };
        st::set_param(req, "session", "");
        httplib::Response res;
        server::reset_video_session(req, res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("resets the jump counter of a started session")
    {
        const std::string video_session_id{ video_session.add_session(video_id_str) };

        httplib::Response start_res;
        server::start_video_session(request(video_session_id, video_page_url(video_id)), start_res, session, db, video_session);
        REQUIRE(start_res.status == httplib::StatusCode::OK_200);

        // one jump consumes one unit of the sink counter
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_000.ts"));
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_010.ts"));

        httplib::Response res;
        server::reset_video_session(request(video_session_id, video_page_url(video_id).c_str()), res, session, db, video_session);
        REQUIRE(res.status == httplib::StatusCode::OK_200);

        // the sink counter and the last segment are reset: the same jump
        // budget as a fresh started session is available again
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_020.ts"));
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_030.ts"));
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_040.ts"));
        REQUIRE_FALSE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_050.ts"));
    }
}

TEST_CASE("server::clear_video_session")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };
    VideoSession video_session;

    const int video_id{ st::add_video(db, "Video") };
    const std::string video_id_str{ std::to_string(video_id) };

    auto request = [&video_id_str](const std::string& video_session_id) {
        httplib::Request req;
        st::set_path_param(req, "video_id", video_id_str);
        if (!video_session_id.empty()) {
            st::set_param(req, "session", video_session_id);
        }
        return req;
    };

    SECTION("returns 400 without a session param")
    {
        httplib::Response res;
        server::clear_video_session(request(""), res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 401 for an empty session param")
    {
        httplib::Request req{ request("") };
        st::set_param(req, "session", "");
        httplib::Response res;
        server::clear_video_session(req, res, session, db, video_session);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("invalidates the video session, without referer check")
    {
        const std::string video_session_id{ video_session.add_session(video_id_str) };
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_000.ts"));

        // this request is sent when leaving the video page: no referer
        httplib::Response res;
        server::clear_video_session(request(video_session_id), res, session, db, video_session);
        REQUIRE(res.status == httplib::StatusCode::OK_200);

        REQUIRE_FALSE(video_session.validate_segment_access(video_session_id, video_id_str, "seg_000.ts"));
    }
}

TEST_CASE("server::video_user full session flow")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };
    VideoSession video_session;

    const int video_id{ st::add_video(db, "Video") };
    const std::string video_id_str{ std::to_string(video_id) };
    const std::string playlist{ "#EXTM3U\nseg_000.ts\nseg_001.ts" };
    env.files().write_file(db.hls_video_path(video_id) / (Database::hls_video_name(video_id) + ".m3u8"), playlist);
    env.files().write_file(db.hls_video_path(video_id) / "seg_000.ts", "segment-0");
    env.files().write_file(db.hls_video_path(video_id) / "seg_001.ts", "segment-1");

    auto request = [&](const std::string& video_session_id, const std::string& segment = "") {
        httplib::Request req;
        st::set_path_param(req, "video_id", video_id_str);
        if (!segment.empty()) {
            st::set_path_param(req, "segment", segment);
        }
        st::set_param(req, "session", video_session_id);
        st::set_header(req, "Referer", video_page_url(video_id));
        return req;
    };

    SECTION("add, playlist, segment, clear")
    {
        httplib::Request add_req;
        st::set_path_param(add_req, "video_id", video_id_str);
        st::set_header(add_req, "Referer", video_page_url(video_id));
        httplib::Response add_res;
        server::add_video_session(add_req, add_res, session, db, video_session);
        REQUIRE(add_res.status == httplib::StatusCode::OK_200);
        const std::string video_session_id{ nlohmann::json::parse(add_res.body).at("session").get<std::string>() };

        httplib::Response playlist_res;
        server::video_playlist(request(video_session_id), playlist_res, session, db, video_session);
        REQUIRE(playlist_res.status == -1);
        REQUIRE(playlist_res.body.contains("seg_000.ts?session=" + video_session_id));

        httplib::Response segment_res;
        server::video_segment(request(video_session_id, "seg_000.ts"), segment_res, session, db, video_session);
        REQUIRE(segment_res.status == -1);
        REQUIRE(segment_res.body == "segment-0");

        httplib::Response clear_res;
        server::clear_video_session(request(video_session_id), clear_res, session, db, video_session);
        REQUIRE(clear_res.status == httplib::StatusCode::OK_200);

        httplib::Response cleared_res;
        server::video_segment(request(video_session_id, "seg_001.ts"), cleared_res, session, db, video_session);
        REQUIRE(cleared_res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("expired sessions are rejected like unknown ones")
    {
        std::chrono::system_clock::time_point now{ std::chrono::seconds{ 0 } };
        VideoSession expiring_video_session{ [&now] { return now; } };

        httplib::Request add_req;
        st::set_path_param(add_req, "video_id", video_id_str);
        st::set_header(add_req, "Referer", video_page_url(video_id));
        httplib::Response add_res;
        server::add_video_session(add_req, add_res, session, db, expiring_video_session);
        const std::string video_session_id{ nlohmann::json::parse(add_res.body).at("session").get<std::string>() };

        now += std::chrono::seconds{ 61 };

        // the real VideoSession only rejects an expired session when a
        // segment is fetched: the playlist route checks the session key
        // existence, not the expiry (the segments stay protected)
        httplib::Response segment_res;
        server::video_segment(request(video_session_id, "seg_000.ts"), segment_res, session, db, expiring_video_session);
        REQUIRE(segment_res.status == httplib::StatusCode::Unauthorized_401);
    }
}
