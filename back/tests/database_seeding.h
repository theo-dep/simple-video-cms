#pragma once

// Database seeding helpers of the in-memory Database suite.

#include <database.h>

#include <string>

namespace st
{
    struct TestUser
    {
        int id{ 0 };
        std::string name;
    };

    // Adds an admin, optionally with the given password
    TestUser add_admin(const Database& db, const std::string& name, const std::string& password = {});

    // Adds a plain user, optionally with the given password
    TestUser add_user(const Database& db, const std::string& name, const std::string& password = {});

    // Adds a video with some content, returns its id
    int add_video(const Database& db, const std::string& title);
}
