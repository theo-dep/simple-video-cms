#include "admin_api_env.h"
#include "database_seeding.h"
#include "front_bundle.h"
#include "request_builders.h"
#include "temp_dir.h"

#include <database.h>
#include <env.h>
#include <filesystem.h>
#include <logging.h>
#include <modules/admin/admins.h>
#include <modules/admin/authors.h>
#include <modules/admin/groups.h>
#include <modules/admin/locations.h>
#include <modules/admin/stats.h>
#include <modules/admin/tags.h>
#include <modules/admin/users.h>
#include <modules/admin/videos.h>
#include <modules/auth.h>
#include <modules/front.h>
#include <modules/logs.h>
#include <modules/video_user.h>
#include <session.h>
#include <videosession.h>

#include <catch2/catch_test_macros.hpp>
#include <httplib.h>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <chrono>
#include <filesystem>
#include <string>
#include <thread>

// Integration tests of the back API: every module *_routes() registered
// exactly like server::start() does, mounted on a live httplib::Server backed
// by the in-memory Database, the real Session and VideoSession, exercised
// through a real HTTP client on an ephemeral port.

namespace
{
    class LiveApi
    {
    public:
        LiveApi()
        {
            // session persistence wired like server.cpp: login writes the session row
            _env.session().add_insert_function([this](const std::string& session_id, int user_id, const std::string& creation_date, const std::string& max_age_time) {
                _env.db().add_session(session_id, user_id, creation_date, max_age_time);
            });
            _env.session().add_remove_function([this](const std::string& session_id) {
                std::ignore = _env.db().delete_session(session_id);
            });

            _sw_path = _bundle.dir() / "sw.js";
            filesystem::write_file(_sw_path, "self.addEventListener('install');");
            _logs_path = _logs_dir.path() / "front.log";
            _logger.open(_logs_path);

            server::front_routes(_server, _bundle.bundle(), _sw_path, _env.db());
            server::logs_routes(_server, _logger);
            server::auth_routes(_server, _env.session(), _env.db());
            server::video_user_routes(_server, _env.session(), _env.db(), _video_session);
            server::stats_routes(_server, _env.session(), _env.db());
            server::videos_routes(_server, _env.session(), _env.db());
            server::locations_routes(_server, _env.session(), _env.db());
            server::authors_routes(_server, _env.session(), _env.db());
            server::tags_routes(_server, _env.session(), _env.db());
            server::admins_routes(_server, _env.session(), _env.db());
            server::users_routes(_server, _env.session(), _env.db());
            server::groups_routes(_server, _env.session(), _env.db());

            _port = _server.bind_to_any_port("127.0.0.1");
            REQUIRE(_port > 0);
            _thread = std::thread([this] { std::ignore = _server.listen_after_bind(); });
        }

        ~LiveApi()
        {
            _server.stop();
            if (_thread.joinable()) {
                _thread.join();
            }
        }

        // prevent copy/move
        LiveApi(const LiveApi&) = delete;
        LiveApi& operator=(const LiveApi&) = delete;
        LiveApi(LiveApi&&) = delete;
        LiveApi& operator=(LiveApi&&) = delete;

        [[nodiscard]] st::AdminApiEnv& env() { return _env; }
        [[nodiscard]] int port() const { return _port; }
        // the Logger appends its file id to the log path ("front.log.1")
        [[nodiscard]] std::filesystem::path log_file() const { return _logs_path.string() + ".1"; }

    private:
        st::AdminApiEnv _env;
        st::TestBundle _bundle;
        st::TempDir _logs_dir;
        std::filesystem::path _sw_path;
        std::filesystem::path _logs_path;
        logging::Logger _logger;
        VideoSession _video_session;
        httplib::Server _server;
        int _port{ 0 };
        std::thread _thread;
    };

    [[nodiscard]] httplib::Client make_client(int port)
    {
        httplib::Client client("127.0.0.1", port);
        client.set_connection_timeout(std::chrono::seconds(5));
        client.set_read_timeout(std::chrono::seconds(5));
        return client;
    }

