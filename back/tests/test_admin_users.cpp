// Tests of the admin users module of server.cpp:
// admin_user_list, admin_user, admin_add_user, admin_update_user,
// admin_deactivate_user, admin_reset_user_password, admin_delete_user

#include "server_test.hpp"

TEST_CASE("server::admin_user_list")
{
    st::AdminApiEnv env;
    const int group_id{ env.db().add_group("Group").value_or(0) };
    const int video_id{ st::add_video(env.env(), "Video") };
    REQUIRE(env.db().add_user_groups(env.user().id, { group_id }));
    REQUIRE(env.db().add_user_video_rights(env.user().id, { video_id }));
    REQUIRE(env.db().deactivate_user(env.user().id, true).has_value());

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_user_list(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_user_list(env.user_request(), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the non admin users with their groups and videos")
    {
        httplib::Response res;
        server::admin_user_list(env.admin_request(), res, env.session(), env.db());

        const nlohmann::json users = nlohmann::json::parse(res.body);
        REQUIRE(users.size() == 1);

        const nlohmann::json& user{ users.at(0) };
        REQUIRE(user.at("id") == env.user().id);
        REQUIRE(user.at("name") == "alice");
        REQUIRE(user.at("groups").size() == 1);
        REQUIRE(user.at("groups").at(0).at("name") == "Group");
        REQUIRE(user.at("videos").size() == 1);
        REQUIRE(user.at("videos").at(0).at("title") == "Video");
        REQUIRE(user.at("isLoggedOnce").get<bool>() == true);
        REQUIRE(user.at("isDeactivated").get<bool>() == true);
    }
}

TEST_CASE("server::admin_user")
{
    st::AdminApiEnv env;

    SECTION("returns 404 for an unknown user")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", "999");
        httplib::Response res;
        server::admin_user(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("returns the user description")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", std::to_string(env.user().id));
        httplib::Response res;
        server::admin_user(req, res, env.session(), env.db());

        const nlohmann::json user = nlohmann::json::parse(res.body);
        REQUIRE(user.at("id") == env.user().id);
        REQUIRE(user.at("name") == "alice");
        REQUIRE(user.at("isLoggedOnce").get<bool>() == true);
        REQUIRE(user.at("isDeactivated").get<bool>() == false);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "user_id", std::to_string(env.user().id));
        httplib::Response res;
        server::admin_user(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_add_user")
{
    st::AdminApiEnv env;
    const int group_id{ env.db().add_group("Group").value_or(0) };
    const int video_id{ st::add_video(env.env(), "Video") };

    auto request = [&env, group_id, video_id](const std::string& username) {
        httplib::Request req{ env.admin_request() };
        st::set_param(req, "username", username);
        st::set_param(req, "groupIds", std::to_string(group_id));
        st::set_param(req, "videoIds", std::to_string(video_id));
        return req;
    };

    SECTION("returns 400 without a username param")
    {
        httplib::Request req{ env.admin_request() };
        httplib::Response res;
        server::admin_add_user(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing username field");
    }

    SECTION("returns 400 for an invalid username")
    {
        httplib::Response res;
        server::admin_add_user(request("<script>"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the username already exists")
    {
        httplib::Response res;
        server::admin_add_user(request("alice"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Username already exists");
    }

    SECTION("adds the user with his groups and video rights")
    {
        httplib::Response res;
        server::admin_add_user(request("bob"), res, env.session(), env.db());

        const nlohmann::json user = nlohmann::json::parse(res.body);
        const int user_id{ user.at("id").get<int>() };

        const std::optional added{ env.db().user(user_id) };
        REQUIRE(added.has_value());
        REQUIRE(added->name == "bob");
        REQUIRE(added->password == std::nullopt);
        REQUIRE(env.db().user_group_list(user_id).size() == 1);
        REQUIRE(env.db().unique_user_video_list(user_id).size() == 1);
        REQUIRE_FALSE(env.db().is_admin(user_id));
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_param(req, "username", "bob");
        httplib::Response res;
        server::admin_add_user(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_update_user")
{
    st::AdminApiEnv env;
    const int group_id{ env.db().add_group("Group").value_or(0) };
    const int video_id{ st::add_video(env.env(), "Video") };
    REQUIRE(env.db().add_user_groups(env.user().id, { group_id }));

    auto request = [&env, video_id](const std::string& username) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", std::to_string(env.user().id));
        st::set_param(req, "username", username);
        st::set_param(req, "videoIds", std::to_string(video_id));
        return req;
    };

    SECTION("returns 400 without a username param")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", std::to_string(env.user().id));
        httplib::Response res;
        server::admin_update_user(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing username field");
    }

    SECTION("returns 400 for an invalid username")
    {
        httplib::Response res;
        server::admin_update_user(request("<script>"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the username already exists")
    {
        httplib::Response res;
        server::admin_update_user(request("boss"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
    }

    SECTION("renames the user and updates his rights")
    {
        httplib::Response res;
        server::admin_update_user(request("alice-renamed"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE(env.db().user(env.user().id).has_value());
        REQUIRE(env.db().user(env.user().id)->name == "alice-renamed");
        REQUIRE(env.db().user_group_list(env.user().id).empty());
        REQUIRE(env.db().unique_user_video_list(env.user().id).size() == 1);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "user_id", std::to_string(env.user().id));
        st::set_param(req, "username", "alice-renamed");
        httplib::Response res;
        server::admin_update_user(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_deactivate_user")
{
    st::AdminApiEnv env;

    auto request = [&env](const std::string& deactivated) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", std::to_string(env.user().id));
        st::set_param(req, "deactivated", deactivated);
        return req;
    };

    SECTION("deactivates and reactivates the user")
    {
        httplib::Response deactivate_res;
        server::admin_deactivate_user(request("true"), deactivate_res, env.session(), env.db());
        REQUIRE(deactivate_res.status == httplib::StatusCode::OK_200);
        REQUIRE(env.db().deactivated_user(env.user().id));

        httplib::Response reactivate_res;
        server::admin_deactivate_user(request("false"), reactivate_res, env.session(), env.db());
        REQUIRE(reactivate_res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(env.db().deactivated_user(env.user().id));
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "user_id", std::to_string(env.user().id));
        st::set_param(req, "deactivated", "true");
        httplib::Response res;
        server::admin_deactivate_user(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_reset_user_password")
{
    st::AdminApiEnv env;

    SECTION("clears the password of the user")
    {
        REQUIRE(env.db().user(env.user().id).has_value());
        REQUIRE(env.db().user(env.user().id)->password.has_value());

        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", std::to_string(env.user().id));
        httplib::Response res;
        server::admin_reset_user_password(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE(env.db().user(env.user().id).has_value());
        REQUIRE(env.db().user(env.user().id)->password == std::nullopt);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "user_id", std::to_string(env.user().id));
        httplib::Response res;
        server::admin_reset_user_password(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_delete_user")
{
    st::AdminApiEnv env;

    SECTION("deletes the user")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", std::to_string(env.user().id));
        httplib::Response res;
        server::admin_delete_user(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(env.db().user(env.user().id).has_value());
    }

    SECTION("returns 500 for an unknown user")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", "999");
        httplib::Response res;
        server::admin_delete_user(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "user_id", std::to_string(env.user().id));
        httplib::Response res;
        server::admin_delete_user(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}
