# Tee Times

Tee Times is a phone-first PWA for finding golf openings and watching favorite courses. The app is static HTML, CSS, and ES modules. A Cloudflare Worker handles profiles, searches, D1 storage, a two-minute scheduled check, and encrypted Web Push. The app never places a reservation.

Search the Phoenix area (plus Forty Niner in Tucson) for public tee times at **33 course and rate entries** across TeeItUp, foreUP and Quick18. Separate cards distinguish named courses and separately bookable nines. Enter a city (Arizona by default), city and state, or five-digit ZIP. Optionally narrow results by course name. Partial names and minor typos work, so “The Lakes” near 85048 finds Ahwatukee Lakes Golf Club and Greenfield Lakes Golf Course within 25 miles. The app remembers the last search. Times are course-local and prices, when provided, are per player. Confirm the final rate, fees and restrictions on the linked booking page.

The Worker uses Zippopotam.us for city and ZIP coordinates and a shared 60-second D1 availability cache. After filtering by radius and name, each search prioritizes favorites, then checks the nearest remaining courses up to 30 total. All matching in-radius favorites are checked even above 30. Other cards say “Not checked - narrow your radius”. The [Worker guide](worker/README.md) covers providers, coverage gaps and Free plan limits.

Local `DEV=1` also enables four fictional courses near **80202**. Only these courses use example.com.

## Run locally

Use Node.js 24 and npm. Run the following commands from the repository root.

1. Install the Worker development tools.

   ```sh
   cd worker
   npm ci
   ```

2. This workspace already has a private local `.dev.vars`. In a fresh checkout, create it once.

   ```sh
   if [ ! -f .dev.vars ]; then
     (umask 077; cat .dev.vars.example > .dev.vars; node scripts/gen-vapid.mjs >> .dev.vars)
   fi
   ```

   The local invite is `local-golf`. Keep the key pair stable between runs. Use a real contact address in `VAPID_SUBJECT` for device testing. Keep `.dev.vars` out of version control.

3. Apply the migration to local D1 and start the Worker.

   ```sh
   npx wrangler d1 migrations apply tee-times --local
   npx wrangler dev --test-scheduled
   ```

   The API listens at `http://localhost:8787/api`. Plain `npx wrangler dev` also works. The flag enables manual cron testing. If the checkout is the only writable directory, set the following in the Worker terminal before running Wrangler.

   ```sh
   export HOME="$PWD/.wrangler/home" XDG_CONFIG_HOME="$PWD/.wrangler/config"
   export WRANGLER_LOG_PATH="$PWD/.wrangler/logs" WRANGLER_SEND_METRICS=false
   ```

4. In another terminal at the repository root, run the static server.

   ```sh
   node worker/scripts/serve.mjs
   ```

   Open [Tee Times on localhost](http://localhost:8080/teetimes/). The server exposes only PWA assets and mirrors the Pages subpath. Use the hostname `localhost` for development CORS.

5. Create a profile. Save the sync code from Settings somewhere private. Restoring a profile issues another token and keeps existing devices signed in. Losing the code and all signed-in devices loses access to the profile.

## Try a demo opening locally

Leave Course name blank and search ZIP 80202 for next Saturday from 8 AM to noon. Star **Foxglove Links**, then tap **Track this slot**. Enable notifications if supported. In a third terminal, run this from `worker/` with the same profile's sync code and the exact date chosen in the app. The script reads the code without echoing it in Bash or Zsh.

```sh
printf 'Sync code > '
read -rs SYNC_CODE
printf '\nSearch date (YYYY-MM-DD) > '
read -r SEARCH_DATE
SYNC_CODE="$SYNC_CODE" SEARCH_DATE="$SEARCH_DATE" node --input-type=module <<'JS'
const base = 'http://localhost:8787'
async function post(path, body, token) {
  const headers = {'Content-Type':'application/json'}
  if (token) headers.Authorization = 'Bearer ' + token
  const res = await fetch(base+'/api/'+path, {method:'POST', headers, body:JSON.stringify(body)})
  const json = await res.json()
  if (!res.ok) throw Error(json.error.message)
  return json
}
const {token} = await post('profiles/restore', {syncCode:process.env.SYNC_CODE})
await post('dev/demo-open', {
  courseId:'foxglove', date:process.env.SEARCH_DATE, time:'08:10', spots:4
}, token)
const run = await fetch(base+'/cdn-cgi/handler/scheduled')
console.log(run.status, await run.text())
JS
unset SYNC_CODE SEARCH_DATE
```

Reopen Trackers to see 8:10 AM. Run `curl http://localhost:8787/cdn-cgi/handler/scheduled` again to check repeat suppression. Demo openings persist in local D1. Use a different date for a fresh example.

On iPhone, open the HTTPS deployment in Safari, choose **Share → Add to Home Screen**, then open the installed app to enable push. The local server on your computer is for desktop testing.

## Verify

From `worker/`, run `npm test` for the Workers Vitest suite, `npm run typecheck` for TypeScript, and `npm run test:sw` for simulated service-worker events. These checks do not require running servers. The Worker tests use isolated D1 storage, mock network requests, verify the RFC 8291 vector, and decrypt the end-to-end push.

Run `node scripts/test-ui.mjs` in `worker/` to check the production search UI against mock results. The separate manual `node scripts/live-check.mjs` contacts the enabled public booking sites for a date five days ahead in Phoenix. It does not book or use the deployed Worker.

With both local servers running as above, `npm run smoke` drives the app in jsdom against the live local API. It uses the default invite or the `INVITE_CODE` environment variable. It creates a local test profile, uses a future date and adds a demo opening, then deletes its tracker. It needs network access for the first ZIP lookup. This test substitutes browser dialog behavior and does not send a real push.

## Deployment checklist

These are manual production steps. For an existing deployment, retain the existing D1 ID and secrets. This version adds the `INVENTORY` Durable Object binding and its `inventory-v1` SQLite class migration in `worker/wrangler.toml`. They ship together with the Worker. There is no new D1 migration. The initial setup below is for a new deployment.

1. From `worker/`, run `npx wrangler login`.
2. Run `npx wrangler d1 create tee-times`. Replace the placeholder `database_id` in `wrangler.toml` with the returned ID. Keep the binding named `DB`.
3. Apply the production migration with `npx wrangler d1 migrations apply tee-times --remote`.
4. Set `ALLOWED_ORIGINS` in `wrangler.toml` to your Pages origin, for example `https://owner.github.io`. Use comma-separated origins without paths or trailing slashes. Leave `DEV` unset. Generate a fresh production pair with `node scripts/gen-vapid.mjs`. Store it securely. Enter each value at its prompt, using a private invite and a contact URI such as `mailto:you@example.org`.

   ```sh
   npx wrangler secret put INVITE_CODE
   npx wrangler secret put VAPID_PUBLIC_KEY
   npx wrangler secret put VAPID_PRIVATE_KEY
   npx wrangler secret put VAPID_SUBJECT
   ```

5. Run `npx wrangler deploy`. Check that the Worker has its D1 binding and `*/2 * * * *` trigger.
6. Set the single `API_BASE` line in [js/config.js](js/config.js) to the deployed Worker URL ending in `/api` without a trailing slash.
7. Publish the project to your chosen GitHub repository without any private credentials. In **Settings → Pages**, enable deployment from your chosen branch and `/ (root)`. Open the HTTPS Pages URL, create a profile, install the PWA, and send a test notification from Settings.
