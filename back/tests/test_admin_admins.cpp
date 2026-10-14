#include "admin_api_env.h"
#include "database_seeding.h"
#include "request_builders.h"

#include <database.h>
#include <modules/admin/admins.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

TEST_CASE("server::admin_admin_list")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_admin_list(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_admin_list(env.user_request(), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the admins with their flags")
    {
        const st::TestUser boss{ st::add_admin(db, "boss", "password") };
        REQUIRE(db.deactivate_user(boss.id, true).has_value());
        REQUIRE(db.add_super_admin("root", "salt").has_value());

        httplib::Response res;
        server::admin_admin_list(env.admin_request(), res, env.session(), db);

        const nlohmann::json admins = nlohmann::json::parse(res.body);
        REQUIRE(admins.size() == 3);

        REQUIRE(admins.at(0).at("name") == "admin");
        REQUIRE_FALSE(admins.at(0).at("isSuperAdmin").get<bool>());
        REQUIRE_FALSE(admins.at(0).at("isLoggedOnce").get<bool>());
        REQUIRE_FALSE(admins.at(0).at("isDeactivated").get<bool>());

        REQUIRE(admins.at(1).at("name") == "boss");
        REQUIRE_FALSE(admins.at(1).at("isSuperAdmin").get<bool>());
        REQUIRE(admins.at(1).at("isLoggedOnce").get<bool>());
        REQUIRE(admins.at(1).at("isDeactivated").get<bool>());

        REQUIRE(admins.at(2).at("name") == "root");
        REQUIRE(admins.at(2).at("isSuperAdmin").get<bool>());
        REQUIRE_FALSE(admins.at(2).at("isLoggedOnce").get<bool>());
        REQUIRE_FALSE(admins.at(2).at("isDeactivated").get<bool>());
    }
}

TEST_CASE("server::admin_admin")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    const int admin_id{ env.admin.id };

    auto request = [&env](int id) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "admin_id", std::to_string(id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "admin_id", std::to_string(admin_id));
        httplib::Response res;
        server::admin_admin(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 404 for an unknown admin")
    {
        httplib::Response res;
        server::admin_admin(request(999), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("returns the admin description")
    {
        httplib::Response res;
        server::admin_admin(request(admin_id), res, env.session(), db);

        const nlohmann::json admin = nlohmann::json::parse(res.body);
        REQUIRE(admin.at("id") == admin_id);
        REQUIRE(admin.at("name") == "admin");
        REQUIRE_FALSE(admin.at("isSuperAdmin").get<bool>());
        REQUIRE_FALSE(admin.at("isLoggedOnce").get<bool>());
        REQUIRE_FALSE(admin.at("isDeactivated").get<bool>());
    }
}

TEST_CASE("server::admin_add_admin")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](const std::string& username) {
        httplib::Request req{ env.admin_request() };
        st::set_param(req, "username", username);
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_param(req, "username", "new-admin");
        httplib::Response res;
        server::admin_add_admin(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 without a username param")
    {
        httplib::Request req{ env.admin_request() };
        httplib::Response res;
        server::admin_add_admin(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing username field");
    }

    SECTION("returns 400 for an invalid username")
    {
        httplib::Response res;
        server::admin_add_admin(request("<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the username already exists")
    {
        REQUIRE(st::add_user(db, "alice").id != 0);

        httplib::Response res;
        server::admin_add_admin(request("alice"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Username already exists");
    }

    SECTION("adds the admin")
    {
        httplib::Response res;
        server::admin_add_admin(request("new-admin"), res, env.session(), db);

        const nlohmann::json admin = nlohmann::json::parse(res.body);
        REQUIRE(admin.at("id") == 3);
        REQUIRE(db.is_admin(3));
    }
}

TEST_CASE("server::admin_update_admin")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    const int admin_id{ env.admin.id };

    auto request = [&env, admin_id](const std::string& username) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "admin_id", std::to_string(admin_id));
        st::set_param(req, "username", username);
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "admin_id", std::to_string(admin_id));
        st::set_param(req, "username", "boss-renamed");
        httplib::Response res;
        server::admin_update_admin(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 without a username param")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "admin_id", std::to_string(admin_id));
        httplib::Response res;
        server::admin_update_admin(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing username field");
    }

    SECTION("returns 400 for an invalid username")
    {
        httplib::Response res;
        server::admin_update_admin(request("<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the username already exists")
    {
        REQUIRE(st::add_user(db, "alice").id != 0);

        httplib::Response res;
        server::admin_update_admin(request("alice"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
    }

    SECTION("renames the admin")
    {
        httplib::Response res;
        server::admin_update_admin(request("boss-renamed"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        const std::optional<User> renamed{ db.user("boss-renamed") };
        REQUIRE(renamed.has_value());
        REQUIRE(renamed->id == admin_id);
    }

    SECTION("returns 500 when the user does not exist")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "admin_id", "999");
        st::set_param(req, "username", "renamed");
        httplib::Response res;
        server::admin_update_admin(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}
