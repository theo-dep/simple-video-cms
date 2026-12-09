#include "auth.h"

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

#include <algorithm>
#include <optional>
#include <ranges>
#include <vector>

namespace server
{
    inline std::optional<std::string> location_id_to_name(const Database& db, const std::optional<int>& location_id)
    {
        return location_id
            .and_then([&db](int id) { return db.location(id); })
            .transform([](const Location& location) { return location.name; });
    }

    template <typename T, typename P>
    inline auto types_to_elements(const std::vector<T>& types, P member)
    {
        return types |
               std::views::transform([member](const T& type) { return type.*member; }) |
               std::ranges::to<std::vector<std::remove_cvref_t<decltype(std::declval<T>().*member)>>>();
    }

    // Convert when not connected
    inline std::vector<VideoInfo> video_to_video_info(const Database& db, const std::vector<Video>& videos)
    {
        std::vector<VideoInfo> video_infos(videos.size());
        std::ranges::transform(videos, video_infos.begin(), [&db](const Video& video) -> VideoInfo {
            return VideoInfo{
                .id = video.id,
                .title = video.title,
                .date = video.date,
                .location = location_id_to_name(db, video.location_id),
                .authors = types_to_elements(db.video_author_list(video.id), &Author::name),
                .tags = types_to_elements(db.video_tag_list(video.id), &Tag::name)
            };
        });
        return video_infos;
    }

    // Convert when connected
    inline std::vector<VideoInfo> video_to_video_info(int user_id, const Database& db, const std::vector<Video>& videos)
    {
        std::vector<VideoInfo> video_infos(videos.size());
        std::ranges::transform(videos, video_infos.begin(), [&user_id, &db](const Video& video) -> VideoInfo {
            return VideoInfo{
                .id = video.id,
                .title = video.title,
                .bookmarked = db.bookmarked(user_id, video.id),
                .date = video.date,
                .location = location_id_to_name(db, video.location_id),
                .authors = types_to_elements(db.video_author_list(video.id), &Author::name),
                .tags = types_to_elements(db.video_tag_list(video.id), &Tag::name)
            };
        });
        return video_infos;
    }
}

void server::refresh(const httplib::Request& req, httplib::Response& res, Session& session, const Database& db)
{
    ConnectedUser user;

    const std::string session_id{ session_id_from_req(req) };
    const int user_id{ session.user_from_session(session_id) };
    if (user_id != Session::invalid_user_id()) {
        const std::optional db_user{ db.user(user_id) };
        if (!db_user) {
            res.status = httplib::StatusCode::NotFound_404;
            res.set_content("Unknown user", "plain/text");
            return;
        }

        // reset session
        res.set_header("Set-Cookie", session.insert_session_id_to_cookie(session_id));

        const bool is_admin{ db.is_admin(user_id) };
        user.id = user_id;
        user.name = db_user->name;
        user.is_admin = is_admin;
        if (is_admin) {
            user.videos = video_to_video_info(user_id, db, db.admin_video_list());
        } else {
            user.videos = video_to_video_info(user_id, db, db.user_video_list(user_id));
        }
    } else {
        user.videos = video_to_video_info(db, db.no_user_video_list());
    }

    res.set_content(nlohmann::json(user).dump(), "application/json");
}

void server::login(const httplib::Request& req, httplib::Response& res, Session& session, const Database& db)
{
    const std::string username{ su::trim(req.get_param_value("username")) };
    if (username.empty()) {
        res.status = httplib::StatusCode::NotFound_404;
        res.set_content("Empty username", "plain/text");
        return;
    }

    const std::optional user{ db.user(username) };
    if (!user) {
        res.status = httplib::StatusCode::NotFound_404;
        res.set_content("Unknown username", "plain/text");
        return;
    }

    const bool is_first_connection{ !user->password || user->password->empty() };
    if (is_first_connection) {
        res.status = httplib::StatusCode::NoContent_204;
        return;
    }

    const std::string password{ crypto::sha512(req.get_param_value("password")) };
    if (password.empty() || crypto::password(password, user->salt) != *user->password) {
        res.status = httplib::StatusCode::Unauthorized_401;
        res.set_content("Invalid password", "plain/text");
        return;
    }

    const bool deactivated{ db.deactivated_user(user->id) };
    if (deactivated) {
        res.status = httplib::StatusCode::Locked_423;
        res.set_content("Deactivated user", "plain/text");
        return;
    }

    // create session
    const std::string session_id{ session.create_session(user->id) };
    res.set_header("Set-Cookie", session.insert_session_id_to_cookie(session_id));

    res.status = httplib::StatusCode::OK_200;
}

