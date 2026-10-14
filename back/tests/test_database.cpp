#include "database_seeding.h"
#include "memory_env.h"

#include <catch2/catch_test_macros.hpp>

#include <filesystem>
#include <optional>
#include <string>
#include <system_error>
#include <tuple>
#include <vector>

namespace
{
    // Video content of the database seeding helpers
    const std::string content{ "0123456789" };

    // Exposes the protected path helpers of the Database, to pin the disk layout
    class PathProbe final : public Database
    {
    public:
        PathProbe(std::filesystem::path path, const IFileStore& files)
            : Database(std::move(path), files)
        {
        }

        using Database::base_path;
        using Database::thumbnail_path;
        using Database::video_path;
    };

    int new_video(const st::MemoryEnv& env, const std::string& title)
    {
        return env.db().add_video(title, std::nullopt, std::nullopt, content).value_or(0);
    }

    std::filesystem::path playlist_path(const st::MemoryEnv& env, int video_id)
    {
        return env.db().hls_video_path(video_id) / (Database::hls_video_name(video_id) + ".m3u8");
    }
}

TEST_CASE("database::path helpers")
{
    const st::FakeFileStore files;
    const PathProbe probe{ std::filesystem::path{ "/srv/data/db.sqlite" }, files };

    // the disk layout of a database, relative to the database file
    CHECK(probe.base_path() == "/srv/data");
    CHECK(probe.video_path() == "/srv/data/videos");
    CHECK(probe.video_path(7) == "/srv/data/videos/7");
    CHECK(probe.thumbnail_path() == "/srv/data/thumbnails");
    CHECK(probe.thumbnail_path(7) == "/srv/data/thumbnails/7");
    CHECK(probe.hls_video_path(7) == "/srv/data/videos/hls_7");
    CHECK(Database::hls_video_name(7) == "7");
}

TEST_CASE("database::add_video")
{
    st::MemoryEnv env;
    const auto id{ env.db().add_video("Video", std::nullopt, std::nullopt, content) };

    REQUIRE(id.has_value());
    CHECK(env.db().video_size(*id) == static_cast<int>(content.size()));
    CHECK(env.files().contains_file("videos/" + std::to_string(*id)));
    CHECK(env.files().contains_directory("videos"));
    CHECK(env.files().contains_directory(env.db().hls_video_path(*id)));
    CHECK(env.db().video_count() == 1);
}

TEST_CASE("database::add_video (file store failures)")
{
    st::MemoryEnv env;

    SECTION("fails when the video directory cannot be created")
    {
        env.files().create_failures.insert("videos");

        CHECK_FALSE(env.db().add_video("Video", std::nullopt, std::nullopt, content).has_value());
        // nothing was inserted
        CHECK(env.db().video_count() == 0);
    }

    SECTION("fails when the hls directory cannot be created")
    {
        const auto first{ env.db().add_video("Video", std::nullopt, std::nullopt, content) };
        REQUIRE(first.has_value());

        env.files().create_failures.insert("videos/hls_" + std::to_string(*first + 1));

        CHECK_FALSE(env.db().add_video("Video", std::nullopt, std::nullopt, content).has_value());
        // the row is inserted before the file failure
        CHECK(env.db().video_count() == 2);
    }
}

TEST_CASE("database::video")
{
    st::MemoryEnv env;
    const auto id{ env.db().add_video("Video", std::nullopt, std::nullopt, content) };
    REQUIRE(id.has_value());

    SECTION("exact slice")
    {
        CHECK(env.db().video(*id, 2, 3) == "234");
    }

    SECTION("slice past the end is truncated")
    {
        CHECK(env.db().video(*id, 8, 10) == "89");
    }

    SECTION("offset past the end is empty")
    {
        CHECK(env.db().video(*id, 20, 3).empty());
    }

    SECTION("missing video is empty")
    {
        CHECK(env.db().video(999, 0, 3).empty());
    }
}

TEST_CASE("database::video_size")
{
    st::MemoryEnv env;
    const auto id{ env.db().add_video("Video", std::nullopt, std::nullopt, content) };
    REQUIRE(id.has_value());

    CHECK(env.db().video_size(*id) == 10);
    CHECK(env.db().video_size(999) == -1);
}

