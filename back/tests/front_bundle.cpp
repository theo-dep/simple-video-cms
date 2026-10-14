#include "front_bundle.h"

#include <filesystem.h>

namespace st
{
    // Bundle files of the front route tests, written before the
    // FrontBundle instance reads them
    static std::filesystem::path write_bundle_files(const std::filesystem::path& dir)
    {
        filesystem::write_file(dir / "index.html", "<html><head>__ENV_PLACEHOLDER__</head></html>");
        filesystem::write_file(dir / "main-abcdefgh.js", "console.log('main');");
        filesystem::write_file(dir / "app.css", "body{}");
        filesystem::create(dir / "assets/icons");
        filesystem::write_file(dir / "assets/icons/preview.png", "png-content");
        filesystem::write_file(dir / "manifest.json", R"({"name":"initial","short_name":"init"})");
        return dir;
    }

    TestBundle::TestBundle()
        : _bundle{ write_bundle_files(_dir.path()) }
    {
    }
}
