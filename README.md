# at.stevanfreeborn.com

A live window into [Stevan Freeborn](https://stevanfreeborn.com)'s corner of the AT Protocol atmosphere.

AT Protocol records are addressed with `at://` URIs, so `at.stevanfreeborn.com` seemed like a fitting home for a page that watches them go by. The page resolves a handle to a DID, subscribes to the public Jetstream firehose filtered to that DID, and renders commits as they arrive. A small ASP.NET Core service also archives every event to SQLite, so the feed survives refreshes and the counters reflect everything in the archive rather than just the current visit.

## How it works

- The static page lives in `src/At.Web/wwwroot`, is embedded into the assembly, and is served by the same ASP.NET Core app. The app publishes as a single-file Native AOT binary.
- A background listener keeps a Jetstream connection filtered to the configured DID and writes each event to SQLite, with the cursor stored alongside it so restarts resume where they left off.
- `GET /api/events` returns recent archived events plus totals, `GET /api/stream` is a server-sent events feed of live events, and `GET /api/health` reports the archive and listener state.
- The page consumes the SSE stream for live updates; the backend owns the only Jetstream connection.

Everything is read-only public data. No credentials are used or stored.

## Configuration

Server-side settings are read from `appsettings.json` or from environment variables. See `src/At.Web/appsettings.Example.json` for every available key and its default value.

Page-level settings live in `CONFIG` at the top of `src/At.Web/wwwroot/app.js`.

## Running locally

```sh
dotnet run --project src/At.Web
```

Then open `http://localhost:5238`.

## Tests

```sh
dotnet test
```

Tests use [TUnit](https://tunit.dev/), with unit tests for the event store and Jetstream parsing and integration tests through `WebApplicationFactory` for the API, static files, and caching behavior.

## Deployment

The app is published as a container image with the .NET SDK's built-in container support:

```sh
dotnet publish src/At.Web -t:PublishContainer
```

`.gitea/workflows/deploy.yml` tests, publishes the arm64 image, and restarts the compose service on `bit_bastion` for pushes to `main` or manual dispatch. The nginx server block is in `deploy/nginx/at.stevanfreeborn.com`.
