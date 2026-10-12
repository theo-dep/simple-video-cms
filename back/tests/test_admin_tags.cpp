// Tests of the admin tags module of server.cpp:
// admin_tag_list, admin_add_tag, admin_update_tag, admin_delete_tag

#include "server_test.hpp"

TEST_CASE("server::admin_tag_list")
{
    st::AdminApiEnv env;
    REQUIRE(env.db().add_tag("Coudes").has_value());
    REQUIRE(env.db().add_tag("Genoux").has_value());

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_tag_list(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_tag_list(env.user_request(), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("lists the tags sorted by name")
    {
        httplib::Response res;
        server::admin_tag_list(env.admin_request(), res, env.session(), env.db());

        const nlohmann::json tags = nlohmann::json::parse(res.body);
        REQUIRE(tags.size() == 2);
        REQUIRE(tags.at(0).at("name") == "Coudes");
        REQUIRE(tags.at(1).at("name") == "Genoux");
    }
}

TEST_CASE("server::admin_add_tag")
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
        server::admin_add_tag(request("<script>"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("returns 409 when the tag already exists")
    {
        REQUIRE(env.db().add_tag("Coudes").has_value());

        httplib::Response res;
        server::admin_add_tag(request("Coudes"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Tag already exists");
    }

    SECTION("adds the tag")
    {
        httplib::Response res;
        server::admin_add_tag(request("Coudes"), res, env.session(), env.db());

        const nlohmann::json tag = nlohmann::json::parse(res.body);
        REQUIRE(tag.at("id").is_number_integer());

        REQUIRE(env.db().tag_exists("Coudes"));
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_param(req, "name", "Coudes");
        httplib::Response res;
        server::admin_add_tag(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_update_tag")
{
    st::AdminApiEnv env;
    const int tag_id{ env.db().add_tag("Coudes").value_or(0) };

    auto request = [&env, tag_id](const std::string& name) {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "tag_id", std::to_string(tag_id));
        st::set_param(req, "name", name);
        return req;
    };

    SECTION("returns 400 without a name param")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "tag_id", std::to_string(tag_id));
        httplib::Response res;
        server::admin_update_tag(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing tag name field");
    }

    SECTION("returns 400 for an invalid name")
    {
        httplib::Response res;
        server::admin_update_tag(request("<script>"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("renames the tag")
    {
        httplib::Response res;
        server::admin_update_tag(request("Genoux"), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(env.db().tag_exists("Coudes"));
        REQUIRE(env.db().tag_exists("Genoux"));
    }

    SECTION("returns 500 for an unknown tag")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "tag_id", "999");
        st::set_param(req, "name", "Genoux");
        httplib::Response res;
        server::admin_update_tag(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "tag_id", std::to_string(tag_id));
        st::set_param(req, "name", "Genoux");
        httplib::Response res;
        server::admin_update_tag(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}

TEST_CASE("server::admin_delete_tag")
{
    st::AdminApiEnv env;
    const int tag_id{ env.db().add_tag("Coudes").value_or(0) };

    SECTION("deletes the tag")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "tag_id", std::to_string(tag_id));
        httplib::Response res;
        server::admin_delete_tag(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE_FALSE(env.db().tag_exists("Coudes"));
    }

    SECTION("returns 500 for an unknown tag")
    {
        httplib::Request req{ env.admin_request() };
        st::set_path_param(req, "tag_id", "999");
        httplib::Response res;
        server::admin_delete_tag(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::InternalServerError_500);
    }

    SECTION("returns 401 without admin session")
    {
        httplib::Request req;
        st::set_path_param(req, "tag_id", std::to_string(tag_id));
        httplib::Response res;
        server::admin_delete_tag(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }
}
