#include "fake_video_processor.h"

namespace st
{
    std::string FakeVideoProcessor::thumbnail(const std::string& /*video_content*/) const
    {
        ++thumbnail_calls;
        return thumbnail_content;
    }

    bool FakeVideoProcessor::convert_to_hls(const std::string& /*video_content*/, const std::string& /*out_dir*/, const std::string& /*name*/) const
    {
        ++convert_calls;
        return convert_success;
    }
}
