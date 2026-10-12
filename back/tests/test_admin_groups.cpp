// Tests of the admin groups module of server.cpp:
// admin_group_list, admin_group, admin_add_group, admin_update_group, admin_delete_group

#include "server_test.hpp"

TEST_CASE("server::admin_group_list")
{
    st::AdminApiEnv env;
    const int group_id{ env.db().add_group("Group").value_or(0) };
    const int video_id{ st::add_video(env.env(), "Video") };
    REQUIRE(env.db().add_group_users(group_id, { env.user().id }));
    REQUIRE(env.db().add_group_video_rights(group_id, { video_id }));

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_group_list(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_group_list(env.user_request(), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the groups with their users and videos")
    {
        httplib::Response res;
        server::admin_group_list(env.admin_request(), res, env.session(), env.db());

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
    const int group_id{ env.db().add_group("Group").value_or(0) };

    SECTION("returns 404 for an unknown group")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "group_id", "999");
        httplib::Response res;
        server::admin_group(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("returns the group description")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "group_id", std::to_string(group_id));
        httplib::Response res;
        server::admin_group(req, res, env.session(), env.db());

        const nlohmann::json group = nlohmann::json::parse(res.body);
        REQUIRE(group.at("id") == group_id);
        REQUIRE(group.at("name") == "Group");
        REQUIRE(group.at("users").empty());
        REQUIRE(group.at("videos").empty());
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "group_id", std::to_string(group_id));
        httplib::Response res;
        server::admin_group(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_add_group")
{
    st::AdminApiEnv env;
    const int video_id{ st::add_video(env.env(), "Video") };

    auto request = [&env, video_id](const std::string& name) {
        httplib::Request req{ env.admin_request() };
        st::set_param(req, "name", name);
        st::set_param(req, "userIds", std::to_string(env.user().id));
        st::set_param(req, "videoIds", std::to_string(video_id));
        return req;
    };

    SECTION("returns 400 without a name param")
    {
        httplib::Request req{ env.admin_request() };
        httplib::Response res;
        server::admin_add_group(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing name field");
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_add_group(request("<script>"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the group already exists")
    {
        REQUIRE(env.db().add_group("Group").has_value());

        httplib::Response res;
        server::admin_add_group(request("Group"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Group already exists");
    }

    SECTION("adds the group with its users and videos")
    {
        httplib::Response res;
        server::admin_add_group(request("New group"), res, env.session(), env.db());

        const nlohmann::json group = nlohmann::json::parse(res.body);
        const int group_id{ group.at("id").get<int>() };

        const std::optional added{ env.db().group(group_id) };
        REQUIRE(added.has_value());
        REQUIRE(added->name == "New group");
        REQUIRE(env.db().group_user_list(group_id).size() == 1);
        REQUIRE(env.db().group_video_list(group_id).size() == 1);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_param(req, "name", "New group");
        httplib::Response res;
        server::admin_add_group(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_update_group")
{
    st::AdminApiEnv env;
    const int group_id{ env.db().add_group("Group").value_or(0) };
    const int video_id{ st::add_video(env.env(), "Video") };
    REQUIRE(env.db().add_group_users(group_id, { env.user().id }));

    auto request = [&env, group_id, video_id](const std::string& name) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "group_id", std::to_string(group_id));
        st::set_param(req, "name", name);
        st::set_param(req, "videoIds", std::to_string(video_id));
        return req;
    };

    SECTION("returns 400 without a name param")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "group_id", std::to_string(group_id));
        httplib::Response res;
        server::admin_update_group(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing group name field");
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_update_group(request("<script>"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when another group already has this name")
    {
        REQUIRE(env.db().add_group("Other group").has_value());

        httplib::Response res;
        server::admin_update_group(request("Other group"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
    }

    SECTION("renames the group and updates its members and rights")
    {
        httplib::Response res;
        server::admin_update_group(request("Renamed group"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE(env.db().group(group_id).has_value());
        REQUIRE(env.db().group(group_id)->name == "Renamed group");
        REQUIRE(env.db().group_user_list(group_id).empty());
        REQUIRE(env.db().group_video_list(group_id).size() == 1);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "group_id", std::to_string(group_id));
        st::set_param(req, "name", "Renamed group");
        httplib::Response res;
        server::admin_update_group(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_delete_group")
{
    st::AdminApiEnv env;
    const int group_id{ env.db().add_group("Group").value_or(0) };

    SECTION("deletes the group")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "group_id", std::to_string(group_id));
        httplib::Response res;
        server::admin_delete_group(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(env.db().group(group_id).has_value());
    }

    SECTION("returns 500 for an unknown group")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "group_id", "999");
        httplib::Response res;
        server::admin_delete_group(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "group_id", std::to_string(group_id));
        httplib::Response res;
        server::admin_delete_group(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}
