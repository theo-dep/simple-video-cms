#include "admin_api_env.h"
#include "request_builders.h"

#include <database.h>
#include <modules/admin/authors.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

TEST_CASE("server::admin_author_list")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_author_list(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_author_list(env.user_request(), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the authors of the database")
    {
        REQUIRE(db.add_author("Quyen").has_value());
        REQUIRE(db.add_author("Flo").has_value());

        httplib::Response res;
        server::admin_author_list(env.admin_request(), res, env.session(), db);

        const nlohmann::json authors = nlohmann::json::parse(res.body);
        REQUIRE(authors.size() == 2);
        REQUIRE(authors.at(0).at("name") == "Flo");
        REQUIRE(authors.at(1).at("name") == "Quyen");
    }
}

TEST_CASE("server::admin_add_author")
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
        st::set_param(req, "name", "Quyen");
        httplib::Response res;
        server::admin_add_author(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_add_author(request("<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the author already exists")
    {
        REQUIRE(db.add_author("Quyen").has_value());

        httplib::Response res;
        server::admin_add_author(request("quyen"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Author already exists");
    }

    SECTION("adds the author")
    {
        httplib::Response res;
        server::admin_add_author(request("Quyen"), res, env.session(), db);

        const nlohmann::json author = nlohmann::json::parse(res.body);
        REQUIRE(author.at("id") == 1);
        REQUIRE(db.author_exists("Quyen"));
    }
}

TEST_CASE("server::admin_update_author")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int author_id, const std::string& name) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "author_id", std::to_string(author_id));
        st::set_param(req, "name", name);
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "author_id", "1");
        st::set_param(req, "name", "Flo");
        httplib::Response res;
        server::admin_update_author(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 without a name param")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "author_id", "1");
        httplib::Response res;
        server::admin_update_author(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing author name field");
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_update_author(request(1, "<script>"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("renames the author")
    {
        const int author_id{ db.add_author("Quyen").value() };

        httplib::Response res;
        server::admin_update_author(request(author_id, "Flo"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE(db.author_exists("Flo"));
        REQUIRE(!db.author_exists("Quyen"));
    }

    SECTION("returns 500 when the author does not exist")
    {
        httplib::Response res;
        server::admin_update_author(request(999, "Flo"), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}

TEST_CASE("server::admin_delete_author")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    auto request = [&env](int author_id) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "author_id", std::to_string(author_id));
        return req;
    };

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "author_id", "1");
        httplib::Response res;
        server::admin_delete_author(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("deletes the author")
    {
        const int author_id{ db.add_author("Quyen").value() };

        httplib::Response res;
        server::admin_delete_author(request(author_id), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE(!db.author_exists("Quyen"));
    }

    SECTION("returns 500 when the author does not exist")
    {
        httplib::Response res;
        server::admin_delete_author(request(999), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }
}
