# Tee Times — build spec

A phone app (installable PWA) that finds open golf tee times and watches favorited courses for openings.
Used by the owner plus a few friends. Two parts in one repo:

- `/` (repo root): static PWA served by GitHub Pages. Vanilla HTML/CSS/ES modules, **no build step, no framework, no npm dependencies at runtime**.
- `/worker`: Cloudflare Worker (free tier) with a D1 database and a cron trigger. It is the only thing that talks to tee-time sites and the only thing that sends push notifications.

Real booking-site connectors are **out of scope for this pass**. Build the connector interface and a `demo` connector so everything is testable end to end. Real connectors get added later, one file each.

## User flow

1. First launch: "Create profile" (name + invite code) or "I have a sync code" (restore on another device).
2. Search form: city or five-digit ZIP, optional fuzzy course name, date, earliest time, latest time, number of players (1–4), radius (default 25 mi; 10/25/50).
   Remember the last values. Date defaults to the next Saturday. Reject past dates and from >= to.
3. Results: one card per matching course within the radius, **including courses with zero matching times**.
   Order: favorites first, then courses with times, then by distance.
   Each card: name, distance, star (favorite toggle), and the matching times as tappable chips (time, price, holes, spots open). A chip opens the course's booking URL in a new tab. The app never books anything itself.
4. A card that is favorited **and** has no matching times shows "No times in this window" and a **Track this slot** button.
   Tracking a non-favorite is not offered; show "Favorite this course to track it" instead.
   The button creates a tracker for (course, date, from, to, players). If one already exists show "Tracking" with an undo.
5. Trackers tab: active trackers with course, date, window, players, last-checked time, times found so far; delete button. Expired trackers shown dimmed under "Past", auto-removed after 7 days.
6. Settings tab: profile name, sync code (copy button), notifications on/off for this device with a "Send test notification" button, and install instructions when not running standalone (iPhone: Share → Add to Home Screen; push only works on iPhone once installed).
7. When a tracked time opens, every device of that user gets a push: title = course name, body like "Sat Jun 6 · 8:10 AM, 8:20 AM · 4 players". Tapping it opens the booking URL.

Creating the first tracker while notifications are off must prompt the user to turn them on (must be triggered from a tap, iOS requirement).

## Frontend

Files: `index.html`, `styles.css`, `sw.js`, `manifest.webmanifest`, `icons/` (180, 192, 512 PNG; generate a simple flag-on-green icon), `js/app.js` (views/router), `js/api.js` (fetch wrapper), `js/store.js` (localStorage), `js/config.js` (exports `API_BASE`; one obvious line to edit after deploy), `js/push.js`.

- Must work from a subpath (`https://<user>.github.io/teetimes/`): relative URLs only, manifest `start_url` and `scope` `./`.
- Mobile first, portrait, dark theme, safe-area insets, bottom tab bar (Search, Trackers, Settings), 44px touch targets, system font. Native `<input type="date">` and `<input type="time">` (step 600).
- Service worker: network-first for the app shell with cache fallback, cache name includes the scope path; never cache API calls. Handles `push` (always shows a notification) and `notificationclick` (focus/open the URL in the payload).
- Loading, empty, offline and error states for every network call. A failed connector for one course shows "Couldn't check this course" on that card only, never fails the whole search.
- Build every DOM node with `textContent`/`createElement`; never put server or user strings through `innerHTML`.
- Times are displayed in the course's local time, 12-hour format.

## Worker

TypeScript, `wrangler` for dev/deploy, `vitest` with `@cloudflare/vitest-pool-workers` for tests. No runtime npm dependencies unless truly needed.

### Auth

- `POST /api/profiles` `{name, invite}` → `{token, syncCode}`. `invite` must equal the `INVITE_CODE` secret (constant-time compare). Token is 32 random bytes, base64url; only its SHA-256 is stored. `syncCode` is a second, shorter secret (e.g. 4 groups of 4, unambiguous alphabet), stored hashed.
- `POST /api/profiles/restore` `{syncCode}` → new `{token}` for that user.
- Everything else under `/api` needs `Authorization: Bearer <token>`.
- Rate limit profile create/restore per IP (D1 counter is fine): 10 per hour.
- CORS: allow only origins listed in the `ALLOWED_ORIGINS` var (comma separated), plus `http://localhost:*` when `DEV=1`. Handle `OPTIONS`.

### API

- `GET /api/search?near&name&date&from&to&players&radius` → `{courses:[{id,name,city,distanceMi,bookingUrl,favorite,tracking,status:"ok"|"error",times:[{time:"HH:MM",price,holes,spots,bookingUrl}]}]}`
  Validate everything (`near` accepts a city with optional state or five-digit ZIP, falling back to `zip` when absent, optional trimmed `name` up to 60 characters filters before provider selection, date `YYYY-MM-DD` not in the past and at most 60 days out, times `HH:MM`, players 1–4).
  Query courses in parallel with a per-course timeout (8 s) and `Promise.allSettled`.
