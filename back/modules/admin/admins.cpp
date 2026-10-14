#include "admins.h"

#include "apimodel.h"
#include "database.h"
#include "serverutil.h"
#include "session.h"

#include <crypto.h>
#include <logging.h>
#include <servercommon.h>
#include <stringutils.h>

#include <httplib.h>
#include <nlohmann/json.hpp>

#include <optional>
#include <vector>

void server::admin_admin_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    std::vector<User> admins{ db.admin_list() };
    std::vector<AdminAdminInfo> admin_admins(admins.size());
    std::ranges::transform(admins, admin_admins.begin(), [&db](const User& admin) {
        return AdminAdminInfo{
            .id = admin.id,
            .name = admin.name,
            .is_super_admin = db.is_super_admin(admin.id),
            .is_logged_once = admin.password.has_value(),
            .is_deactivated = db.deactivated_user(admin.id)
        };
    });

    res.set_content(nlohmann::json(admin_admins).dump(), "application/json");
}

void server::admin_admin(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int admin_id{ su::string_to_int(req.path_params.at("admin_id")) };
    const std::optional admin{ db.user(admin_id) };
    if (!admin) {
        res.status = httplib::StatusCode::NotFound_404;
        return;
    }

    const AdminAdminInfo admin_admin{
        .id = admin_id,
        .name = admin->name,
        .is_super_admin = db.is_super_admin(admin_id),
        .is_logged_once = admin->password.has_value(),
        .is_deactivated = db.deactivated_user(admin_id)
    };

    res.set_content(nlohmann::json(admin_admin).dump(), "application/json");
}

void server::admin_add_admin(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    if (!req.has_param("username")) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing username field", "plain/text");
        return;
    }

    const std::string username{ su::trim(req.get_param_value("username")) };

    if (!validate_text(res, username)) {
        return;
    }

    if (db.user_exists(username)) {
        res.status = httplib::StatusCode::Conflict_409;
        res.set_content("Username already exists", "plain/text");
        return;
    }

    const std::string salt{ crypto::random_string() };
    const std::optional admin_id{ db.add_admin(username, salt) };
    if (!admin_id) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to add the admin", "plain/text");
        logging::error{ R"(Fail to add admin "{}")", username };
        return;
    }

    res.set_content(nlohmann::json({ { "id", *admin_id } }).dump(), "application/json");
}

void server::admin_update_admin(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    if (!req.has_param("username")) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing username field", "plain/text");
        return;
    }

    const int user_id{ su::string_to_int(req.path_params.at("admin_id")) };
    const std::string username{ su::trim(req.get_param_value("username")) };

    if (!validate_text(res, username)) {
        return;
    }

    if (db.user_exists(user_id, username)) {
        res.status = httplib::StatusCode::Conflict_409;
        res.set_content("Username already exists", "plain/text");
        return;
    }

    if (!db.update_username(user_id, username)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to update the user", "plain/text");
        logging::error{ R"(Fail to update user "{}")", user_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::admins_routes(httplib::Server& server, Session& session, const Database& db)
{
    server
        .Get("/api/admin/admin-list", sc::serve(admin_admin_list, std::cref(session), std::cref(db)))
        .Get("/api/admin/admin/:admin_id", sc::serve(admin_admin, std::cref(session), std::cref(db)))
        .Post("/api/admin/add-admin", sc::serve(admin_add_admin, std::cref(session), std::cref(db)))
        .Post("/api/admin/update-admin/:admin_id", sc::serve(admin_update_admin, std::cref(session), std::cref(db)));
}
