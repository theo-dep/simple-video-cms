#pragma once

// Fully in-memory database environment: SQLite through a shared-cache
// memory URI kept alive by a keeper connection (every Database method
// opens and closes its own connection, so without the keeper the base
// would die with the first closing connection), files in the fake store.
// Every instance owns its own named in-memory database: two fixtures can
// live at the same time without seeing each other.

#include "fake_file_store.h"

#include <database.h>

#include <sqlite3.h>

#include <memory>
#include <string>

namespace st
{
    class MemoryEnv
    {
    public:
        // create_tables=false leaves an empty database, for the migration tests
        // that write an older schema first
        explicit MemoryEnv(bool create_tables = true);
        ~MemoryEnv();

        // prevent copy/move
        MemoryEnv(const MemoryEnv&) = delete;
        MemoryEnv& operator=(const MemoryEnv&) = delete;
        MemoryEnv(MemoryEnv&&) = delete;
        MemoryEnv& operator=(MemoryEnv&&) = delete;

        [[nodiscard]] const Database& db() const { return *_db; }
        [[nodiscard]] FakeFileStore& files() { return _files; }
        [[nodiscard]] const FakeFileStore& files() const { return _files; }
        // Keeper connection on the shared in-memory database, for raw fixture SQL
        [[nodiscard]] sqlite3* connection() const { return _keeper; }

    private:
        FakeFileStore _files;
        std::unique_ptr<Database> _db;
        sqlite3* _keeper{ nullptr };
        std::string _uri;
    };
}