TEST_CASE("database::add_video_thumbnail")
{
    st::MemoryEnv env;
    const auto id{ env.db().add_video("Video", std::nullopt, std::nullopt, content) };
    REQUIRE(id.has_value());

    REQUIRE(env.db().add_video_thumbnail(*id, "thumbnail-content").has_value());
    CHECK(env.db().thumbnail(*id) == "thumbnail-content");
    CHECK(env.files().contains_file("thumbnails/" + std::to_string(*id)));
    CHECK_FALSE(env.db().add_video_thumbnail(999, "thumbnail-content").has_value());

    SECTION("fails when the thumbnail directory cannot be created")
    {
        env.files().create_failures.insert("thumbnails");

        CHECK_FALSE(env.db().add_video_thumbnail(*id, "other-thumbnail-content").has_value());
        // the existing thumbnail is untouched
        CHECK(env.db().thumbnail(*id) == "thumbnail-content");
    }
}

TEST_CASE("database::video_playlist")
{
    st::MemoryEnv env;
    const auto id{ env.db().add_video("Video", std::nullopt, std::nullopt, content) };
    REQUIRE(id.has_value());

    env.files().write_file(playlist_path(env, *id), "#EXTM3U\nseg_000.ts\n");

    CHECK(env.db().video_playlist(*id) == "#EXTM3U\nseg_000.ts\n");
    CHECK(env.db().video_playlist(999).empty());
}

TEST_CASE("database::video_segment")
{
    st::MemoryEnv env;
    const auto id{ env.db().add_video("Video", std::nullopt, std::nullopt, content) };
    REQUIRE(id.has_value());

    env.files().write_file(env.db().hls_video_path(*id) / "seg_000.ts", "segment-content");

    CHECK(env.db().video_segment(*id, "seg_000.ts") == "segment-content");
    CHECK(env.db().video_segment(*id, "missing.ts").empty());
    CHECK(env.db().video_segment(999, "seg_000.ts").empty());
}

TEST_CASE("database::delete_video")
{
    st::MemoryEnv env;
    const auto id{ env.db().add_video("Video", std::nullopt, std::nullopt, content) };
    REQUIRE(id.has_value());
    REQUIRE(env.db().add_video_thumbnail(*id, "thumbnail-content").has_value());
    env.files().write_file(playlist_path(env, *id), "#EXTM3U\n");

    CHECK(env.db().delete_video(*id));
    CHECK_FALSE(env.db().video(*id).has_value());
    CHECK(env.db().video_count() == 0);
    CHECK_FALSE(env.files().contains_file("videos/" + std::to_string(*id)));
    CHECK_FALSE(env.files().contains_file("thumbnails/" + std::to_string(*id)));
    CHECK_FALSE(env.files().contains_file(playlist_path(env, *id)));
    CHECK_FALSE(env.db().delete_video(*id));
}

TEST_CASE("database::delete_video (file store failures)")
{
    st::MemoryEnv env;
    const auto id{ env.db().add_video("Video", std::nullopt, std::nullopt, content) };
    REQUIRE(id.has_value());
    REQUIRE(env.db().add_video_thumbnail(*id, "thumbnail-content").has_value());

    SECTION("fails when the video file cannot be removed")
    {
        env.files().remove_failures.insert("videos/" + std::to_string(*id));

        CHECK_FALSE(env.db().delete_video(*id));
        // the row survives the file failure
        CHECK(env.db().video(*id).has_value());

        // without the failure the video is deleted
        CHECK(env.db().delete_video(*id));
        CHECK_FALSE(env.db().video(*id).has_value());
    }

    SECTION("fails when the hls directory cannot be removed")
    {
        env.files().remove_directory_failures.insert("videos/hls_" + std::to_string(*id));

        CHECK_FALSE(env.db().delete_video(*id));
        CHECK(env.db().video(*id).has_value());

        // without the failure the video is deleted
        CHECK(env.db().delete_video(*id));
        CHECK_FALSE(env.db().video(*id).has_value());
    }
}

