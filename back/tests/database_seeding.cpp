#include "database_seeding.h"

#include <crypto.h>

#include <catch2/catch_test_macros.hpp>

#include <optional>

namespace st
{
    TestUser add_admin(const Database& db, const std::string& name, const std::string& password)
    {
        const std::string salt{ crypto::random_string() };
        const int id{ db.add_admin(name, salt).value_or(0) };
        if (!password.empty()) {
            REQUIRE(db.add_password(id, crypto::password(crypto::sha512(password), salt)).has_value());
        }
        return TestUser{ .id = id, .name = name };
    }

    TestUser add_user(const Database& db, const std::string& name, const std::string& password)
    {
        const std::string salt{ crypto::random_string() };
        const int id{ db.add_user(name, salt).value_or(0) };
        if (!password.empty()) {
            REQUIRE(db.add_password(id, crypto::password(crypto::sha512(password), salt)).has_value());
        }
        return TestUser{ .id = id, .name = name };
    }

    int add_video(const Database& db, const std::string& title)
    {
        return db.add_video(title, std::nullopt, std::nullopt, "video-content").value_or(0);
    }
}