void server::add_password(const httplib::Request& req, httplib::Response& res, const Database& db)
{
    const std::string username{ su::trim(req.get_param_value("username")) };
    const std::optional user{ db.user(username) };
    if (!user) {
        res.status = httplib::StatusCode::NotFound_404;
        res.set_content("Unknown username", "plain/text");
        return;
    }

    const bool is_first_connection{ !user->password || user->password->empty() };
    if (!is_first_connection) {
        res.status = httplib::StatusCode::Unauthorized_401;
        res.set_content("Password already set", "plain/text");
        return;
    }

    const std::string password{ crypto::sha512(req.get_param_value("password")) };
    if (password.empty()) {
        res.status = httplib::StatusCode::NotAcceptable_406;
        res.set_content("Invalid password", "plain/text");
        return;
    }

    const std::string confirm_password{ crypto::sha512(req.get_param_value("confirmPassword")) };
    if (confirm_password != password) {
        res.status = httplib::StatusCode::Conflict_409;
        res.set_content("Passwords do not match", "plain/text");
        return;
    }

    const std::string new_db_password{ crypto::password(password, user->salt) };
    const std::optional success_user_id{ db.add_password(user->id, new_db_password) };
    if (!success_user_id.has_value()) {
        res.status = httplib::StatusCode::Locked_423;
        res.set_content("Fail to set new password", "plain/text");
        return;
    }

    logging::info{ "User password updated by {}", user->id };
    res.status = httplib::StatusCode::OK_200;
}

void server::logout(const httplib::Request& req, httplib::Response& res, Session& session)
{
    const std::string session_id{ session_id_from_req(req) };
    res.set_header("Set-Cookie", session.remove_session_reset_cookie(session_id));
    res.status = httplib::StatusCode::OK_200;
}

void server::update_username(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    const int user_id{ authenticated_user(req, session) };
    const std::optional user{ db.user(user_id) };
    if (!user) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::string username{ su::trim(req.get_param_value("username")) };
    const std::string password{ crypto::sha512(req.get_param_value("password")) };

    if (username.empty()) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing username field", "plain/text");
        return;
    }

    if (!validate_text(res, username)) {
        return;
    }

    if (password.empty()) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing password field", "plain/text");
        return;
    }

    if (db.user_exists(user_id, username)) {
        res.status = httplib::StatusCode::Conflict_409;
        res.set_content("Username already exists", "plain/text");
        return;
    }

    if (!user->password || crypto::password(password, user->salt) != *user->password) {
        res.status = httplib::StatusCode::Unauthorized_401;
        res.set_content("Invalid password", "plain/text");
        return;
    }

    const std::optional success{ db.update_username(user_id, username) };
    if (!success) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to update username", "plain/text");
        logging::error{ R"(Fail to update username "{}")", user->name };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::update_password(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    const int user_id{ authenticated_user(req, session) };
    const std::optional user{ db.user(user_id) };
    if (!user) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::string old_password{ crypto::sha512(req.get_param_value("oldPassword")) };
    const std::string new_password{ crypto::sha512(req.get_param_value("newPassword")) };
    const std::string confirm_password{ crypto::sha512(req.get_param_value("confirmPassword")) };

    if (old_password.empty() || new_password.empty() || confirm_password.empty()) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing password fields", "plain/text");
        return;
    }

    if (!user->password || crypto::password(old_password, user->salt) != *user->password) {
        res.status = httplib::StatusCode::Unauthorized_401;
        res.set_content("Invalid old password", "plain/text");
        return;
    }

    if (new_password != confirm_password) {
        res.status = httplib::StatusCode::Conflict_409;
        res.set_content("Passwords do not match", "plain/text");
        return;
    }

    const std::string new_db_password{ crypto::password(new_password, user->salt) };
    const std::optional success{ db.update_password(user_id, new_db_password) };
    if (!success) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to update password", "plain/text");
        logging::error{ R"(Fail to update user password "{}")", user->name };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::auth_routes(httplib::Server& server, Session& session, const Database& db)
{
    server
        .Get("/api/refresh", sc::serve(refresh, std::ref(session), std::cref(db)))
        .Post("/api/login", sc::serve(login, std::ref(session), std::cref(db)))
        .Post("/api/logout", sc::serve(logout, std::ref(session)))
        .Post("/api/add-password", sc::serve(add_password, std::cref(db)))
        .Post("/api/update-username", sc::serve(update_username, std::cref(session), std::cref(db)))
        .Post("/api/update-password", sc::serve(update_password, std::cref(session), std::cref(db)));
}
