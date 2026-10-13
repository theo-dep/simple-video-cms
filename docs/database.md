# Database

SQLite through [sqlite_orm](https://github.com/fnc12/sqlite_orm). Read this before touching `back/databasemodel.h`,
the `database::storage()` definition or any `Database` method that writes.

Key files: `back/databasemodel.h` (row structs), `back/database.cpp` (schema, versioning, migration, queries),
`back/database.h` (`Database` class), `back/server.cpp` (`server::start()` opens `data/video.db`).

## Schema

The schema is C++ code, not SQL files: `database::storage()` in `back/database.cpp` maps each struct of
`databasemodel.h` to a table with `make_table` / `make_column`.

- Entities: `users`, `groups`, `videos`, `authors`, `locations`, `tags`, `sessions`.
- Roles: `admins`, `super_admins` (one row per user id, see [permissions.md](permissions.md)).
- Links (composite primary keys): `user_groups`, `video_user_rights`, `video_group_rights`, `user_video_bookmarks`,
  `video_authors`, `video_tags`.
- `version`: one integer column, the schema version of the file.
- Foreign keys cascade on delete (deleting a user removes their roles, groups membership, rights, bookmarks and
  sessions). Exception: `videos.location_id` is set to `NULL` when its location is deleted. The server relies on these
  cascades: there is no manual cleanup of link tables.
- Names of users, groups, authors, locations and tags are `unique()` and `collate_nocase()`.

## Access and locking

- Every `Database` method opens its own storage (`database::storage(_path)`) and holds the class `std::shared_mutex`:
  `std::shared_lock` for reads, `std::unique_lock` for writes. Keep this pattern in new methods.
- Methods are `const` and the `Database` is shared by all httplib threads through `std::cref`.
- Only the migration uses a transaction. Multi-step updates are not atomic: `update_*` methods first remove all links
  in one locked block, then add the new ones in another (see "Known issues and decisions").

## Versioning and migration

`database::current_version` (currently `3`) is the schema version the code expects. At startup
`Database::create_tables()`:

1. **Empty file** (no table): `sync_schema()` creates the tables.
2. **Stored version == current version**: `sync_schema()` only.
3. **Otherwise** (older version, or no version row): in one transaction, read every table into memory with the
   struct of its old version (`database::v1::user_struct`, `database::v1::video_struct`), drop the tables, run
   `sync_schema()`, write the rows back, then store `current_version`.

History of the versions, deduced from `create_tables()`:

| Version | Change                                                             |
| ------- | ------------------------------------------------------------------ |
| 1       | `users` without `deactivated`, `videos` with `id` and `title` only |
| 2       | `users.deactivated`                                                |
| 3       | `videos.date`, `videos.location_id`                                |

### Changing the schema

`sync_schema()` alone is **not** a migration: when the stored table does not match the C++ definition, sqlite_orm may
drop and recreate the table, losing its rows. So every schema change must go through the versioned migration:

1. Before changing a struct, keep its current shape as an old struct: add a `database::v<N>::..._struct`
   (`struct_<T>(...)` listing the columns that exist in version N).
2. Change `databasemodel.h` and `database::storage()`.
3. Increment `database::current_version`, and in `create_tables()` back up the changed table with the old struct when
   `current_version <= N`, the same way as `users` and `videos` today.
4. A new table only needs to be added to the `database::backup<...>` list (an absent table backs up as empty).
5. Update the log message (`"Migrating database from v{} to v3"`, hard-coded today) and the table above.
6. Write a test that creates a database in the previous version, fills it, runs `create_tables()` and checks the rows.

## Pitfalls when changing this

- Never change `databasemodel.h` or `database::storage()` without the migration steps above: production databases
  would be silently altered on the next start.
- Removing or reordering a table in `database::storage()` changes `StorageType` and every query: build and run
  `just check-back`.
- A column used in a `struct_<...>` projection (`database::video_struct`, `user_struct`, ...) must exist in every
  version that reads it.
- Changing a cascade changes behaviour elsewhere: deleting the last group of a restricted video makes it public (see
  [permissions.md](permissions.md)).
- Tests always start from an empty database (`back/tests/server_test.hpp`): migrations are not tested today.

## Known issues and decisions

Status: **Planned** (a GitLab issue exists), **Later** (accepted improvement, no issue yet),
**Accepted** (known and intended for now), **Open** (not decided yet).

- **Planned** — **A fresh database never stores its version.** Case 1 above runs `sync_schema()` without writing
  `current_version`, so the second start finds no version row and migrates "from v0": `users` and `videos` are read
  with the v1 structs, which **resets `users.deactivated` and loses `videos.date` and `videos.location_id`** of
  everything created during the first run. The version is then stored and later starts are fine. Reproduced with a
  test (create a database, deactivate a user, call `create_tables()` again: the user is no longer deactivated). Fix:
  store `current_version` in case 1, with a test.
- **Later** — Migrations have no test (see "Changing the schema", step 6). Planned with the work raising the back
  test level.
- **Later** — `update_group_users`, `update_group_video_rights`, `update_user_groups` and `update_user_video_rights`
  remove all links, then add the new ones without a transaction. If the second step fails, the links are lost; for
  video rights the video becomes **public**. Acceptable for now; wrap each update in a transaction.
