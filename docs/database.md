# Database

SQLite through [sqlite_orm](https://github.com/fnc12/sqlite_orm). Read this before touching `back/databasemodel.h`,
the `database::storage()` definition or any `Database` method that writes.

Key files: `back/databasemodel.h` (row structs), `back/database.cpp` (schema, versioning, migration, queries),
`back/database.h` (`IFileStore` port, `FileStore`, `Database` class),
`back/server.cpp` (`server::start()` opens `data/video.db`).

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

## Files

Video, thumbnail and HLS files go through the `IFileStore` port (`back/database.h`), injected in the `Database`
constructor. The production implementation is `FileStore`, an adapter of the `common/filesystem.h` helpers, wired in
`server.cpp`; the tests fake it in memory (`st::FakeFileStore`) to run the `Database` fully in memory
(`st::MemoryEnv`, `back/tests/memory_env.h`). The file paths derive from the database file location
(`videos/`, `thumbnails/`, `videos/hls_<id>/`).

## Module interfaces

The consumer modules take the concrete `Database` by `const&`: there is one storage seam, `IFileStore`, and no
per-module ports. A module only calls the methods it needs by convention (the compiler no longer enforces it):
keep the route handlers reviewing their own queries, and prefer narrowing a handler's queries over widening them.
`server.cpp` wires the concrete `Database`; the handler unit tests run against the in-memory `Database` of
`st::MemoryEnv` (`back/tests/test_admin_*.cpp`, `test_auth.cpp`, ...), and the SQL semantics are covered by the
same suite in `back/tests/test_database.cpp`.

## Versioning and migration

`database::current_version` (currently `3`) is the schema version the code expects. At startup
`Database::create_tables()`:

1. **Empty file** (no table): `sync_schema()` creates the tables and stores `current_version` (a fresh database must
   not migrate on the next start).
2. **Stored version == current version**: `sync_schema()` only.
3. **Otherwise** (older version, or no version row): in one transaction, read every table into memory with the
   struct of its old version (`database::v1::user_struct`, `database::v1::video_struct`), drop the tables, run
   `sync_schema()`, write the rows back, then store `current_version`.

History of the schema, rebuilt from git (`git log --follow -- back/database.cpp`):

Until `60ce5a9` (2026-06-28, _fix database column update with version_) there was **no version at all**: every schema
change was absorbed by `sync_schema()` at startup — fresh databases were fine, existing ones could lose the changed
tables (sqlite_orm drops and recreates on column mismatch).

Unversioned era:

| Date       | Commit    | Change                                                                                                |
| ---------- | --------- | ----------------------------------------------------------------------------------------------------- |
| 2024-12-14 | `e9a79e1` | sqlite_orm schema replaces the previous database code                                                 |
| 2024-12-22 | `85167ec` | `videos.content_path`, `videos.thumbnail_path` dropped (paths derived from the ids, still true today) |
| 2025-04-20 | `566e6e7` | `groups`, `user_groups`, `video_group_rights` tables; `video_rights` renamed `video_user_rights`      |
| 2026-06-13 | `2eca0bf` | `videos.views` dropped                                                                                |
| 2026-06-27 | `15a896f` | `videos.title` becomes `unique()`                                                                     |

Versioned era — a "no bump" row means the change landed **without** a version increment: a database already at the
current version goes through case 2 above and only `sync_schema()` runs. Additive changes (a new table, a collation)
converge safely; a rename does not — the old table is dropped, its rows are lost.

| Date       | Commit    | Version | Change                                                                                                                                                                                          |
| ---------- | --------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-06-28 | `60ce5a9` | 1       | version mechanism created (`version` table); legacy databases without a version row are marked current, no data migration                                                                       |
| 2026-06-28 | `4424ec9` | —       | no bump: `collate_nocase()` on `users.name`, `groups.name`, `videos.title` (same day as the mechanism)                                                                                          |
| 2026-07-31 | `d5a8d19` | —       | no bump: `user_video_bookmarks` table added (additive, `sync_schema()` creates it)                                                                                                              |
| 2026-08-01 | `1b80bc4` | 2       | `users.deactivated`                                                                                                                                                                             |
| 2026-08-05 | `0488514` | —       | no bump: `sessions` table added (additive)                                                                                                                                                      |
| 2026-08-11 | `8f1cf08` | 3       | `videos.date`, `videos.location_id`; migration rewritten as the current backup/drop/restore, chaining any older version to the current one (replaced the v1→v2 specific machinery of `1b80bc4`) |
| 2026-08-16 | `f5f4316` | —       | no bump: `places` renamed `locations` — **not additive**: on a same-version database `sync_schema()` drops `places`, its rows are lost (tolerated, the table was 5 days old)                    |

Schema shapes per version (`v1::user_struct`, `v1::video_struct`):

| Version | Shape                                                                                                          |
| ------- | -------------------------------------------------------------------------------------------------------------- |
| 1       | `users` without `deactivated`, `videos` with `id` and `title` only (plus the 2026-06-27 `unique()` on `title`) |
| 2       | version 1 + `users.deactivated`                                                                                |
| 3       | version 2 + `videos.date`, `videos.location_id`                                                                |

### Migration tests register

Migration tests live in their own file, `back/tests/test_database_migration.cpp` (one TEST_CASE per migration, on the
in-memory suite described in `plan-tests-database-memory.md`): create a database in the previous version, fill it,
run `create_tables()`, check the rows.

**Rule**: every migration that reaches the base branch is documented here at merge time — what it changes and what its
test must assert — so the test can be written retroactively when it was not part of the merge. Once tested, replace the
row with a check mark and the TEST_CASE name.

| Migration  | Status | What the test must assert                                                                                                                                                                                                                                                                                                                                     | TEST_CASE                                  |
| ---------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| (empty) →3 | tested | Tables created by `sync_schema()`, version row == 3, `create_tables()` stays idempotent on a second call.                                                                                                                                                                                                                                                     | `database::create_tables (empty database)` |
| 1 → 3      | tested | From a v1 database: `users` preserved with `deactivated` reset to false; `videos` preserved with `date`/`location_id` null; every other table (admins, groups, links, bookmarks, sessions, locations, authors, tags) preserved row for row; version row == 3. The current code migrates v1 directly to v3 with both `v1::user_struct` and `v1::video_struct`. | `database::create_tables (v1 database)`    |
| 2 → 3      | tested | From a v2 database: `users` preserved with their `deactivated` values (no reset, the user struct is already the current one); `videos` preserved with `date`/`location_id` null; other tables and links preserved; version row == 3.                                                                                                                          | `database::create_tables (v2 database)`    |

All the migrations above were merged without a test (the versioned ones predate any migration test, the no-bump ones
predate this register): they are documented from git history and tested retroactively.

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

## Known issues and decisions

Status: **Planned** (a GitLab issue exists), **Later** (accepted improvement, no issue yet),
**Accepted** (known and intended for now), **Open** (not decided yet).

- **Later** — `update_group_users`, `update_group_video_rights`, `update_user_groups` and `update_user_video_rights`
  remove all links, then add the new ones without a transaction. If the second step fails, the links are lost; for
  video rights the video becomes **public**. Acceptable for now; wrap each update in a transaction.
