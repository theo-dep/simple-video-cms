#include "authors.h"

#include "apimodel.h"
#include "database.h"
#include "serverutil.h"
#include "session.h"

#include <logging.h>
#include <servercommon.h>
#include <stringutils.h>

#include <httplib.h>
#include <nlohmann/json.hpp>

#include <optional>
#include <vector>

void server::admin_author_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::vector authors{ db.author_list() };
    res.set_content(nlohmann::json(authors).dump(), "application/json");
}

void server::admin_add_author(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::string author{ su::trim(req.get_param_value("name")) };

    if (!validate_text(res, author)) {
        return;
    }

    if (db.author_exists(author)) {
        res.status = httplib::StatusCode::Conflict_409;
        res.set_content("Author already exists", "plain/text");
        return;
    }

    const std::optional author_id{ db.add_author(author) };
    if (!author_id) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to add the author", "plain/text");
        logging::error{ R"(Fail to add author "{}")", author };
        return;
    }

    res.set_content(nlohmann::json({ { "id", *author_id } }).dump(), "application/json");
}

void server::admin_update_author(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    if (!req.has_param("name")) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing author name field", "plain/text");
        return;
    }

    const int author_id{ su::string_to_int(req.path_params.at("author_id")) };
    const std::string author_name{ su::trim(req.get_param_value("name")) };

    if (!validate_text(res, author_name)) {
        return;
    }

    if (!db.update_author_name(author_id, author_name)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to update the author", "plain/text");
        logging::error{ R"(Fail to update author "{}")", author_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::admin_delete_author(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }
    const int author_id{ su::string_to_int(req.path_params.at("author_id")) };
    if (!db.delete_author(author_id)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        logging::error{ R"(Fail to delete author "{}")", author_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::authors_routes(httplib::Server& server, Session& session, const Database& db)
{
    server
        .Get("/api/admin/author-list", sc::serve(admin_author_list, std::cref(session), std::cref(db)))
        .Post("/api/admin/add-author", sc::serve(admin_add_author, std::cref(session), std::cref(db)))
        .Post("/api/admin/update-author/:author_id", sc::serve(admin_update_author, std::cref(session), std::cref(db)))
        .Post("/api/admin/delete-author/:author_id", sc::serve(admin_delete_author, std::cref(session), std::cref(db)));
}
