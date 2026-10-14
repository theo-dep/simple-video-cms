#include "server_test.hpp"

#include <modules/auth.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

TEST_CASE("server::refresh")
{
    st::TestEnv env;
    Session session;
    const int public_video{ st::add_video(env, "Public video") };
    const st::TestUser user{ st::add_user(env, "alice", "alice-password") };
    const st::TestUser admin{ st::add_admin(env, "boss", "boss-password") };
    const int private_video{ st::add_video(env, "Private video") };
    REQUIRE(env.db().add_video_user_rights(private_video, { user.id }));

    SECTION("returns the public videos for an anonymous request")
    {
        httplib::Request req;
        httplib::Response res;
        server::refresh(req, res, session, env.db());

        const nlohmann::json connected_user = nlohmann::json::parse(res.body);
        REQUIRE(connected_user.at("id") == 0);
        REQUIRE_FALSE(connected_user.at("isAdmin").get<bool>());
        REQUIRE(connected_user.at("videos").size() == 1);
        REQUIRE(connected_user.at("videos").at(0).at("id") == public_video);
        REQUIRE(connected_user.at("videos").at(0).at("title") == "Public video");
    }

    SECTION("returns the allowed videos of a connected user with bookmarks")
    {
        env.db().set_bookmark(user.id, public_video, true);

        httplib::Request req;
        st::authenticate(req, session, user.id);
        httplib::Response res;
        server::refresh(req, res, session, env.db());

        const nlohmann::json connected_user = nlohmann::json::parse(res.body);
        REQUIRE(connected_user.at("id") == user.id);
        REQUIRE(connected_user.at("name") == "alice");
        REQUIRE_FALSE(connected_user.at("isAdmin").get<bool>());
        REQUIRE(connected_user.at("videos").size() == 2);
        // videos are sorted by title: Private video, Public video
        REQUIRE(connected_user.at("videos").at(0).at("id") == private_video);
        REQUIRE_FALSE(connected_user.at("videos").at(0).at("bookmarked").get<bool>());
        REQUIRE(connected_user.at("videos").at(1).at("id") == public_video);
        REQUIRE(connected_user.at("videos").at(1).at("bookmarked").get<bool>());
    }

    SECTION("returns all the videos for an admin")
    {
        httplib::Request req;
        st::authenticate(req, session, admin.id);
        httplib::Response res;
        server::refresh(req, res, session, env.db());

        const nlohmann::json connected_user = nlohmann::json::parse(res.body);
        REQUIRE(connected_user.at("isAdmin").get<bool>());
        REQUIRE(connected_user.at("videos").size() == 2);
    }

    SECTION("returns 404 when the user of the session is gone")
    {
        httplib::Request req;
        st::authenticate(req, session, user.id);
        REQUIRE(env.db().delete_user(user.id));

        httplib::Response res;
        server::refresh(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
        REQUIRE(res.body == "Unknown user");
    }
}

TEST_CASE("server::login")
{
    st::TestEnv env;
    Session session;

    SECTION("returns 404 for an empty username")
    {
        httplib::Request req;
        st::set_param(req, "username", "  ");
        httplib::Response res;
        server::login(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
        REQUIRE(res.body == "Empty username");
    }

    SECTION("returns 404 for an unknown username")
    {
        httplib::Request req;
        st::set_param(req, "username", "ghost");
        httplib::Response res;
        server::login(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
        REQUIRE(res.body == "Unknown username");
    }

    SECTION("returns 204 on first connection without password")
    {
        const st::TestUser user{ st::add_user(env, "newbie") };
        httplib::Request req;
        st::set_param(req, "username", user.name);
        httplib::Response res;
        server::login(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::NoContent_204);
    }

    SECTION("returns 400 for an invalid password")
    {
        const st::TestUser user{ st::add_user(env, "alice", "alice-password") };
        httplib::Request req;
        st::set_param(req, "username", user.name);
        st::set_param(req, "password", "wrong-password");
        httplib::Response res;
        server::login(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Invalid password");
    }

    SECTION("returns 423 for a deactivated user")
    {
        const st::TestUser user{ st::add_user(env, "alice", "alice-password") };
        REQUIRE(env.db().deactivate_user(user.id, true).has_value());

        httplib::Request req;
        st::set_param(req, "username", user.name);
        st::set_param(req, "password", "alice-password");
        httplib::Response res;
        server::login(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::Locked_423);
        REQUIRE(res.body == "Deactivated user");
    }

    SECTION("returns 200 with a session cookie for valid credentials")
    {
        const st::TestUser user{ st::add_user(env, "alice", "alice-password") };
        httplib::Request req;
        st::set_param(req, "username", user.name);
        st::set_param(req, "password", "alice-password");
        httplib::Response res;
        server::login(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);

        const std::string cookie{ res.get_header_value("Set-Cookie") };
        REQUIRE(cookie.find("id=") != std::string::npos);
        REQUIRE(cookie.find("HttpOnly") != std::string::npos);

        const std::string session_id{ Session::extract_session_id_from_cookie(cookie) };
        REQUIRE(session.user_from_session(session_id) == user.id);
    }
}

TEST_CASE("server::logout")
{
    st::TestEnv env;
    Session session;
    const st::TestUser user{ st::add_user(env, "alice", "alice-password") };

    httplib::Request req;
    st::authenticate(req, session, user.id);
    httplib::Response res;
    server::logout(req, res, session);

    SECTION("resets the session cookie and removes the session")
    {
        const std::string cookie{ res.get_header_value("Set-Cookie") };
        REQUIRE(cookie.find("Max-Age=0") != std::string::npos);
        REQUIRE(session.user_from_session(Session::extract_session_id_from_cookie(cookie)) == Session::invalid_user_id());
    }
}

TEST_CASE("server::add_password")
{
    st::TestEnv env;

    SECTION("returns 404 for an unknown username")
    {
        httplib::Request req;
        st::set_param(req, "username", "ghost");
        httplib::Response res;
        server::add_password(req, res, env.db());

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("returns 401 when the password is already set")
    {
        const st::TestUser user{ st::add_user(env, "alice", "alice-password") };
        httplib::Request req;
        st::set_param(req, "username", user.name);
        st::set_param(req, "password", "new-password");
        st::set_param(req, "confirmPassword", "new-password");
        httplib::Response res;
        server::add_password(req, res, env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
        REQUIRE(res.body == "Password already set");
    }

    SECTION("returns 409 when the passwords do not match")
    {
        const st::TestUser user{ st::add_user(env, "newbie") };
        httplib::Request req;
        st::set_param(req, "username", user.name);
        st::set_param(req, "password", "new-password");
        st::set_param(req, "confirmPassword", "other-password");
        httplib::Response res;
        server::add_password(req, res, env.db());

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
    }

    SECTION("sets the password of a first connection user")
    {
        const st::TestUser user{ st::add_user(env, "newbie") };
        httplib::Request req;
        st::set_param(req, "username", user.name);
        st::set_param(req, "password", "new-password");
        st::set_param(req, "confirmPassword", "new-password");
        httplib::Response res;
        server::add_password(req, res, env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);

        Session session;
        httplib::Request login_req;
        st::set_param(login_req, "username", user.name);
        st::set_param(login_req, "password", "new-password");
        httplib::Response login_res;
        server::login(login_req, login_res, session, env.db());
        REQUIRE(login_res.status == httplib::StatusCode::OK_200);
    }
}

TEST_CASE("server::update_username")
{
    st::TestEnv env;
    Session session;
    const st::TestUser user{ st::add_user(env, "alice", "alice-password") };
    const st::TestUser other{ st::add_user(env, "bob", "bob-password") };

    auto request = [&session, &user](httplib::Request& req, const std::string& username) {
        st::authenticate(req, session, user.id);
        st::set_param(req, "username", username);
        st::set_param(req, "password", "alice-password");
    };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        st::set_param(req, "username", "alice-renamed");
        st::set_param(req, "password", "alice-password");
        httplib::Response res;
        server::update_username(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 for a missing username")
    {
        httplib::Request req;
        st::authenticate(req, session, user.id);
        httplib::Response res;
        server::update_username(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing username field");
    }

    SECTION("returns 400 for an invalid username")
    {
        httplib::Request req;
        request(req, "<script>");
        httplib::Response res;
        server::update_username(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("a missing password param never matches the stored password")
    {
        // crypto::sha512 of a missing param is a non-empty hash: the handler
        // falls through the empty check up to the password comparison
        httplib::Request req;
        st::authenticate(req, session, user.id);
        st::set_param(req, "username", "alice-renamed");
        httplib::Response res;
        server::update_username(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
        REQUIRE(res.body == "Invalid password");
    }

    SECTION("returns 409 when the new username already exists")
    {
        httplib::Request req;
        request(req, other.name);
        httplib::Response res;
        server::update_username(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
    }

    SECTION("returns 401 for a wrong password")
    {
        httplib::Request req;
        st::authenticate(req, session, user.id);
        st::set_param(req, "username", "alice-renamed");
        st::set_param(req, "password", "wrong-password");
        httplib::Response res;
        server::update_username(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
        REQUIRE(res.body == "Invalid password");
    }

    SECTION("renames the user")
    {
        httplib::Request req;
        request(req, "alice-renamed");
        httplib::Response res;
        server::update_username(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);
        REQUIRE(env.db().user(user.id).has_value());
        REQUIRE(env.db().user(user.id)->name == "alice-renamed");
    }
}

TEST_CASE("server::update_password")
{
    st::TestEnv env;
    Session session;
    const st::TestUser user{ st::add_user(env, "alice", "alice-password") };

    auto request = [&session, &user](httplib::Request& req, const char* old_password, const char* new_password, const char* confirm_password) {
        st::authenticate(req, session, user.id);
        st::set_param(req, "oldPassword", old_password);
        st::set_param(req, "newPassword", new_password);
        st::set_param(req, "confirmPassword", confirm_password);
    };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        st::set_param(req, "oldPassword", "alice-password");
        st::set_param(req, "newPassword", "new-password");
        st::set_param(req, "confirmPassword", "new-password");
        httplib::Response res;
        server::update_password(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("a missing old password param never matches the stored password")
    {
        // crypto::sha512 of a missing param is a non-empty hash: the handler
        // falls through the empty check up to the old password comparison
        httplib::Request req;
        st::authenticate(req, session, user.id);
        st::set_param(req, "newPassword", "new-password");
        httplib::Response res;
        server::update_password(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
        REQUIRE(res.body == "Invalid old password");
    }

    SECTION("returns 401 for a wrong old password")
    {
        httplib::Request req;
        request(req, "wrong-password", "new-password", "new-password");
        httplib::Response res;
        server::update_password(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
        REQUIRE(res.body == "Invalid old password");
    }

    SECTION("returns 409 when the new passwords do not match")
    {
        httplib::Request req;
        request(req, "alice-password", "new-password", "other-password");
        httplib::Response res;
        server::update_password(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
    }

    SECTION("changes the password")
    {
        httplib::Request req;
        request(req, "alice-password", "new-password", "new-password");
        httplib::Response res;
        server::update_password(req, res, session, env.db());

        REQUIRE(res.status == httplib::StatusCode::OK_200);

        Session login_session;
        httplib::Request old_login_req;
        st::set_param(old_login_req, "username", user.name);
        st::set_param(old_login_req, "password", "alice-password");
        httplib::Response old_login_res;
        server::login(old_login_req, old_login_res, login_session, env.db());
        REQUIRE(old_login_res.status == httplib::StatusCode::BadRequest_400);

        httplib::Request new_login_req;
        st::set_param(new_login_req, "username", user.name);
        st::set_param(new_login_req, "password", "new-password");
        httplib::Response new_login_res;
        server::login(new_login_req, new_login_res, login_session, env.db());
        REQUIRE(new_login_res.status == httplib::StatusCode::OK_200);
    }
}