    // Logs in over HTTP and returns the "Cookie" header value of the session
    [[nodiscard]] std::string login(httplib::Client& client, const std::string& username, const std::string& password)
    {
        const httplib::Result result{ client.Post("/api/login", httplib::Params{ { "username", username }, { "password", password } }) };
        REQUIRE(result);
        REQUIRE(result->status == httplib::StatusCode::OK_200);
        const std::string session_id{ Session::extract_session_id_from_cookie(result->get_header_value("Set-Cookie")) };
        REQUIRE_FALSE(session_id.empty());
        return st::cookie_header(session_id);
    }

    [[nodiscard]] httplib::Headers as_headers(const std::string& cookie) { return httplib::Headers{ { "Cookie", cookie } }; }
}

TEST_CASE("api integration: auth flow over HTTP")
{
    LiveApi api;
    httplib::Client client{ make_client(api.port()) };
    const st::TestUser alice{ st::add_user(api.env().db(), "alice", "alice-password") };

    SECTION("anonymous refresh, login, connected refresh, logout")
    {
        const httplib::Result anonymous{ client.Get("/api/refresh") };
        REQUIRE(anonymous);
        REQUIRE(anonymous->status == httplib::StatusCode::OK_200);
        REQUIRE(nlohmann::json::parse(anonymous->body).at("id") == 0);

        const httplib::Result bad_login{ client.Post("/api/login", httplib::Params{ { "username", "alice" }, { "password", "wrong-password" } }) };
        REQUIRE(bad_login);
        REQUIRE(bad_login->status == httplib::StatusCode::Unauthorized_401);

        const httplib::Result login_result{ client.Post("/api/login", httplib::Params{ { "username", "alice" }, { "password", "alice-password" } }) };
        REQUIRE(login_result);
        REQUIRE(login_result->status == httplib::StatusCode::OK_200);
        const std::string session_id{ Session::extract_session_id_from_cookie(login_result->get_header_value("Set-Cookie")) };
        REQUIRE_FALSE(session_id.empty());
        // the login wrote the session row through the insert function
        REQUIRE(api.env().db().session(session_id).has_value());

        const httplib::Headers cookie{ as_headers(st::cookie_header(session_id)) };
        const httplib::Result refresh{ client.Get("/api/refresh", cookie) };
        REQUIRE(refresh);
        REQUIRE(refresh->status == httplib::StatusCode::OK_200);
        const nlohmann::json connected = nlohmann::json::parse(refresh->body);
        REQUIRE(connected.at("id") == alice.id);
        REQUIRE(connected.at("name") == "alice");
        REQUIRE_FALSE(connected.at("isAdmin").get<bool>());

        const httplib::Result logout{ client.Post("/api/logout", cookie, httplib::Params{}) };
        REQUIRE(logout);
        REQUIRE(logout->status == httplib::StatusCode::OK_200);
        // the logout removed the session row through the remove function
        REQUIRE_FALSE(api.env().db().session(session_id).has_value());

        const httplib::Result after{ client.Get("/api/refresh", cookie) };
        REQUIRE(after);
        REQUIRE(after->status == httplib::StatusCode::OK_200);
        REQUIRE(nlohmann::json::parse(after->body).at("id") == 0);
    }

    SECTION("update password over HTTP, then login with the new password")
    {
        const httplib::Headers cookie{ as_headers(login(client, "alice", "alice-password")) };

        const httplib::Result updated{ client.Post("/api/update-password", cookie,
                                                   httplib::Params{ { "oldPassword", "alice-password" }, { "newPassword", "new-password" }, { "confirmPassword", "new-password" } }) };
        REQUIRE(updated);
        REQUIRE(updated->status == httplib::StatusCode::OK_200);

        const httplib::Result old_login{ client.Post("/api/login", httplib::Params{ { "username", "alice" }, { "password", "alice-password" } }) };
        REQUIRE(old_login);
        REQUIRE(old_login->status == httplib::StatusCode::Unauthorized_401);

        const httplib::Result new_login{ client.Post("/api/login", httplib::Params{ { "username", "alice" }, { "password", "new-password" } }) };
        REQUIRE(new_login);
        REQUIRE(new_login->status == httplib::StatusCode::OK_200);
    }
}

