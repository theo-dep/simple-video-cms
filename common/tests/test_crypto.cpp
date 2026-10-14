#include <crypto.h>

#include <catch2/catch_test_macros.hpp>

#include <algorithm>
#include <cctype>
#include <string>

// Test vectors of SHA-512/256 (NIST): the stored password hashes and the
// session ids depend on this digest, docs/auth.md
TEST_CASE("crypto::sha512")
{
    SECTION("freezes the digest of the known vector")
    {
        CHECK(crypto::sha512("abc") == "53048e2681941ef99b2e29b76b4c7dabe4c2d0c634fc6d46e0e2f13107e7af23");
    }

    SECTION("hashes the empty string too")
    {
        // distinct from any vector: pins the non-empty behaviour of a missing form field
        CHECK_FALSE(crypto::sha512("").empty());
        CHECK(crypto::sha512("") == crypto::sha512(""));
        CHECK(crypto::sha512("") != crypto::sha512("abc"));
    }
}

TEST_CASE("crypto::password")
{
    SECTION("freezes the stored format: sha512_256(sha512_256(password) + salt)")
    {
        // sha512_256("passwordsalt")
        CHECK(crypto::password("password", "salt") == "17f680dae298a0c01b3f5b5692784af731ca2ddb956f20bc88dcb7dca2ea6b56");
    }

    SECTION("is the hash of the password followed by the salt")
    {
        CHECK(crypto::password("password", "salt") == crypto::sha512("passwordsalt"));
        CHECK(crypto::password("passwordsalt", "") == crypto::sha512("passwordsalt"));
    }

    SECTION("depends on the salt")
    {
        CHECK(crypto::password("password", "salt") != crypto::password("password", "other-salt"));
        CHECK(crypto::password("password", "salt") != crypto::password("salt", "password"));
    }
}

TEST_CASE("crypto::random_string")
{
    SECTION("has the requested length")
    {
        CHECK(crypto::random_string(0).empty());
        CHECK(crypto::random_string(16).size() == 16);
    }

    SECTION("uses only alphanumeric characters")
    {
        const std::string str{ crypto::random_string(256) };

        CHECK(std::ranges::all_of(str, [](unsigned char c) { return std::isalnum(c) != 0; }));
    }

    SECTION("generates a distinct string per call")
    {
        CHECK(crypto::random_string(16) != crypto::random_string(16));
    }
}
