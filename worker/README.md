# Worker guide

See the [root README](../README.md) for local setup, a demo walkthrough and deployment. There are no production npm dependencies. The requested `@cloudflare/vitest-pool-workers` package prints a deprecation notice. Its nested development dependencies are pinned to patched versions compatible with its bundled runtime.

## Public Phoenix inventory

The [catalog](src/courses.ts) uses `America/Phoenix`. A date is a local calendar day. Search includes both ends of the time window and checks the provider's eligible party sizes. Where several public rates cover the same start and hole count, the lowest eligible displayed price wins. Prices omit taxes or booking fees that the provider quotes separately.

| Provider        | Entries | Request and booking behavior                                                                                                                                                                                          |
| --------------- | ------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TeeItUp / Kenna |      23 | One JSON call per alias and day, with comma-separated GolfNow facility IDs. Match the returned Kenna course ID, convert UTC to the course timezone and cents to dollars. Use the public `.golf` course and date link. |
| foreUP          |       4 | One JSON request per public schedule and booking class. GCU changes class on Friday through Sunday and offers a separate public Back 9 & Breakfast class. The booking window can be shorter than the app's 60 days.   |
| Quick18         |       6 | Read Duke's matrix by public price ID. For `/book`, parse the embedded `window.teeTimeRows` JSON without executing scripts. Scottsdale CC's two courses share a page and link separately by course ID.                |
| Chronogolf      |       0 | A public JSON sample worked during research, but the manual Node check received a Cloudflare 403. The connector is unregistered, its fixture runs offline, and the live script skips this service.                    |

Kenna locations come from its facility directory. Aguila 9 and McCormick Pine use the shared sites' other facility pins. Geocoded locations use [Census address matches](https://geocoding.geo.census.gov/geocoder/) for the foreUP and Quick18 club addresses except for Papago and The Duke, which use Nominatim data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Distances are straight-line estimates from the ZIP center.

## Free plan budget

[Workers limits](https://developers.cloudflare.com/workers/platform/limits/) specify 50 external subrequests, 1,000 internal subrequests, six concurrent connections awaiting headers and 10 ms of CPU per HTTP or cron invocation. [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) allow 50 queries per invocation and count a batch as one. Network wait time and CPU time are separate.

- The HTTP entrypoint authenticates, validates and resolves the city or ZIP (up to three D1 calls and one external request). It forwards the search to the `Inventory` Durable Object and streams back its JSON response. Cron dispatches to the same class. This keeps provider parsing, filtering, serialization and tracker work off the 10 ms entrypoints. [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/) have a default 30 seconds of CPU per invocation. The Free-compatible SQLite class migration and binding are in `wrangler.toml`. D1 remains the data store.
- After radius and fuzzy course-name filtering, a cold search checks up to 30 courses, favorites first then nearest, always including all matching in-radius favorites. The whole 33-entry catalog requires at most 25 upstream requests (16 Kenna aliases, four foreUP classes, five Quick18 pages). Requests have eight-second timeouts, six at a time, with automatic redirects disabled. A skipped card is distinct from a full course and from an error.
- Search and cron do one bulk cache read, one atomic lease claim on misses, and one D1 batch to store data and health. Successes and errors last 60 seconds per course and date. Only callers contending for leases poll, up to six additional bulk reads. The search object uses at most 11 D1 calls including favorites and tracking. An abandoned lease expires after one minute.
- Cron selects the six oldest due trackers, grouping by course, date and provider. It makes at most six availability calls and 24 inline pushes. Larger device lists go to separate invocations of up to 24 deliveries each. Production cron uses at most 30 D1 calls including contention, expiry, cleanup, tracker selection, hit batches, device reads and stale-device deletes. Extra trackers retain priority on later runs.

## Add a course provider

1. Create a [Connector](src/connectors/types.ts) in `src/connectors/`. Return all bookable times for the local date. Use `grouped` for providers that can serve several courses at once. Return an empty array for a confirmed empty day and throw on provider failure.
2. Use the shared `request` helper and public, unauthenticated inventory only. Stop on challenges or login requirements. Supply course-local `HH:MM`, remaining spots, optional allowed party sizes, a dated booking URL where supported, and optional price in dollars and hole count. Omit unavailable prices.
3. Register the connector in [availability.ts](src/availability.ts) and add stable IDs, official coordinates, timezone, booking URLs and provider identifiers to the catalog. Check the worst case with every course favorited. Add trimmed public response fixtures under `test/fixtures/`.
4. Run `npm test`, `npm run typecheck`, `npm run test:sw` and `node scripts/test-ui.mjs`. Run `node scripts/live-check.mjs` manually to count distinct start times five days out at one course per enabled provider. It never submits a booking.

## Data and notification behavior

- The API returns JSON. Except for create and restore, use `Authorization: Bearer <token>`. Creation returns a sync code once. Only hashes of profile tokens and sync codes are persisted in D1. The PWA stores the token and sync code on the device.
- Favorites return `{favorites: [courseId, ...]}`. Deleting one cascades to its trackers and hits. Trackers return `{trackers: [...]}` with millisecond timestamps, current matching times, and status. Creation returns the existing or new tracker. Expired rows stay for seven days after expiry is recorded.
- The job runs every two minutes. Repeated failures advance scheduling priority without mutating trackers. Each group writes its hit changes in a D1 batch. A disappearing time leaves the hit set so it can notify again.
- Push subscriptions use the browser's `PushSubscription.toJSON()` shape. The Worker accepts HTTPS endpoints for Google FCM, Apple Web Push, Mozilla Push and Windows notifications. Extend the host allowlist in [push.ts](src/push.ts) for any additional supported browser service. Unsubscribe accepts `{endpoint}`. The test endpoint accepts an optional endpoint to target one device. Without it, all subscriptions for that profile receive the test.
- Web Push uses ES256 VAPID and single-record [RFC 8291](https://www.rfc-editor.org/rfc/rfc8291.html) encryption. Push delivery is best effort. The job records new times before sending, logs delivery failures and removes endpoints returning 404 or 410. It does not retry transient delivery failures for an unchanged time.
- Only local `DEV=1` enables the Denver demo catalog, the authenticated demo opening endpoint and extra localhost CORS origins. The local test invite is public by design. Never use it in production.
