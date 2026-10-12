set(target_name back_tests)
add_executable(${target_name}
    test_session.cpp
    test_videosession.cpp
    test_server.cpp
)

# The server API module tests include ../server.cpp through server_test.hpp:
# test_server.cpp is the only translation unit that includes them, and it
# needs the other server sources to link (server.cpp itself is included, not
# compiled twice)
target_sources(${target_name} PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/../database.cpp
    ${CMAKE_CURRENT_SOURCE_DIR}/../video.cpp
)

target_link_libraries(${target_name} PRIVATE
    ${back_lib_name}
    Catch2::Catch2WithMain
    PNG::PNG ${FFMPEG_LIBRARIES}
    unofficial::sqlite3::sqlite3 sqlite_orm::sqlite_orm
)

include(Catch)
catch_discover_tests(${target_name})
