#include "server_test.hpp"

#include <modules/admin/stats.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

TEST_CASE("server::admin_stats")
{
    st::AdminApiEnv env;
    st::add_video(env.env(), "Video");
    REQUIRE(env.db().add_group("group").has_value());

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_stats(req, res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_stats(env.user_request(), res, env.session(), env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns the entity counts for an admin")
    {
        // boss + alice + super admin not created in this environment
        const int user_count{ 2 };

        httplib::Response res;
        server::admin_stats(env.admin_request(), res, env.session(), env.db());

        const nlohmann::json stats = nlohmann::json::parse(res.body);
        REQUIRE(stats.at("userCount") == user_count);
        REQUIRE(stats.at("videoCount") == 1);
        REQUIRE(stats.at("groupCount") == 1);
    }
}