TEST_CASE("database::has_video_right")
{
    st::MemoryEnv env;
    const int public_video{ new_video(env, "Public video") };
    const int private_video{ new_video(env, "Private video") };
    const st::TestUser user{ st::add_user(env.db(), "alice") };

    // a video without any right is public
    CHECK(env.db().has_video_right(public_video));

    // a right makes it private, granted directly to the user
    CHECK(env.db().add_user_video_rights(user.id, { private_video }));
    CHECK_FALSE(env.db().has_video_right(private_video));
    CHECK(env.db().has_video_right(private_video, user.id));

    // the right through a group
    const int group{ env.db().add_group("Group").value_or(0) };
    CHECK(env.db().update_user_video_rights(user.id, {}));
    CHECK_FALSE(env.db().has_video_right(private_video, user.id));
    CHECK(env.db().add_group_users(group, { user.id }));
    CHECK_FALSE(env.db().has_video_right(private_video, user.id));
    CHECK(env.db().add_group_video_rights(group, { private_video }));
    CHECK(env.db().has_video_right(private_video, user.id));

    // another user has no right
    const st::TestUser outsider{ st::add_user(env.db(), "outsider") };
    CHECK_FALSE(env.db().has_video_right(private_video, outsider.id));

    // a missing video has no rights: public
    CHECK(env.db().has_video_right(999));
}

TEST_CASE("database::user_video_list")
{
    st::MemoryEnv env;
    const st::TestUser alice{ st::add_user(env.db(), "alice") };
    const st::TestUser bob{ st::add_user(env.db(), "bob") };
    const int group{ env.db().add_group("Group").value_or(0) };
    CHECK(env.db().add_group_users(group, { alice.id }));

    new_video(env, "Public video");
    const int alice_video{ new_video(env, "Alice video") };
    const int group_video{ new_video(env, "Group video") };
    const int bob_video{ new_video(env, "Bob video") };
    CHECK(env.db().add_user_video_rights(alice.id, { alice_video }));
    CHECK(env.db().add_group_video_rights(group, { group_video }));
    CHECK(env.db().add_user_video_rights(bob.id, { bob_video }));

    // public + own rights + group rights, not the other users'
    const std::vector<Video> alice_videos{ env.db().user_video_list(alice.id) };
    REQUIRE(alice_videos.size() == 3);
    CHECK(alice_videos.at(0).title == "Alice video");
    CHECK(alice_videos.at(1).title == "Group video");
    CHECK(alice_videos.at(2).title == "Public video");

    // videos without any right only
    const std::vector<Video> no_user_videos{ env.db().no_user_video_list() };
    REQUIRE(no_user_videos.size() == 1);
    CHECK(no_user_videos.at(0).title == "Public video");

    // direct user rights only
    const std::vector<Video> unique_videos{ env.db().unique_user_video_list(alice.id) };
    REQUIRE(unique_videos.size() == 1);
    CHECK(unique_videos.at(0).title == "Alice video");

    // group rights only
    const std::vector<Video> group_videos{ env.db().group_video_list(group) };
    REQUIRE(group_videos.size() == 1);
    CHECK(group_videos.at(0).title == "Group video");

    // the groups with a right on the video
    const std::vector<Group> video_groups{ env.db().video_group_right_list(group_video) };
    REQUIRE(video_groups.size() == 1);
    CHECK(video_groups.at(0).name == "Group");

    // the groups of the user
    const std::vector<Group> alice_groups{ env.db().user_group_list(alice.id) };
    REQUIRE(alice_groups.size() == 1);
    CHECK(alice_groups.at(0).name == "Group");

    // the members of the group
    const std::vector<User> group_users{ env.db().group_user_list(group) };
    REQUIRE(group_users.size() == 1);
    CHECK(group_users.at(0).name == "alice");
}

TEST_CASE("database::delete_user")
{
    st::MemoryEnv env;
    const st::TestUser admin{ st::add_admin(env.db(), "boss") };
    const st::TestUser user{ st::add_user(env.db(), "alice") };
    const int group{ env.db().add_group("Group").value_or(0) };
    const int video{ new_video(env, "Video") };
    CHECK(env.db().add_group_users(group, { user.id }));
    CHECK(env.db().add_user_video_rights(user.id, { video }));
    CHECK(env.db().set_bookmark(user.id, video, true));
    env.db().add_session("session-id", user.id, "2026-10-17T10:00:00", "2026-11-16T10:00:00");

    CHECK(env.db().delete_user(user.id));
    CHECK_FALSE(env.db().user(user.id).has_value());
    CHECK(env.db().user_count() == 1);
    CHECK(env.db().admin_list().size() == 1);
    CHECK(env.db().group_user_list(group).empty());
    CHECK(env.db().unique_user_video_list(user.id).empty());
    CHECK_FALSE(env.db().bookmarked(user.id, video));
    CHECK(env.db().session_list().empty());
    CHECK_FALSE(env.db().delete_user(user.id));
}