TEST_CASE("api integration: admin CRUD over HTTP")
{
    LiveApi api;
    httplib::Client client{ make_client(api.port()) };
    std::ignore = st::add_admin(api.env().db(), "boss", "boss-password");
    std::ignore = st::add_user(api.env().db(), "alice", "alice-password");
    const httplib::Headers admin{ as_headers(login(client, "boss", "boss-password")) };

    SECTION("admin routes reject anonymous and non admin users")
    {
        const httplib::Result anonymous{ client.Get("/api/admin/tag-list") };
        REQUIRE(anonymous);
        REQUIRE(anonymous->status == httplib::StatusCode::Unauthorized_401);

        const httplib::Headers user{ as_headers(login(client, "alice", "alice-password")) };
        const httplib::Result non_admin{ client.Get("/api/admin/tag-list", user) };
        REQUIRE(non_admin);
        REQUIRE(non_admin->status == httplib::StatusCode::Unauthorized_401);
    }

    SECTION("tag CRUD")
    {
        auto list_tags = [&client, &admin] {
            const httplib::Result res{ client.Get("/api/admin/tag-list", admin) };
            REQUIRE(res);
            REQUIRE(res->status == httplib::StatusCode::OK_200);
            return nlohmann::json::parse(res->body);
        };
        REQUIRE(list_tags().empty());

        const httplib::Result added{ client.Post("/api/admin/add-tag", admin, httplib::Params{ { "name", "Coudes" } }) };
        REQUIRE(added);
        REQUIRE(added->status == httplib::StatusCode::OK_200);

        const httplib::Result duplicate{ client.Post("/api/admin/add-tag", admin, httplib::Params{ { "name", "coudes" } }) };
        REQUIRE(duplicate);
        REQUIRE(duplicate->status == httplib::StatusCode::Conflict_409);

        const nlohmann::json tags = list_tags();
        REQUIRE(tags.size() == 1);
        const int tag_id{ tags.at(0).at("id").get<int>() };

        const httplib::Result renamed{ client.Post("/api/admin/update-tag/" + std::to_string(tag_id), admin, httplib::Params{ { "name", "Coudes 2" } }) };
        REQUIRE(renamed);
        REQUIRE(renamed->status == httplib::StatusCode::OK_200);
        REQUIRE(list_tags().at(0).at("name") == "Coudes 2");

        const httplib::Result removed{ client.Post("/api/admin/delete-tag/" + std::to_string(tag_id), admin, httplib::Params{}) };
        REQUIRE(removed);
        REQUIRE(removed->status == httplib::StatusCode::OK_200);
        REQUIRE(list_tags().empty());
    }

    SECTION("location CRUD")
    {
        auto list_locations = [&client, &admin] {
            const httplib::Result res{ client.Get("/api/admin/location-list", admin) };
            REQUIRE(res);
            REQUIRE(res->status == httplib::StatusCode::OK_200);
            return nlohmann::json::parse(res->body);
        };
        REQUIRE(list_locations().empty());

        const httplib::Result added{ client.Post("/api/admin/add-location", admin, httplib::Params{ { "name", "Grenoble" } }) };
        REQUIRE(added);
        REQUIRE(added->status == httplib::StatusCode::OK_200);

        const nlohmann::json locations = list_locations();
        REQUIRE(locations.size() == 1);
        const int location_id{ locations.at(0).at("id").get<int>() };

        const httplib::Result renamed{ client.Post("/api/admin/update-location/" + std::to_string(location_id), admin, httplib::Params{ { "name", "Valence" } }) };
        REQUIRE(renamed);
        REQUIRE(renamed->status == httplib::StatusCode::OK_200);
        REQUIRE(list_locations().at(0).at("name") == "Valence");

        const httplib::Result removed{ client.Post("/api/admin/delete-location/" + std::to_string(location_id), admin, httplib::Params{}) };
        REQUIRE(removed);
        REQUIRE(removed->status == httplib::StatusCode::OK_200);
        REQUIRE(list_locations().empty());
    }

    SECTION("author CRUD")
    {
        auto list_authors = [&client, &admin] {
            const httplib::Result res{ client.Get("/api/admin/author-list", admin) };
            REQUIRE(res);
            REQUIRE(res->status == httplib::StatusCode::OK_200);
            return nlohmann::json::parse(res->body);
        };
        REQUIRE(list_authors().empty());

        const httplib::Result added{ client.Post("/api/admin/add-author", admin, httplib::Params{ { "name", "Quyen" } }) };
        REQUIRE(added);
        REQUIRE(added->status == httplib::StatusCode::OK_200);

        const nlohmann::json authors = list_authors();
        REQUIRE(authors.size() == 1);
        const int author_id{ authors.at(0).at("id").get<int>() };

        const httplib::Result renamed{ client.Post("/api/admin/update-author/" + std::to_string(author_id), admin, httplib::Params{ { "name", "Flo" } }) };
        REQUIRE(renamed);
        REQUIRE(renamed->status == httplib::StatusCode::OK_200);
        REQUIRE(list_authors().at(0).at("name") == "Flo");

        const httplib::Result removed{ client.Post("/api/admin/delete-author/" + std::to_string(author_id), admin, httplib::Params{}) };
        REQUIRE(removed);
        REQUIRE(removed->status == httplib::StatusCode::OK_200);
        REQUIRE(list_authors().empty());
    }

    SECTION("group CRUD")
    {
        auto list_groups = [&client, &admin] {
            const httplib::Result res{ client.Get("/api/admin/group-list", admin) };
            REQUIRE(res);
            REQUIRE(res->status == httplib::StatusCode::OK_200);
            return nlohmann::json::parse(res->body);
        };
        REQUIRE(list_groups().empty());

        const httplib::Result added{ client.Post("/api/admin/add-group", admin, httplib::Params{ { "name", "Group" }, { "userIds", "" }, { "videoIds", "" } }) };
        REQUIRE(added);
        REQUIRE(added->status == httplib::StatusCode::OK_200);

        const nlohmann::json groups = list_groups();
        REQUIRE(groups.size() == 1);
        const int group_id{ groups.at(0).at("id").get<int>() };

        const httplib::Result group{ client.Get("/api/admin/group/" + std::to_string(group_id), admin) };
        REQUIRE(group);
        REQUIRE(group->status == httplib::StatusCode::OK_200);
        REQUIRE(nlohmann::json::parse(group->body).at("name") == "Group");

        const httplib::Result renamed{ client.Post("/api/admin/update-group/" + std::to_string(group_id), admin, httplib::Params{ { "name", "Group 2" }, { "userIds", "" }, { "videoIds", "" } }) };
        REQUIRE(renamed);
        REQUIRE(renamed->status == httplib::StatusCode::OK_200);
        REQUIRE(list_groups().at(0).at("name") == "Group 2");

        const httplib::Result removed{ client.Post("/api/admin/delete-group/" + std::to_string(group_id), admin, httplib::Params{}) };
        REQUIRE(removed);
        REQUIRE(removed->status == httplib::StatusCode::OK_200);
        REQUIRE(list_groups().empty());
    }

    SECTION("user CRUD")
    {
        auto list_users = [&client, &admin] {
            const httplib::Result res{ client.Get("/api/admin/user-list", admin) };
            REQUIRE(res);
            REQUIRE(res->status == httplib::StatusCode::OK_200);
            return nlohmann::json::parse(res->body);
        };
        REQUIRE(list_users().size() == 2); // the seeded plain user and alice

        const httplib::Result added{ client.Post("/api/admin/add-user", admin, httplib::Params{ { "username", "bob" }, { "groupIds", "" }, { "videoIds", "" } }) };
        REQUIRE(added);
        REQUIRE(added->status == httplib::StatusCode::OK_200);

        nlohmann::json users = list_users();
        REQUIRE(users.size() == 3);
        const auto bob_it{ std::ranges::find_if(users, [](const nlohmann::json& u) { return u.at("name") == "bob"; }) };
        REQUIRE(bob_it != users.end());
        const int bob_id{ bob_it->at("id").get<int>() };

        const httplib::Result user{ client.Get("/api/admin/user/" + std::to_string(bob_id), admin) };
        REQUIRE(user);
        REQUIRE(user->status == httplib::StatusCode::OK_200);
        REQUIRE(nlohmann::json::parse(user->body).at("name") == "bob");

        const httplib::Result renamed{ client.Post("/api/admin/update-user/" + std::to_string(bob_id), admin, httplib::Params{ { "username", "bobby" }, { "groupIds", "" }, { "videoIds", "" } }) };
        REQUIRE(renamed);
        REQUIRE(renamed->status == httplib::StatusCode::OK_200);

        const httplib::Result deactivated{ client.Post("/api/admin/deactivate-user/" + std::to_string(bob_id), admin, httplib::Params{ { "deactivated", "true" } }) };
        REQUIRE(deactivated);
        REQUIRE(deactivated->status == httplib::StatusCode::OK_200);

        const httplib::Result reset{ client.Post("/api/admin/reset-user-password/" + std::to_string(bob_id), admin, httplib::Params{}) };
        REQUIRE(reset);
        REQUIRE(reset->status == httplib::StatusCode::OK_200);

        users = list_users();
        const auto bobby_it{ std::ranges::find_if(users, [](const nlohmann::json& u) { return u.at("name") == "bobby"; }) };
        REQUIRE(bobby_it != users.end());
        REQUIRE(bobby_it->at("isDeactivated").get<bool>());

        const httplib::Result removed{ client.Post("/api/admin/delete-user/" + std::to_string(bob_id), admin, httplib::Params{}) };
        REQUIRE(removed);
        REQUIRE(removed->status == httplib::StatusCode::OK_200);
        REQUIRE(list_users().size() == 2);
    }

    SECTION("admin CRUD")
    {
        auto list_admins = [&client, &admin] {
            const httplib::Result res{ client.Get("/api/admin/admin-list", admin) };
            REQUIRE(res);
            REQUIRE(res->status == httplib::StatusCode::OK_200);
            return nlohmann::json::parse(res->body);
        };
        REQUIRE(list_admins().size() == 2); // the seeded admin and boss

        const httplib::Result added{ client.Post("/api/admin/add-admin", admin, httplib::Params{ { "username", "new-admin" } }) };
        REQUIRE(added);
        REQUIRE(added->status == httplib::StatusCode::OK_200);

        const nlohmann::json admins = list_admins();
        REQUIRE(admins.size() == 3);
        const auto new_admin_it{ std::ranges::find_if(admins, [](const nlohmann::json& a) { return a.at("name") == "new-admin"; }) };
        REQUIRE(new_admin_it != admins.end());
        const int new_admin_id{ new_admin_it->at("id").get<int>() };

        const httplib::Result one{ client.Get("/api/admin/admin/" + std::to_string(new_admin_id), admin) };
        REQUIRE(one);
        REQUIRE(one->status == httplib::StatusCode::OK_200);
        REQUIRE(nlohmann::json::parse(one->body).at("name") == "new-admin");

        const httplib::Result renamed{ client.Post("/api/admin/update-admin/" + std::to_string(new_admin_id), admin, httplib::Params{ { "username", "renamed-admin" } }) };
        REQUIRE(renamed);
        REQUIRE(renamed->status == httplib::StatusCode::OK_200);
        const nlohmann::json renamed_admins = list_admins();
        REQUIRE(std::ranges::any_of(renamed_admins, [](const nlohmann::json& a) { return a.at("name") == "renamed-admin"; }));
    }

    SECTION("stats counts the users of the database")
    {
        const httplib::Result stats{ client.Get("/api/admin/stats", admin) };
        REQUIRE(stats);
        REQUIRE(stats->status == httplib::StatusCode::OK_200);
        const nlohmann::json counts = nlohmann::json::parse(stats->body);
        REQUIRE(counts.at("userCount") == 4); // seeded admin and user, boss, alice
    }
}

