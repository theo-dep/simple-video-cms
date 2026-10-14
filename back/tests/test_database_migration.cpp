#include "memory_env.h"

#include <catch2/catch_message.hpp>
#include <catch2/catch_test_macros.hpp>

#include <sqlite3.h>

#include <optional>
#include <string>
#include <vector>

// One TEST_CASE per migration (see the "Migration tests register" in docs/database.md):
// write by hand the schema of the previous version with its version row, fill it,
// run create_tables(), check the upgrade to the current version and the preserved data.
// Every test runs on its own in-memory database.

namespace
{
    // The version row as stored on the database
    int stored_version(const st::MemoryEnv& env)
    {
        int version{ 0 };
        char* error{ nullptr };
        const int result{
            sqlite3_exec(env.connection(), "SELECT value FROM version", [](void* data, int /*column_count*/, char** values, char** /*columns*/) -> int {
                             *static_cast<int*>(data) = std::stoi(values[0]);
                             return 0; }, &version, &error)
        };
        const std::string message{ error != nullptr ? error : "unknown error" };
        sqlite3_free(error);
        if (result != SQLITE_OK) {
            throw std::runtime_error{ "Fail to read the version row: " + message };
        }
        return version;
    }

    // Raw fixture SQL on the keeper connection, before create_tables()
    void exec(const st::MemoryEnv& env, const std::string& sql)
    {
        char* error{ nullptr };
        const int result{ sqlite3_exec(env.connection(), sql.c_str(), nullptr, nullptr, &error) };
        const std::string message{ error != nullptr ? error : "unknown error" };
        sqlite3_free(error);
        if (result != SQLITE_OK) {
            throw std::runtime_error{ "Fail to run the fixture SQL: " + message };
        }
    }