- `GET /api/favorites`, `PUT /api/favorites/:courseId`, `DELETE /api/favorites/:courseId`. Removing a favorite deletes its trackers.
- `GET /api/trackers`, `POST /api/trackers` `{courseId,date,from,to,players}` (course must be a favorite; max 20 active per user; identical one returns the existing row), `DELETE /api/trackers/:id`.
- `GET /api/push/key` → VAPID public key. `POST /api/push/subscribe` (PushSubscription JSON; upsert by endpoint), `POST /api/push/unsubscribe`, `POST /api/push/test`.
- `GET /api/me`, `PATCH /api/me` `{name}`.
- JSON errors as `{error:{code,message}}` with correct status codes.

### Courses and connectors

- `worker/src/courses.ts`: static list `{id,name,city,state,lat,lon,tz,provider,providerConfig,bookingUrl}`. Seed with 4 demo courses near zip 80202 (fictional names, `tz: America/Denver`).
- City or ZIP → lat/lon via `https://api.zippopotam.us/us/<zip>` or `/us/<state>/<city>` (default AZ). Average finite city coordinates. Cache forever in D1 by ZIP or normalized lowercase `state/city`. Unknown ZIP or city returns 404 `unknown_zip` or `unknown_place`. Haversine for distance.
- `worker/src/connectors/types.ts`:
  ```ts
  interface TeeTime {
    time: string /* HH:MM course-local */;
    price?: number;
    holes?: 9 | 18;
    spots: number;
    bookingUrl?: string;
  }
  interface Connector {
    id: string;
    getTeeTimes(course: Course, date: string, env: Env): Promise<TeeTime[]>;
  }
  ```
  A connector returns **all** times for the day; shared code filters by window and `spots >= players`. Registry maps `provider` → connector. Document in `worker/README.md` how to add a connector.
- Availability cache in D1 keyed by (courseId, date), TTL 60 s, shared by search and the cron job so a course is never fetched more than about once a minute no matter how many people look.
- `demo` connector: deterministic times from a hash of (courseId, date). `providerConfig.mode`: `"normal"` (plenty of times), `"sparse"`, `"full"` (none). A `full` course gains times listed in the D1 table `demo_openings`; `POST /api/dev/demo-open` `{courseId,date,time,spots}` inserts one and clears the cache. That endpoint exists only when `DEV=1`. This is how the tracker flow gets tested.

### Tracker job (cron `*/2 * * * *`)

1. Load active trackers; expire those whose window end has passed in the course's timezone.
2. Group by (courseId, date) so each is fetched once. Cap fetches per run (e.g. 25, least recently checked first) to stay inside free-tier limits.
3. For each tracker compute matching times; the new ones are those not in `tracker_hits`. Record them, update `last_checked_at`.
4. One push per tracker per run listing the new times. A time that disappears and reappears later may notify again (delete the hit when it is no longer available).
5. A connector error leaves the tracker untouched and is logged; 5 consecutive failures for a course are surfaced in `GET /api/trackers` as `status:"failing"`.
6. Push endpoints answering 404/410 are deleted.

### Web Push

Implement VAPID (ES256 JWT) and RFC 8291 `aes128gcm` payload encryption with WebCrypto in `worker/src/push.ts`. Unit-test the encryption against the RFC 8291 Appendix A test vector. Payload `{title, body, url, tag}`; TTL 1 hour; `Urgency: high`. Secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Add `worker/scripts/gen-vapid.mjs` that prints a fresh key pair.

### Data (D1 migrations in `worker/migrations/`)

`users`, `favorites`, `trackers`, `tracker_hits`, `push_subscriptions`, `zip_cache`, `availability_cache`, `course_health`, `rate_limits`, `demo_openings`. Foreign keys with cascade, indexes on the lookups above. All queries use bound parameters.

## Tests (must pass with `npm test` in `/worker`)

Window/players filtering, timezone-correct expiry, tracker diffing (new, repeat, disappear-then-reappear), auth and invite checks, favorites/trackers rules, validation errors, CORS, push encryption vector, and one end-to-end test: create profile → favorite a `full` demo course → search shows no times → create tracker → `demo-open` → run the scheduled handler → a push request is made to the (mocked) endpoint with the right body → a second run sends nothing.

## Deliverables

- Working code as above; `npm test` green; `npx wrangler dev` runs locally with `DEV=1` via `.dev.vars` (git-ignored; commit a `.dev.vars.example`).
- `README.md` at the root: what it is, local run instructions (static server for the app + `wrangler dev`), and a numbered deploy checklist (wrangler login, create D1, apply migrations, set secrets, deploy, set `API_BASE`, enable GitHub Pages).
- `.gitignore` (node_modules, .wrangler, .dev.vars). Never commit secrets.
- Finish by reporting: what was built, test output, anything skipped or uncertain.
