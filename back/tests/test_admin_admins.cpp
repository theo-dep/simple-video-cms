// Tests of the admin admins module of server.cpp:
// admin_admin_list, admin_admin, admin_add_admin, admin_update_admin

#include "server_test.hpp"

TEST_CASE("server::admin_admin_list")
{
    st::AdminApiEnv env;
    REQUIRE(env.env().db().add_super_admin("root", "salt").has_value());
    REQUIRE(env.db().deactivate_user(env.admin().id, true).has_value());

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_admin_list(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_admin_list(env.user_request(), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the admins with their flags")
    {
        httplib::Response res;
        server::admin_admin_list(env.admin_request(), res, env.session(), env.db());

        const nlohmann::json admins = nlohmann::json::parse(res.body);
        REQUIRE(admins.size() == 2);

        // boss and root, sorted by name: alice is a plain user, not listed
        REQUIRE(admins.at(0).at("name") == "boss");
        REQUIRE(admins.at(0).at("isSuperAdmin").get<bool>() == false);
        REQUIRE(admins.at(0).at("isLoggedOnce").get<bool>() == true);
        REQUIRE(admins.at(0).at("isDeactivated").get<bool>() == true);

        REQUIRE(admins.at(1).at("name") == "root");
        REQUIRE(admins.at(1).at("isSuperAdmin").get<bool>() == true);
        REQUIRE(admins.at(1).at("isLoggedOnce").get<bool>() == false);
    }
}

TEST_CASE("server::admin_admin")
{
    st::AdminApiEnv env;

    SECTION("returns 404 for an unknown admin")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "admin_id", "999");
        httplib::Response res;
        server::admin_admin(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("returns the admin description")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "admin_id", std::to_string(env.admin().id));
        httplib::Response res;
        server::admin_admin(req, res, env.session(), env.db());

        const nlohmann::json admin = nlohmann::json::parse(res.body);
        REQUIRE(admin.at("id") == env.admin().id);
        REQUIRE(admin.at("name") == "boss");
        REQUIRE_FALSE(admin.at("isSuperAdmin").get<bool>());
        REQUIRE(admin.at("isLoggedOnce").get<bool>());
        REQUIRE_FALSE(admin.at("isDeactivated").get<bool>());
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "admin_id", std::to_string(env.admin().id));
        httplib::Response res;
        server::admin_admin(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_add_admin")
{
    st::AdminApiEnv env;

    auto request = [&env](const std::string& username) {
        httplib::Request req{ env.admin_request() };
        st::set_param(req, "username", username);
        return req;
    };

    SECTION("returns 400 without a username param")
    {
        httplib::Request req{ env.admin_request() };
        httplib::Response res;
        server::admin_add_admin(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing username field");
    }

    SECTION("returns 400 for an invalid username")
    {
        httplib::Response res;
        server::admin_add_admin(request("<script>"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the username already exists")
    {
        httplib::Response res;
        server::admin_add_admin(request("alice"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Username already exists");
    }

    SECTION("adds the admin")
    {
        httplib::Response res;
        server::admin_add_admin(request("new-admin"), res, env.session(), env.db());

        const nlohmann::json admin = nlohmann::json::parse(res.body);
        REQUIRE(admin.at("id").is_number_integer());
        REQUIRE(env.db().is_admin(admin.at("id").get<int>()));
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_param(req, "username", "new-admin");
        httplib::Response res;
        server::admin_add_admin(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_update_admin")
{
    st::AdminApiEnv env;

    auto request = [&env](const std::string& username) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "admin_id", std::to_string(env.admin().id));
        st::set_param(req, "username", username);
        return req;
    };

    SECTION("returns 400 without a username param")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "admin_id", std::to_string(env.admin().id));
        httplib::Response res;
        server::admin_update_admin(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing username field");
    }

    SECTION("returns 400 for an invalid username")
    {
        httplib::Response res;
        server::admin_update_admin(request("<script>"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the username already exists")
    {
        httplib::Response res;
        server::admin_update_admin(request("alice"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
    }

    SECTION("renames the admin")
    {
        httplib::Response res;
        server::admin_update_admin(request("boss-renamed"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE(env.db().user(env.admin().id).has_value());
        REQUIRE(env.db().user(env.admin().id)->name == "boss-renamed");
    }

    SECTION("returns 500 for an unknown admin")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "admin_id", "999");
        st::set_param(req, "username", "renamed");
        httplib::Response res;
        server::admin_update_admin(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "admin_id", std::to_string(env.admin().id));
        st::set_param(req, "username", "boss-renamed");
        httplib::Response res;
        server::admin_update_admin(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}
