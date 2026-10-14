#include "server_test.hpp"

#include <serverutil.h>

#include <catch2/catch_test_macros.hpp>

TEST_CASE("server::validate_text")
{
    httplib::Response res;

    SECTION("allows letters, digits and the punctuation allow list")
    {
        REQUIRE(server::validate_text(res, "Hello World!"));
        REQUIRE(server::validate_text(res, "L'episode 12: (a, b). C'est l'ete ?"));
        REQUIRE(server::validate_text(res, "accented: \xC3\xA9\xC3\xA8\xC3\xA0")); // UTF-8 accented letters
        REQUIRE(res.status == -1);
    }

    SECTION("rejects other special characters")
    {
        REQUIRE_FALSE(server::validate_text(res, "<script>alert(1)</script>"));
        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }
}

TEST_CASE("server::validate_date")
{
    httplib::Response res;

    SECTION("allows digits, dashes and slashes")
    {
        REQUIRE(server::validate_date(res, "2026-01-02"));
        REQUIRE(server::validate_date(res, "02/01/2026"));
        REQUIRE(res.status == -1);
    }

    SECTION("rejects other characters")
    {
        REQUIRE_FALSE(server::validate_date(res, "02.01.2026"));
        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }
}

TEST_CASE("server::extract_ids")
{
    SECTION("parses a comma separated list")
    {
        const std::vector<int> ids{ server::extract_ids("1,2,3") };
        REQUIRE(ids == std::vector<int>{ 1, 2, 3 });
    }

    SECTION("filters out empty and non positive values")
    {
        const std::vector<int> ids{ server::extract_ids("abc,0,2,-1,3") };
        REQUIRE(ids == std::vector<int>{ 2, 3 });
    }

    SECTION("returns an empty list for an empty value")
    {
        REQUIRE(server::extract_ids("").empty());
    }
}

TEST_CASE("server::session_id_from_req")
{
    httplib::Request req;
    st::set_cookie(req, "deadbeef");

    SECTION("extracts the session id from the cookie header")
    {
        REQUIRE(server::session_id_from_req(req) == "deadbeef");
    }

    SECTION("returns an empty string without cookie header")
    {
        httplib::Request empty_req;
        REQUIRE(server::session_id_from_req(empty_req).empty());
    }
}

TEST_CASE("server::authenticated_user")
{
    st::TestEnv env;
    Session session;
    const st::TestUser user{ st::add_user(env, "alice", "alice-password") };

    SECTION("returns the user id of a valid session")
    {
        httplib::Request req;
        st::authenticate(req, session, user.id);
        REQUIRE(server::authenticated_user(req, session) == user.id);
    }

    SECTION("returns an invalid user id without session")
    {
        httplib::Request req;
        REQUIRE(server::authenticated_user(req, session) == Session::invalid_user_id());
    }
}

TEST_CASE("server::authenticated_admin")
{
    st::TestEnv env;
    Session session;
    const st::TestUser admin{ st::add_admin(env, "boss", "boss-password") };
    const st::TestUser user{ st::add_user(env, "alice", "alice-password") };

    SECTION("returns the user id for an admin session")
    {
        httplib::Request req;
        st::authenticate(req, session, admin.id);
        REQUIRE(server::authenticated_admin(req, session, env.db()) == admin.id);
    }

    SECTION("returns an invalid user id for a non admin session")
    {
        httplib::Request req;
        st::authenticate(req, session, user.id);
        REQUIRE(server::authenticated_admin(req, session, env.db()) == Session::invalid_user_id());
    }

    SECTION("returns an invalid user id without session")
    {
        httplib::Request req;
        REQUIRE(server::authenticated_admin(req, session, env.db()) == Session::invalid_user_id());
    }
}