TEST_CASE("database::roles")
{
    st::MemoryEnv env;
    const st::TestUser admin{ st::add_admin(env.db(), "boss") };
    const st::TestUser user{ st::add_user(env.db(), "alice") };
    const int super_admin_id{ env.db().add_super_admin("root", "salt").value_or(0) };
    REQUIRE(super_admin_id > 0);

    // is_admin covers both roles, is_super_admin only the super admins
    CHECK(env.db().is_admin(admin.id));
    CHECK(env.db().is_admin(super_admin_id));
    CHECK_FALSE(env.db().is_admin(user.id));
    CHECK(env.db().is_super_admin(super_admin_id));
    CHECK_FALSE(env.db().is_super_admin(admin.id));

    // admin_list has both roles sorted by name, user_list the rest
    const std::vector<User> admins{ env.db().admin_list() };
    REQUIRE(admins.size() == 2);
    CHECK(admins.at(0).name == "boss");
    CHECK(admins.at(1).name == "root");
    const std::vector<User> users{ env.db().user_list() };
    REQUIRE(users.size() == 1);
    CHECK(users.at(0).name == "alice");

    // user_count counts every account, role or not
    CHECK(env.db().user_count() == 3);

    // deleting the user drops the role
    CHECK(env.db().delete_user(admin.id));
    CHECK_FALSE(env.db().is_admin(admin.id));
    CHECK(env.db().admin_list().size() == 1);
}

TEST_CASE("database::deactivate_user")
{
    st::MemoryEnv env;
    const st::TestUser user{ st::add_user(env.db(), "alice") };
    CHECK_FALSE(env.db().deactivated_user(user.id));

    CHECK(env.db().deactivate_user(user.id, true).has_value());
    CHECK(env.db().deactivated_user(user.id));
    CHECK(env.db().deactivate_user(user.id, false).has_value());
    CHECK_FALSE(env.db().deactivated_user(user.id));

    // unknown user: no id, and deactivated_user blocks the connection
    CHECK_FALSE(env.db().deactivate_user(999, true).has_value());
    CHECK(env.db().deactivated_user(999));
}

TEST_CASE("database::update_username")
{
    st::MemoryEnv env;
    const st::TestUser alice{ st::add_user(env.db(), "alice") };
    const st::TestUser bob{ st::add_user(env.db(), "bob") };

    CHECK(env.db().update_username(alice.id, "alice-renamed") == alice.id);
    CHECK(env.db().user(alice.id).value_or(User{}).name == "alice-renamed");

    // names are unique and case insensitive
    CHECK_THROWS_AS(env.db().update_username(alice.id, "BOB"), std::system_error);
    CHECK_FALSE(env.db().update_username(999, "ghost").has_value());
}

TEST_CASE("database::clear_password")
{
    st::MemoryEnv env;
    const st::TestUser user{ st::add_user(env.db(), "alice") };
    REQUIRE(env.db().add_password(user.id, "hash").has_value());
    REQUIRE(env.db().user(user.id).and_then(&User::password).has_value());

    CHECK(env.db().clear_password(user.id).has_value());
    CHECK_FALSE(env.db().user(user.id).and_then(&User::password).has_value());
    CHECK_FALSE(env.db().clear_password(999).has_value());
}

TEST_CASE("database::update_password")
{
    st::MemoryEnv env;
    const st::TestUser user{ st::add_user(env.db(), "alice") };

    CHECK(env.db().update_password(user.id, "new-hash").has_value());
    CHECK(env.db().user(user.id).and_then(&User::password).value_or("") == "new-hash");

    // unknown user
    CHECK_FALSE(env.db().update_password(999, "new-hash").has_value());
}

