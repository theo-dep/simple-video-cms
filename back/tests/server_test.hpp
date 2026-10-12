#pragma once

// Fixtures shared by the server API module tests.
//
// server.cpp is included here exactly once for the whole test binary:
// server::start() is not inline, so including server.cpp in several
// translation units would break linking. Each module test file includes this
// header and is in turn included by test_server.cpp, the only compiled
// translation unit of the server tests.

#include "../server.cpp"

#include <catch2/catch_test_macros.hpp>

#include <atomic>
#include <chrono>
#include <filesystem>
#include <format>
#include <memory>
#include <stdexcept>
#include <string>
#include <utility>

namespace st
{
    // Unique temporary directory, removed on destruction
    class TempDir
    {
    public:
        TempDir()
        {
            static std::atomic<int> counter{ 0 };
            const std::filesystem::path path{
                std::filesystem::temp_directory_path() /
                std::format("svc-server-tests-{}-{}",
                            counter.fetch_add(1),
                            std::chrono::steady_clock::now().time_since_epoch().count())
            };
            std::filesystem::create_directories(path);
            _path = path;
        }

        ~TempDir()
        {
            std::error_code error_code;
            std::filesystem::remove_all(_path, error_code);
        }

        // prevent copy/move
        TempDir(const TempDir&) = delete;
        TempDir& operator=(const TempDir&) = delete;
        TempDir(TempDir&&) = delete;
        TempDir& operator=(TempDir&&) = delete;

        [[nodiscard]] const std::filesystem::path& path() const { return _path; }

    private:
        std::filesystem::path _path;
    };

    // Fresh database on a temporary directory, tables created
    class TestEnv
    {
    public:
        TestEnv()
            : _db{ std::make_unique<Database>(_dir.path() / "video.db") }
        {
            if (!_db->create_tables()) {
                throw std::runtime_error{ "Fail to create the test database" };
            }
        }

        [[nodiscard]] const Database& db() const { return *_db; }
        [[nodiscard]] const std::filesystem::path& dir() const { return _dir.path(); }

    private:
        TempDir _dir;
        std::unique_ptr<Database> _db;
    };

    // Request builders

    inline void set_header(httplib::Request& req, const std::string& key, const std::string& value)
    {
        req.headers.emplace(key, value);
    }

    inline void set_param(httplib::Request& req, const std::string& key, const std::string& value)
    {
        req.params.emplace(key, value);
    }

    inline void set_path_param(httplib::Request& req, const std::string& key, const std::string& value)
    {
        req.path_params[key] = value;
    }

    inline void set_cookie(httplib::Request& req, const std::string& session_id)
    {
        set_header(req, "Cookie", "id=" + session_id);
    }

    inline void set_field(httplib::Request& req, const std::string& name, const std::string& content)
    {
        req.form.fields.emplace(name, httplib::FormField{ .name = name, .content = content, .headers = {} });
    }

    inline void set_file(httplib::Request& req, const std::string& name, const std::string& content)
    {
        req.form.files.emplace(name, httplib::FormData{ .name = name, .content = content, .filename = name, .content_type = "application/octet-stream", .headers = {} });
    }

    // Creates a session for user_id and authenticates the request with it
    inline void authenticate(httplib::Request& req, Session& session, int user_id)
    {
        const std::string& session_id{ session.create_session(user_id) };
        set_cookie(req, session_id);
    }

    // Database seeding

    struct TestUser
    {
        int id{ 0 };
        std::string name;
    };

    // Adds an admin, optionally with the given password
    inline TestUser add_admin(const TestEnv& env, const std::string& name, const std::string& password = {})
    {
        const std::string salt{ crypto::random_string() };
        const int id{ env.db().add_admin(name, salt).value_or(0) };
        if (!password.empty()) {
            REQUIRE(env.db().add_password(id, crypto::password(crypto::sha512(password), salt)).has_value());
        }
        return TestUser{ .id = id, .name = name };
    }

    // Adds a plain user, optionally with the given password
    inline TestUser add_user(const TestEnv& env, const std::string& name, const std::string& password = {})
    {
        const std::string salt{ crypto::random_string() };
        const int id{ env.db().add_user(name, salt).value_or(0) };
        if (!password.empty()) {
            REQUIRE(env.db().add_password(id, crypto::password(crypto::sha512(password), salt)).has_value());
        }
        return TestUser{ .id = id, .name = name };
    }

    // Adds a video with some content, returns its id
    inline int add_video(const TestEnv& env, const std::string& title)
    {
        return env.db().add_video(title, std::nullopt, std::nullopt, "video-content").value_or(0);
    }

    // HLS files of a video, following the Database path layout

    inline std::filesystem::path hls_dir(const TestEnv& env, int video_id)
    {
        return env.dir() / "videos" / ("hls_" + std::to_string(video_id));
    }

    inline void write_playlist(const TestEnv& env, int video_id, const std::string& content)
    {
        filesystem::write_file(hls_dir(env, video_id) / (std::to_string(video_id) + ".m3u8"), content);
    }

    inline void write_segment(const TestEnv& env, int video_id, const std::string& segment, const std::string& content)
    {
        filesystem::write_file(hls_dir(env, video_id) / segment, content);
    }

    inline void write_thumbnail(const TestEnv& env, int video_id, const std::string& content)
    {
        filesystem::create(env.dir() / "thumbnails");
        filesystem::write_file(env.dir() / "thumbnails" / std::to_string(video_id), content);
    }

    // Environment for the admin API modules: a database, an admin and a
    // plain user, with a session factory for each of them
    class AdminApiEnv
    {
    public:
        AdminApiEnv()
            : _admin{ add_admin(_env, "boss", "boss-password") }
            , _user{ add_user(_env, "alice", "alice-password") }
        {
        }

        [[nodiscard]] const TestEnv& env() const { return _env; }
        [[nodiscard]] const Database& db() const { return _env.db(); }
        [[nodiscard]] Session& session() { return _session; }
        [[nodiscard]] const TestUser& admin() const { return _admin; }
        [[nodiscard]] const TestUser& user() const { return _user; }

        [[nodiscard]] httplib::Request admin_request()
        {
            httplib::Request req;
            authenticate(req, _session, _admin.id);
            return req;
        }

        [[nodiscard]] httplib::Request user_request()
        {
            httplib::Request req;
            authenticate(req, _session, _user.id);
            return req;
        }

    private:
        TestEnv _env;
        Session _session;
        TestUser _admin;
        TestUser _user;
    };

    // Process-wide front bundle for the static routes: in release builds the
    // routes cache their file maps in function-local statics, so all tests
    // must share the same bundle
    inline const std::filesystem::path& bundle_dir()
    {
        struct Bundle
        {
            TempDir dir;

            Bundle()
            {
                filesystem::write_file(dir.path() / "index.html", "<html><head>__ENV_PLACEHOLDER__</head></html>");
                filesystem::write_file(dir.path() / "main-abcdefgh.js", "console.log('main');");
                filesystem::write_file(dir.path() / "app.css", "body{}");
                filesystem::create(dir.path() / "assets/icons");
                filesystem::write_file(dir.path() / "assets/icons/preview.png", "png-content");
                filesystem::write_file(dir.path() / "manifest.json", R"({"name":"initial","short_name":"init"})");
            }
        };

        static const Bundle bundle;
        return bundle.dir.path();
    }
}
