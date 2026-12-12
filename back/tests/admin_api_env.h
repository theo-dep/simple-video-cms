#pragma once

// Environment for the admin API handler tests: the in-memory Database of
// MemoryEnv, a real Session store, and two request factories, an admin
// and a plain user. Both accounts are seeded in the constructor: the admin
// role comes from the database row, not from a stub.

#include "database_seeding.h"
#include "memory_env.h"
#include "request_builders.h"

#include <database.h>
#include <session.h>

#include <httplib.h>

namespace st
{
    class AdminApiEnv
    {
    public:
        // Session user ids of the two seeded accounts (checked in the constructor)
        static constexpr int admin_id{ 1 };
        static constexpr int user_id{ 2 };

        AdminApiEnv();

        // prevent copy/move (MemoryEnv and Session are non copyable)
        AdminApiEnv(const AdminApiEnv&) = delete;
        AdminApiEnv& operator=(const AdminApiEnv&) = delete;
        AdminApiEnv(AdminApiEnv&&) = delete;
        AdminApiEnv& operator=(AdminApiEnv&&) = delete;

        [[nodiscard]] const Database& db() const { return _env.db(); }
        [[nodiscard]] FakeFileStore& files() { return _env.files(); }
        [[nodiscard]] Session& session() { return _session; }

        [[nodiscard]] httplib::Request admin_request();
        [[nodiscard]] httplib::Request user_request();

        // Seeded accounts of the two request factories
        TestUser admin;
        TestUser user;

    private:
        MemoryEnv _env;
        Session _session;
    };
}
