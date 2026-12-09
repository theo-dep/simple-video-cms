set(target_name back_tests)
add_executable(${target_name}
    admin_api_env.cpp
    database_seeding.cpp
    fake_file_store.cpp
    fake_video_processor.cpp
    front_bundle.cpp
    memory_env.cpp
    request_builders.cpp
    temp_dir.cpp
    test_admin_admins.cpp
    test_admin_authors.cpp
    test_admin_groups.cpp
    test_admin_locations.cpp
    test_admin_stats.cpp
    test_admin_tags.cpp
    test_admin_users.cpp
    test_admin_videos.cpp
    test_api_integration.cpp
    test_auth.cpp
    test_database.cpp
    test_database_migration.cpp
    test_front.cpp
    test_logs.cpp
    test_serverutil.cpp
    test_server_wiring.cpp
    test_session.cpp
    test_video_user.cpp
    test_videosession.cpp
)

target_link_libraries(${target_name} PRIVATE
    ${back_lib_name}
    Catch2::Catch2WithMain
    PNG::PNG ${FFMPEG_LIBRARIES}
    unofficial::sqlite3::sqlite3 sqlite_orm::sqlite_orm
)

include(Catch)
catch_discover_tests(${target_name})