    // Schema of the version 1 era: users without deactivated, videos with id and title only,
    // every table already known at that time (the tables of the no-bump changes existed too).
    // Column order matches the sqlite_orm table definitions.
    std::string v1_schema()
    {
        return R"(
CREATE TABLE version (value INTEGER NOT NULL);
INSERT INTO version (value) VALUES (1);
CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, name TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT, salt TEXT NOT NULL);
INSERT INTO users (id, name, password, salt) VALUES (1, 'root', 'secret', 'salt-a'), (2, 'boss', NULL, 'salt-b'), (3, 'alice', NULL, 'salt-c');
CREATE TABLE super_admins (id INTEGER PRIMARY KEY NOT NULL, FOREIGN KEY (id) REFERENCES users (id) ON DELETE CASCADE);
INSERT INTO super_admins (id) VALUES (1);
CREATE TABLE admins (id INTEGER PRIMARY KEY NOT NULL, FOREIGN KEY (id) REFERENCES users (id) ON DELETE CASCADE);
INSERT INTO admins (id) VALUES (2);
CREATE TABLE groups (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
INSERT INTO groups (id, name) VALUES (1, 'Kenshi');
CREATE TABLE videos (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, title TEXT NOT NULL UNIQUE);
INSERT INTO videos (id, title) VALUES (1, 'Old kata');
CREATE TABLE user_groups (group_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (group_id, user_id), FOREIGN KEY (group_id) REFERENCES groups (id) ON DELETE CASCADE, FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE);
INSERT INTO user_groups (group_id, user_id) VALUES (1, 3);
CREATE TABLE video_user_rights (video_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (video_id, user_id), FOREIGN KEY (video_id) REFERENCES videos (id) ON DELETE CASCADE, FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE);
INSERT INTO video_user_rights (video_id, user_id) VALUES (1, 3);
CREATE TABLE video_group_rights (video_id INTEGER NOT NULL, group_id INTEGER NOT NULL, PRIMARY KEY (video_id, group_id), FOREIGN KEY (video_id) REFERENCES videos (id) ON DELETE CASCADE, FOREIGN KEY (group_id) REFERENCES groups (id) ON DELETE CASCADE);
INSERT INTO video_group_rights (video_id, group_id) VALUES (1, 1);
CREATE TABLE user_video_bookmarks (user_id INTEGER NOT NULL, video_id INTEGER NOT NULL, PRIMARY KEY (user_id, video_id), FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE, FOREIGN KEY (video_id) REFERENCES videos (id) ON DELETE CASCADE);
INSERT INTO user_video_bookmarks (user_id, video_id) VALUES (3, 1);
CREATE TABLE authors (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
INSERT INTO authors (id, name) VALUES (1, 'Sensei');
CREATE TABLE video_authors (video_id INTEGER NOT NULL, author_id INTEGER NOT NULL, PRIMARY KEY (video_id, author_id), FOREIGN KEY (video_id) REFERENCES videos (id) ON DELETE CASCADE, FOREIGN KEY (author_id) REFERENCES authors (id) ON DELETE CASCADE);
INSERT INTO video_authors (video_id, author_id) VALUES (1, 1);
CREATE TABLE locations (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
INSERT INTO locations (id, name) VALUES (1, 'Dojo');
CREATE TABLE tags (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
INSERT INTO tags (id, name) VALUES (1, 'Kata');
CREATE TABLE video_tags (video_id INTEGER NOT NULL, tag_id INTEGER NOT NULL, PRIMARY KEY (video_id, tag_id), FOREIGN KEY (video_id) REFERENCES videos (id) ON DELETE CASCADE, FOREIGN KEY (tag_id) REFERENCES tags (id) ON DELETE CASCADE);
INSERT INTO video_tags (video_id, tag_id) VALUES (1, 1);
CREATE TABLE sessions (id TEXT PRIMARY KEY NOT NULL, user_id INTEGER NOT NULL, creation_date TEXT NOT NULL, max_age_time TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE);
INSERT INTO sessions (id, user_id, creation_date, max_age_time) VALUES ('v1-session', 3, '2026-10-17T10:00:00', '2026-11-16T10:00:00');
)";
    }
}

TEST_CASE("database::create_tables (empty database)")
{
    st::MemoryEnv env{ false };

    CHECK(env.db().create_tables());
    CHECK(stored_version(env) == 3);
    CHECK(env.db().user_count() == 0);

    // a fresh database must not migrate on the next start: idempotent, data preserved
    const auto user{ env.db().add_user("alice", "salt") };
    REQUIRE(user.has_value());
    REQUIRE(env.db().deactivate_user(*user, true).has_value());
    CHECK(env.db().create_tables());
    CHECK(stored_version(env) == 3);
    CHECK(env.db().user(*user)->name == "alice");
    CHECK(env.db().deactivated_user(*user));
}

TEST_CASE("database::create_tables (v1 database)")
{
    st::MemoryEnv env{ false };
    exec(env, v1_schema());

    CHECK(env.db().create_tables());
    CHECK(stored_version(env) == 3);

    // users preserved, deactivated reset to false
    CHECK(env.db().user(1)->name == "root");
    CHECK(env.db().user(3)->name == "alice");
    CHECK(env.db().user_count() == 3);
    CHECK_FALSE(env.db().deactivated_user(3));

    // roles preserved
    CHECK(env.db().is_super_admin(1));
    CHECK(env.db().is_admin(2));
    CHECK_FALSE(env.db().is_admin(3));

    // videos preserved, date and location_id reset to null
    const auto video{ env.db().video(1) };
    REQUIRE(video.has_value());
    CHECK(video->title == "Old kata");
    CHECK(video->date == std::nullopt);
    CHECK(video->location_id == std::nullopt);

    // groups and links preserved
    CHECK(env.db().group(1)->name == "Kenshi");
    const std::vector<User> group_users{ env.db().group_user_list(1) };
    REQUIRE(group_users.size() == 1);
    CHECK(group_users.at(0).name == "alice");
    CHECK(env.db().unique_user_video_list(3).size() == 1);
    CHECK(env.db().group_video_list(1).size() == 1);
    CHECK(env.db().bookmarked(3, 1));

    // locations, authors, tags and their links preserved
    REQUIRE(env.db().location_list().size() == 1);
    CHECK(env.db().location_list().at(0).name == "Dojo");
    REQUIRE(env.db().author_list().size() == 1);
    CHECK(env.db().author_list().at(0).name == "Sensei");
    REQUIRE(env.db().tag_list().size() == 1);
    CHECK(env.db().tag_list().at(0).name == "Kata");
    CHECK(env.db().video_author_list(1).size() == 1);
    CHECK(env.db().video_tag_list(1).size() == 1);
    CHECK(env.db().video_group_right_list(1).size() == 1);
    CHECK(env.db().video_user_right_list(1).size() == 1);

    // sessions preserved
    const auto session{ env.db().session("v1-session") };
    REQUIRE(session.has_value());
    CHECK(session->user_id == 3);
}

TEST_CASE("database::create_tables (v2 database)")
{
    st::MemoryEnv env{ false };
    exec(env, v1_schema());
    exec(env, R"(
UPDATE version SET value = 2;
ALTER TABLE users ADD COLUMN deactivated INTEGER NOT NULL DEFAULT 0;
INSERT INTO users (id, name, password, salt, deactivated) VALUES (4, 'carl', NULL, 'salt-d', 1);
)");

    CHECK(env.db().create_tables());
    CHECK(stored_version(env) == 3);

    // users preserved with their deactivated values
    CHECK(env.db().user_count() == 4);
    CHECK_FALSE(env.db().deactivated_user(3));
    CHECK(env.db().deactivated_user(4));

    // videos preserved, date and location_id reset to null
    const auto video{ env.db().video(1) };
    REQUIRE(video.has_value());
    CHECK(video->title == "Old kata");
    CHECK(video->date == std::nullopt);
    CHECK(video->location_id == std::nullopt);

    // links preserved
    CHECK(env.db().bookmarked(3, 1));
    CHECK(env.db().unique_user_video_list(3).size() == 1);
}
