#include "admin_api_env.h"
#include "database_seeding.h"
#include "request_builders.h"

#include <modules/auth.h>

#include <crypto.h>
#include <database.h>
#include <session.h>

#include <catch2/catch_test_macros.hpp>
#include <nlohmann/json.hpp>

TEST_CASE("server::refresh")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };

    SECTION("returns the public videos for an anonymous request")
    {
        const int public_video_id{ st::add_video(db, "Public video") };
        // a restricted video stays invisible without a session
        const int private_video_id{ st::add_video(db, "Private video") };
        REQUIRE(db.add_video_user_rights(private_video_id, { env.user.id }));

        httplib::Request req;
        httplib::Response res;
        server::refresh(req, res, session, db);

        const nlohmann::json connected_user = nlohmann::json::parse(res.body);
        REQUIRE(connected_user.at("id") == 0);
        REQUIRE_FALSE(connected_user.at("isAdmin").get<bool>());
        REQUIRE(connected_user.at("videos").size() == 1);
        REQUIRE(connected_user.at("videos").at(0).at("id") == public_video_id);
        REQUIRE(connected_user.at("videos").at(0).at("title") == "Public video");
    }

    SECTION("resolves the location name of the video, absent without location")
    {
        const int location_id{ db.add_location("Dojo").value() };
        REQUIRE(db.add_video("With location", std::nullopt, location_id, "video-content").has_value());
        REQUIRE(st::add_video(db, "Without location") != 0);

        httplib::Request req;
        httplib::Response res;
        server::refresh(req, res, session, db);

        const nlohmann::json connected_user = nlohmann::json::parse(res.body);
        REQUIRE(connected_user.at("videos").at(0).at("location") == "Dojo");
        REQUIRE(connected_user.at("videos").at(1).at("location").is_null());
    }

    SECTION("returns the allowed videos of a connected user with bookmarks")
    {
        const int private_video_id{ st::add_video(db, "Private video") };
        const int public_video_id{ st::add_video(db, "Public video") };
        REQUIRE(db.add_video_user_rights(private_video_id, { env.user.id }));
        REQUIRE(db.set_bookmark(env.user.id, public_video_id, true));

        httplib::Request req;
        st::authenticate(req, session, env.user.id);
        httplib::Response res;
        server::refresh(req, res, session, db);

        const nlohmann::json connected_user = nlohmann::json::parse(res.body);
        REQUIRE(connected_user.at("id") == env.user.id);
        REQUIRE(connected_user.at("name") == "user");
        REQUIRE_FALSE(connected_user.at("isAdmin").get<bool>());
        REQUIRE(connected_user.at("videos").size() == 2);
        REQUIRE(connected_user.at("videos").at(0).at("id") == private_video_id);
        REQUIRE_FALSE(connected_user.at("videos").at(0).at("bookmarked").get<bool>());
        REQUIRE(connected_user.at("videos").at(1).at("id") == public_video_id);
        REQUIRE(connected_user.at("videos").at(1).at("bookmarked").get<bool>());
    }

    SECTION("returns all the videos for an admin")
    {
        REQUIRE(st::add_video(db, "Private video") != 0);
        REQUIRE(st::add_video(db, "Public video") != 0);

        httplib::Request req;
        st::authenticate(req, session, env.admin.id);
        httplib::Response res;
        server::refresh(req, res, session, db);

        const nlohmann::json connected_user = nlohmann::json::parse(res.body);
        REQUIRE(connected_user.at("isAdmin").get<bool>());
        REQUIRE(connected_user.at("videos").size() == 2);
    }

    SECTION("returns 404 when the user of the session is gone")
    {
        httplib::Request req;
        st::authenticate(req, session, env.user.id);
        REQUIRE(db.delete_user(env.user.id));

        httplib::Response res;
        server::refresh(req, res, session, db);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
        REQUIRE(res.body == "Unknown user");
    }
}

