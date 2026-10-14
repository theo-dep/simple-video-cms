#pragma once

namespace httplib
{
    class Server;
    struct Request;
    struct Response;
}

class Database;
class Session;
class VideoSession;

#include <string>

namespace server
{
    // Handlers
    void bookmark(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db);
    void video_playlist(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, const VideoSession& video_session);
    void video_segment(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, VideoSession& video_session);
    void thumbnail(const httplib::Request& req, httplib::Response& res, const Database& db);
    void add_video_session(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, VideoSession& video_session);
    void start_video_session(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, VideoSession& video_session);
    void reset_video_session(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, VideoSession& video_session);
    void clear_video_session(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db, VideoSession& video_session);

    // Route registration, assembled in server.cpp
    void video_user_routes(httplib::Server& server, Session& session, const Database& db, VideoSession& video_session);

    // Check access rights
    bool has_video_right(const httplib::Request& req, const Session& session, const Database& db);
    // block video if not in video page
    bool request_from_video(const httplib::Request& req, int video_id);
    // block video if not from sw.js
    bool request_from_sw(const httplib::Request& req);
    // Appends the video session to each segment uri of the playlist
    // see https://github.com/video-dev/hls.js/issues/2152
    std::string playlist_with_session(const std::string& playlist, const std::string& session);
}
