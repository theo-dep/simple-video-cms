#include "front.h"
#include "database.h"

#include "env.h"

#include <filesystem.h>
#include <logging.h>
#include <servercommon.h>
#include <stringutils.h>

#include <httplib.h>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <array>
#include <format>
#include <map>
#include <regex>
#include <string>

namespace server
{
    FrontBundle::FrontBundle(std::filesystem::path bundle_dir)
        : _bundle_dir{ std::move(bundle_dir) }
        , _files{ scan_files() }
        , _manifest{ read_manifest() }
        , _index{ read_index() }
    {
    }

#ifdef _DEBUG
    std::map<std::string, StaticFile> FrontBundle::files() const
    {
        const std::scoped_lock lock{ _mutex };
        // dev reload: re-read the bundle directory on every call
        _files = scan_files();
        return _files;
    }

    std::string FrontBundle::manifest() const
    {
        const std::scoped_lock lock{ _mutex };
        _manifest = read_manifest();
        return _manifest;
    }

    std::string FrontBundle::index() const
    {
        const std::scoped_lock lock{ _mutex };
        _index = read_index();
        return _index;
    }
#else
    const std::map<std::string, StaticFile>& FrontBundle::files() const
    {
        // release: immutable since construction, no lock needed
        return _files;
    }

    const std::string& FrontBundle::manifest() const
    {
        return _manifest;
    }

    const std::string& FrontBundle::index() const
    {
        return _index;
    }
#endif

    std::map<std::string, StaticFile> FrontBundle::scan_files() const
    {
        std::map<std::string, StaticFile> files;
        for (const std::filesystem::directory_entry& entry : std::filesystem::recursive_directory_iterator(_bundle_dir)) {
            if (entry.is_regular_file() && entry.path().filename() != "index.html") {
                const std::string rel{ "/" + std::filesystem::relative(entry.path(), _bundle_dir).string() };

                static const std::regex hash_file_regex("^[a-zA-Z0-9_-]+-[a-zA-Z0-9_-]{8,}\\.[a-z]+$");
                const StaticFile file{
                    .path = entry.path().string(),
                    .cache_control = std::regex_match(entry.path().filename().string(), hash_file_regex)
                                         ? "public, max-age=31536000, immutable" // 1 year
                                         : std::string{}
                };

                files.emplace(rel, file);
            }
        }
        return files;
    }

    std::string FrontBundle::read_manifest() const
    {
        const std::filesystem::path manifest_file{ _bundle_dir / "manifest.json" };
        const std::string manifest_content{ filesystem::read_file(manifest_file) };
        nlohmann::json manifest = nlohmann::json::parse(manifest_content);
        manifest.update(nlohmann::json{
            { "name", env::website_name },
            { "short_name", env::short_website_name } });
        return manifest.dump();
    }

    std::string FrontBundle::read_index() const
    {
        const nlohmann::json env_json{
            { "websiteName", env::website_name },
        };

        const std::filesystem::path index_file{ _bundle_dir / "index.html" };
        const std::string index_content{ filesystem::read_file(index_file) };

        const std::regex env_regex{ "__ENV_PLACEHOLDER__" };
        // replace all occurrences of envPattern with env_json.dump()
        return std::regex_replace(index_content, env_regex, env_json.dump());
    }
}

void server::video(const httplib::Request& req, httplib::Response& res, const FrontBundle& bundle, const Database& db)
{
    const std::string video_id{ req.path_params.at("id") };
    const std::optional video{ db.video(su::string_to_int(video_id)) };
    if (!video) {
        res.status = httplib::StatusCode::NotFound_404;
        res.set_content("Unknown video", "plain/text");
        return;
    }

    const std::string description{ "Watch " + video->title + " video" };
    const std::string thumbnail_url{ "/api/thumbnail/" + video_id };
    const std::string video_url{ "/video/" + video_id };
    serve_index(req, res, bundle,
                { .title = video->title,
                  .description = description,
                  .image = thumbnail_url,
                  .url = video_url });
}

