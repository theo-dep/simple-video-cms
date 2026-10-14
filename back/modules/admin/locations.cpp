#include "locations.h"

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

void server::admin_location_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::vector locations{ db.location_list() };
    res.set_content(nlohmann::json(locations).dump(), "application/json");
}

void server::admin_add_location(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::string location{ su::trim(req.get_param_value("name")) };

    if (!validate_text(res, location)) {
        return;
    }

    if (db.location_exists(location)) {
        res.status = httplib::StatusCode::Conflict_409;
        res.set_content("Location already exists", "plain/text");
        return;
    }

    const std::optional location_id{ db.add_location(location) };
    if (!location_id) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to add the location", "plain/text");
        logging::error{ R"(Fail to add location "{}")", location };
        return;
    }

    res.set_content(nlohmann::json({ { "id", *location_id } }).dump(), "application/json");
}

void server::admin_update_location(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    if (!req.has_param("name")) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing location name field", "plain/text");
        return;
    }

    const int location_id{ su::string_to_int(req.path_params.at("location_id")) };
    const std::string location_name{ su::trim(req.get_param_value("name")) };

    if (!validate_text(res, location_name)) {
        return;
    }

    if (!db.update_location_name(location_id, location_name)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to update the location", "plain/text");
        logging::error{ R"(Fail to update location "{}")", location_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::admin_delete_location(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int location_id{ su::string_to_int(req.path_params.at("location_id")) };
    if (!db.delete_location(location_id)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        logging::error{ R"(Fail to delete location "{}")", location_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::locations_routes(httplib::Server& server, Session& session, const Database& db)
{
    server
        .Get("/api/admin/location-list", sc::serve(admin_location_list, std::cref(session), std::cref(db)))
        .Post("/api/admin/add-location", sc::serve(admin_add_location, std::cref(session), std::cref(db)))
        .Post("/api/admin/update-location/:location_id", sc::serve(admin_update_location, std::cref(session), std::cref(db)))
        .Post("/api/admin/delete-location/:location_id", sc::serve(admin_delete_location, std::cref(session), std::cref(db)));
}
