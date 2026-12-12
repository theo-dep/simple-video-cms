#include "users.h"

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

void server::admin_user_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    std::vector<User> users{ db.user_list() };
    std::vector<AdminUserInfo> admin_users(users.size());
    std::ranges::transform(users, admin_users.begin(), [&db](const User& user) {
        return AdminUserInfo{
            .id = user.id,
            .name = user.name,
            .groups = db.user_group_list(user.id),
            .videos = db.unique_user_video_list(user.id),
            .is_logged_once = user.password.has_value(),
            .is_deactivated = db.deactivated_user(user.id)
        };
    });

    res.set_content(nlohmann::json(admin_users).dump(), "application/json");
}

void server::admin_user(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int user_id{ su::string_to_int(req.path_params.at("user_id")) };
    const std::optional user{ db.user(user_id) };
    if (!user) {
        res.status = httplib::StatusCode::NotFound_404;
        return;
    }

    const AdminUserInfo admin_user{
        .id = user_id,
        .name = user->name,
        .groups = db.user_group_list(user_id),
        .videos = db.unique_user_video_list(user_id),
        .is_logged_once = user->password.has_value(),
        .is_deactivated = db.deactivated_user(user_id)
    };

    res.set_content(nlohmann::json(admin_user).dump(), "application/json");
}

void server::admin_add_user(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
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
    const std::vector<int> group_ids{ extract_ids(req.get_param_value("groupIds")) };
    const std::vector<int> video_ids{ extract_ids(req.get_param_value("videoIds")) };

    const std::optional user_id{
        db.add_user(username, salt)
            .and_then([&](int id) -> std::optional<int> {
                return db.add_user_groups(id, group_ids) ? std::optional(id) : std::nullopt;
            })
            .and_then([&](int id) -> std::optional<int> {
                return db.add_user_video_rights(id, video_ids) ? std::optional(id) : std::nullopt;
            })
    };

    if (!user_id) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to add the user", "plain/text");
        logging::error{ R"(Fail to add user "{}")", username };
        return;
    }

    res.set_content(nlohmann::json({ { "id", *user_id } }).dump(), "application/json");
}

void server::admin_update_user(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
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

    const int user_id{ su::string_to_int(req.path_params.at("user_id")) };
    const std::string username{ su::trim(req.get_param_value("username")) };

    if (!validate_text(res, username)) {
        return;
    }

    if (db.user_exists(user_id, username)) {
        res.status = httplib::StatusCode::Conflict_409;
        res.set_content("Username already exists", "plain/text");
        return;
    }

    const std::vector<int> group_ids{ extract_ids(req.get_param_value("groupIds")) };
    const std::vector<int> video_ids{ extract_ids(req.get_param_value("videoIds")) };

    const std::optional success{
        db.update_username(user_id, username)
            .and_then([&](int id) -> std::optional<int> {
                return db.update_user_groups(id, group_ids) ? std::optional(id) : std::nullopt;
            })
            .transform([&](int id) -> bool {
                return db.update_user_video_rights(id, video_ids);
            })
    };

    if (!success.value_or(false)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to update the user", "plain/text");
        logging::error{ R"(Fail to update user "{}")", user_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::admin_deactivate_user(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int user_id{ su::string_to_int(req.path_params.at("user_id")) };
    const bool deactivated{ su::string_to_bool(req.get_param_value("deactivated")) };

    if (!db.deactivate_user(user_id, deactivated)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        logging::error{ R"(Fail to deactivate "{}" user "{}")", deactivated, user_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::admin_reset_user_password(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int user_id{ su::string_to_int(req.path_params.at("user_id")) };
    if (!db.clear_password(user_id)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        logging::error{ R"(Fail to reset user password "{}")", user_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::admin_delete_user(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int user_id{ su::string_to_int(req.path_params.at("user_id")) };
    if (!db.delete_user(user_id)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        logging::error{ R"(Fail to delete user "{}")", user_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::users_routes(httplib::Server& server, Session& session, const Database& db)
{
    server
        .Get("/api/admin/user-list", sc::serve(admin_user_list, std::cref(session), std::cref(db)))
        .Get("/api/admin/user/:user_id", sc::serve(admin_user, std::cref(session), std::cref(db)))
        .Post("/api/admin/add-user", sc::serve(admin_add_user, std::cref(session), std::cref(db)))
        .Post("/api/admin/update-user/:user_id", sc::serve(admin_update_user, std::cref(session), std::cref(db)))
        .Post("/api/admin/deactivate-user/:user_id", sc::serve(admin_deactivate_user, std::cref(session), std::cref(db)))
        .Post("/api/admin/reset-user-password/:user_id", sc::serve(admin_reset_user_password, std::cref(session), std::cref(db)))
        .Post("/api/admin/delete-user/:user_id", sc::serve(admin_delete_user, std::cref(session), std::cref(db)));
}