TEST_CASE("database::update_user_links")
{
    st::MemoryEnv env;
    const st::TestUser alice{ st::add_user(env.db(), "alice") };
    const int group_a{ env.db().add_group("Group A").value_or(0) };
    const int group_b{ env.db().add_group("Group B").value_or(0) };
    const int video_a{ new_video(env, "Video A") };
    const int video_b{ new_video(env, "Video B") };

    CHECK(env.db().add_user_groups(alice.id, { group_a }));
    CHECK(env.db().add_user_video_rights(alice.id, { video_a }));

    // the update replaces the links: the old ones disappear even if
    // absent from the new list
    CHECK(env.db().update_user_groups(alice.id, { group_b }));
    CHECK(env.db().update_user_video_rights(alice.id, { video_b }));
    const std::vector<Group> alice_groups{ env.db().user_group_list(alice.id) };
    REQUIRE(alice_groups.size() == 1);
    CHECK(alice_groups.at(0).name == "Group B");
    const std::vector<Video> alice_videos{ env.db().unique_user_video_list(alice.id) };
    REQUIRE(alice_videos.size() == 1);
    CHECK(alice_videos.at(0).title == "Video B");
    CHECK(env.db().group_user_list(group_a).empty());

    // an empty list removes every link
    CHECK(env.db().update_user_groups(alice.id, {}));
    CHECK(env.db().update_user_video_rights(alice.id, {}));
    CHECK(env.db().user_group_list(alice.id).empty());
    CHECK(env.db().unique_user_video_list(alice.id).empty());
}

TEST_CASE("database::delete_group")
{
    st::MemoryEnv env;
    const st::TestUser user{ st::add_user(env.db(), "alice") };
    const int group{ env.db().add_group("Group").value_or(0) };
    const int video{ new_video(env, "Video") };
    CHECK(env.db().add_group_users(group, { user.id }));
    CHECK(env.db().add_group_video_rights(group, { video }));

    CHECK(env.db().delete_group(group));
    CHECK_FALSE(env.db().group(group).has_value());
    CHECK(env.db().group_count() == 0);
    CHECK(env.db().user_group_list(user.id).empty());
    CHECK(env.db().group_user_list(group).empty());
    CHECK(env.db().group_video_list(group).empty());
    CHECK(env.db().video_group_right_list(video).empty());
    // deleting the last group right makes the video public again
    CHECK(env.db().has_video_right(video));
    CHECK_FALSE(env.db().delete_group(group));
}

TEST_CASE("database::update_group_name")
{
    st::MemoryEnv env;
    const int group{ env.db().add_group("Group").value_or(0) };

    CHECK(env.db().update_group_name(group, "Renamed") == group);
    CHECK(env.db().group(group).value_or(Group{}).name == "Renamed");

    // unknown group
    CHECK_FALSE(env.db().update_group_name(999, "Renamed").has_value());
}

TEST_CASE("database::update_group_links")
{
    st::MemoryEnv env;
    const st::TestUser alice{ st::add_user(env.db(), "alice") };
    const st::TestUser bob{ st::add_user(env.db(), "bob") };
    const int group{ env.db().add_group("Group").value_or(0) };
    const int video_a{ new_video(env, "Video A") };
    const int video_b{ new_video(env, "Video B") };

    CHECK(env.db().add_group_users(group, { alice.id }));
    CHECK(env.db().add_group_video_rights(group, { video_a }));

    // the update replaces the links: the old ones disappear even if
    // absent from the new list
    CHECK(env.db().update_group_users(group, { bob.id }));
    CHECK(env.db().update_group_video_rights(group, { video_b }));
    const std::vector<User> group_users{ env.db().group_user_list(group) };
    REQUIRE(group_users.size() == 1);
    CHECK(group_users.at(0).name == "bob");
    const std::vector<Video> group_videos{ env.db().group_video_list(group) };
    REQUIRE(group_videos.size() == 1);
    CHECK(group_videos.at(0).title == "Video B");
    CHECK(env.db().user_group_list(alice.id).empty());

    // an empty list removes every link
    CHECK(env.db().update_group_users(group, {}));
    CHECK(env.db().update_group_video_rights(group, {}));
    CHECK(env.db().group_user_list(group).empty());
    CHECK(env.db().group_video_list(group).empty());
}

