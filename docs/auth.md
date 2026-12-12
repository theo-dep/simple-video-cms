# Authentication

How users log in, how sessions live, and how passwords are set. Read this before touching login, cookies, sessions or
password routes. Who may access what once logged in is in [permissions.md](permissions.md).

Key files: `back/session.h/.cpp` (the `Session` store), `common/cookie.cpp`
(cookie format), `common/crypto.cpp` (hashing), `back/modules/auth.cpp` (routes `refresh`, `login`, `logout`,
`add_password`, `update_*`), `front/store/auth.js`, `front/pages/Login.js`, `ResetPassword.js`, `Logout.js`.
Tests: `back/tests/test_session.cpp`, `test_auth.cpp` (against the real `Session` and the in-memory `Database`
of `st::MemoryEnv`), `common/tests/test_cookie.cpp`.

## Sessions

- A session maps a random id to a `user_id`. The source of truth is the in-memory map of `Session`
  (`back/session.cpp`); the `sessions` table is a persistent copy, written through the callbacks installed in
  `server::start()` and reloaded at startup (`init_from_map`). Sessions survive a restart.
- Id: `sha512_256(random 16 chars + user_id)`, hex encoded.
- Lifetime: 30 days (`Session::default_session_max_age`), **sliding**: every `/api/refresh` re-sends the cookie and
  resets the creation time.
- Expired sessions are purged when a session is created or removed and at startup, not on each lookup.
- `user_from_session()` returns `Session::invalid_user_id()` (`-1`) for an unknown id: every handler compares to it.

## Cookie

Built by `cookie::insert_to_cookie()`:

```
__Host-id=<session id>; HttpOnly; Path=/; SameSite=Strict;Max-Age=<seconds>; Secure;
```

- In Debug builds (`_DEBUG`) or with `-DNO_SECURE=ON`, the name is `id` (no `__Host-` prefix) and `Secure` is dropped,
  so the app works over plain HTTP (local network, phone tests). Never ship a release built with `NO_SECURE`.
- `HttpOnly`: the front never reads the session id. `SameSite=Strict` is the only CSRF protection of the POST routes.
- The parser only accepts hex values (`[a-f0-9]+`).
- Logout sends the same cookie empty with `Max-Age=0` and removes the session.

## Passwords

- Stored value: `sha512_256(sha512_256(password) + salt)` (`crypto::password`), salt = random 16 chars per user,
  created with the account. The password travels in clear in the form body: HTTPS is required in production.
- `users.password` empty or null means **first connection**: the account exists but has no password yet.

## Flows

**Login** (`POST /api/login`, form `username`, `password`):
unknown user → `404`; no password yet → `204` (the front redirects to `/reset-password/<username>`);
wrong password → `400`; deactivated → `423`; otherwise a session is created and the cookie set (`200`).
Checks run in this order, so a deactivated user without password still gets `204`.

**Set password** (`POST /api/add-password`, `username`, `password`, `confirmPassword`): only allowed while the user
has no password (`401` otherwise), no session needed. Used for the first login and after an admin reset.

**Admin reset** (`POST /api/admin/reset-user-password/:user_id`): clears the password; the user then follows the
first-login flow.

**Update** (`/api/update-username`, `/api/update-password`): need a session and the current password.

**Refresh** (`GET /api/refresh`): returns `ConnectedUser` (`id`, `name`, `isAdmin`, `videos`) and renews the cookie.
Without a valid session it returns an anonymous user (`id` 0) with the public videos only.

## Front

`front/store/auth.js` holds the user in signals (`user.id`, `name`, `isLogged`, `isAdmin`, `videos`). Setting
`refreshRequested.value = true` calls `/api/refresh` (done at boot, after login/logout, account changes and admin video
edits). On error the user becomes anonymous. Offline (`apiOffline`), no refresh is made.
`Login.js` waits for the refresh before going back to `previousRoute` (needed for admin pages, guarded by
`front/utils/adminLazy.js`). `Logout.js` clears the user and disables video caching.

## Pitfalls when changing this

- Changing the hash scheme or the cookie name logs everyone out or invalidates stored passwords: plan a migration.
- Do not add a route that changes state with `GET`: CSRF protection relies on `SameSite=Strict` + POST.
- Keep the login check order (first connection before password) in mind: it is what makes the reset flow work.
- `Session` methods lock `_mutex`; `clean_expired_sessions()` must be called with the mutex free.

## Known issues and decisions

Status: **Planned** (a GitLab issue exists), **Later** (accepted improvement, no issue yet),
**Accepted** (known and intended for now), **Open** (not decided yet).

- **Accepted** — Between an admin reset (or account creation) and the user setting a password, anyone who knows the
  username can set it through `/api/add-password`. This includes the super admin on a fresh install. The first
  password flow stays as is.
- **Later** — An empty password is accepted by the back: the server hashes the field before checking it is empty, so
  the check never fails. The Preact forms block it. Move the empty check before the hash when the back tests of these
  routes are updated.
- **Accepted** — Password hashing is a single fast hash (no bcrypt/argon2/PBKDF2): weak against offline brute force if
  the database leaks. Kept for now; changing it requires migrating stored hashes.
- **Accepted** — `crypto::random_string()` uses `std::mt19937` seeded once by `std::random_device`, which is not a
  cryptographic generator, for session ids and salts. Kept for now.
- **Planned** — Deactivating or deleting a user does not remove their sessions (see [permissions.md](permissions.md)).
- **Later** — An expired session id still resolves to its user until the next purge (`user_from_session()` does not
  check age). Check the session age there.
