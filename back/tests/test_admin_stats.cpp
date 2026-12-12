#include "admin_api_env.h"
#include "database_seeding.h"

#include <database.h>
#include <modules/admin/stats.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

TEST_CASE("server::admin_stats")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        httplib::Response res;
        server::admin_stats(req, res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 401 for a non admin user")
    {
        httplib::Response res;
        server::admin_stats(env.user_request(), res, env.session(), db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns the entity counts for an admin")
    {
        REQUIRE(st::add_user(db, "bob").id != 0);
        REQUIRE(st::add_video(db, "Video") != 0);
        REQUIRE(db.add_group("Group").has_value());

        httplib::Response res;
        server::admin_stats(env.admin_request(), res, env.session(), db);

        const nlohmann::json stats = nlohmann::json::parse(res.body);
        // the seeded admin and user of the environment plus "bob"
        REQUIRE(stats.at("userCount") == 3);
        REQUIRE(stats.at("videoCount") == 1);
        REQUIRE(stats.at("groupCount") == 1);
    }
}
