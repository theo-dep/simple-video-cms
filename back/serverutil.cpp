#include "serverutil.h"

#include "database.h"
#include "session.h"

#include <stringutils.h>

#include <httplib.h>

#include <ranges>
#include <regex>

namespace server
{
    std::string session_id_from_req(const httplib::Request& req)
    {
        return Session::extract_session_id_from_cookie(req.get_header_value("Cookie"));
    }

    int authenticated_user(const httplib::Request& req, const Session& session)
    {
        const std::string session_id{ session_id_from_req(req) };
        return session.user_from_session(session_id);
    }

    int authenticated_admin(const httplib::Request& req, const Session& session, const Database& db)
    {
        const int user_id{ authenticated_user(req, session) };
        if (user_id == Session::invalid_user_id() || !db.is_admin(user_id)) {
            return Session::invalid_user_id();
        }
        return user_id;
    }

    std::vector<int> extract_ids(const std::string& value)
    {
        return su::split(value, ',') |
               std::views::transform(su::string_to_int) |
               std::views::filter([](int i) { return i > 0; }) |
               std::ranges::to<std::vector<int>>();
    }

    bool validate_text(httplib::Response& res, const std::string& field)
    {
        static const std::regex allow_list(R"(^[a-zA-Z0-9\s.,!?'\"()\-_:;\x80-\xFF]*$)");
        if (std::regex_match(field, allow_list)) {
            return true;
        }

        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Special characters not allowed except: . , ! ? ' \" ( ) - _ : ;", "plain/text");
        return false;
    }

    bool validate_date(httplib::Response& res, const std::string& field)
    {
        static const std::regex allow_list(R"(^[0-9/\-]*$)");
        if (std::regex_match(field, allow_list)) {
            return true;
        }

        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Date format invalid: only numbers, / and - allowed", "plain/text");
        return false;
    }
}
