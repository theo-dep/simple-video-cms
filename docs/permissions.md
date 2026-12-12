# Permissions

Who can do what, and who can watch which video. Read this before touching roles, rights, groups or any `has_video_right` /
`authenticated_admin` check.

Key files: `back/databasemodel.h` (tables), `back/database.cpp` (queries), `back/serverutil.h/.cpp`, `back/modules/video_user.cpp` (checks per route),
`front/utils/adminLazy.js` (front guard), tests in `back/tests/test_video_user.cpp`, `test_auth.cpp`, `test_admin_*.cpp`.

## Roles

Every account is a row of `users`. The role comes from extra tables keyed by the user id (deleted with the user by
`ON DELETE CASCADE`):

| Role        | Stored in                | Created by                                                               |
| ----------- | ------------------------ | ------------------------------------------------------------------------ |
| User        | `users` only             | an admin (`/api/admin/add-user`)                                         |
| Admin       | `users` + `admins`       | an admin (`/api/admin/add-admin`)                                        |
| Super admin | `users` + `super_admins` | the server at startup, named by `SUPER_ADMIN_USERNAME` (default `admin`) |

- `Database::is_admin()` is true for **admins and super admins**. The server never checks `is_super_admin()` for
  authorization: it is only reported to the front (`isSuperAdmin` in admin lists). A super admin is an admin that is
  created automatically, nothing more.
- `user_list()` returns plain users only, `admin_list()` returns admins and super admins.
- Names are unique and case-insensitive (`unique()`, `collate_nocase()`).
- New accounts have no password: the user sets it at first login (see [auth.md](auth.md)).

## Deactivated users

`users.deactivated` is set by `/api/admin/deactivate-user/:user_id`. It is only checked **at login**
(`server::login` returns `423 Locked`). It does not remove existing sessions and no other route checks it (see
"Known issues and decisions").

## Who can watch a video

A video is **public** when it has no row in `video_user_rights` and none in `video_group_rights`. Otherwise it is
**restricted** to the users listed directly and to the members (`user_groups`) of the listed groups.

Two places apply this rule and must stay consistent:

1. **Listing** (`/api/refresh`, `ConnectedUser.videos`):
   - anonymous: `no_user_video_list()` → public videos;
   - user: `user_video_list(user_id)` → public videos + videos with a direct right + videos with a right through one of
     their groups;
   - admin: `admin_video_list()` → every video.
2. **Streaming** (`server::has_video_right`, used by the playlist, segment and video session routes):
   - anonymous: `Database::has_video_right(video_id)` → the video is public;
   - logged in: `is_admin(user_id) || Database::has_video_right(video_id, user_id) || Database::has_video_right(video_id)`
     → direct or group right, or the video is public (same rule as the listing).

The thumbnail route (`/api/thumbnail/:video_id`) and the `/video/:id` page (title in the Open Graph tags) do not check
rights: titles and thumbnails of restricted videos are not secret.

Streaming routes also check the `Referer` (the request must come from `/video/:id` or `/sw.js`): this limits
hot-linking, it is not an access control.

## What admins can do

Every `/api/admin/*` route starts with `authenticated_admin()` and returns `401` otherwise. Any admin can:
manage videos (add, edit, delete, download the source), locations, authors, tags, groups, users and admins, set the
rights of a video on users and groups, deactivate/reactivate a user, reset a password (clears it), delete a user, and
read the stats.

There is no hierarchy between admins in the back: through the API an admin can rename, deactivate, reset or delete any
account, including another admin, the super admin or themselves. The front hides every action on the super admin
(`front/pages/AdminAdminList.js`). See "Known issues and decisions".

## Front side

`front/utils/adminLazy.js` wraps admin pages and redirects to `/403` when `user.isAdmin` is false. This is only UX:
the server checks are the security boundary. The `isAdmin` flag comes from `/api/refresh`.

## Pitfalls when changing this

- A new restricted route must call `has_video_right()` (user content) or `authenticated_admin()` (admin content) first.
  Never rely on the front guard.
- If you change the visibility rule, change **both** `user_video_list()` and `has_video_right()`, and the tests of
  both (`server::refresh`, `server::has_video_right`).
- Removing all user and group rights of a video makes it public to everyone, including anonymous visitors.
- Deleting a group removes its rights: a video only restricted through that group becomes public.

## Known issues and decisions

Status: **Planned** (a GitLab issue exists), **Later** (accepted improvement, no issue yet),
**Accepted** (known and intended for now), **Open** (not decided yet).

- **Planned** — Deactivation does not end existing sessions nor block video or admin routes: a deactivated admin keeps
  admin access until their session expires. Deleting a user does not remove their in-memory sessions either.
- **Later** — The back does not protect the super admin: any admin can rename, deactivate, reset or delete it through
  the API. Only the front prevents it (`front/pages/AdminAdminList.js` shows no action for `isSuperAdmin`). The back
  should enforce the same rule.
- **Later** — An admin can delete or deactivate their own account (and so the last admin). The back should refuse it.
