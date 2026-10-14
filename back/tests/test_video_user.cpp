#include "server_test.hpp"

#include <modules/video_user.h>
#include <videosession.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

namespace
{
    std::string video_page_url(int video_id)
    {
        return "https://video.example.com/video/" + std::to_string(video_id);
    }

    // Fresh environment with a video, its playlist and two segments
    struct VideoFixture
    {
        st::TestEnv env;
        int video_id;

        explicit VideoFixture(const std::string& title)
            : video_id{ st::add_video(env, title) }
        {
            st::write_playlist(env, video_id, "#EXTM3U\nseg_000.ts\nseg_001.ts");
            st::write_segment(env, video_id, "seg_000.ts", "segment-0");
            st::write_segment(env, video_id, "seg_001.ts", "segment-1");
        }
    };

    // Creates a video session through the add_video_session handler and returns its id
    std::string add_video_session(const VideoFixture& fixture, Session& session, VideoSession& video_session)
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        st::set_header(req, "Referer", video_page_url(fixture.video_id));
        httplib::Response res;
        server::add_video_session(req, res, session, fixture.env.db(), video_session);
        REQUIRE(res.status == httplib::StatusCode::OK_200);
        return nlohmann::json::parse(res.body).at("session").get<std::string>();
    }
}

TEST_CASE("server::has_video_right")
{
    st::TestEnv env;
    Session session;
    const int public_video{ st::add_video(env, "Public video") };
    const int restricted_video{ st::add_video(env, "Restricted video") };
    const st::TestUser admin{ st::add_admin(env, "boss", "boss-password") };
    const st::TestUser owner{ st::add_user(env, "owner", "owner-password") };
    const st::TestUser outsider{ st::add_user(env, "outsider", "outsider-password") };
    REQUIRE(env.db().add_video_user_rights(restricted_video, { owner.id }));

    auto request = [&session](int video_id, const st::TestUser& user) {
        httplib::Request req;
        st::authenticate(req, session, user.id);
        st::set_path_param(req, "video_id", std::to_string(video_id));
        return req;
    };

    SECTION("anonymous users can access public videos only")
    {
        httplib::Request public_req;
        st::set_path_param(public_req, "video_id", std::to_string(public_video));
        REQUIRE(server::has_video_right(public_req, session, env.db()));

        httplib::Request restricted_req;
        st::set_path_param(restricted_req, "video_id", std::to_string(restricted_video));
        REQUIRE_FALSE(server::has_video_right(restricted_req, session, env.db()));
    }

    SECTION("users can access the videos they have a right on")
    {
        REQUIRE(server::has_video_right(request(restricted_video, owner), session, env.db()));
        REQUIRE_FALSE(server::has_video_right(request(restricted_video, outsider), session, env.db()));
    }

    SECTION("admins can access every video")
    {
        REQUIRE(server::has_video_right(request(restricted_video, admin), session, env.db()));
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
    st::TestEnv env;
    Session session;
    const int video_id{ st::add_video(env, "Video") };
    const st::TestUser user{ st::add_user(env, "alice", "alice-password") };

    auto request = [&session, &user, video_id](const std::string& bookmarked) {
        httplib::Request req;
        st::authenticate(req, session, user.id);
        st::set_path_param(req, "video_id", std::to_string(video_id));
        st::set_param(req, "bookmarked", bookmarked);
        return req;
    };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(video_id));
        st::set_param(req, "bookmarked", "true");
        httplib::Response res;
        server::bookmark(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("sets and unsets the bookmark")
    {
        httplib::Response set_res;
        server::bookmark(request("true"), set_res, session, env.db());
        REQUIRE(set_res.status == httplib::StatusCode::OK_200);
        REQUIRE(env.db().bookmarked(user.id, video_id));

        httplib::Response unset_res;
        server::bookmark(request("false"), unset_res, session, env.db());
        REQUIRE(unset_res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(env.db().bookmarked(user.id, video_id));
    }

    SECTION("returns 500 when the bookmark state does not change")
    {
        env.db().set_bookmark(user.id, video_id, true);

        httplib::Response res;
        server::bookmark(request("true"), res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}

TEST_CASE("server::video_playlist")
{
    VideoFixture fixture{ "Video" };
    Session session;
    VideoSession video_session;
    const std::string video_session_id{ add_video_session(fixture, session, video_session) };

    auto request = [&fixture, &video_session_id](const char* referer = nullptr) {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        st::set_param(req, "session", video_session_id);
        if (referer != nullptr) {
            st::set_header(req, "Referer", referer);
        }
        return req;
    };

    SECTION("returns 403 without a video or sw referer")
    {
        httplib::Response res;
        server::video_playlist(request(), res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == httplib::StatusCode::Forbidden_403);
    }

    SECTION("serves the playlist with the video session from the video page")
    {
        httplib::Response res;
        server::video_playlist(request(video_page_url(fixture.video_id).c_str()), res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == -1);
        REQUIRE(res.body.find("seg_000.ts?session=" + video_session_id) != std::string::npos);
        REQUIRE(res.body.find("seg_001.ts?session=" + video_session_id) != std::string::npos);
        REQUIRE(res.get_header_value("Content-Type") == "application/vnd.apple.mpegurl");
    }

    SECTION("serves the playlist from the service worker")
    {
        httplib::Response res;
        server::video_playlist(request("https://video.example.com/sw.js"), res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == -1);
    }

    SECTION("returns 401 for an unknown video session")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        st::set_param(req, "session", "wrong-session");
        st::set_header(req, "Referer", video_page_url(fixture.video_id));
        httplib::Response res;
        server::video_playlist(req, res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 404 for an unknown video")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", "999");
        st::set_header(req, "Referer", "https://video.example.com/video/999");
        httplib::Response res;
        server::video_playlist(req, res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("throws when the playlist file of an existing video is missing")
    {
        // current behavior: reading a missing file fails with an exception,
        // the production server answers 500 through its exception handler
        const int missing_playlist_video{ st::add_video(fixture.env, "Missing playlist") };
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(missing_playlist_video));
        st::set_header(req, "Referer", video_page_url(missing_playlist_video));
        httplib::Response res;
        REQUIRE_THROWS(server::video_playlist(req, res, session, fixture.env.db(), video_session));
    }

    SECTION("returns 401 for an unauthorized video")
    {
        const int restricted_video{ st::add_video(fixture.env, "Restricted") };
        const st::TestUser outsider{ st::add_user(fixture.env, "outsider") };
        REQUIRE(fixture.env.db().add_video_user_rights(restricted_video, { outsider.id }));

        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(restricted_video));
        st::set_header(req, "Referer", video_page_url(restricted_video));
        httplib::Response res;
        server::video_playlist(req, res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::thumbnail")
{
    st::TestEnv env;
    const int video_id{ st::add_video(env, "Video") };

    SECTION("returns 404 for an unknown video")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", "999");
        httplib::Response res;
        server::thumbnail(req, res, env.db());

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("throws when the thumbnail file of an existing video is missing")
    {
        // current behavior: reading a missing file fails with an exception,
        // the production server answers 500 through its exception handler
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(video_id));
        httplib::Response res;
        REQUIRE_THROWS(server::thumbnail(req, res, env.db()));
    }

    SECTION("serves the thumbnail")
    {
        st::write_thumbnail(env, video_id, "jpeg-content");

        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(video_id));
        httplib::Response res;
        server::thumbnail(req, res, env.db());

        REQUIRE(res.status == -1);
        REQUIRE(res.body == "jpeg-content");
        REQUIRE(res.get_header_value("Content-Type") == "image/jpeg");
    }
}

TEST_CASE("server::video_segment")
{
    VideoFixture fixture{ "Video" };
    Session session;
    VideoSession video_session;
    const std::string video_session_id{ add_video_session(fixture, session, video_session) };

    auto request = [&fixture](const std::string& segment, const std::string& video_session_id_value, const char* referer = nullptr) {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        st::set_path_param(req, "segment", segment);
        st::set_param(req, "session", video_session_id_value);
        if (referer == nullptr) {
            st::set_header(req, "Referer", video_page_url(fixture.video_id));
        } else {
            st::set_header(req, "Referer", referer);
        }
        return req;
    };

    SECTION("serves a segment of a valid session")
    {
        httplib::Response res;
        server::video_segment(request("seg_000.ts", video_session_id), res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == -1);
        REQUIRE(res.body == "segment-0");
        REQUIRE(res.get_header_value("Content-Type") == "video/mp2t");
    }

    SECTION("returns 401 for an invalid video session")
    {
        httplib::Response res;
        server::video_segment(request("seg_000.ts", "wrong-session"), res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 403 without a video or sw referer")
    {
        httplib::Response res;
        server::video_segment(request("seg_000.ts", video_session_id, "https://elsewhere.com/page"), res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == httplib::StatusCode::Forbidden_403);
    }

    SECTION("returns 404 for an unknown video")
    {
        // a video session can be created for an unknown video id: the right
        // checks pass, the segment read fails and answers 404
        VideoSession video_session;
        httplib::Request add_req;
        st::set_path_param(add_req, "video_id", "999");
        st::set_header(add_req, "Referer", "https://video.example.com/video/999");
        httplib::Response add_res;
        server::add_video_session(add_req, add_res, session, fixture.env.db(), video_session);
        const std::string unknown_video_session_id{ nlohmann::json::parse(add_res.body).at("session").get<std::string>() };

        httplib::Request req;
        st::set_path_param(req, "video_id", "999");
        st::set_path_param(req, "segment", "seg_000.ts");
        st::set_param(req, "session", unknown_video_session_id);
        st::set_header(req, "Referer", "https://video.example.com/video/999");
        httplib::Response res;
        server::video_segment(req, res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("throws when the segment file of an existing video is missing")
    {
        // current behavior: reading a missing file fails with an exception,
        // the production server answers 500 through its exception handler
        httplib::Response res;
        REQUIRE_THROWS(server::video_segment(request("seg_999.ts", video_session_id), res, session, fixture.env.db(), video_session));
    }
}

TEST_CASE("server::add_video_session")
{
    VideoFixture fixture{ "Video" };
    Session session;
    VideoSession video_session;

    SECTION("returns 403 without a video or sw referer")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        httplib::Response res;
        server::add_video_session(req, res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == httplib::StatusCode::Forbidden_403);
    }

    SECTION("creates a session usable to fetch segments")
    {
        const std::string video_session_id{ add_video_session(fixture, session, video_session) };
        REQUIRE_FALSE(video_session_id.empty());
        REQUIRE(video_session.validate_segment_access(video_session_id, std::to_string(fixture.video_id), "seg_000.ts"));
    }
}

TEST_CASE("server::start_video_session")
{
    VideoFixture fixture{ "Video" };
    Session session;
    VideoSession video_session;

    SECTION("returns 400 without a session param")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        st::set_header(req, "Referer", video_page_url(fixture.video_id));
        httplib::Response res;
        server::start_video_session(req, res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("started sessions tolerate segment jumps")
    {
        const std::string video_session_id{ add_video_session(fixture, session, video_session) };
        const std::string video_id{ std::to_string(fixture.video_id) };

        httplib::Request req;
        st::set_path_param(req, "video_id", video_id);
        st::set_param(req, "session", video_session_id);
        st::set_header(req, "Referer", video_page_url(fixture.video_id));
        httplib::Response res;
        server::start_video_session(req, res, session, fixture.env.db(), video_session);
        REQUIRE(res.status == httplib::StatusCode::OK_200);

        // jumps are allowed while the sink counter is not exhausted
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id, "seg_000.ts"));
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id, "seg_010.ts"));
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id, "seg_020.ts"));
        REQUIRE_FALSE(video_session.validate_segment_access(video_session_id, video_id, "seg_030.ts"));
    }
}

TEST_CASE("server::reset_video_session")
{
    VideoFixture fixture{ "Video" };
    Session session;
    VideoSession video_session;

    SECTION("returns 403 for a sw referer: only the video page can reset")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        st::set_header(req, "Referer", "https://video.example.com/sw.js");
        httplib::Response res;
        server::reset_video_session(req, res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == httplib::StatusCode::Forbidden_403);
    }

    SECTION("returns 400 without a session param")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        st::set_header(req, "Referer", video_page_url(fixture.video_id));
        httplib::Response res;
        server::reset_video_session(req, res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("resets the jump counter of a started session")
    {
        const std::string video_session_id{ add_video_session(fixture, session, video_session) };
        const std::string video_id{ std::to_string(fixture.video_id) };

        httplib::Request start_req;
        st::set_path_param(start_req, "video_id", video_id);
        st::set_param(start_req, "session", video_session_id);
        st::set_header(start_req, "Referer", video_page_url(fixture.video_id));
        httplib::Response start_res;
        server::start_video_session(start_req, start_res, session, fixture.env.db(), video_session);
        REQUIRE(start_res.status == httplib::StatusCode::OK_200);

        // one jump consumes one unit of the sink counter
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id, "seg_000.ts"));
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id, "seg_010.ts"));

        httplib::Request req;
        st::set_path_param(req, "video_id", video_id);
        st::set_param(req, "session", video_session_id);
        st::set_header(req, "Referer", video_page_url(fixture.video_id));
        httplib::Response res;
        server::reset_video_session(req, res, session, fixture.env.db(), video_session);
        REQUIRE(res.status == httplib::StatusCode::OK_200);

        // the sink counter and the last segment are reset: the same jump
        // budget as a fresh started session is available again
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id, "seg_020.ts"));
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id, "seg_030.ts"));
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id, "seg_040.ts"));
        REQUIRE_FALSE(video_session.validate_segment_access(video_session_id, video_id, "seg_050.ts"));
    }
}

TEST_CASE("server::clear_video_session")
{
    VideoFixture fixture{ "Video" };
    Session session;
    VideoSession video_session;

    SECTION("returns 400 without a session param")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        httplib::Response res;
        server::clear_video_session(req, res, session, fixture.env.db(), video_session);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("invalidates the video session, without referer check")
    {
        const std::string video_session_id{ add_video_session(fixture, session, video_session) };
        const std::string video_id{ std::to_string(fixture.video_id) };
        REQUIRE(video_session.validate_segment_access(video_session_id, video_id, "seg_000.ts"));

        httplib::Request req;
        st::set_path_param(req, "video_id", video_id);
        st::set_param(req, "session", video_session_id);
        httplib::Response res;
        server::clear_video_session(req, res, session, fixture.env.db(), video_session);
        REQUIRE(res.status == httplib::StatusCode::OK_200);

        REQUIRE_FALSE(video_session.validate_segment_access(video_session_id, video_id, "seg_000.ts"));
    }
}
