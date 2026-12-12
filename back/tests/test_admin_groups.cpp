#include "admin_api_env.h"
#include "database_seeding.h"
#include "request_builders.h"

#include <database.h>
#include <modules/admin/groups.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

TEST_CASE("server::admin_group_list")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_group_list(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_group_list(env.user_request(), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the groups with their users and videos")
    {
        const st::TestUser alice{ st::add_user(db, "alice") };
        const int group_id{ db.add_group("Group").value() };
        const int video_id{ st::add_video(db, "Video") };
        REQUIRE(db.add_group_users(group_id, { alice.id }));
        REQUIRE(db.add_group_video_rights(group_id, { video_id }));

        httplib::Response res;
        server::admin_group_list(env.admin_request(), res, env.session(), db);

        const nlohmann::json groups = nlohmann::json::parse(res.body);
        REQUIRE(groups.size() == 1);
        REQUIRE(groups.at(0).at("id") == group_id);
        REQUIRE(groups.at(0).at("name") == "Group");
        REQUIRE(groups.at(0).at("users").at(0).at("name") == "alice");
        REQUIRE(groups.at(0).at("videos").at(0).at("title") == "Video");
    }
}

TEST_CASE("server::admin_group")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int group_id) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "group_id", std::to_string(group_id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "group_id", "1");
        httplib::Response res;
        server::admin_group(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 404 for an unknown group")
    {
        httplib::Response res;
        server::admin_group(request(999), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("returns the group description")
    {
        const int group_id{ db.add_group("Group").value() };

        httplib::Response res;
        server::admin_group(request(group_id), res, env.session(), db);

        const nlohmann::json group = nlohmann::json::parse(res.body);
        REQUIRE(group.at("id") == group_id);
        REQUIRE(group.at("name") == "Group");
        REQUIRE(group.at("users").empty());
        REQUIRE(group.at("videos").empty());
    }
}

TEST_CASE("server::admin_add_group")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](const std::string& name, const std::string& user_ids = {}, const std::string& video_ids = {}) {
        httplib::Request req{ env.admin_request() };
        st::set_param(req, "name", name);
        st::set_param(req, "userIds", user_ids);
        st::set_param(req, "videoIds", video_ids);
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_param(req, "name", "New group");
        httplib::Response res;
        server::admin_add_group(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 without a name param")
    {
        httplib::Request req{ env.admin_request() };
        httplib::Response res;
        server::admin_add_group(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing name field");
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_add_group(request("<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the group already exists")
    {
        REQUIRE(db.add_group("Group").has_value());

        httplib::Response res;
        server::admin_add_group(request("group"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Group already exists");
    }

    SECTION("adds the group with its users and videos")
    {
        const st::TestUser alice{ st::add_user(db, "alice") };
        const int video_id{ st::add_video(db, "Video") };

        httplib::Response res;
        server::admin_add_group(request("New group", std::to_string(alice.id), std::to_string(video_id)), res, env.session(), db);

        const nlohmann::json group = nlohmann::json::parse(res.body);
        const int new_group_id{ group.at("id") };
        REQUIRE(new_group_id == 1);

        const std::vector<User> users{ db.group_user_list(new_group_id) };
        REQUIRE(users.size() == 1);
        REQUIRE(users.at(0).name == "alice");
        const std::vector<Video> videos{ db.group_video_list(new_group_id) };
        REQUIRE(videos.size() == 1);
        REQUIRE(videos.at(0).title == "Video");
    }
}

TEST_CASE("server::admin_update_group")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int group_id, const std::string& name, const std::string& video_ids = {}) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "group_id", std::to_string(group_id));
        st::set_param(req, "name", name);
        st::set_param(req, "videoIds", video_ids);
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "group_id", "1");
        st::set_param(req, "name", "Renamed group");
        httplib::Response res;
        server::admin_update_group(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 without a name param")
    {
        const int group_id{ db.add_group("Group").value() };

        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "group_id", std::to_string(group_id));
        httplib::Response res;
        server::admin_update_group(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing group name field");
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_update_group(request(1, "<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when another group already has this name")
    {
        const int group_id{ db.add_group("Group").value() };
        REQUIRE(db.add_group("Other group").has_value());

        httplib::Response res;
        server::admin_update_group(request(group_id, "Other group"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
    }

    SECTION("renames the group and updates its members and rights")
    {
        const st::TestUser alice{ st::add_user(db, "alice") };
        const int group_id{ db.add_group("Group").value() };
        const int video_id{ st::add_video(db, "Video") };
        REQUIRE(db.add_group_users(group_id, { alice.id }));

        httplib::Response res;
        server::admin_update_group(request(group_id, "Renamed group", std::to_string(video_id)), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);

        const std::optional<Group> group{ db.group(group_id) };
        REQUIRE(group.has_value());
        REQUIRE(group->name == "Renamed group");
        // the empty userIds param cleared the members
        REQUIRE(db.group_user_list(group_id).empty());
        REQUIRE(db.group_video_list(group_id).size() == 1);
    }

    SECTION("returns 500 when the group does not exist")
    {
        httplib::Response res;
        server::admin_update_group(request(999, "Renamed group"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}

TEST_CASE("server::admin_delete_group")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int group_id) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "group_id", std::to_string(group_id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "group_id", "1");
        httplib::Response res;
        server::admin_delete_group(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("deletes the group")
    {
        const int group_id{ db.add_group("Group").value() };

        httplib::Response res;
        server::admin_delete_group(request(group_id), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(db.group(group_id).has_value());
    }

    SECTION("returns 500 when the group does not exist")
    {
        httplib::Response res;
        server::admin_delete_group(request(999), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}