TEST_CASE("database::delete_video (cascades)")
{
    st::MemoryEnv env;
    const st::TestUser user{ st::add_user(env.db(), "alice") };
    const int group{ env.db().add_group("Group").value_or(0) };
    const int author{ env.db().add_author("Sensei").value_or(0) };
    const int tag{ env.db().add_tag("Kata").value_or(0) };
    const int video{ new_video(env, "Video") };
    CHECK(env.db().add_video_authors(video, { author }));
    CHECK(env.db().add_video_tags(video, { tag }));
    CHECK(env.db().add_video_group_rights(video, { group }));
    CHECK(env.db().add_video_user_rights(video, { user.id }));
    CHECK(env.db().set_bookmark(user.id, video, true));

    CHECK(env.db().delete_video(video));
    CHECK_FALSE(env.db().video(video).has_value());
    CHECK(env.db().video_count() == 0);
    CHECK(env.db().video_author_list(video).empty());
    CHECK(env.db().video_tag_list(video).empty());
    CHECK(env.db().video_group_right_list(video).empty());
    CHECK(env.db().video_user_right_list(video).empty());
    CHECK(env.db().unique_user_video_list(user.id).empty());
    CHECK_FALSE(env.db().bookmarked(user.id, video));
    // the author and the tag survive the video
    REQUIRE(env.db().author_list().size() == 1);
    CHECK(env.db().author_list().at(0).name == "Sensei");
    REQUIRE(env.db().tag_list().size() == 1);
    CHECK(env.db().tag_list().at(0).name == "Kata");
}

TEST_CASE("database::update_video")
{
    st::MemoryEnv env;
    const int video{ new_video(env, "Video") };
    const int location{ env.db().add_location("Dojo").value_or(0) };

    CHECK(env.db().update_video(video, "Renamed", "2026-01-02", location).has_value());
    const auto updated{ env.db().video(video) };
    REQUIRE(updated.has_value());
    CHECK(updated->title == "Renamed");
    CHECK(updated->date == "2026-01-02");
    CHECK(updated->location_id == location);

    // unknown video
    CHECK_FALSE(env.db().update_video(999, "Renamed", std::nullopt, std::nullopt).has_value());
}

TEST_CASE("database::update_video_links")
{
    st::MemoryEnv env;
    const st::TestUser alice{ st::add_user(env.db(), "alice") };
    const st::TestUser bob{ st::add_user(env.db(), "bob") };
    const int group_a{ env.db().add_group("Group A").value_or(0) };
    const int group_b{ env.db().add_group("Group B").value_or(0) };
    const int author_a{ env.db().add_author("Author A").value_or(0) };
    const int author_b{ env.db().add_author("Author B").value_or(0) };
    const int tag_a{ env.db().add_tag("Tag A").value_or(0) };
    const int tag_b{ env.db().add_tag("Tag B").value_or(0) };
    const int video{ new_video(env, "Video") };

    CHECK(env.db().add_video_authors(video, { author_a }));
    CHECK(env.db().add_video_tags(video, { tag_a }));
    CHECK(env.db().add_video_group_rights(video, { group_a }));
    CHECK(env.db().add_video_user_rights(video, { alice.id }));

    // the update replaces the links: the old ones disappear even if
    // absent from the new list
    CHECK(env.db().update_video_authors(video, { author_b }));
    CHECK(env.db().update_video_tags(video, { tag_b }));
    CHECK(env.db().update_video_group_rights(video, { group_b }));
    CHECK(env.db().update_video_user_rights(video, { bob.id }));
    const std::vector<Author> video_authors{ env.db().video_author_list(video) };
    REQUIRE(video_authors.size() == 1);
    CHECK(video_authors.at(0).name == "Author B");
    const std::vector<Tag> video_tags{ env.db().video_tag_list(video) };
    REQUIRE(video_tags.size() == 1);
    CHECK(video_tags.at(0).name == "Tag B");
    const std::vector<Group> video_groups{ env.db().video_group_right_list(video) };
    REQUIRE(video_groups.size() == 1);
    CHECK(video_groups.at(0).name == "Group B");
    const std::vector<User> video_users{ env.db().video_user_right_list(video) };
    REQUIRE(video_users.size() == 1);
    CHECK(video_users.at(0).name == "bob");
    CHECK(env.db().unique_user_video_list(alice.id).empty());

    // an empty list removes every link
    CHECK(env.db().update_video_authors(video, {}));
    CHECK(env.db().update_video_tags(video, {}));
    CHECK(env.db().update_video_group_rights(video, {}));
    CHECK(env.db().update_video_user_rights(video, {}));
    CHECK(env.db().video_author_list(video).empty());
    CHECK(env.db().video_tag_list(video).empty());
    CHECK(env.db().video_group_right_list(video).empty());
    CHECK(env.db().video_user_right_list(video).empty());
}

