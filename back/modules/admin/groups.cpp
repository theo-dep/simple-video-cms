#include "groups.h"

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

void server::admin_group_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    std::vector<Group> groups{ db.group_list() };
    std::vector<AdminGroupInfo> admin_groups(groups.size());
    std::ranges::transform(groups, admin_groups.begin(), [&db](const Group& group) {
        return AdminGroupInfo{
            .id = group.id,
            .name = group.name,
            .users = db.group_user_list(group.id),
            .videos = db.group_video_list(group.id)
        };
    });

    res.set_content(nlohmann::json(admin_groups).dump(), "application/json");
}

void server::admin_group(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int group_id{ su::string_to_int(req.path_params.at("group_id")) };
    const std::optional group{ db.group(group_id) };
    if (!group) {
        res.status = httplib::StatusCode::NotFound_404;
        return;
    }

    const AdminGroupInfo admin_group{
        .id = group_id,
        .name = group->name,
        .users = db.group_user_list(group_id),
        .videos = db.group_video_list(group_id)
    };

    res.set_content(nlohmann::json(admin_group).dump(), "application/json");
}

void server::admin_add_group(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    if (!req.has_param("name")) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing name field", "plain/text");
        return;
    }

    const std::string group_name{ su::trim(req.get_param_value("name")) };
    const std::vector<int> user_ids{ extract_ids(req.get_param_value("userIds")) };
    const std::vector<int> video_ids{ extract_ids(req.get_param_value("videoIds")) };

    if (!validate_text(res, group_name)) {
        return;
    }

    if (db.group_exists(group_name)) {
        res.status = httplib::StatusCode::Conflict_409;
        res.set_content("Group already exists", "plain/text");
        return;
    }

    const std::optional group_id{
        db.add_group(group_name)
            .and_then([&](int id) -> std::optional<int> {
                return db.add_group_users(id, user_ids) ? std::optional(id) : std::nullopt;
            })
            .and_then([&](int id) -> std::optional<int> {
                return db.add_group_video_rights(id, video_ids) ? std::optional(id) : std::nullopt;
            })
    };

    if (!group_id) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to add the group", "plain/text");
        logging::error{ R"(Fail to add group "{}")", group_name };
        return;
    }

    res.set_content(nlohmann::json({ { "id", *group_id } }).dump(), "application/json");
}

void server::admin_update_group(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    if (!req.has_param("name")) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing group name field", "plain/text");
        return;
    }

    const int group_id{ su::string_to_int(req.path_params.at("group_id")) };
    const std::string group_name{ su::trim(req.get_param_value("name")) };
    const std::vector<int> user_ids{ extract_ids(req.get_param_value("userIds")) };
    const std::vector<int> video_ids{ extract_ids(req.get_param_value("videoIds")) };

    if (!validate_text(res, group_name)) {
        return;
    }

    if (db.group_exists(group_id, group_name)) {
        res.status = httplib::StatusCode::Conflict_409;
        res.set_content("Group already exists", "plain/text");
        return;
    }

    const std::optional success{
        db.update_group_name(group_id, group_name)
            .and_then([&](int id) -> std::optional<int> {
                return db.update_group_users(id, user_ids) ? std::optional(id) : std::nullopt;
            })
            .transform([&](int id) -> bool {
                return db.update_group_video_rights(id, video_ids);
            })
    };

    if (!success.value_or(false)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to update the group", "plain/text");
        logging::error{ R"(Fail to update group "{}")", group_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::admin_delete_group(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int group_id{ su::string_to_int(req.path_params.at("group_id")) };
    if (!db.delete_group(group_id)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        logging::error{ R"(Fail to delete group "{}")", group_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::groups_routes(httplib::Server& server, Session& session, const Database& db)
{
    server
        .Get("/api/admin/group-list", sc::serve(admin_group_list, std::cref(session), std::cref(db)))
        .Get("/api/admin/group/:group_id", sc::serve(admin_group, std::cref(session), std::cref(db)))
        .Post("/api/admin/add-group", sc::serve(admin_add_group, std::cref(session), std::cref(db)))
        .Post("/api/admin/update-group/:group_id", sc::serve(admin_update_group, std::cref(session), std::cref(db)))
        .Post("/api/admin/delete-group/:group_id", sc::serve(admin_delete_group, std::cref(session), std::cref(db)));
}
