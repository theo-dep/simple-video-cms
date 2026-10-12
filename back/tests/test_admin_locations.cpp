// Tests of the admin locations module of server.cpp:
// admin_location_list, admin_add_location, admin_update_location, admin_delete_location

#include "server_test.hpp"

TEST_CASE("server::admin_location_list")
{
    st::AdminApiEnv env;
    REQUIRE(env.db().add_location("Grenoble").has_value());
    REQUIRE(env.db().add_location("Valence").has_value());

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_location_list(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_location_list(env.user_request(), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the locations sorted by name")
    {
        httplib::Response res;
        server::admin_location_list(env.admin_request(), res, env.session(), env.db());

        const nlohmann::json locations = nlohmann::json::parse(res.body);
        REQUIRE(locations.size() == 2);
        REQUIRE(locations.at(0).at("name") == "Grenoble");
        REQUIRE(locations.at(1).at("name") == "Valence");
    }
}

TEST_CASE("server::admin_add_location")
{
    st::AdminApiEnv env;

    auto request = [&env](const std::string& name) {
        httplib::Request req{ env.admin_request() };
        st::set_param(req, "name", name);
        return req;
    };

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_add_location(request("<script>"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the location already exists")
    {
        REQUIRE(env.db().add_location("Grenoble").has_value());

        httplib::Response res;
        server::admin_add_location(request("Grenoble"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Location already exists");
    }

    SECTION("adds the location")
    {
        httplib::Response res;
        server::admin_add_location(request("Grenoble"), res, env.session(), env.db());

        const nlohmann::json location = nlohmann::json::parse(res.body);
        REQUIRE(location.at("id").is_number_integer());

        const std::optional added{ env.db().location(location.at("id").get<int>()) };
        REQUIRE(added.has_value());
        REQUIRE(added->name == "Grenoble");
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_param(req, "name", "Grenoble");
        httplib::Response res;
        server::admin_add_location(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_update_location")
{
    st::AdminApiEnv env;
    const int location_id{ env.db().add_location("Grenoble").value_or(0) };

    auto request = [&env, location_id](const std::string& name) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "location_id", std::to_string(location_id));
        st::set_param(req, "name", name);
        return req;
    };

    SECTION("returns 400 without a name param")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "location_id", std::to_string(location_id));
        httplib::Response res;
        server::admin_update_location(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing location name field");
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_update_location(request("<script>"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("renames the location")
    {
        httplib::Response res;
        server::admin_update_location(request("Valence"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE(env.db().location(location_id).has_value());
        REQUIRE(env.db().location(location_id)->name == "Valence");
    }

    SECTION("returns 500 for an unknown location")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "location_id", "999");
        st::set_param(req, "name", "Valence");
        httplib::Response res;
        server::admin_update_location(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "location_id", std::to_string(location_id));
        st::set_param(req, "name", "Valence");
        httplib::Response res;
        server::admin_update_location(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_delete_location")
{
    st::AdminApiEnv env;
    const int location_id{ env.db().add_location("Grenoble").value_or(0) };

    SECTION("deletes the location")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "location_id", std::to_string(location_id));
        httplib::Response res;
        server::admin_delete_location(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(env.db().location(location_id).has_value());
    }

    SECTION("returns 500 for an unknown location")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "location_id", "999");
        httplib::Response res;
        server::admin_delete_location(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "location_id", std::to_string(location_id));
        httplib::Response res;
        server::admin_delete_location(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}