TEST_CASE("api integration: admin videos over HTTP")
{
    LiveApi api;
    httplib::Client client{ make_client(api.port()) };
    std::ignore = st::add_admin(api.env().db(), "boss", "boss-password");
    const httplib::Headers admin{ as_headers(login(client, "boss", "boss-password")) };
    const int video_id{ st::add_video(api.env().db(), "Video") };

    auto list_videos = [&client, &admin] {
        const httplib::Result res{ client.Get("/api/admin/video-list", admin) };
        REQUIRE(res);
        REQUIRE(res->status == httplib::StatusCode::OK_200);
        return nlohmann::json::parse(res->body);
    };

    SECTION("list, get, update, download and delete a video")
    {
        const nlohmann::json videos = list_videos();
        REQUIRE(videos.size() == 1);
        REQUIRE(videos.at(0).at("title") == "Video");

        const httplib::Result one{ client.Get("/api/admin/video/" + std::to_string(video_id), admin) };
        REQUIRE(one);
        REQUIRE(one->status == httplib::StatusCode::OK_200);
        REQUIRE(nlohmann::json::parse(one->body).at("title") == "Video");

        const httplib::Result renamed{ client.Post("/api/admin/update-video/" + std::to_string(video_id), admin,
                                                   httplib::Params{ { "title", "Renamed" }, { "date", "2026-01-02" }, { "locationId", "0" }, { "authorIds", "" }, { "tagIds", "" }, { "groupIds", "" }, { "userIds", "" } }) };
        REQUIRE(renamed);
        REQUIRE(renamed->status == httplib::StatusCode::OK_200);
        REQUIRE(list_videos().at(0).at("title") == "Renamed");

        const httplib::Result download{ client.Get("/api/admin/download-video/" + std::to_string(video_id), admin) };
        REQUIRE(download);
        REQUIRE(download->status == httplib::StatusCode::OK_200);
        REQUIRE(download->body == "video-content");

        const httplib::Result removed{ client.Post("/api/admin/delete-video/" + std::to_string(video_id), admin, httplib::Params{}) };
        REQUIRE(removed);
        REQUIRE(removed->status == httplib::StatusCode::OK_200);
        REQUIRE(list_videos().empty());

        const httplib::Result gone{ client.Get("/api/admin/video/" + std::to_string(video_id), admin) };
        REQUIRE(gone);
        REQUIRE(gone->status == httplib::StatusCode::NotFound_404);
    }

    SECTION("add-video without a file is rejected before any processing")
    {
        const httplib::UploadFormDataItems fields{
            { "title", "No file", "", "" },
            { "date", "", "", "" },
            { "locationId", "0", "", "" },
        };
        const httplib::Result no_file{ client.Post("/api/admin/add-video", admin, fields) };
        REQUIRE(no_file);
        REQUIRE(no_file->status == httplib::StatusCode::BadRequest_400);
        REQUIRE(no_file->body == "Missing video field");
        REQUIRE(list_videos().size() == 1);
    }
}

