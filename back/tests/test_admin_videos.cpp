// Tests of the admin videos module of server.cpp:
// admin_video_list, admin_video, admin_add_video, admin_update_video,
// admin_delete_video, admin_download_video

#include "server_test.hpp"

namespace
{
    struct VideoAdminFixture
    {
        st::AdminApiEnv env;

        int video_id;
        int author_id;
        int tag_id;
        int location_id;
        int group_id;
        int user_id;

        VideoAdminFixture()
        {
            const st::TestEnv& test_env{ env.env() };
            author_id = test_env.db().add_author("Author").value_or(0);
            tag_id = test_env.db().add_tag("Tag").value_or(0);
            location_id = test_env.db().add_location("Location").value_or(0);
            group_id = test_env.db().add_group("Group").value_or(0);
            user_id = env.user().id;
            video_id = st::add_video(test_env, "Video");
        }
    };
}

TEST_CASE("server::admin_video_list")
{
    VideoAdminFixture fixture;
    REQUIRE(fixture.env.db().add_video_authors(fixture.video_id, { fixture.author_id }));
    REQUIRE(fixture.env.db().add_video_tags(fixture.video_id, { fixture.tag_id }));
    REQUIRE(fixture.env.db().add_video_group_rights(fixture.video_id, { fixture.group_id }));
    REQUIRE(fixture.env.db().add_video_user_rights(fixture.video_id, { fixture.user_id }));

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_video_list(req, res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_video_list(fixture.env.user_request(), res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the videos with their full description")
    {
        httplib::Response res;
        server::admin_video_list(fixture.env.admin_request(), res, fixture.env.session(), fixture.env.db());

        const nlohmann::json videos = nlohmann::json::parse(res.body);
        REQUIRE(videos.size() == 1);
        REQUIRE(videos.at(0).at("id") == fixture.video_id);
        REQUIRE(videos.at(0).at("title") == "Video");
        REQUIRE(videos.at(0).at("authors").at(0).at("name") == "Author");
        REQUIRE(videos.at(0).at("tags").at(0).at("name") == "Tag");
        REQUIRE(videos.at(0).at("groups").at(0).at("name") == "Group");
        REQUIRE(videos.at(0).at("users").at(0).at("name") == "alice");
    }
}

TEST_CASE("server::admin_video")
{
    VideoAdminFixture fixture;

    SECTION("returns 404 for an unknown video")
    {
        httplib::Request req{ fixture.env.admin_request() };
        st::set_path_param(req, "video_id", "999");
        httplib::Response res;
        server::admin_video(req, res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("returns the full description of the video")
    {
        httplib::Request req{ fixture.env.admin_request() };
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        httplib::Response res;
        server::admin_video(req, res, fixture.env.session(), fixture.env.db());

        const nlohmann::json video = nlohmann::json::parse(res.body);
        REQUIRE(video.at("id") == fixture.video_id);
        REQUIRE(video.at("title") == "Video");
        REQUIRE(video.at("date").is_null());
        REQUIRE(video.at("location").is_null());
        REQUIRE(video.at("authors").empty());
        REQUIRE(video.at("tags").empty());
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        httplib::Response res;
        server::admin_video(req, res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_add_video")
{
    VideoAdminFixture fixture;

    auto request = [&fixture](const std::string& title, const std::string& date = "2026-01-02") {
        httplib::Request req{ fixture.env.admin_request() };
        st::set_field(req, "title", title);
        st::set_field(req, "date", date);
        st::set_field(req, "locationId", std::to_string(fixture.location_id));
        st::set_field(req, "authorIds", std::to_string(fixture.author_id));
        st::set_file(req, "video", "garbage");
        return req;
    };

    SECTION("returns 400 without a title field")
    {
        httplib::Request req{ fixture.env.admin_request() };
        st::set_file(req, "video", "garbage");
        httplib::Response res;
        server::admin_add_video(req, res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing title field");
    }

    SECTION("returns 400 without a video file")
    {
        httplib::Request req{ fixture.env.admin_request() };
        st::set_field(req, "title", "Video");
        httplib::Response res;
        server::admin_add_video(req, res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing video field");
    }

    SECTION("returns 400 for an invalid title")
    {
        httplib::Response res;
        server::admin_add_video(request("<script>"), res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 400 for an invalid date")
    {
        httplib::Response res;
        server::admin_add_video(request("Video", "02.01.2026"), res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 500 when the video cannot be converted")
    {
        // the video content is not a playable video: the HLS conversion fails
        httplib::Response res;
        server::admin_add_video(request("Video"), res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
        REQUIRE(res.body == "Fail to add the video");
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_field(req, "title", "Video");
        st::set_file(req, "video", "garbage");
        httplib::Response res;
        server::admin_add_video(req, res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_update_video")
{
    VideoAdminFixture fixture;

    auto request = [&fixture](const std::string& title) {
        httplib::Request req{ fixture.env.admin_request() };
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        st::set_param(req, "title", title);
        st::set_param(req, "date", "2026-01-02");
        st::set_param(req, "locationId", std::to_string(fixture.location_id));
        st::set_param(req, "authorIds", std::to_string(fixture.author_id));
        st::set_param(req, "tagIds", std::to_string(fixture.tag_id));
        st::set_param(req, "groupIds", std::to_string(fixture.group_id));
        st::set_param(req, "userIds", std::to_string(fixture.user_id));
        return req;
    };

    SECTION("returns 400 without a title param")
    {
        httplib::Request req{ fixture.env.admin_request() };
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        httplib::Response res;
        server::admin_update_video(req, res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing title field");
    }

    SECTION("returns 400 for an invalid title")
    {
        httplib::Response res;
        server::admin_update_video(request("<script>"), res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("updates the title, date, location and relations")
    {
        httplib::Response res;
        server::admin_update_video(request("Renamed video"), res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);

        const std::optional video{ fixture.env.db().video(fixture.video_id) };
        REQUIRE(video.has_value());
        REQUIRE(video->title == "Renamed video");
        REQUIRE(video->date == "2026-01-02");
        REQUIRE(video->location_id == fixture.location_id);
        REQUIRE(fixture.env.db().video_author_list(fixture.video_id).size() == 1);
        REQUIRE(fixture.env.db().video_tag_list(fixture.video_id).size() == 1);
        REQUIRE(fixture.env.db().video_group_right_list(fixture.video_id).size() == 1);
        REQUIRE(fixture.env.db().video_user_right_list(fixture.video_id).size() == 1);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        st::set_param(req, "title", "Renamed video");
        httplib::Response res;
        server::admin_update_video(req, res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_delete_video")
{
    VideoAdminFixture fixture;

    SECTION("deletes the video")
    {
        httplib::Request req{ fixture.env.admin_request() };
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        httplib::Response res;
        server::admin_delete_video(req, res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(fixture.env.db().video(fixture.video_id).has_value());
    }

    SECTION("returns 500 for an unknown video")
    {
        httplib::Request req{ fixture.env.admin_request() };
        st::set_path_param(req, "video_id", "999");
        httplib::Response res;
        server::admin_delete_video(req, res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}

TEST_CASE("server::admin_download_video")
{
    VideoAdminFixture fixture;

    SECTION("returns 404 for an unknown video")
    {
        httplib::Request req{ fixture.env.admin_request() };
        st::set_path_param(req, "video_id", "999");
        httplib::Response res;
        server::admin_download_video(req, res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("downloads the video content")
    {
        httplib::Request req{ fixture.env.admin_request() };
        st::set_path_param(req, "video_id", std::to_string(fixture.video_id));
        httplib::Response res;
        server::admin_download_video(req, res, fixture.env.session(), fixture.env.db());

        REQUIRE(res.status == -1);
        REQUIRE(res.body == "video-content");
        REQUIRE(res.get_header_value("Content-Type") == "video/mp4");
    }
}
