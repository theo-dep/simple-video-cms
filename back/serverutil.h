#pragma once

// Helpers shared by the server modules (modules/<theme>/<module>.cpp):
// declared here once to avoid duplication.

#include <string>
#include <vector>

namespace httplib
{
    struct Request;
    struct Response;
}

class Database;
class Session;

namespace server
{
    // Returns session_id from cookie, or empty string if not present/valid
    std::string session_id_from_req(const httplib::Request& req);

    // Returns user_id or Session::invalid_user_id() if not authenticated
    int authenticated_user(const httplib::Request& req, const Session& session);

    // Returns user_id if authenticated and admin, else Session::invalid_user_id()
    int authenticated_admin(const httplib::Request& req, const Session& session, const Database& db);

    // Extracts all values for a given form data key
    // Conversion [].toString => [].join(',')
    std::vector<int> extract_ids(const std::string& value);

    bool validate_text(httplib::Response& res, const std::string& field);

    bool validate_date(httplib::Response& res, const std::string& field);
}
