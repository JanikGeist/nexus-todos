# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- A message that keeps failing is parked after 6 deliveries on RabbitMQ 4.3 and later too (nexus-messaging 1.0.2), instead of being redelivered forever

### Changed

- Updated NestJS to 11.2.16, class-validator to 0.15, Prettier and the test tools
- The integration tests run on MySQL 8.4.13.1 and RabbitMQ 4.4

## [1.8.1] - 2026-12-05

### Changed

- The shared libraries come from npmjs.com as `@nexusofconstructs/*` 1.0.1 (authz, http, messaging, config, testing) instead of `@janikgeist/nexus-*` on GitHub Packages: `npm ci` and the Docker build need no token, so `.npmrc`, the `npm_token` build secret and the Dependabot registry token are gone (TKT-138)
- The shared workflows are pinned to nexus-packages v1.0.1

## [1.8.0] - 2026-12-04

### Added

- AI connector tools for labels and repeating todos: `todos_label_create`, `todos_label_get`, `todos_label_rename`, `todos_label_delete`, `todos_recurring_list`, `todos_recurring_get`, `todos_recurring_create` (the recurrence rule is in the tool's schema and description) and `todos_recurring_pause`, `todos_recurring_delete`. Deleting a label, pausing and deleting a repeating todo need the user's approval first; the approval page shows the label with how many todos use it, or the repeating todo with its rule
- `GET /labels/:id` returns a label with `todoCount` and `recurringTodoCount`; `POST /recurring/:id/pause` stops a repeating todo (inactive, its open todos from today on removed)
- `GET /` finds todos by text with `q` (title or description, case and accent insensitive, LIKE wildcards are plain text, at most 100 characters) and lists the todos finished in a period with `completedFrom` / `completedTo` (`YYYY-MM-DD`, inclusive Europe/Berlin days; finished todos only, newest completion first)

### Changed

- Every route offered as an AI connector tool declares its JSON response in the OpenAPI document (`TodoView`, `LabelView`, `LabelDetailView`, `RecurringTodoView` and their `{ items, nextCursor }` pages), so the connector can publish each tool's result schema. Responses are unchanged

- A `null` for an optional field of `POST /labels`, `PATCH /labels/:id` (`name`) and `POST /recurring` is a 400 instead of reaching the database; `todos_create` points to `todos_recurring_create` for repeating todos

- Completing a todo that is already done, or reopening one that is already open, changes nothing and returns it as it is (no new `completedAt`, no second "all done" push); parallel completions send one push. A retried call after a lost response is therefore safe. The AI connector's `todos_complete` / `todos_uncomplete` descriptions say so

- The AI connector's tool descriptions name tools with underscores (`todos_labels`, `todos_get`, `nexus_whoami`, ...), tell the model where today's date comes from, and say that `todos_create` due today also sends a push notification and that groceries belong in the shopping list; `todos_uncomplete` is no longer marked destructive and `todos_delete_many` no longer claims to be idempotent

- `day` together with `from` or `to` on `GET /` is a 400 instead of silently preferring `day`; `completedFrom` / `completedTo` together with `status=OPEN` is a 400

- The AI connector's `todos.update` can no longer clear a todo's description (it is now `PATCH /:id/fields`, where `description: null` is rejected); clearing is the separate `todos.clear_description` tool (`POST /:id/description/clear`), which the user must approve first. `PATCH /:id` is unchanged for the web app

## [1.7.0] - 2026-12-04

### Added

- `GET /` takes `undated=true` (only todos without a due day) or `undated=false` (only dated ones)

### Changed

- The morning reminder and the overdue check on completion read indexes instead of scanning all todos; a redundant index on labels is dropped
- **Breaking:** list rows of `GET /` no longer include `description`; `GET /:id` still returns it
- The morning reminder is sent once per day, even when it runs twice (a `reminder_runs` row is written with its pushes), and its pushes are stored with a few multi-row inserts
- The nightly materializer writes a template's new instances and their labels with one insert each instead of one upsert per day, and moves the watermark only when it changes
- Container memory limit lowered from 256 to 192 MiB, with the V8 heap capped at 144 MiB (`NODE_OPTIONS`), and the connection pool set explicitly (`connection_limit=3`, `pool_timeout=10` in the `DATABASE_URL` of `.env.example`) so it no longer depends on the host's CPU count

## [1.6.0] - 2026-12-02

### Changed

- Broker messages are handled once: a consumer's database changes and the record that it handled the message commit in one transaction, and at most two are handled at a time
- The outbox no longer stalls on a message the broker refuses (e.g. a command no service consumes): it is retried with a growing delay and parked after 5 attempts while later messages keep flowing; two instances never publish the same message
- The due-today and day-cleared pushes are stored together with the todo change: both happen, or neither
- Releases are built once in CI and deployed by image digest: the VPS no longer builds, the migration runs before the swap, and a failed smoke test rolls back to the previous release (also by hand with the Rollback workflow)

## [1.5.1] - 2026-12-01

### Security

- Updated body-parser, multer and @nestjs/platform-express to fix denial-of-service advisories

## [1.5.0] - 2026-10-18

### Added

- Published under the Apache License 2.0, with NOTICE, SECURITY.md, CONTRIBUTING.md, a README and this changelog

### Changed

- **Breaking:** the todo, label and recurring-todo lists are `{ items, nextCursor }` pages (default 50, at most 200)
- NestJS 11 on Express 5
- The container runs as a non-root user with tini, a healthcheck and no capabilities; migrations run once as a one-off container, not on start
- Joins `nexus-edge` and its own backend network instead of the flat `nexus-net`
- CI runs the shared workflows from nexus-packages, with a blocking dependency audit

### Fixed

- A malformed todo id is a 404 on every route

### Security

- Every user request is authenticated by verifying the Keycloak access token Traefik passes on (`X-Auth-Request-Access-Token`) against the realm's keys, instead of trusting the forwarded headers

## [1.4.0] - 2026-10-08

### Added

- RFC 9457 Problem Details for every error

### Changed

- Lint, format and tsconfig from the shared preset

## [1.3.0] - 2026-10-06

### Added

- Delete todos through the AI, with approval
- Delete several todos at once, with one approval

## [1.2.0] - 2026-10-06

### Added

- Todo list, single todo and labels as MCP tools
- Create, update, complete and uncomplete todos as MCP tools

## [1.1.0] - 2026-10-01

### Added

- Send notifications through the RabbitMQ outbox
- Clean up a deleted user's data on user.user.deleted

## [1.0.4] - 2026-09-29

### Changed

- Use @janikgeist/nexus-authz

## [1.0.3] - 2026-07-15

### Added

- Notify when all todos due today are completed

## [1.0.2] - 2026-07-10

### Added

- Instant same-day todo push and richer daily reminder

## [1.0.1] - 2026-07-09

### Added

- Deliver daily todo reminders to the ntfy phone push channel

## [1.0.0] - 2026-07-06

### Added

- Initial release

[Unreleased]: https://github.com/JanikGeist/nexus-todos/compare/v1.8.1...HEAD
[1.8.1]: https://github.com/JanikGeist/nexus-todos/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/JanikGeist/nexus-todos/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/JanikGeist/nexus-todos/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/JanikGeist/nexus-todos/compare/v1.5.1...v1.6.0
[1.5.1]: https://github.com/JanikGeist/nexus-todos/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/JanikGeist/nexus-todos/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/JanikGeist/nexus-todos/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/JanikGeist/nexus-todos/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/JanikGeist/nexus-todos/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/JanikGeist/nexus-todos/compare/v1.0.4...v1.1.0
[1.0.4]: https://github.com/JanikGeist/nexus-todos/compare/v1.0.3...v1.0.4
[1.0.3]: https://github.com/JanikGeist/nexus-todos/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/JanikGeist/nexus-todos/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/JanikGeist/nexus-todos/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/JanikGeist/nexus-todos/releases/tag/v1.0.0
