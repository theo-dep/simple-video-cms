#include "videos.h"

#include "apimodel.h"
#include "database.h"
#include "serverutil.h"
#include "session.h"
#include "video.h"

#include <logging.h>
#include <servercommon.h>
#include <stringutils.h>

#include <httplib.h>
#include <nlohmann/json.hpp>

#include <filesystem>
#include <optional>
#include <vector>

namespace
{
    // FFmpeg implementation of the VideoProcessor port
    class FfmpegVideoProcessor final : public server::VideoProcessor
    {
    public:
        [[nodiscard]] std::string thumbnail(const std::string& video_content) const override
        {
            return video::thumbnail(video_content);
        }

        [[nodiscard]] bool convert_to_hls(const std::string& video_content, const std::string& out_dir, const std::string& name) const override
        {
            return video::convert_to_hls(video_content, out_dir, name);
        }
    };
}

void server::admin_video_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    std::vector<Video> videos{ db.admin_video_list() };
    std::vector<AdminVideoInfo> admin_videos(videos.size());
    std::ranges::transform(videos, admin_videos.begin(), [&db](const Video& video) {
        return AdminVideoInfo{
            .id = video.id,
            .title = video.title,
            .date = video.date,
            .location = video.location_id.and_then([&db](int location_id) { return db.location(location_id); }),
            .authors = db.video_author_list(video.id),
            .tags = db.video_tag_list(video.id),
            .groups = db.video_group_right_list(video.id),
            .users = db.video_user_right_list(video.id)
        };
    });

    res.set_content(nlohmann::json(admin_videos).dump(), "application/json");
}

void server::admin_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int video_id{ su::string_to_int(req.path_params.at("video_id")) };
    const std::optional video{ db.video(video_id) };
    if (!video) {
        res.status = httplib::StatusCode::NotFound_404;
        return;
    }

    const AdminVideoInfo admin_video{
        .id = video_id,
        .title = video->title,
        .date = video->date,
        .location = video->location_id.and_then([&db](int location_id) { return db.location(location_id); }),
        .authors = db.video_author_list(video_id),
        .tags = db.video_tag_list(video_id),
        .groups = db.video_group_right_list(video_id),
        .users = db.video_user_right_list(video_id)
    };

    res.set_content(nlohmann::json(admin_video).dump(), "application/json");
}

void server::admin_add_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, const VideoProcessor& processor)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    if (!req.form.has_field("title")) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing title field", "plain/text");
        return;
    }

    if (!req.form.has_file("video")) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing video field", "plain/text");
        return;
    }

    const std::string video_title{ su::trim(req.form.get_field("title")) };
    const std::string video_date{ su::trim(req.form.get_field("date")) };

    if (!validate_text(res, video_title)) {
        return;
    }

    if (!validate_date(res, video_date)) {
        return;
    }

    const std::optional video_opt_date{ video_date.empty() ? std::nullopt : std::optional(video_date) };
    const int location_id{ su::string_to_int(req.form.get_field("locationId")) };
    const std::optional location_opt_id{ location_id == 0 ? std::nullopt : std::optional(location_id) };
    const std::string video_content{ req.form.get_file("video").content };
    const std::string thumbnail_content{ processor.thumbnail(video_content) };
    const std::vector author_ids{ extract_ids(req.form.get_field("authorIds")) };
    const std::vector tag_ids{ extract_ids(req.form.get_field("tagIds")) };
    const std::vector group_ids{ extract_ids(req.form.get_field("groupIds")) };
    const std::vector user_ids{ extract_ids(req.form.get_field("userIds")) };

    const std::optional video_id{
        db.add_video(video_title, video_opt_date, location_opt_id, video_content)
            .and_then([&](int video_id) -> std::optional<int> {
                const std::filesystem::path video_path{ db.hls_video_path(video_id) };
                const bool converted{ processor.convert_to_hls(video_content, video_path.string(), Database::hls_video_name(video_id)) };
                return converted ? std::optional(video_id) : std::nullopt;
            })
            .and_then([&](int id) -> std::optional<int> {
                return db.add_video_thumbnail(id, thumbnail_content);
            })
            .and_then([&](int id) -> std::optional<int> {
                return db.add_video_authors(id, author_ids) ? std::optional(id) : std::nullopt;
            })
            .and_then([&](int id) -> std::optional<int> {
                return db.add_video_tags(id, tag_ids) ? std::optional(id) : std::nullopt;
            })
            .and_then([&](int id) -> std::optional<int> {
                return db.add_video_group_rights(id, group_ids) ? std::optional(id) : std::nullopt;
            })
            .and_then([&](int id) -> std::optional<int> {
                return db.add_video_user_rights(id, user_ids) ? std::optional(id) : std::nullopt;
            })
    };

    if (!video_id) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to add the video", "plain/text");
        logging::error{ R"(Fail to add video "{}")", video_title };
        return;
    }

    res.set_content(nlohmann::json({ { "id", *video_id } }).dump(), "application/json");
}

