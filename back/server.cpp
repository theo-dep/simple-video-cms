#include "server.h"

#include "database.h"
#include "env.h"
#include "modules/admin/admins.h"
#include "modules/admin/authors.h"
#include "modules/admin/groups.h"
#include "modules/admin/locations.h"
#include "modules/admin/stats.h"
#include "modules/admin/tags.h"
#include "modules/admin/users.h"
#include "modules/admin/videos.h"
#include "modules/auth.h"
#include "modules/front.h"
#include "modules/logs.h"
#include "modules/video_user.h"
#include "session.h"
#include "videosession.h"

#include <crypto.h>
#include <filesystem.h>
#include <logging.h>
#include <stringutils.h>

#include <httplib.h>

#include <stacktrace>

namespace server
{
    bool create_super_admin(const Database& db);

    void set_logger(httplib::Server& server);
    void set_exception_handler(httplib::Server& server);
}

int server::start()
{
    const std::filesystem::path data_path{ filesystem::data_path(env::data_dir) };
    const std::filesystem::path database_file{ data_path / "video.db" };
    static const FileStore file_store;
    const Database db(database_file, file_store);
    if (!db.create_tables()) {
        logging::error{ "Fail to create database tables" };
        return EXIT_FAILURE;
    }

    if (!create_super_admin(db)) {
        logging::error{ "Fail to add super admin" };
        return EXIT_FAILURE;
    }

    httplib::Server server;
    Session session;
    VideoSession video_session;

    // database session management

    session.add_insert_function([&db](const std::string& session_id, int user_id, const std::string& creation_date, const std::string& max_age_time) {
        db.add_session(session_id, user_id, creation_date, max_age_time);
    });

    session.add_remove_function([&db](const std::string& session_id) {
        if (!db.delete_session(session_id)) {
            const std::optional session{ db.session(session_id) };
            if (!session) {
                logging::error{ R"(Fail to delete session: unknown session "{}")", session_id };
                return;
            }

            const std::optional user{ db.user(session->user_id) };
            if (!user) {
                logging::error{ R"(Fail to delete session: unknown user "{}" in session "{}")", session->user_id, session_id };
                return;
            }

            logging::error{ R"(Fail to delete session "{}" of user "{}")", session_id, user->name };
        }
    });

    // init after added both functions to cleanup expired sessions
    session.init_from_map(db.session_list());

    const std::filesystem::path logs_path{ filesystem::logs_path(data_path) / "front.log" };
    logging::Logger front_logger;
    front_logger.open(logs_path);

#ifdef _DEBUG
    server.set_post_routing_handler([](const httplib::Request& /*req*/, httplib::Response& res) {
        res.set_header("Last-Modified", logging::time_local());
        res.set_header("Cache-Control", "no-store, no-cache, must-revalidate, post-check=0, pre-check=0, max-age=0");
        res.set_header("Pragma", "no-cache");
        res.set_header("Expires", "-1");
    });

    const std::filesystem::path source_dir{ std::filesystem::current_path() / "../../../" };
    const std::filesystem::path build_dir{ source_dir / "build/" };
    server.set_mount_point("/build", build_dir.string());
    server.set_mount_point("/node_modules", (source_dir / "node_modules/").string());

    const std::filesystem::path bundle_dir{ source_dir / "front/" };
#else
    const std::filesystem::path bundle_dir{ std::filesystem::current_path() };
#endif

    const FrontBundle front_bundle{ bundle_dir };

#ifdef _DEBUG
    const std::filesystem::path sw_path{ build_dir / "sw.js" };
#else
    const std::filesystem::path sw_path{ bundle_dir / "sw.js" };
#endif

    set_logger(server);
    set_exception_handler(server);

    // Assemble the module routes
    front_routes(server, front_bundle, sw_path, db);
    logs_routes(server, front_logger);
    auth_routes(server, session, db);
    video_user_routes(server, session, db, video_session);
    stats_routes(server, session, db);
    videos_routes(server, session, db);
    locations_routes(server, session, db);
    authors_routes(server, session, db);
    tags_routes(server, session, db);
    admins_routes(server, session, db);
    users_routes(server, session, db);
    groups_routes(server, session, db);
    static const int port{ su::string_to_int(env::back_port) };
    logging::info{ "Serving HTTP on http://{0}:{1} ...", env::back_host, port };
    return (server.listen(env::back_host, port) ? EXIT_SUCCESS : EXIT_FAILURE);
}

inline bool server::create_super_admin(const Database& db)
{
    const std::optional user{ db.user(env::super_admin_username) };
    if (user && db.is_admin(user->id)) {
        // already created
        return true;
    }

    const std::string salt{ crypto::random_string() };
    logging::debug{ "Salt: {}", salt };
    if (!db.add_super_admin(env::super_admin_username, salt)) {
        logging::error{ R"(Fail to add super admin "{}")", env::super_admin_username };
        return false;
    }

    return true;
}

inline void server::set_logger(httplib::Server& server)
{
    server.set_logger([](const httplib::Request& req, const httplib::Response& res) {
        const std::string log{ sc::log(req, res) };
        logging::raw_log(log);
    });
}

inline void server::set_exception_handler(httplib::Server& server)
{
    server.set_exception_handler([](const httplib::Request& /*req*/, httplib::Response& res, std::exception_ptr ep) {
        std::string message;
        try {
            std::rethrow_exception(std::move(ep));
        } catch (const std::exception& e) {
            message = e.what();
        } catch (...) {
            message = "Unknown Exception";
        }

        logging::error{ std::to_string(std::stacktrace::current()) };
        logging::error{ message };
        res.set_content(message, "text/plain");
        res.status = httplib::StatusCode::InternalServerError_500;
    });
}
