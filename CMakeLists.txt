cmake_minimum_required(VERSION 3.26)
project(simple-video-cms LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 26)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

get_property(is_multi_config GLOBAL PROPERTY GENERATOR_IS_MULTI_CONFIG)
if(is_multi_config)
    set(CMAKE_CONFIGURATION_TYPES "Debug;Release")
    set(CMAKE_RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/$<CONFIG>)
endif()

option(BUILD_TESTS "Build tests" OFF)
option(ENABLE_COVERAGE "Enable clang source-based coverage instrumentation" OFF)
option(ENABLE_SANITIZERS "Build with AddressSanitizer and UndefinedBehaviorSanitizer" OFF)

option(NO_SECURE "Build release without secure cookie to test production server" OFF)

find_package(httplib REQUIRED)
find_package(nlohmann_json REQUIRED)

find_package(unofficial-sqlite3 REQUIRED)
find_package(SqliteOrm REQUIRED)

find_package(OpenSSL REQUIRED)
find_package(ZLIB REQUIRED)
find_package(PNG REQUIRED)
find_package(FFMPEG REQUIRED COMPONENTS avformat avdevice avcodec avfilter avutil swresample swscale)

add_compile_options(-Wall -Wextra -Werror -pedantic)
# full static linking breaks ASan interceptors: link dynamically when sanitizers are on
if(NOT ENABLE_SANITIZERS)
    add_link_options(-static)
endif()
link_libraries(stdc++exp)

# clang source-based coverage (llvm-profdata/llvm-cov), not gcov: coexists with the sanitizers below
if(ENABLE_COVERAGE)
    add_compile_options(-fprofile-instr-generate -fcoverage-mapping -O0 -g)
    add_link_options(-fprofile-instr-generate -fcoverage-mapping)
    # lets the code reference the coverage runtime only in instrumented builds (release has no symbol)
    add_compile_definitions(COVERAGE_BUILD)
endif()

# sanitizers do not link on Windows with clang (windows-msvc target: no UBSan runtime with -fsanitize=address,undefined)
if(ENABLE_SANITIZERS AND NOT WIN32)
    add_compile_options(-fsanitize=address,undefined -fno-omit-frame-pointer -fno-sanitize-recover=all)
    add_link_options(-fsanitize=address,undefined)
endif()

if(BUILD_TESTS)
    enable_testing()
    find_package(Catch2 REQUIRED)
endif()

set(common_lib_name common)

add_subdirectory(common)
add_subdirectory(back)
