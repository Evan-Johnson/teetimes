import { ApiError, check, type Env, type Window } from './common';
import type { Course } from './courses';
import { demo } from './connectors/demo';
import type { Connector, TeeTime } from './connectors/types';
import { teeitup } from './connectors/teeitup';
import { foreup } from './connectors/foreup';
import { quick18 } from './connectors/quick18';

export const providers = new Map<string, Connector>(
  [demo, teeitup, foreup, quick18].map((p) => [p.id, p]),
);

export function matching(times: TeeTime[], w: Window) {
  // A site can sell the same start with different rates and group rules.
  // Pick the lowest eligible public price separately for each hole count.
  const slots = new Map<string, TeeTime>();
  for (const t of times) {
    if (
      t.time < w.from ||
      t.time > w.to ||
      t.spots < w.players ||
      (t.allowed && !t.allowed.includes(w.players))
    )
      continue;
    const id = t.time + '/' + t.holes;
    const old = slots.get(id);
    if (!old || (t.price ?? Infinity) < (old.price ?? Infinity)) slots.set(id, t);
  }
  return [...slots.values()].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}

function place(near: string) {
  near = near.trim();
  if (/^\d{5}$/.test(near)) return { key: near, path: near, zip: true };
  const normalized = near.trim().toLowerCase().replace(/ +/g, ' ');
  const match = /^([a-z .'-]+?)(?:, ?([a-z]{2})| ([a-z]{2}))?$/.exec(normalized);
  const city = match?.[1].trim() ?? '';
  check(
    city.length >= 2 && city.length <= 40 && /[a-z]/.test(city),
    'Enter a city or five-digit ZIP code.',
  );
  const state = match?.[2] ?? match?.[3] ?? 'az';
  return { key: state + '/' + city, path: state + '/' + encodeURIComponent(city), zip: false };
}

export async function location(near: string, db: D1Database) {
  const { key, path, zip } = place(near);
  const saved = await db
    .prepare('SELECT lat,lon FROM zip_cache WHERE zip=?')
    .bind(key)
    .first<{ lat: number; lon: number }>();
  if (saved) return saved;

  const unavailable = new ApiError(
    502,
    'zip_service',
    zip ? 'Could not look up the ZIP code. Try again.' : 'Could not look up the city. Try again.',
  );
  const response = await fetch('https://api.zippopotam.us/us/' + path, {
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
  }).catch(() => {
    throw unavailable;
  });
  const unknown = zip
    ? new ApiError(404, 'unknown_zip', 'Unknown ZIP code.')
    : new ApiError(404, 'unknown_place', `Couldn't find that city. Try "City, ST" or a ZIP code.`);
  if (response.status === 404) throw unknown;
  if (!response.ok) throw unavailable;
  const data = await response
    .json<{ places?: { latitude: string; longitude: string }[] }>()
    .catch(() => {
      throw unavailable;
    });
  const places = data?.places ?? [];
  let lat = 0,
    lon = 0,
    count = 0;
  for (const p of zip ? places.slice(0, 1) : places) {
    const y = Number(p?.latitude ?? NaN);
    const x = Number(p?.longitude ?? NaN);
    if (
      !Number.isFinite(y) ||
      !Number.isFinite(x) ||
      !String(p.latitude).trim() ||
      !String(p.longitude).trim()
    )
      continue;
    lat += y;
    lon += x;
    count++;
  }
  if (!count) throw zip ? unavailable : unknown;
  lat /= count;
  lon /= count;
  await db.prepare('INSERT OR IGNORE INTO zip_cache VALUES (?,?,?)').bind(key, lat, lon).run();
  return { lat, lon };
}

export interface Lookup {
  course: Course;
  date: string;
}
export function key({ course, date }: Lookup) {
  return course.id + '/' + date;
}

export function groupsFor(lookups: Lookup[]) {
  const groups = new Map<string, Lookup[]>();
  for (const lookup of lookups) {
    const { course, date } = lookup;
    const provider = providers.get(course.provider);
    const group = date + '/' + course.provider + '/' + (provider?.groupKey?.(course) ?? course.id);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(lookup);
  }
  return [...groups.values()];
}

async function fetchGroup(group: Lookup[], env: Env) {
  const { course, date } = group[0];
  const provider = providers.get(course.provider);
  if (!provider) throw new Error('Unknown provider');
  if (provider.getGroup)
    return provider.getGroup(
      group.map((l) => l.course),
      date,
    );
  return new Map([[course.id, await provider.getTeeTimes(course, date, env)]]);
}

interface CacheRow {
  course_id: string;
  date: string;
  data: string | null;
  lease: string | null;
}
const keys = (items: Lookup[]) => JSON.stringify(items.map(({ course, date }) => [course.id, date]));
const pairs = 'SELECT value->>0, value->>1 FROM json_each(?)';

// Missing map entries are failures, distinct from a successful empty day.
// Only a collision with another invocation needs additional (bulk) reads.
export async function availabilityMany(items: Lookup[], env: Env) {
  const found = new Map<string, TeeTime[]>();
  if (!items.length) return found;
  const db = env.DB;
  const read = async (list: Lookup[]) => {
    const { results } = await db
      .prepare(
        `SELECT course_id,date,data,lease FROM availability_cache
   WHERE (course_id,date) IN (${pairs}) AND expires>?`,
      )
      .bind(keys(list), Date.now())
      .all<CacheRow>();
    const rows = new Map(results.map((r) => [r.course_id + '/' + r.date, r]));
    for (const [id, row] of rows) if (row.data) found.set(id, JSON.parse(row.data));
    return rows;
  };
  const cached = await read(items);
  const misses = items.filter((l) => !cached.has(key(l)));
  const waiting = items.filter((l) => cached.get(key(l))?.lease);
  const lease = crypto.randomUUID();
  const owned: Lookup[] = [];
  if (misses.length) {
    // One atomic claim for the entire set, including concurrent cold starts.
    const now = Date.now();
    const { results } = await db
      .prepare(
        `INSERT INTO availability_cache(course_id,date,expires,lease)
    SELECT value->>0,value->>1,?,? FROM json_each(?) WHERE true
    ON CONFLICT(course_id,date) DO UPDATE SET expires=excluded.expires,lease=excluded.lease,data=NULL
    WHERE expires<=? RETURNING course_id,date`,
      )
      .bind(now + 60000, lease, keys(misses), now)
      .all<CacheRow>();
    const won = new Set(results.map((r) => r.course_id + '/' + r.date));
    for (const l of misses) (won.has(key(l)) ? owned : waiting).push(l);
  }
  async function refresh() {
    if (!owned.length) return;
    const queue = groupsFor(owned);
    // Limit simultaneous response bodies as well as outstanding connections.
    async function consume() {
      while (queue.length) {
        const group = queue.shift()!;
        try {
          const slots = await fetchGroup(group, env);
          for (const item of group) {
            const times = slots.get(item.course.id);
            if (times) found.set(key(item), times);
          }
        } catch {
          // Persist a negative result for this group only.
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, queue.length) }, consume));
    const now = Date.now();
    await db.batch(
      owned.flatMap((l) => {
        const times = found.get(key(l));
        return [
          db
            .prepare(
              'UPDATE availability_cache SET data=?,lease=NULL,expires=? WHERE course_id=? AND date=? AND lease=?',
            )
            .bind(times ? JSON.stringify(times) : null, now + 60000, l.course.id, l.date, lease),
          db
            .prepare(
              `INSERT INTO course_health VALUES(?,?,?)
       ON CONFLICT(course_id) DO UPDATE SET attempted=excluded.attempted,
       failures=CASE WHEN excluded.failures=0 THEN 0 ELSE failures+1 END`,
            )
            .bind(l.course.id, times ? 0 : 1, now),
        ];
      }),
    );
  }
  async function waitForOwner() {
    let pending = waiting;
    for (const delay of [100, 300, 700, 1200, 2000, 3500]) {
      if (!pending.length) return;
      await new Promise((resolve) => setTimeout(resolve, delay));
      const rows = await read(pending);
      pending = pending.filter((l) => rows.get(key(l))?.lease);
    }
  }
  await Promise.all([refresh(), waitForOwner()]);
  return found;
}

export async function availability(course: Course, date: string, env: Env) {
  const lookup = { course, date };
  const times = (await availabilityMany([lookup], env)).get(key(lookup));
  if (!times) throw new Error('Provider failure');
  return times;
}
