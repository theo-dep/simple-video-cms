// Tests of the admin authors module of server.cpp:
// admin_author_list, admin_add_author, admin_update_author, admin_delete_author

#include "server_test.hpp"

TEST_CASE("server::admin_author_list")
{
    st::AdminApiEnv env;
    REQUIRE(env.db().add_author("Quyen").has_value());
    REQUIRE(env.db().add_author("Ben").has_value());

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_author_list(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_author_list(env.user_request(), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the authors sorted by name")
    {
        httplib::Response res;
        server::admin_author_list(env.admin_request(), res, env.session(), env.db());

        const nlohmann::json authors = nlohmann::json::parse(res.body);
        REQUIRE(authors.size() == 2);
        REQUIRE(authors.at(0).at("name") == "Ben");
        REQUIRE(authors.at(1).at("name") == "Quyen");
    }
}

TEST_CASE("server::admin_add_author")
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
        server::admin_add_author(request("<script>"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the author already exists")
    {
        REQUIRE(env.db().add_author("Quyen").has_value());

        httplib::Response res;
        server::admin_add_author(request("Quyen"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Author already exists");
    }

    SECTION("adds the author")
    {
        httplib::Response res;
        server::admin_add_author(request("Quyen"), res, env.session(), env.db());

        const nlohmann::json author = nlohmann::json::parse(res.body);
        REQUIRE(author.at("id").is_number_integer());

        REQUIRE(env.db().author_exists("Quyen"));
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_param(req, "name", "Quyen");
        httplib::Response res;
        server::admin_add_author(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_update_author")
{
    st::AdminApiEnv env;
    const int author_id{ env.db().add_author("Quyen").value_or(0) };

    auto request = [&env, author_id](const std::string& name) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "author_id", std::to_string(author_id));
        st::set_param(req, "name", name);
        return req;
    };

    SECTION("returns 400 without a name param")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "author_id", std::to_string(author_id));
        httplib::Response res;
        server::admin_update_author(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing author name field");
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_update_author(request("<script>"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("renames the author")
    {
        httplib::Response res;
        server::admin_update_author(request("Flo"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(env.db().author_exists("Quyen"));
        REQUIRE(env.db().author_exists("Flo"));
    }

    SECTION("returns 500 for an unknown author")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "author_id", "999");
        st::set_param(req, "name", "Flo");
        httplib::Response res;
        server::admin_update_author(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "author_id", std::to_string(author_id));
        st::set_param(req, "name", "Flo");
        httplib::Response res;
        server::admin_update_author(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_delete_author")
{
    st::AdminApiEnv env;
    const int author_id{ env.db().add_author("Quyen").value_or(0) };

    SECTION("deletes the author")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "author_id", std::to_string(author_id));
        httplib::Response res;
        server::admin_delete_author(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(env.db().author_exists("Quyen"));
    }

    SECTION("returns 500 for an unknown author")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "author_id", "999");
        httplib::Response res;
        server::admin_delete_author(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "author_id", std::to_string(author_id));
        httplib::Response res;
        server::admin_delete_author(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}
