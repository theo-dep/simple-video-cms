#include "tags.h"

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

void server::admin_tag_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::vector tags{ db.tag_list() };
    res.set_content(nlohmann::json(tags).dump(), "application/json");
}

void server::admin_add_tag(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::string tag{ su::trim(req.get_param_value("name")) };

    if (!validate_text(res, tag)) {
        return;
    }

    if (db.tag_exists(tag)) {
        res.status = httplib::StatusCode::Conflict_409;
        res.set_content("Tag already exists", "plain/text");
        return;
    }

    const std::optional tag_id{ db.add_tag(tag) };
    if (!tag_id) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to add the tag", "plain/text");
        logging::error{ R"(Fail to add tag "{}")", tag };
        return;
    }

    res.set_content(nlohmann::json({ { "id", *tag_id } }).dump(), "application/json");
}

void server::admin_update_tag(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    if (!req.has_param("name")) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing tag name field", "plain/text");
        return;
    }

    const int tag_id{ su::string_to_int(req.path_params.at("tag_id")) };
    const std::string tag_name{ su::trim(req.get_param_value("name")) };

    if (!validate_text(res, tag_name)) {
        return;
    }

    if (!db.update_tag_name(tag_id, tag_name)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to update the tag", "plain/text");
        logging::error{ R"(Fail to update tag "{}")", tag_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::admin_delete_tag(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int tag_id{ su::string_to_int(req.path_params.at("tag_id")) };
    if (!db.delete_tag(tag_id)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        logging::error{ R"(Fail to delete tag "{}")", tag_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::tags_routes(httplib::Server& server, Session& session, const Database& db)
{
    server
        .Get("/api/admin/tag-list", sc::serve(admin_tag_list, std::cref(session), std::cref(db)))
        .Post("/api/admin/add-tag", sc::serve(admin_add_tag, std::cref(session), std::cref(db)))
        .Post("/api/admin/update-tag/:tag_id", sc::serve(admin_update_tag, std::cref(session), std::cref(db)))
        .Post("/api/admin/delete-tag/:tag_id", sc::serve(admin_delete_tag, std::cref(session), std::cref(db)));
}
