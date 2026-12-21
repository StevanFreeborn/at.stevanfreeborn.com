# at.stevanfreeborn.com

A live window into [Stevan Freeborn](https://stevanfreeborn.com)'s corner of the AT Protocol atmosphere.

AT Protocol records are addressed with `at://` URIs, so `at.stevanfreeborn.com` seemed like a fitting home for a page that watches them go by. It's a single static page that resolves a handle to a DID, subscribes to the public Jetstream firehose filtered to that DID, and renders commits as they arrive. Recent records are pulled from the PDS first so the feed isn't empty on first paint.

## How it works

Three sources feed the page:

- Identity and profile come from the public AppView at `public.api.bsky.app`.
- Live events come from Jetstream over `wss://jetstream2.us-east.bsky.network/subscribe`, filtered server-side with `wantedDids` so the page never receives the full firehose. The socket reconnects using the last `time_us` as a cursor and drops the cursor after repeated failures because cursors are only valid within Jetstream's retention window.
- Recent history is preloaded from `pds.freeborn.cloud` with public `com.atproto.repo.listRecords` calls with newest first.

The page is read-only and nothing is persisted. Reloading starts a fresh session.

## Configuration

Everything tunable lives in `CONFIG` at the top of `app.js`:

- `handle` - the handle whose activity is shown
- `pdsUrl` - PDS used for preloading recent records (`""` means a same-origin proxy)
- `appViewUrl` - public AppView for handle resolution and profile stats
- `jetstreamUrl` - Jetstream WebSocket endpoint
- `preloadCollections` - collections shown on load
- `preloadLimit` - records per collection
- `maxEvents` - maximum entries kept in the feed

## Running locally

```sh
npx live-server --port=8000
```

Then open `http://localhost:8000`.

## Deployment

The site is static, so any web server will do then just serve this directory over HTTPS. An nginx server block is included at `deploy/nginx/at.stevanfreeborn.com`, and `.gitea/workflows/deploy.yml` handles deploys on pushes to `main` or manual dispatch.
