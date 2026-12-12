set(target_name common_tests)
add_executable(${target_name}
	temp_dir.cpp
	test_cookie.cpp
	test_crypto.cpp
	test_filesystem.cpp
	test_logging.cpp
	test_servercommon.cpp
	test_stringutils.cpp
)

target_link_libraries(${target_name} PRIVATE
	${common_lib_name}
	Catch2::Catch2WithMain
)

include(Catch)
catch_discover_tests(${target_name})
