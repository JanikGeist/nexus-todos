# nexus-todos

Daily todo tracking for [Nexus of Constructs](https://nexusofconstructs.de):
todos with a due day and a priority (1–4), user-defined labels, recurring
todos, and a morning reminder of what is due today or overdue.
NestJS + Prisma (MySQL), served behind Traefik at `/api/todos`.

## How it fits the platform

Nexus of Constructs is a set of independent services behind one sign-in.
Traefik routes `/api/todos/*` here only after oauth2-proxy has checked the
browser session, and passes the user's Keycloak access token on as
`X-Auth-Request-Access-Token`. This service verifies that token against the
realm's JWKS (`ForwardedIdentityGuard` from `@janikgeist/nexus-authz`) and scopes
every query to its `sub`: someone else's todo is a 404.

- **Notifications:** reminders are `notifications.send` commands to
  [nexus-notifications](https://github.com/JanikGeist/nexus-notifications) over
  RabbitMQ, written to an outbox in the same transaction as the change.
- **Account deletion:** the `user.user.deleted` event (queue `todos.user-cleanup`)
  removes a deleted user's todos, labels and recurring todos.
- **AI connector:** routes marked `@McpTool` are offered as `todos_*` tools by
  [nexus-mcp](https://github.com/JanikGeist/nexus-mcp); a second Traefik router
  accepts those bearer-token calls.

Infrastructure (Traefik, Keycloak, MySQL, RabbitMQ, networks) comes from
[nexus-infra](https://github.com/JanikGeist/nexus-infra), the shared libraries
from [nexus-packages](https://github.com/JanikGeist/nexus-packages).

## Features

- **Todos** (`/api/todos`): title, description, a due day (`YYYY-MM-DD`,
  Europe/Berlin) or none for the backlog, priority 1 (low) to 4 (urgent),
  labels; complete, uncomplete, batch delete. Lists are cursor-paged (`{ items, nextCursor }`).
- **Labels** (`/api/todos/labels`): per-user, many per todo; `GET /:id` adds the number of todos using the label.
- **Recurring todos** (`/api/todos/recurring`): templates that a nightly job
  (01:00 UTC) turns into concrete todos for the next
  `MATERIALIZE_WINDOW_DAYS` days; `POST /:id/pause` stops one.
- **Morning reminder:** at 07:00 UTC each user with todos due today or
  overdue gets one summary notification.

Errors are RFC 9457 Problem Details (`application/problem+json`).

## Run locally

Start [nexus-infra](https://github.com/JanikGeist/nexus-infra) first (see its
README): it creates the Docker networks, MySQL with this service's database,
RabbitMQ and Keycloak. Then:

```bash
cp .env.example .env    # broker password: RABBITMQ_TODOS_PASSWORD from the nexus-infra .env
docker compose build    # needs ~/.npm-token, see below
docker compose run --rm --no-deps nexus-todos npx prisma migrate deploy   # the container doesn't migrate on start
docker compose up -d
curl http://nexus.localhost/api/todos/health
```

The `@janikgeist/*` packages are installed from GitHub Packages, which needs a
token even for reading: a classic personal access token with only
`read:packages`, in `~/.npm-token` for the Docker build and in
`NODE_AUTH_TOKEN` for `npm ci`.

## Tests

```bash
npm ci
npm run lint:check && npm run typecheck && npm run format:check && npm test
```

The same checks run in CI on every pull request. These tests need no database or
broker.

```bash
npm run test:integration
```

The integration suites in `test/integration` need Docker: they start MySQL and
RabbitMQ (the production images) with
[`@janikgeist/nexus-testing`](https://github.com/JanikGeist/nexus-packages/tree/main/packages/testing)
and run the real app against them. They check that another user's todos,
labels and recurring todos are a 404 on every route (a new route without an
entry in `ownership.int-spec.ts` fails), that the migrations apply as a
production service user and match `schema.prisma`, and the messaging paths
(user cleanup, its dead-letter queue, the reminder through the outbox). CI runs
them in their own job.

## Configuration

Environment variables (see `.env.example`):

| Variable                  | Purpose                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------- |
| `PORT`                    | HTTP port (default `3000`)                                                               |
| `DATABASE_URL`            | MySQL connection string for the `nexus_todos` schema                                     |
| `OIDC_ISSUER`             | Keycloak realm issuer the access tokens carry                                            |
| `OIDC_JWKS_URL`           | Where the realm's signing keys are fetched (in-network)                                  |
| `ALLOWED_CALLERS`         | Services allowed on `/internal/*`; empty denies all (nexus-todos has no internal routes) |
| `AMQP_URL`                | RabbitMQ connection as broker user `todos`                                               |
| `MATERIALIZE_WINDOW_DAYS` | How many days ahead recurring todos are generated (default `14`)                         |

## License

[Apache License 2.0](LICENSE), see also [NOTICE](NOTICE). Provided as is,
without support. Contributions are not accepted
([CONTRIBUTING.md](CONTRIBUTING.md)); security issues go through
[SECURITY.md](SECURITY.md).
