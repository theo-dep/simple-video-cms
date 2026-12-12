#include "admin_api_env.h"
#include "request_builders.h"

#include <database.h>
#include <modules/admin/locations.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

TEST_CASE("server::admin_location_list")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_location_list(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_location_list(env.user_request(), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the locations of the database")
    {
        REQUIRE(db.add_location("Grenoble").has_value());
        REQUIRE(db.add_location("Valence").has_value());

        httplib::Response res;
        server::admin_location_list(env.admin_request(), res, env.session(), db);

        const nlohmann::json locations = nlohmann::json::parse(res.body);
        REQUIRE(locations.size() == 2);
        REQUIRE(locations.at(0).at("name") == "Grenoble");
        REQUIRE(locations.at(1).at("name") == "Valence");
    }
}

TEST_CASE("server::admin_add_location")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](const std::string& name) {
        httplib::Request req{ env.admin_request() };
        st::set_param(req, "name", name);
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_param(req, "name", "Grenoble");
        httplib::Response res;
        server::admin_add_location(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_add_location(request("<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the location already exists")
    {
        REQUIRE(db.add_location("Grenoble").has_value());

        httplib::Response res;
        server::admin_add_location(request("grenoble"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Location already exists");
    }

    SECTION("adds the location")
    {
        httplib::Response res;
        server::admin_add_location(request("Grenoble"), res, env.session(), db);

        const nlohmann::json location = nlohmann::json::parse(res.body);
        REQUIRE(location.at("id") == 1);
        REQUIRE(db.location_exists("Grenoble"));
    }
}

TEST_CASE("server::admin_update_location")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int location_id, const std::string& name) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "location_id", std::to_string(location_id));
        st::set_param(req, "name", name);
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "location_id", "1");
        st::set_param(req, "name", "Valence");
        httplib::Response res;
        server::admin_update_location(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 without a name param")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "location_id", "1");
        httplib::Response res;
        server::admin_update_location(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing location name field");
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_update_location(request(1, "<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("renames the location")
    {
        const int location_id{ db.add_location("Grenoble").value() };

        httplib::Response res;
        server::admin_update_location(request(location_id, "Valence"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE(db.location_exists("Valence"));
        REQUIRE(!db.location_exists("Grenoble"));
    }

    SECTION("returns 500 when the location does not exist")
    {
        httplib::Response res;
        server::admin_update_location(request(999, "Valence"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}

TEST_CASE("server::admin_delete_location")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int location_id) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "location_id", std::to_string(location_id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "location_id", "1");
        httplib::Response res;
        server::admin_delete_location(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("deletes the location")
    {
        const int location_id{ db.add_location("Grenoble").value() };

        httplib::Response res;
        server::admin_delete_location(request(location_id), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE(!db.location_exists("Grenoble"));
    }

    SECTION("returns 500 when the location does not exist")
    {
        httplib::Response res;
        server::admin_delete_location(request(999), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}
