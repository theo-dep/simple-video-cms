#include "memory_env.h"

#include <atomic>
#include <format>
#include <stdexcept>

namespace
{
    // sqlite_orm opens with sqlite3_open(): URI filenames are only interpreted when
    // SQLITE_CONFIG_URI is set, and sqlite3_config must run before sqlite3_initialize.
    // This static constructor runs at load time, before any connection.
    struct UriConfig
    {
        UriConfig() { sqlite3_config(SQLITE_CONFIG_URI, 1); }
    };
    const UriConfig uri_config;
}

namespace st
{
    // Every instance gets its own named in-memory database: with cache=shared,
    // the connections opened on the name attach to the same database, which
    // dies with the last closing connection (the keeper of the fixture)
    static std::string memory_uri()
    {
        static std::atomic<int> instance{ 0 };
        return std::format("file:svc-memdb-{}?mode=memory&cache=shared", instance.fetch_add(1));
    }

    MemoryEnv::MemoryEnv(bool create_tables)
        : _uri{ memory_uri() }
    {
        // open the keeper first: it creates the in-memory database the Database
        // connections then attach to, and keeps it alive until the end of the fixture
        const int opened{ sqlite3_open(_uri.c_str(), &_keeper) };
        if (opened != SQLITE_OK) {
            sqlite3_close(_keeper);
            _keeper = nullptr;
            throw std::runtime_error{ "Fail to open the in-memory database keeper" };
        }

        _db = std::make_unique<Database>(std::filesystem::path{ _uri }, _files);
        if (create_tables && !_db->create_tables()) {
            throw std::runtime_error{ "Fail to create the test database" };
        }
    }

    MemoryEnv::~MemoryEnv()
    {
        // the database dies with the keeper connection: destroy it first
        _db.reset();
        sqlite3_close(_keeper);
    }
}
