#include "admin_api_env.h"
#include "request_builders.h"

#include <database.h>
#include <modules/admin/tags.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

TEST_CASE("server::admin_tag_list")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_tag_list(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_tag_list(env.user_request(), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the tags of the database")
    {
        REQUIRE(db.add_tag("Coudes").has_value());
        REQUIRE(db.add_tag("Genoux").has_value());

        httplib::Response res;
        server::admin_tag_list(env.admin_request(), res, env.session(), db);

        const nlohmann::json tags = nlohmann::json::parse(res.body);
        REQUIRE(tags.size() == 2);
        REQUIRE(tags.at(0).at("name") == "Coudes");
        REQUIRE(tags.at(1).at("name") == "Genoux");
    }
}

TEST_CASE("server::admin_add_tag")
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
        st::set_param(req, "name", "Coudes");
        httplib::Response res;
        server::admin_add_tag(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_add_tag(request("<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the tag already exists")
    {
        REQUIRE(db.add_tag("Coudes").has_value());

        httplib::Response res;
        server::admin_add_tag(request("coudes"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Tag already exists");
    }

    SECTION("adds the tag")
    {
        httplib::Response res;
        server::admin_add_tag(request("Coudes"), res, env.session(), db);

        const nlohmann::json tag = nlohmann::json::parse(res.body);
        REQUIRE(tag.at("id") == 1);
        REQUIRE(db.tag_exists("Coudes"));
    }
}

TEST_CASE("server::admin_update_tag")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int tag_id, const std::string& name) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "tag_id", std::to_string(tag_id));
        st::set_param(req, "name", name);
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "tag_id", "1");
        st::set_param(req, "name", "Genoux");
        httplib::Response res;
        server::admin_update_tag(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 without a name param")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "tag_id", "1");
        httplib::Response res;
        server::admin_update_tag(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing tag name field");
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_update_tag(request(1, "<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("renames the tag")
    {
        const int tag_id{ db.add_tag("Coudes").value() };

        httplib::Response res;
        server::admin_update_tag(request(tag_id, "Genoux"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE(db.tag_exists("Genoux"));
        REQUIRE(!db.tag_exists("Coudes"));
    }

    SECTION("returns 500 when the tag does not exist")
    {
        httplib::Response res;
        server::admin_update_tag(request(999, "Genoux"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}

TEST_CASE("server::admin_delete_tag")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int tag_id) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "tag_id", std::to_string(tag_id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "tag_id", "1");
        httplib::Response res;
        server::admin_delete_tag(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("deletes the tag")
    {
        const int tag_id{ db.add_tag("Coudes").value() };

        httplib::Response res;
        server::admin_delete_tag(request(tag_id), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE(!db.tag_exists("Coudes"));
    }

    SECTION("returns 500 when the tag does not exist")
    {
        httplib::Response res;
        server::admin_delete_tag(request(999), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}
