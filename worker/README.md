# Worker guide

See the [root README](../README.md) for local setup, a demo walkthrough and deployment. There are no production npm dependencies. The requested `@cloudflare/vitest-pool-workers` package prints a deprecation notice. Its nested development dependencies are pinned to patched versions compatible with its bundled runtime.

## Add a course provider

1. Create a module in `src/connectors/` exporting a [Connector](src/connectors/types.ts). Use [demo.ts](src/connectors/demo.ts) as a working example. Its unique `id` must match the course's `provider`.
2. Implement `getTeeTimes(course, date, env)`. Fetch the whole local calendar day using the provider's course identifier in `course.providerConfig`. Read credentials from Worker secrets declared on `Env`. Give outbound requests an abort timeout within the shared eight-second budget.
3. Return an array of local `HH:MM` strings with numeric `spots` in each tee-time object. Optional fields are a numeric dollar `price`, `holes` of 9 or 18, and an HTTPS `bookingUrl`. Return an empty array for a full day. Throw on provider failures so the job preserves hits and the app marks only that course as unavailable.
4. Import the module and register its ID and object in `providers` in [availability.ts](src/availability.ts). Add the course to [courses.ts](src/courses.ts) with a stable unique ID, coordinates, IANA timezone, config, and HTTPS fallback booking URL. Keep external requests in the Worker.
5. Add tests with representative provider fixtures and run `npm test` and `npm run typecheck`. Check empty days, malformed responses and timezone boundaries.

The search and cron paths share a 60-second D1 cache per course and date. A short lease coordinates concurrent misses. Failures are cached for a minute and five consecutive failed provider calls mark a course as failing until the next success. Search includes the earliest time and excludes the latest time. The demo UI and search date bounds use the Denver calendar. Tracker expiry uses each course's timezone. Revisit the search calendar when expanding to multiple timezones.

## Data and notification behavior

- The API returns JSON. Except for create and restore, use `Authorization: Bearer <token>`. Creation returns a sync code once. Only hashes of profile tokens and sync codes are persisted in D1. The PWA stores the token and sync code on the device.
- Favorites return `{favorites: [courseId, ...]}`. Deleting one cascades to its trackers and hits. Trackers return `{trackers: [...]}` with millisecond timestamps, current matching times, and status. Creation returns the existing or new tracker. Expired rows stay for seven days after expiry is recorded.
- Every two minutes the job checks up to six course/date groups in order of oldest check, with at most four groups in flight. Other groups wait for a later run. Repeated failures advance scheduling priority without mutating trackers. Each group writes its hit changes in a D1 batch. A disappearing time leaves the hit set so it can notify again.
- Push subscriptions use the browser's `PushSubscription.toJSON()` shape. The Worker accepts HTTPS endpoints for Google FCM, Apple Web Push, Mozilla Push and Windows notifications. Extend the host allowlist in [push.ts](src/push.ts) for any additional supported browser service. Unsubscribe accepts `{endpoint}`. The test endpoint accepts an optional endpoint to target one device. Without it, all subscriptions for that profile receive the test.
- Web Push uses ES256 VAPID and single-record [RFC 8291](https://www.rfc-editor.org/rfc/rfc8291.html) encryption. Push delivery is best effort. The job records new times before sending, logs delivery failures and removes endpoints returning 404 or 410. It does not retry transient delivery failures for an unchanged time.
- Only local `DEV=1` enables the authenticated demo opening endpoint and extra localhost CORS origins. The local test invite is public by design. Never use it in production.
