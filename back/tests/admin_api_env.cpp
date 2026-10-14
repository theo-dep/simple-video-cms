#include "admin_api_env.h"

#include <catch2/catch_test_macros.hpp>

namespace st
{
    AdminApiEnv::AdminApiEnv()
    {
        admin = st::add_admin(_env.db(), "admin");
        user = st::add_user(_env.db(), "user");

        REQUIRE(admin.id == admin_id);
        REQUIRE(user.id == user_id);
    }

    httplib::Request AdminApiEnv::admin_request()
    {
        httplib::Request req;
        authenticate(req, _session, admin.id);
        return req;
    }

    httplib::Request AdminApiEnv::user_request()
    {
        httplib::Request req;
        authenticate(req, _session, user.id);
        return req;
    }
}