TEST_CASE("api integration: front and logs routes over HTTP")
{
    LiveApi api;
    httplib::Client client{ make_client(api.port()) };
    const int video_id{ st::add_video(api.env().db(), "Video") };

    SECTION("the index is served with the env injected")
    {
        const httplib::Result index{ client.Get("/") };
        REQUIRE(index);
        REQUIRE(index->status == httplib::StatusCode::OK_200);
        REQUIRE(index->body.contains("<html>"));
        REQUIRE(index->body.contains(env::website_name));
        REQUIRE(index->get_header_value("Cache-Control") == "no-cache");
    }

    SECTION("the video page serves SEO metadata to a bot and the index to a user")
    {
        const httplib::Headers bot{ { "User-Agent", "facebookexternalhit/1.1" } };
        const httplib::Result bot_view{ client.Get("/video/" + std::to_string(video_id), bot) };
        REQUIRE(bot_view);
        REQUIRE(bot_view->status == httplib::StatusCode::OK_200);
        REQUIRE(bot_view->body.contains("og:title"));
        REQUIRE(bot_view->body.contains("Video"));

        const httplib::Result user_view{ client.Get("/video/" + std::to_string(video_id)) };
        REQUIRE(user_view);
        REQUIRE(user_view->status == httplib::StatusCode::OK_200);
        REQUIRE(user_view->body.contains("<html>"));

        const httplib::Result unknown{ client.Get("/video/9999", bot) };
        REQUIRE(unknown);
        REQUIRE(unknown->status == httplib::StatusCode::NotFound_404);
    }

    SECTION("static files, manifest and service worker are served from the bundle")
    {
        const httplib::Result css{ client.Get("/app.css") };
        REQUIRE(css);
        REQUIRE(css->status == httplib::StatusCode::OK_200);
        REQUIRE(css->body == "body{}");

        const httplib::Result hashed{ client.Get("/main-abcdefgh.js") };
        REQUIRE(hashed);
        REQUIRE(hashed->status == httplib::StatusCode::OK_200);
        REQUIRE(hashed->get_header_value("Cache-Control") == "public, max-age=31536000, immutable");

        const httplib::Result icon{ client.Get("/assets/icons/preview.png") };
        REQUIRE(icon);
        REQUIRE(icon->status == httplib::StatusCode::OK_200);
        REQUIRE(icon->body == "png-content");

        const httplib::Result manifest{ client.Get("/manifest.json") };
        REQUIRE(manifest);
        REQUIRE(manifest->status == httplib::StatusCode::OK_200);
        REQUIRE(nlohmann::json::parse(manifest->body).at("name") == env::website_name);

        const httplib::Result sw{ client.Get("/sw.js") };
        REQUIRE(sw);
        REQUIRE(sw->status == httplib::StatusCode::OK_200);
        REQUIRE(sw->body.contains("addEventListener"));
        REQUIRE(sw->get_header_value("Cache-Control") == "no-cache");

        const httplib::Result missing{ client.Get("/nope.txt") };
        REQUIRE(missing);
        REQUIRE(missing->status == httplib::StatusCode::NotFound_404);
    }

    SECTION("the logs endpoint writes to the front log file")
    {
        const std::string body{ R"([{"level":"log","message":"hello-from-test","timestamp":"2026-01-01T00:00:00","host":"test-host","path":"/","userAgent":"test-agent"}])" };
        const httplib::Result posted{ client.Post("/api/logs", body, "application/json") };
        REQUIRE(posted);
        REQUIRE(posted->status == httplib::StatusCode::OK_200);

        // the logger flushes on its own thread every 3s: poll the log file
        bool found{ false };
        for (int attempt{ 0 }; attempt < 50 && !found; ++attempt) {
            found = filesystem::read_file(api.log_file()).contains("hello-from-test");
            if (!found) {
                std::this_thread::sleep_for(std::chrono::milliseconds(100));
            }
        }
        REQUIRE(found);
    }

    SECTION("a non array logs body is rejected")
    {
        const httplib::Result posted{ client.Post("/api/logs", R"({"not":"an array"})", "application/json") };
        REQUIRE(posted);
        REQUIRE(posted->status == httplib::StatusCode::BadRequest_400);
    }
}

