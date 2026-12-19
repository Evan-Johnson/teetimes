import { ApiError, type Env, type Window } from './common';
import type { Course } from './courses';
import { demo } from './connectors/demo';
import type { Connector, TeeTime } from './connectors/types';

export const providers = new Map<string, Connector>([[demo.id, demo]]);

export function matching(times: TeeTime[], w: Window) {
  return times
    .filter((t) => t.time >= w.from && t.time <= w.to && t.spots >= w.players)
    .sort((a, b) => a.time.localeCompare(b.time));
}

export async function location(zip: string, db: D1Database) {
  const saved = await db
    .prepare('SELECT lat,lon FROM zip_cache WHERE zip=?')
    .bind(zip)
    .first<{ lat: number; lon: number }>();
  if (saved) return saved;

  const unavailable = new ApiError(502, 'zip_service', 'Could not look up the ZIP code. Try again.');
  const response = await fetch('https://api.zippopotam.us/us/' + zip, {
    signal: AbortSignal.timeout(8000),
  }).catch(() => {
    throw unavailable;
  });
  if (response.status === 404) throw new ApiError(404, 'unknown_zip', 'Unknown ZIP code.');
  if (!response.ok) throw unavailable;
  const data = await response
    .json<{ places?: { latitude: string; longitude: string }[] }>()
    .catch(() => {
      throw unavailable;
    });
  const lat = Number(data.places?.[0]?.latitude);
  const lon = Number(data.places?.[0]?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw unavailable;
  await db.prepare('INSERT OR IGNORE INTO zip_cache VALUES (?,?,?)').bind(zip, lat, lon).run();
  return { lat, lon };
}

// A short D1 lease coalesces simultaneous misses across isolates. A NULL result
// without a lease caches a provider failure for the same minute.
async function load(course: Course, date: string, env: Env, deadline: number): Promise<TeeTime[]> {
  const db = env.DB;
  const args = [course.id, date];
  const read = db
    .prepare('SELECT data,lease,expires FROM availability_cache WHERE course_id=? AND date=?')
    .bind(...args);
  const lease = crypto.randomUUID();
  let wait = 50;
  while (Date.now() < deadline) {
    const row = await read.first<{ data: string | null; lease: string | null; expires: number }>();
    if (row && row.expires > Date.now()) {
      if (row.data) return JSON.parse(row.data);
      if (!row.lease) throw new Error('Cached provider failure');
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = Math.min(1000, wait * 2);
      continue;
    }
    const claimed = await db
      .prepare(
        `INSERT INTO availability_cache VALUES(?,?,?,?,NULL)
      ON CONFLICT(course_id,date) DO UPDATE SET expires=excluded.expires,lease=excluded.lease,data=NULL
      WHERE expires<=?`,
      )
      .bind(...args, deadline + 2000, lease, Date.now())
      .run();
    if (!claimed.meta.changes) continue;
    let result: TeeTime[] | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const provider = providers.get(course.provider);
      if (!provider) throw new Error('Missing connector');
      result = await Promise.race([
        provider.getTeeTimes(course, date, env),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Connector timeout')),
            Math.max(0, deadline - Date.now()),
          );
        }),
      ]);
      return result;
    } finally {
      clearTimeout(timer);
      await db.batch([
        db
          .prepare(
            `UPDATE availability_cache SET data=?,lease=NULL,expires=?
          WHERE course_id=? AND date=? AND lease=?`,
          )
          .bind(result ? JSON.stringify(result) : null, Date.now() + 60000, ...args, lease),
        db
          .prepare(
            `INSERT INTO course_health VALUES (?,?,?)
          ON CONFLICT(course_id) DO UPDATE SET attempted=excluded.attempted,
          failures=CASE WHEN excluded.failures=0 THEN 0 ELSE failures+1 END`,
          )
          .bind(course.id, result ? 0 : 1, Date.now()),
      ]);
    }
  }
  throw new Error('Cache timeout');
}

export function availability(course: Course, date: string, env: Env) {
  return load(course, date, env, Date.now() + 8000);
}