TEST_CASE("database::admin_video_list")
{
    st::MemoryEnv env;
    static_cast<void>(new_video(env, "Zeta"));
    static_cast<void>(new_video(env, "Alpha"));

    // every video, sorted by title
    const std::vector<Video> videos{ env.db().admin_video_list() };
    REQUIRE(videos.size() == 2);
    CHECK(videos.at(0).title == "Alpha");
    CHECK(videos.at(1).title == "Zeta");
    CHECK(env.db().video_count() == 2);
}

TEST_CASE("database::delete_location")
{
    st::MemoryEnv env;
    const int location{ env.db().add_location("Dojo").value_or(0) };
    const int video{ new_video(env, "Video") };
    CHECK(env.db().update_video(video, "Video", std::nullopt, location).has_value());

    CHECK(env.db().delete_location(location));
    CHECK_FALSE(env.db().location(location).has_value());
    // videos.location_id is set to null, the video survives
    const auto remaining_video{ env.db().video(video) };
    REQUIRE(remaining_video.has_value());
    CHECK(remaining_video->location_id == std::nullopt);

    // unknown location
    CHECK_FALSE(env.db().delete_location(999));
}

TEST_CASE("database::user_exists")
{
    st::MemoryEnv env;
    const st::TestUser alice{ st::add_user(env.db(), "alice") };

    CHECK(env.db().user_exists("alice"));
    CHECK(env.db().user_exists("Alice"));
    CHECK_FALSE(env.db().user_exists("bob"));

    // no other user than alice has this name
    CHECK_FALSE(env.db().user_exists(alice.id, "Alice"));
    const st::TestUser bob{ st::add_user(env.db(), "bob") };
    CHECK(env.db().user_exists(alice.id, "Bob"));

    // duplicates are refused by the unique nocase constraint
    CHECK_THROWS_AS(env.db().add_user("ALICE", "salt"), std::system_error);
}

TEST_CASE("database::group_exists")
{
    st::MemoryEnv env;
    const int group{ env.db().add_group("Group").value_or(0) };

    CHECK(env.db().group_exists("Group"));
    CHECK(env.db().group_exists("GROUP"));
    CHECK_FALSE(env.db().group_exists("Other"));

    // no other group than this one has this name
    CHECK_FALSE(env.db().group_exists(group, "GROUP"));
    CHECK(env.db().add_group("Other").has_value());
    CHECK(env.db().group_exists(group, "OTHER"));

    // duplicates are refused by the unique nocase constraint
    CHECK_THROWS_AS(env.db().add_group("group"), std::system_error);
}

TEST_CASE("database::author_exists")
{
    st::MemoryEnv env;
    const int author{ env.db().add_author("Sensei").value_or(0) };

    CHECK(env.db().author_exists("Sensei"));
    CHECK(env.db().author_exists("SENSEI"));
    CHECK_FALSE(env.db().author_exists("Other"));

    // duplicates are refused by the unique nocase constraint
    CHECK_THROWS_AS(env.db().add_author("sensei"), std::system_error);

    // the list is sorted by name
    REQUIRE(env.db().add_author("Alice").has_value());
    const std::vector<Author> authors{ env.db().author_list() };
    REQUIRE(authors.size() == 2);
    CHECK(authors.at(0).name == "Alice");
    CHECK(authors.at(1).name == "Sensei");

    // rename and delete
    CHECK(env.db().update_author_name(author, "Master"));
    CHECK_FALSE(env.db().update_author_name(999, "Master"));
    CHECK(env.db().delete_author(author));
    CHECK_FALSE(env.db().author_exists("Master"));
    CHECK_FALSE(env.db().delete_author(author));
}

TEST_CASE("database::tag_exists")
{
    st::MemoryEnv env;
    const int tag{ env.db().add_tag("Kata").value_or(0) };

    CHECK(env.db().tag_exists("Kata"));
    CHECK(env.db().tag_exists("KATA"));
    CHECK_FALSE(env.db().tag_exists("Other"));

    // duplicates are refused by the unique nocase constraint
    CHECK_THROWS_AS(env.db().add_tag("kata"), std::system_error);

    // the list is sorted by name
    REQUIRE(env.db().add_tag("Bunkai").has_value());
    const std::vector<Tag> tags{ env.db().tag_list() };
    REQUIRE(tags.size() == 2);
    CHECK(tags.at(0).name == "Bunkai");
    CHECK(tags.at(1).name == "Kata");

    // rename and delete
    CHECK(env.db().update_tag_name(tag, "Randori"));
    CHECK_FALSE(env.db().update_tag_name(999, "Randori"));
    CHECK(env.db().delete_tag(tag));
    CHECK_FALSE(env.db().tag_exists("Randori"));
    CHECK_FALSE(env.db().delete_tag(tag));
}