TEST_CASE("api integration: bookmark over HTTP")
{
    LiveApi api;
    httplib::Client client{ make_client(api.port()) };
    const st::TestUser alice{ st::add_user(api.env().db(), "alice", "alice-password") };
    const int video_id{ st::add_video(api.env().db(), "Video") };
    const httplib::Headers cookie{ as_headers(login(client, "alice", "alice-password")) };

    const httplib::Result anonymous{ client.Post("/api/bookmark/" + std::to_string(video_id) + "?bookmarked=true", httplib::Params{}) };
    REQUIRE(anonymous);
    REQUIRE(anonymous->status == httplib::StatusCode::Unauthorized_401);

    const httplib::Result bookmarked{ client.Post("/api/bookmark/" + std::to_string(video_id) + "?bookmarked=true", cookie, httplib::Params{}) };
    REQUIRE(bookmarked);
    REQUIRE(bookmarked->status == httplib::StatusCode::OK_200);

    const httplib::Result refresh{ client.Get("/api/refresh", cookie) };
    REQUIRE(refresh);
    REQUIRE(refresh->status == httplib::StatusCode::OK_200);
    const nlohmann::json connected = nlohmann::json::parse(refresh->body);
    REQUIRE(connected.at("videos").size() == 1);
    REQUIRE(connected.at("videos").at(0).at("bookmarked").get<bool>());
}
