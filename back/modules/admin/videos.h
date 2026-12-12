#pragma once

#include <string>

namespace httplib
{
    class Server;
    struct Request;
    struct Response;
}

class Database;
class Session;

namespace server
{
    // Video processing port: FFmpeg implementation in production, faked in unit tests
    class VideoProcessor
    {
    public:
        virtual ~VideoProcessor() = default;

        // Thumbnail image content of the video, empty on failure
        [[nodiscard]] virtual std::string thumbnail(const std::string& video_content) const = 0;
        // Converts the video to HLS files in out_dir, false on failure
        [[nodiscard]] virtual bool convert_to_hls(const std::string& video_content, const std::string& out_dir, const std::string& name) const = 0;
    };

    // Handlers
    void admin_video_list(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_add_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, const VideoProcessor& processor);
    void admin_update_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_delete_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void admin_download_video(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);

    // Route registration, assembled in server.cpp
    void videos_routes(httplib::Server& server, Session& session, const Database& db);
}