void server::admin_update_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    if (!req.has_param("title")) {
        res.status = httplib::StatusCode::BadRequest_400;
        res.set_content("Missing title field", "plain/text");
        return;
    }

    const int video_id{ su::string_to_int(req.path_params.at("video_id")) };
    const std::string video_title{ su::trim(req.get_param_value("title")) };
    const std::string video_date{ su::trim(req.get_param_value("date")) };
    const std::optional video_opt_date{ video_date.empty() ? std::nullopt : std::optional(video_date) };
    const int location_id{ su::string_to_int(req.get_param_value("locationId")) };
    const std::optional location_opt_id{ location_id == 0 ? std::nullopt : std::optional(location_id) };
    const std::vector author_ids{ extract_ids(req.get_param_value("authorIds")) };
    const std::vector tag_ids{ extract_ids(req.get_param_value("tagIds")) };
    const std::vector<int> group_ids{ extract_ids(req.get_param_value("groupIds")) };
    const std::vector<int> user_ids{ extract_ids(req.get_param_value("userIds")) };

    if (!validate_text(res, video_title)) {
        return;
    }

    if (!validate_date(res, video_date)) {
        return;
    }

    const std::optional success{
        db.update_video(video_id, video_title, video_opt_date, location_opt_id)
            .and_then([&](int id) -> std::optional<int> {
                return db.update_video_authors(id, author_ids) ? std::optional(id) : std::nullopt;
            })
            .and_then([&](int id) -> std::optional<int> {
                return db.update_video_tags(id, tag_ids) ? std::optional(id) : std::nullopt;
            })
            .and_then([&](int id) -> std::optional<int> {
                return db.update_video_group_rights(id, group_ids) ? std::optional(id) : std::nullopt;
            })
            .transform([&](int id) -> bool {
                return db.update_video_user_rights(id, user_ids);
            })
    };

    if (!success.value_or(false)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        res.set_content("Fail to update the video", "plain/text");
        logging::error{ R"(Fail to update video "{}")", video_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::admin_delete_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int video_id{ su::string_to_int(req.path_params.at("video_id")) };
    if (!db.delete_video(video_id)) {
        res.status = httplib::StatusCode::InternalServerError_500;
        logging::error{ R"(Fail to delete video "{}")", video_id };
        return;
    }

    res.status = httplib::StatusCode::OK_200;
}

void server::admin_download_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const int video_id{ su::string_to_int(req.path_params.at("video_id")) };
    const int size{ db.video_size(video_id) };
    if (size <= 0) {
        res.status = httplib::StatusCode::NotFound_404;
        return;
    }

    const std::string content{ db.video(video_id, 0, static_cast<std::size_t>(size)) };
    res.set_content(content, "video/mp4");
}

void server::videos_routes(httplib::Server& server, Session& session, const Database& db)
{
    static const FfmpegVideoProcessor processor;
    server
        .Get("/api/admin/video-list", sc::serve(admin_video_list, std::cref(session), std::cref(db)))
        .Get("/api/admin/video/:video_id", sc::serve(admin_video, std::cref(session), std::cref(db)))
        .Post("/api/admin/add-video", sc::serve(admin_add_video, std::cref(session), std::cref(db), std::cref(processor)))
        .Post("/api/admin/update-video/:video_id", sc::serve(admin_update_video, std::cref(session), std::cref(db)))
        .Post("/api/admin/delete-video/:video_id", sc::serve(admin_delete_video, std::cref(session), std::cref(db)))
        .Get("/api/admin/download-video/:video_id", sc::serve(admin_download_video, std::cref(session), std::cref(db)));
}
