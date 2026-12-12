#pragma once

// VideoProcessor fake for the admin video tests: returns a fixed thumbnail
// content and a configurable HLS conversion result, and counts the calls so
// the tests can assert that invalid input is rejected before any processing.

#include <modules/admin/videos.h>

#include <string>

namespace st
{
    class FakeVideoProcessor final : public server::VideoProcessor
    {
    public:
        [[nodiscard]] std::string thumbnail(const std::string& video_content) const override;
        [[nodiscard]] bool convert_to_hls(const std::string& video_content, const std::string& out_dir, const std::string& name) const override;

        // Test knobs and inspection
        std::string thumbnail_content{ "thumbnail-content" };
        bool convert_success{ true };
        mutable int thumbnail_calls{ 0 };
        mutable int convert_calls{ 0 };
    };
}
