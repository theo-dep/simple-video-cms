// Unity translation unit for the server API module tests.
//
// The module test files below are not compiled on their own: each of them
// includes server_test.hpp, which includes ../server.cpp exactly once for
// the whole binary (server::start() is not inline). This file is the single
// compiled translation unit that pulls them all in.

// Routes: front bundle, SEO metadata, manifest, service worker
#include "test_routes.cpp"

// Logs API
#include "test_logs.cpp"

// Auth API
#include "test_auth.cpp"

// Video API for users
#include "test_video_user.cpp"

// Admin stats API
#include "test_admin_stats.cpp"

// Admin videos API
#include "test_admin_videos.cpp"

// Admin locations API
#include "test_admin_locations.cpp"

// Admin authors API
#include "test_admin_authors.cpp"

// Admin tags API
#include "test_admin_tags.cpp"

// Admin admins API
#include "test_admin_admins.cpp"

// Admin users API
#include "test_admin_users.cpp"

// Admin groups API
#include "test_admin_groups.cpp"
