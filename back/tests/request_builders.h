#pragma once

// Builders for the httplib::Request fields used by the handler tests:
// headers, params, path params, cookies, form fields and files.

#include <session.h>

#include <httplib.h>

#include <string>

namespace st
{
    // Request builders

    inline void set_header(httplib::Request& req, const std::string& key, const std::string& value) { req.headers.emplace(key, value); }

    inline void set_param(httplib::Request& req, const std::string& key, const std::string& value) { req.params.emplace(key, value); }

    inline void set_path_param(httplib::Request& req, const std::string& key, const std::string& value) { req.path_params[key] = value; }

    // "Cookie" header value carrying the session id
    inline std::string cookie_header(const std::string& session_id) { return "id=" + session_id; }

    inline void set_cookie(httplib::Request& req, const std::string& session_id) { set_header(req, "Cookie", cookie_header(session_id)); }

    inline void set_field(httplib::Request& req, const std::string& name, const std::string& content)
    {
        req.form.fields.emplace(name, httplib::FormField{ .name = name, .content = content, .headers = {} });
    }

    inline void set_file(httplib::Request& req, const std::string& name, const std::string& content)
    {
        req.form.files.emplace(name, httplib::FormData{ .name = name, .content = content, .filename = name, .content_type = "application/octet-stream", .headers = {} });
    }

    // Creates a session for user_id and authenticates the request with it
    void authenticate(httplib::Request& req, Session& session, int user_id);
}