TEST_CASE("database::location_exists")
{
    st::MemoryEnv env;
    const int location{ env.db().add_location("Dojo").value_or(0) };

    CHECK(env.db().location_exists("Dojo"));
    CHECK(env.db().location_exists("DOJO"));
    CHECK_FALSE(env.db().location_exists("Other"));

    // duplicates are refused by the unique nocase constraint
    CHECK_THROWS_AS(env.db().add_location("dojo"), std::system_error);

    // the list is sorted by name
    REQUIRE(env.db().add_location("Grenoble").has_value());
    const std::vector<Location> locations{ env.db().location_list() };
    REQUIRE(locations.size() == 2);
    CHECK(locations.at(0).name == "Dojo");
    CHECK(locations.at(1).name == "Grenoble");

    // rename fails on an unknown location, succeeds on the real one
    CHECK_FALSE(env.db().update_location_name(999, "Grenoble"));
    CHECK(env.db().update_location_name(location, "Valence"));
    CHECK(env.db().location_exists("VALENCE"));
    CHECK_FALSE(env.db().location_exists("Dojo"));
}

TEST_CASE("database::group_list")
{
    st::MemoryEnv env;
    REQUIRE(env.db().add_group("Zeta").has_value());
    REQUIRE(env.db().add_group("Alpha").has_value());

    const std::vector<Group> groups{ env.db().group_list() };
    REQUIRE(groups.size() == 2);
    CHECK(groups.at(0).name == "Alpha");
    CHECK(groups.at(1).name == "Zeta");
    CHECK(env.db().group_count() == 2);
}

TEST_CASE("database::set_bookmark")
{
    st::MemoryEnv env;
    const st::TestUser user{ st::add_user(env.db(), "alice") };
    const int video{ new_video(env, "Video") };

    CHECK_FALSE(env.db().bookmarked(user.id, video));
    CHECK(env.db().set_bookmark(user.id, video, true));
    CHECK(env.db().bookmarked(user.id, video));
    // unchanged: refused
    CHECK_FALSE(env.db().set_bookmark(user.id, video, true));
    CHECK(env.db().set_bookmark(user.id, video, false));
    CHECK_FALSE(env.db().bookmarked(user.id, video));
    // unchanged again: refused
    CHECK_FALSE(env.db().set_bookmark(user.id, video, false));
}

TEST_CASE("database::add_session")
{
    st::MemoryEnv env;
    const st::TestUser user{ st::add_user(env.db(), "alice") };

    env.db().add_session("session-id", user.id, "2026-10-17T10:00:00", "2026-11-16T10:00:00");
    const std::vector<std::tuple<std::string, int, std::string, std::string>> sessions{ env.db().session_list() };
    REQUIRE(sessions.size() == 1);
    CHECK(std::get<0>(sessions.at(0)) == "session-id");
    CHECK(std::get<1>(sessions.at(0)) == user.id);
    CHECK(std::get<2>(sessions.at(0)) == "2026-10-17T10:00:00");
    CHECK(std::get<3>(sessions.at(0)) == "2026-11-16T10:00:00");

    const auto session{ env.db().session("session-id") };
    REQUIRE(session.has_value());
    CHECK(session->user_id == user.id);

    // the same id is replaced
    env.db().add_session("session-id", user.id, "2026-10-18T10:00:00", "2026-11-17T10:00:00");
    CHECK(env.db().session_list().size() == 1);
    CHECK(env.db().session("session-id")->creation_date == "2026-10-18T10:00:00");
    CHECK_FALSE(env.db().session("other-id").has_value());
}

TEST_CASE("database::delete_session")
{
    st::MemoryEnv env;
    const st::TestUser user{ st::add_user(env.db(), "alice") };
    env.db().add_session("session-id", user.id, "2026-10-17T10:00:00", "2026-11-16T10:00:00");

    CHECK(env.db().delete_session("session-id"));
    CHECK_FALSE(env.db().session("session-id").has_value());
    CHECK(env.db().session_list().empty());
    CHECK_FALSE(env.db().delete_session("session-id"));
}