void server::static_file(const httplib::Request& req, httplib::Response& res, const FrontBundle& bundle)
{
    // const ref: no copy in release; in debug the accessor returns a copy whose lifetime is extended
    const std::map<std::string, StaticFile>& files{ bundle.files() };
    const auto bundle_file_it{ files.find(req.path) };
    if (bundle_file_it == files.end()) {
        logging::error{ "File not found: {}", req.path };
        res.status = httplib::StatusCode::NotFound_404;
        return;
    }

    const StaticFile& file{ bundle_file_it->second };

    if (!file.cache_control.empty()) {
        res.set_header("Cache-Control", file.cache_control);
    }

    res.set_file_content(file.path);
}

void server::sw(const httplib::Request& /*req*/, httplib::Response& res, const std::filesystem::path& sw_path)
{
    // Always revalidate: a cached sw.js can hide a deploy for hours
    res.set_header("Cache-Control", "no-cache");
    res.set_file_content(sw_path.string());
}

void server::index(const httplib::Request& req, httplib::Response& res, const FrontBundle& bundle)
{
    const std::string title{ env::website_name };
    const std::string description{ "Welcome to " + env::website_name + " home" };
    const std::string icon_url{ "/assets/icons/preview.png" };
    const std::string website_url{ "/" };
    serve_index(req, res, bundle,
                { .title = title,
                  .description = description,
                  .image = icon_url,
                  .url = website_url });
}

void server::manifest(const httplib::Request& /*req*/, httplib::Response& res, const FrontBundle& bundle)
{
    res.set_content(bundle.manifest(), "application/json");
}

void server::front_routes(httplib::Server& server, const FrontBundle& bundle, const std::filesystem::path& sw_path, const Database& db)
{
    server
        .Get("/sw.js", sc::serve(sw, std::cref(sw_path)))
        .Get("/video/:id", sc::serve(video, std::cref(bundle), std::cref(db)))
        .Get(R"(.*\/manifest\.json$)", sc::serve(manifest, std::cref(bundle)))
        .Get(R"((?!\/api\/).*\.[^/]+$)", sc::serve(static_file, std::cref(bundle)))
        .Get(R"((?!\/api\/).*)", sc::serve(index, std::cref(bundle)));
}

bool server::is_bot(const std::string& user_agent)
{
    static constexpr std::array bots{
        "facebookexternalhit", "twitterbot", "linkedinbot",
        "whatsapp", "slackbot", "telegrambot", "discordbot",
        "skype", "redditbot", "mastodon", "friendica", "bluesky"
    };

    const std::string u{ su::lower(user_agent) };

    return std::ranges::find_if(bots, [&u](const auto& bot) {
               return u.find(bot) != std::string::npos;
           }) != bots.cend();
}

void server::serve_index(const httplib::Request& req, httplib::Response& res, const FrontBundle& bundle, const IndexMetaData& metadata)
{
    // Always revalidate: index.html references hashed bundles, a cached
    // copy would request bundles that no longer exist after a deploy
    res.set_header("Cache-Control", "no-cache");

    const std::string user_agent{ req.get_header_value("User-Agent") };

    if (is_bot(user_agent)) {
        static const std::string url_scheme{
#ifdef _DEBUG
            "http"
#else
            "https"
#endif
        };
        const std::string host{ req.get_header_value("Host") };
        const std::string base_url{ url_scheme + "://" + host };
        const std::string html{ std::format(
            "<!DOCTYPE html>"
            "<html>"
            "<head>"
            "<meta property=\"og:title\" content=\"{}\" />"
            "<meta property=\"og:description\" content=\"{}\" />"
            "<meta property=\"og:image\" content=\"{}\" />"
            "<meta property=\"og:url\" content=\"{}\" />"
            "</head>"
            "<body>"
            "</body>"
            "</html>",
            metadata.title,
            metadata.description,
            base_url + metadata.image,
            base_url + metadata.url) };
        res.set_content(html, "text/html");
    } else {
        // normal user
        res.set_content(bundle.index(), "text/html");
    }
}
