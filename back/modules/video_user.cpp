#include "video_user.h"
#include "database.h"

#include "serverutil.h"
#include "session.h"
#include "videosession.h"

#include <logging.h>
#include <servercommon.h>
#include <stringutils.h>

#include <httplib.h>
#include <nlohmann/json.hpp>

#include <string>
#include <string_view>

void server::bookmark(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    const int user_id{ authenticated_user(req, session) };
    if (user_id == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int video_id{ su::string_to_int(req.path_params.at("video_id")) };
    const bool bookmarked{ su::string_to_bool(req.get_param_value("bookmarked")) };

    const bool success{ db.set_bookmark(user_id, video_id, bookmarked) };
    if (!success) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to set the bookmark", "plain/text");
        logging::error{ R"(Fail to set bookmark "{}" for user "{}" and video "{}")", bookmarked, user_id, video_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::video_playlist(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, const VideoSession& video_session)
{
    if (!has_video_right(req, session, db)) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::string video_id_str{ req.path_params.at("video_id") };
    const int video_id{ su::string_to_int(video_id_str) };
    if (!request_from_video(req, video_id) && !request_from_sw(req)) {
        res.status = httplib::StatusCode::Forbidden_403;
        return;
    }

    const std::string playlist{ db.video_playlist(video_id) };
    if (playlist.empty()) {
        res.status = httplib::StatusCode::NotFound_404;
        return;
    }

    if (!req.has_param("session")) {
        res.status = httplib::StatusCode::BadRequest_400;
        return;
    }

    const std::string video_session_id{ req.get_param_value("session") };
    if (video_session_id.empty() || !video_session.has_session(video_session_id, video_id_str)) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    res.set_content(playlist_with_session(playlist, video_session_id), "application/vnd.apple.mpegurl");
}

void server::thumbnail(const httplib::Request& req, httplib::Response& res, const Database& db)
{
    const int video_id{ su::string_to_int(req.path_params.at("video_id")) };
    const std::string content{ db.thumbnail(video_id) };
    if (content.empty()) {
        res.status = httplib::StatusCode::NotFound_404;
        return;
    }

    res.set_content(content, "image/jpeg");
}

void server::video_segment(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, VideoSession& video_session)
{
    if (!has_video_right(req, session, db)) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::string video_id_str{ req.path_params.at("video_id") };
    const int video_id{ su::string_to_int(video_id_str) };
    if (!request_from_video(req, video_id) && !request_from_sw(req)) {
        res.status = httplib::StatusCode::Forbidden_403;
        return;
    }

    // A player never sends Range on a hls segment, downloaders do
    if (req.has_header("Range")) {
        res.status = httplib::StatusCode::Forbidden_403;
        return;
    }

    if (!req.has_param("session")) {
        res.status = httplib::StatusCode::BadRequest_400;
        return;
    }

    const std::string segment{ req.path_params.at("segment") };
    const std::string video_session_id{ req.get_param_value("session") };

    if (!video_session.validate_segment_access(video_session_id, video_id_str, segment)) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::string content{ db.video_segment(video_id, segment) };
    if (content.empty()) {
        res.status = httplib::StatusCode::NotFound_404;
        return;
    }

    res.set_content(content, "video/mp2t");
}

void server::add_video_session(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, VideoSession& video_session)
{
    if (!has_video_right(req, session, db)) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::string video_id_str{ req.path_params.at("video_id") };
    const int video_id{ su::string_to_int(video_id_str) };
    if (!request_from_video(req, video_id) && !request_from_sw(req)) {
        res.status = httplib::StatusCode::Forbidden_403;
        return;
    }

    const std::string video_session_id{ video_session.add_session(video_id_str) };
    res.set_content(nlohmann::json({ { "session", video_session_id } }).dump(), "application/json");
    res.status = httplib::StatusCode::OK_200;
}

void server::start_video_session(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, VideoSession& video_session)
{
    if (!has_video_right(req, session, db)) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::string video_id_str{ req.path_params.at("video_id") };
    const int video_id{ su::string_to_int(video_id_str) };
    if (!request_from_video(req, video_id) && !request_from_sw(req)) {
        res.status = httplib::StatusCode::Forbidden_403;
        return;
    }

    if (!req.has_param("session")) {
        res.status = httplib::StatusCode::BadRequest_400;
        return;
    }

    const std::string video_session_id{ req.get_param_value("session") };
    if (video_session_id.empty()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    video_session.start_session(video_session_id, video_id_str);
    res.status = httplib::StatusCode::OK_200;
}

void server::reset_video_session(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, VideoSession& video_session)
{
    if (!has_video_right(req, session, db)) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const std::string video_id_str{ req.path_params.at("video_id") };
    const int video_id{ su::string_to_int(video_id_str) };
    if (!request_from_video(req, video_id)) {
        res.status = httplib::StatusCode::Forbidden_403;
        return;
    }

    if (!req.has_param("session")) {
        res.status = httplib::StatusCode::BadRequest_400;
        return;
    }

    const std::string video_session_id{ req.get_param_value("session") };
    if (video_session_id.empty()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    video_session.reset_session(video_session_id, video_id_str);
    res.status = httplib::StatusCode::OK_200;
}

void server::clear_video_session(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, VideoSession& video_session)
{
    if (!has_video_right(req, session, db)) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    // no referer check here: this request is sent when leaving the video page
    const std::string video_id_str{ req.path_params.at("video_id") };
    if (!req.has_param("session")) {
        res.status = httplib::StatusCode::BadRequest_400;
        return;
    }

    const std::string video_session_id{ req.get_param_value("session") };
    if (video_session_id.empty()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    video_session.clear_session(video_session_id, video_id_str);
    res.status = httplib::StatusCode::OK_200;
}

void server::video_user_routes(httplib::Server& server, Session& session, const Database& db, VideoSession& video_session)
{
    server
        .Post("/api/bookmark/:video_id", sc::serve(bookmark, std::cref(session), std::cref(db)))
        .Get("/api/thumbnail/:video_id", sc::serve(thumbnail, std::cref(db)))
        .Get("/api/video/:video_id/playlist", sc::serve(video_playlist, std::cref(session), std::cref(db), std::cref(video_session)))
        .Get("/api/video/:video_id/:segment", sc::serve(video_segment, std::cref(session), std::cref(db), std::ref(video_session)))
        .Post("/api/add-video-session/:video_id", sc::serve(add_video_session, std::cref(session), std::cref(db), std::ref(video_session)))
        .Post("/api/start-video-session/:video_id", sc::serve(start_video_session, std::cref(session), std::cref(db), std::ref(video_session)))
        .Post("/api/reset-video-session/:video_id", sc::serve(reset_video_session, std::cref(session), std::cref(db), std::ref(video_session)))
        .Post("/api/clear-video-session/:video_id", sc::serve(clear_video_session, std::cref(session), std::cref(db), std::ref(video_session)));
}

bool server::has_video_right(const httplib::Request& req, const Session& session, const Database& db)
{
    const std::string session_id{ session_id_from_req(req) };

    const int user_id{ session.user_from_session(session_id) };
    const int video_id{ su::string_to_int(req.path_params.at("video_id")) };

    if (user_id != Session::invalid_user_id()) {
        return db.is_admin(user_id) || db.has_video_right(video_id, user_id) || db.has_video_right(video_id);
    }

    return db.has_video_right(video_id);
}

bool server::request_from_video(const httplib::Request& req, int video_id)
{
    const std::string referrer{ req.get_header_value("Referer") };
    return referrer.ends_with("/video/" + su::int_to_string(video_id));
}

bool server::request_from_sw(const httplib::Request& req)
{
    const std::string referrer{ req.get_header_value("Referer") };
    return referrer.ends_with("/sw.js");
}

std::string server::playlist_with_session(const std::string& playlist, const std::string& session)
{
    std::string result;
    result.reserve(playlist.size());

    const std::string_view input{ playlist };
    std::string_view::size_type start{ 0 };
    while (start < input.size()) {
        const std::string_view::size_type end{ input.find('\n', start) };
        const std::string_view line{ input.substr(start, (end == std::string_view::npos ? input.size() : end) - start) };

        result.append(line);
        if (!session.empty() && !line.empty() && !line.starts_with('#')) {
            result.append("?session=").append(session);
        }
        if (end == std::string_view::npos) {
            break;
        }
        result.push_back('\n');
        start = end + 1;
    }

    return result;
}