TEST_CASE("server::login")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };
    const st::TestUser alice{ st::add_user(db, "alice", "alice-password") };

    auto login_request = [](const std::string& username, const char* password = nullptr) {
        httplib::Request req;
        st::set_param(req, "username", username);
        if (password != nullptr) {
            st::set_param(req, "password", password);
        }
        return req;
    };

    SECTION("returns 404 for an empty username")
    {
        httplib::Response res;
        server::login(login_request("  "), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
        REQUIRE(res.body == "Empty username");
    }

    SECTION("returns 404 for an unknown username")
    {
        httplib::Response res;
        server::login(login_request("ghost"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
        REQUIRE(res.body == "Unknown username");
    }

    SECTION("returns 204 on first connection without password")
    {
        httplib::Response res;
        server::login(login_request("user"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::NoContent_204);
    }

    SECTION("returns 401 for an invalid password")
    {
        httplib::Response res;
        server::login(login_request("alice", "wrong-password"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
        REQUIRE(res.body == "Invalid password");
    }

    SECTION("returns 423 for a deactivated user")
    {
        REQUIRE(db.deactivate_user(alice.id, true).has_value());

        httplib::Response res;
        server::login(login_request("alice", "alice-password"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::Locked_423);
        REQUIRE(res.body == "Deactivated user");
    }

    SECTION("returns 200 with a session cookie for valid credentials")
    {
        httplib::Response res;
        server::login(login_request("alice", "alice-password"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);

        const std::string cookie{ res.get_header_value("Set-Cookie") };
        REQUIRE(cookie.contains("id="));
        REQUIRE(cookie.contains("HttpOnly"));

        const std::string session_id{ Session::extract_session_id_from_cookie(cookie) };
        REQUIRE(session.user_from_session(session_id) == alice.id);
    }
}

TEST_CASE("server::logout")
{
    st::AdminApiEnv env;
    Session& session{ env.session() };

    httplib::Request req;
    st::authenticate(req, session, env.user.id);
    httplib::Response res;
    server::logout(req, res, session);

    SECTION("resets the session cookie and removes the session")
    {
        const std::string cookie{ res.get_header_value("Set-Cookie") };
        REQUIRE(cookie.contains("Max-Age=0"));
        REQUIRE(session.user_from_session(Session::extract_session_id_from_cookie(cookie)) == Session::invalid_user_id());
    }
}

TEST_CASE("server::add_password")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    const st::TestUser alice{ st::add_user(db, "alice", "alice-password") };

    auto request = [](const std::string& username, const char* password, const char* confirm_password) {
        httplib::Request req;
        st::set_param(req, "username", username);
        st::set_param(req, "password", password);
        st::set_param(req, "confirmPassword", confirm_password);
        return req;
    };

    SECTION("returns 404 for an unknown username")
    {
        httplib::Response res;
        server::add_password(request("ghost", "new-password", "new-password"), res, db);

        REQUIRE(res.status == httplib::StatusCode::NotFound_404);
    }

    SECTION("returns 401 when the password is already set")
    {
        httplib::Response res;
        server::add_password(request("alice", "new-password", "new-password"), res, db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
        REQUIRE(res.body == "Password already set");
    }

    SECTION("returns 409 when the passwords do not match")
    {
        httplib::Response res;
        server::add_password(request("user", "new-password", "other-password"), res, db);

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
    }

    SECTION("stores the hashed password of a first connection user")
    {
        httplib::Response res;
        server::add_password(request("user", "new-password", "new-password"), res, db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);

        const std::optional<User> user{ db.user("user") };
        REQUIRE(user.has_value());
        REQUIRE(user->password == crypto::password(crypto::sha512("new-password"), user->salt));
    }
}

TEST_CASE("server::update_username")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };
    const st::TestUser alice{ st::add_user(db, "alice", "alice-password") };

    auto request = [&session, &alice](const std::string& username, const char* password) {
        httplib::Request req;
        st::authenticate(req, session, alice.id);
        st::set_param(req, "username", username);
        if (password != nullptr) {
            st::set_param(req, "password", password);
        }
        return req;
    };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        st::set_param(req, "username", "alice-renamed");
        st::set_param(req, "password", "alice-password");
        httplib::Response res;
        server::update_username(req, res, session, db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("returns 400 for a missing username")
    {
        httplib::Response res;
        server::update_username(request("", "alice-password"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
        REQUIRE(res.body == "Missing username field");
    }

    SECTION("returns 400 for an invalid username")
    {
        httplib::Response res;
        server::update_username(request("<script>", "alice-password"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::BadRequest_400);
    }

    SECTION("a missing password param never matches the stored password")
    {
        // crypto::sha512 of a missing param is a non-empty hash: the handler
        // falls through the empty check up to the password comparison
        httplib::Response res;
        server::update_username(request("alice-renamed", nullptr), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
        REQUIRE(res.body == "Invalid password");
    }

    SECTION("returns 409 when the new username already exists")
    {
        httplib::Response res;
        server::update_username(request("admin", "alice-password"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
        REQUIRE(res.body == "Username already exists");
    }

    SECTION("returns 401 for a wrong password")
    {
        httplib::Response res;
        server::update_username(request("alice-renamed", "wrong-password"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
        REQUIRE(res.body == "Invalid password");
    }

    SECTION("renames the user")
    {
        httplib::Response res;
        server::update_username(request("alice-renamed", "alice-password"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);

        const std::optional<User> user{ db.user("alice-renamed") };
        REQUIRE(user.has_value());
        REQUIRE(user->id == alice.id);
    }
}

TEST_CASE("server::update_password")
{
    st::AdminApiEnv env;
    const Database& db{ env.db() };
    Session& session{ env.session() };
    const st::TestUser alice{ st::add_user(db, "alice", "alice-password") };

    auto request = [&session, &alice](const char* old_password, const char* new_password, const char* confirm_password) {
        httplib::Request req;
        st::authenticate(req, session, alice.id);
        if (old_password != nullptr) {
            st::set_param(req, "oldPassword", old_password);
        }
        if (new_password != nullptr) {
            st::set_param(req, "newPassword", new_password);
        }
        if (confirm_password != nullptr) {
            st::set_param(req, "confirmPassword", confirm_password);
        }
        return req;
    };

    SECTION("returns 401 without session")
    {
        httplib::Request req;
        st::set_param(req, "oldPassword", "alice-password");
        st::set_param(req, "newPassword", "new-password");
        st::set_param(req, "confirmPassword", "new-password");
        httplib::Response res;
        server::update_password(req, res, session, db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("a missing old password param never matches the stored password")
    {
        // crypto::sha512 of a missing param is a non-empty hash: the handler
        // falls through the empty check up to the old password comparison
        httplib::Response res;
        server::update_password(request(nullptr, "new-password", "new-password"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
        REQUIRE(res.body == "Invalid old password");
    }

    SECTION("returns 401 for a wrong old password")
    {
        httplib::Response res;
        server::update_password(request("wrong-password", "new-password", "new-password"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::Unauthorized_401);
        REQUIRE(res.body == "Invalid old password");
    }

    SECTION("returns 409 when the new passwords do not match")
    {
        httplib::Response res;
        server::update_password(request("alice-password", "new-password", "other-password"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::Conflict_409);
    }

    SECTION("stores the hashed new password")
    {
        httplib::Response res;
        server::update_password(request("alice-password", "new-password", "new-password"), res, session, db);

        REQUIRE(res.status == httplib::StatusCode::OK_200);

        const std::optional<User> user{ db.user("alice") };
        REQUIRE(user.has_value());
        REQUIRE(user->password == crypto::password(crypto::sha512("new-password"), user->salt));
    }
}
