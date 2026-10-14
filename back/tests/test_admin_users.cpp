#include "admin_api_env.h"
#include "database_seeding.h"
#include "request_builders.h"

#include <database.h>
#include <modules/admin/users.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

TEST_CASE("server::admin_user_list")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_user_list(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_user_list(env.user_request(), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the non admin users with their groups and videos")
    {
        const st::TestUser alice{ st::add_user(db, "alice", "password") };
        const int group_id{ db.add_group("Group").value() };
        const int video_id{ st::add_video(db, "Video") };
        REQUIRE(db.add_user_groups(alice.id, { group_id }));
        REQUIRE(db.add_user_video_rights(alice.id, { video_id }));
        REQUIRE(db.deactivate_user(alice.id, true).has_value());

        httplib::Response res;
        server::admin_user_list(env.admin_request(), res, env.session(), db);

        const nlohmann::json users = nlohmann::json::parse(res.body);
        REQUIRE(users.size() == 2);

        const nlohmann::json& alice_json{ users.at(0) };
        REQUIRE(alice_json.at("id") == alice.id);
        REQUIRE(alice_json.at("name") == "alice");
        REQUIRE(alice_json.at("groups").size() == 1);
        REQUIRE(alice_json.at("groups").at(0).at("name") == "Group");
        REQUIRE(alice_json.at("videos").size() == 1);
        REQUIRE(alice_json.at("videos").at(0).at("title") == "Video");
        REQUIRE(alice_json.at("isLoggedOnce").get<bool>() == true);
        REQUIRE(alice_json.at("isDeactivated").get<bool>() == true);

        const nlohmann::json& user_json{ users.at(1) };
        REQUIRE(user_json.at("id") == env.user.id);
        REQUIRE(user_json.at("name") == "user");
        REQUIRE(user_json.at("groups").size() == 0);
        REQUIRE(user_json.at("videos").size() == 0);
    }
}

TEST_CASE("server::admin_user")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    const int user_id{ env.user.id };

    auto request = [&env](int id) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", std::to_string(id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "user_id", std::to_string(user_id));
        httplib::Response res;
        server::admin_user(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 404 for an unknown user")
    {
        httplib::Response res;
        server::admin_user(request(999), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("returns the user description")
    {
        httplib::Response res;
        server::admin_user(request(user_id), res, env.session(), db);

        const nlohmann::json user = nlohmann::json::parse(res.body);
        REQUIRE(user.at("id") == user_id);
        REQUIRE(user.at("name") == "user");
        REQUIRE(user.at("isLoggedOnce").get<bool>() == false);
        REQUIRE(user.at("isDeactivated").get<bool>() == false);
    }
}

TEST_CASE("server::admin_add_user")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](const std::string& username, const std::string& group_ids = {}, const std::string& video_ids = {}) {
        httplib::Request req{ env.admin_request() };
        st::set_param(req, "username", username);
        st::set_param(req, "groupIds", group_ids);
        st::set_param(req, "videoIds", video_ids);
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_param(req, "username", "bob");
        httplib::Response res;
        server::admin_add_user(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 without a username param")
    {
        httplib::Request req{ env.admin_request() };
        httplib::Response res;
        server::admin_add_user(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing username field");
    }

    SECTION("returns 400 for an invalid username")
    {
        httplib::Response res;
        server::admin_add_user(request("<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the username already exists")
    {
        httplib::Response res;
        server::admin_add_user(request("admin"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Username already exists");
    }

    SECTION("adds the user with his groups and video rights")
    {
        const int group_id{ db.add_group("Group").value() };
        const int video_id{ st::add_video(db, "Video") };

        httplib::Response res;
        server::admin_add_user(request("bob", std::to_string(group_id), std::to_string(video_id)), res, env.session(), db);

        const nlohmann::json user = nlohmann::json::parse(res.body);
        const int new_user_id{ user.at("id") };
        REQUIRE(new_user_id == 3);

        const std::vector<Group> groups{ db.user_group_list(new_user_id) };
        REQUIRE(groups.size() == 1);
        REQUIRE(groups.at(0).name == "Group");
        REQUIRE(db.has_video_right(video_id, new_user_id));
    }
}

TEST_CASE("server::admin_update_user")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    const int user_id{ env.user.id };

    auto request = [&env, user_id](const std::string& username, const std::string& video_ids = {}) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", std::to_string(user_id));
        st::set_param(req, "username", username);
        st::set_param(req, "videoIds", video_ids);
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "user_id", std::to_string(user_id));
        st::set_param(req, "username", "alice-renamed");
        httplib::Response res;
        server::admin_update_user(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 without a username param")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", std::to_string(user_id));
        httplib::Response res;
        server::admin_update_user(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing username field");
    }

    SECTION("returns 400 for an invalid username")
    {
        httplib::Response res;
        server::admin_update_user(request("<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the username already exists")
    {
        httplib::Response res;
        server::admin_update_user(request("admin"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
    }

    SECTION("renames the user and updates his rights")
    {
        const int video_id{ st::add_video(db, "Video") };

        httplib::Response res;
        server::admin_update_user(request("alice-renamed", std::to_string(video_id)), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);

        const std::optional<User> user{ db.user("alice-renamed") };
        REQUIRE(user.has_value());
        REQUIRE(user->id == user_id);
        REQUIRE(db.has_video_right(video_id, user_id));
    }

    SECTION("returns 500 when the user does not exist")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", "999");
        st::set_param(req, "username", "renamed");
        httplib::Response res;
        server::admin_update_user(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}

TEST_CASE("server::admin_deactivate_user")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    const int user_id{ env.user.id };

    auto request = [&env, user_id](const std::string& deactivated) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", std::to_string(user_id));
        st::set_param(req, "deactivated", deactivated);
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "user_id", std::to_string(user_id));
        st::set_param(req, "deactivated", "true");
        httplib::Response res;
        server::admin_deactivate_user(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("deactivates and reactivates the user")
    {
        httplib::Response deactivate_res;
        server::admin_deactivate_user(request("true"), deactivate_res, env.session(), db);
        REQUIRE(deactivate_res.status == httplib::StatusCode::OK_200);
        REQUIRE(db.deactivated_user(user_id));

        httplib::Response reactivate_res;
        server::admin_deactivate_user(request("false"), reactivate_res, env.session(), db);
        REQUIRE(reactivate_res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(db.deactivated_user(user_id));
    }

    SECTION("returns 500 when the user does not exist")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", "999");
        st::set_param(req, "deactivated", "true");
        httplib::Response res;
        server::admin_deactivate_user(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}

TEST_CASE("server::admin_reset_user_password")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int user_id) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", std::to_string(user_id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "user_id", "1");
        httplib::Response res;
        server::admin_reset_user_password(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("clears the password of the user")
    {
        const st::TestUser alice{ st::add_user(db, "alice", "password") };
        REQUIRE(db.user(alice.id)->password.has_value());

        httplib::Response res;
        server::admin_reset_user_password(request(alice.id), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(db.user(alice.id)->password.has_value());
    }

    SECTION("returns 500 when the user does not exist")
    {
        httplib::Response res;
        server::admin_reset_user_password(request(999), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}

TEST_CASE("server::admin_delete_user")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int user_id) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "user_id", std::to_string(user_id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "user_id", "1");
        httplib::Response res;
        server::admin_delete_user(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("deletes the user")
    {
        httplib::Response res;
        server::admin_delete_user(request(env.user.id), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(db.user(env.user.id).has_value());
    }

    SECTION("returns 500 when the user does not exist")
    {
        httplib::Response res;
        server::admin_delete_user(request(999), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}
