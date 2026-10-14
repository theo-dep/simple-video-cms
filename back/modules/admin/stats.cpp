#include "stats.h"
#include "database.h"

#include "serverutil.h"
#include "session.h"

#include <servercommon.h>

#include <httplib.h>
#include <nlohmann/json.hpp>

void server::admin_stats(const httplib::Request& req, httplib::Response& res, const Session& session, const Database& db)
{
    if (authenticated_admin(req, session, db) == Session::invalid_user_id()) {
        res.status = httplib::StatusCode::Unauthorized_401;
        return;
    }

    const nlohmann::json stats{
        { "userCount", db.user_count() },
        { "videoCount", db.video_count() },
        { "groupCount", db.group_count() },
    };
    res.set_content(stats.dump(), "application/json");
}

void server::stats_routes(httplib::Server& server, Session& session, const Database& db)
{
    server
        .Get("/api/admin/stats", sc::serve(admin_stats, std::cref(session), std::cref(db)));
}
