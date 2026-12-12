#include "request_builders.h"

namespace st
{
    void authenticate(httplib::Request& req, Session& session, int user_id)
    {
        const std::string& session_id{ session.create_session(user_id) };
        set_cookie(req, session_id);
    }
}
