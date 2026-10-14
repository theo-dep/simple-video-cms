#include "admin_api_env.h"
#include "database_seeding.h"
#include "fake_video_processor.h"
#include "request_builders.h"

#include <database.h>
#include <modules/admin/videos.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

TEST_CASE("server::admin_video_list")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_video_list(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_video_list(env.user_request(), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the videos with their full description")
    {
        const int location_id{ db.add_location("Location").value() };
        const int author_id{ db.add_author("Author").value() };
        const int tag_id{ db.add_tag("Tag").value() };
        const int group_id{ db.add_group("Group").value() };
        const st::TestUser alice{ st::add_user(db, "alice") };
        const int video_id{ db.add_video("Video", "2026-01-02", location_id, "video-content").value() };
        REQUIRE(db.add_video_authors(video_id, { author_id }));
        REQUIRE(db.add_video_tags(video_id, { tag_id }));
        REQUIRE(db.add_video_group_rights(video_id, { group_id }));
        REQUIRE(db.add_video_user_rights(video_id, { alice.id }));

        httplib::Response res;
        server::admin_video_list(env.admin_request(), res, env.session(), db);

        const nlohmann::json videos = nlohmann::json::parse(res.body);
        REQUIRE(videos.size() == 1);
        REQUIRE(videos.at(0).at("id") == video_id);
        REQUIRE(videos.at(0).at("title") == "Video");
        REQUIRE(videos.at(0).at("location").at("name") == "Location");
        REQUIRE(videos.at(0).at("authors").at(0).at("name") == "Author");
        REQUIRE(videos.at(0).at("tags").at(0).at("name") == "Tag");
        REQUIRE(videos.at(0).at("groups").at(0).at("name") == "Group");
        REQUIRE(videos.at(0).at("users").at(0).at("name") == "alice");
    }
}

TEST_CASE("server::admin_video")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int video_id) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "video_id", std::to_string(video_id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", "1");
        httplib::Response res;
        server::admin_video(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 404 for an unknown video")
    {
        httplib::Response res;
        server::admin_video(request(999), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("returns the full description of the video")
    {
        const int video_id{ st::add_video(db, "Video") };

        httplib::Response res;
        server::admin_video(request(video_id), res, env.session(), db);

        const nlohmann::json video = nlohmann::json::parse(res.body);
        REQUIRE(video.at("id") == video_id);
        REQUIRE(video.at("title") == "Video");
        REQUIRE(video.at("date").is_null());
        REQUIRE(video.at("location").is_null());
        REQUIRE(video.at("authors").empty());
        REQUIRE(video.at("tags").empty());
    }
}

TEST_CASE("server::admin_add_video")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    st::FakeVideoProcessor processor;

    auto add = [&env, &db, &processor](const httplib::Request& req) {
        httplib::Response res;
        server::admin_add_video(req, res, env.session(), db, processor);
        return res;
    };

    // The relations referenced by the request of the "adds the video" sections
    auto seed = [&db] {
        struct Ids
        {
            int author;
            int tag;
            int location;
            int group;
            int user;
        };
        return Ids{
            .author = db.add_author("Author").value(),
            .tag = db.add_tag("Tag").value(),
            .location = db.add_location("Location").value(),
            .group = db.add_group("Group").value(),
            .user = st::add_user(db, "alice").id
        };
    };

    auto request = [&](const std::string& title, const std::string& video_date) {
        const auto ids{ seed() };
        httplib::Request req{ env.admin_request() };
        st::set_field(req, "title", title);
        st::set_field(req, "date", video_date);
        st::set_field(req, "locationId", std::to_string(ids.location));
        st::set_field(req, "authorIds", std::to_string(ids.author));
        st::set_field(req, "tagIds", std::to_string(ids.tag));
        st::set_field(req, "groupIds", std::to_string(ids.group));
        st::set_field(req, "userIds", std::to_string(ids.user));
        st::set_file(req, "video", "garbage");
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_field(req, "title", "Video");
        st::set_file(req, "video", "garbage");
        const httplib::Response res{ add(req) };

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 without a title field")
    {
        httplib::Request req{ env.admin_request() };
        st::set_file(req, "video", "garbage");
        const httplib::Response res{ add(req) };

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing title field");
    }

    SECTION("returns 400 without a video file")
    {
        httplib::Request req{ env.admin_request() };
        st::set_field(req, "title", "Video");
        const httplib::Response res{ add(req) };

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing video field");
    }

    SECTION("returns 400 for an invalid title")
    {
        const httplib::Response res{ add(request("<script>", "2026-01-02")) };

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        // invalid input is rejected before any video processing
        REQUIRE(processor.thumbnail_calls == 0);
    }

    SECTION("returns 400 for an invalid date")
    {
        const httplib::Response res{ add(request("Video", "02.01.2026")) };

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        // invalid input is rejected before any video processing
        REQUIRE(processor.thumbnail_calls == 0);
    }

    SECTION("returns 500 when the video cannot be converted")
    {
        processor.convert_success = false;

        const httplib::Response res{ add(request("Video", "2026-01-02")) };

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
        REQUIRE(res.body == "Fail to add the video");
    }

    SECTION("adds the video with its relations")
    {
        const httplib::Response res{ add(request("Video", "2026-01-02")) };

        // the handler leaves the status unset: httplib answers 200 when serving
        REQUIRE(res.status == -1);
        const int video_id{ nlohmann::json::parse(res.body).at("id") };
        REQUIRE(video_id == 1);

        REQUIRE(processor.convert_calls == 1);

        const std::optional<Video> video{ db.video(video_id) };
        REQUIRE(video.has_value());
        REQUIRE(video->title == "Video");
        REQUIRE(video->date == std::optional<std::string>{ "2026-01-02" });
        REQUIRE(db.video_author_list(video_id).size() == 1);
        REQUIRE(db.video_tag_list(video_id).size() == 1);
        REQUIRE(db.video_group_right_list(video_id).size() == 1);
        REQUIRE(db.video_user_right_list(video_id).size() == 1);
        REQUIRE(db.thumbnail(video_id) == "thumbnail-content");
    }
}

TEST_CASE("server::admin_update_video")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env, &db](int video_id, const std::string& title) {
        const int author_id{ db.add_author("New author").value() };
        const int tag_id{ db.add_tag("New tag").value() };
        const int location_id{ db.add_location("New location").value() };
        const int group_id{ db.add_group("New group").value() };
        const int user_id{ st::add_user(db, "alice").id };

        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "video_id", std::to_string(video_id));
        st::set_param(req, "title", title);
        st::set_param(req, "date", "2026-01-02");
        st::set_param(req, "locationId", std::to_string(location_id));
        st::set_param(req, "authorIds", std::to_string(author_id));
        st::set_param(req, "tagIds", std::to_string(tag_id));
        st::set_param(req, "groupIds", std::to_string(group_id));
        st::set_param(req, "userIds", std::to_string(user_id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", "1");
        st::set_param(req, "title", "Renamed video");
        httplib::Response res;
        server::admin_update_video(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 without a title param")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "video_id", "1");
        httplib::Response res;
        server::admin_update_video(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing title field");
    }

    SECTION("returns 400 for an invalid title")
    {
        httplib::Response res;
        server::admin_update_video(request(1, "<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("updates the title, date, location and relations")
    {
        const int video_id{ st::add_video(db, "Video") };

        httplib::Response res;
        server::admin_update_video(request(video_id, "Renamed video"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);

        const std::optional<Video> video{ db.video(video_id) };
        REQUIRE(video.has_value());
        REQUIRE(video->title == "Renamed video");
        REQUIRE(video->date == std::optional<std::string>{ "2026-01-02" });
        REQUIRE(video->location_id.has_value());
        REQUIRE(db.video_author_list(video_id).at(0).name == "New author");
        REQUIRE(db.video_tag_list(video_id).at(0).name == "New tag");
        REQUIRE(db.video_group_right_list(video_id).at(0).name == "New group");
        REQUIRE(db.video_user_right_list(video_id).at(0).name == "alice");
    }

    SECTION("returns 500 when the video does not exist")
    {
        httplib::Response res;
        server::admin_update_video(request(999, "Renamed video"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}

TEST_CASE("server::admin_delete_video")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int video_id) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "video_id", std::to_string(video_id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", "1");
        httplib::Response res;
        server::admin_delete_video(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("deletes the video")
    {
        const int video_id{ st::add_video(db, "Video") };

        httplib::Response res;
        server::admin_delete_video(request(video_id), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(db.video(video_id).has_value());
    }

    SECTION("returns 500 when the video does not exist")
    {
        httplib::Response res;
        server::admin_delete_video(request(999), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}

TEST_CASE("server::admin_download_video")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int video_id) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "video_id", std::to_string(video_id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", "1");
        httplib::Response res;
        server::admin_download_video(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 404 for an unknown video")
    {
        httplib::Response res;
        server::admin_download_video(request(999), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("downloads the video content")
    {
        const int video_id{ st::add_video(db, "Video") };

        httplib::Response res;
        server::admin_download_video(request(video_id), res, env.session(), db);

        REQUIRE(res.status == -1);
        REQUIRE(res.body == "video-content");
        REQUIRE(res.get_header_value("Content-Type") == "video/mp4");
    }
}
