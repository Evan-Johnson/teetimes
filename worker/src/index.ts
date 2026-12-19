import { authenticate, json, profile, profileName } from './auth';
import { availability, location, matching } from './availability';
import { ApiError, check, count, expired, parseWindow, validDate, validTime, type Env } from './common';
import { byId, courses, miles } from './courses';
import { device, notify } from './push';
import { expire, list, runTrackers } from './trackers';

function courseFor(id: unknown) {
  const course = typeof id === 'string' && byId.get(id);
  if (!course) throw new ApiError(404, 'unknown_course', 'Unknown course.');
  return course;
}
async function favorites(db: D1Database, user: number) {
  const rows = await db
    .prepare('SELECT course_id FROM favorites WHERE user_id=?')
    .bind(user)
    .all<{ course_id: string }>();
  return rows.results.map((r) => r.course_id);
}
async function search(env: Env, user: number, params: URLSearchParams) {
  const fields = Object.fromEntries(params);
  check(/^\d{5}$/.test(fields.zip), 'Enter a five-digit ZIP code.');
  check(['10', '25', '50'].includes(fields.radius), 'Choose 10, 25 or 50 miles.');
  check(/^[1-4]$/.test(fields.players), 'Choose 1–4 players.');
  const w = parseWindow({ ...fields, players: Number(fields.players) });
  const center = await location(fields.zip, env.DB);
  const nearby = courses
    .map((c) => ({ course: c, distance: miles(center, c) }))
    .filter((r) => r.distance <= Number(fields.radius));
  const fav = await favorites(env.DB, user);
  const tracking = await env.DB.prepare(
    `SELECT course_id FROM trackers WHERE user_id=? AND date=?
    AND start_time=? AND end_time=? AND players=? AND expired_at IS NULL`,
  )
    .bind(user, w.date, w.from, w.to, w.players)
    .all<{ course_id: string }>();
  const settled = await Promise.allSettled(
    nearby.map(({ course }) => availability(course, w.date, env)),
  );
  const cards = nearby.map(({ course, distance }, i) => {
    const { id, name, city, bookingUrl } = course;
    const result = settled[i];
    const times =
      result.status === 'fulfilled'
        ? matching(result.value, w).map((t) => ({
            ...t,
            bookingUrl: t.bookingUrl || bookingUrl,
          }))
        : [];
    return {
      id,
      name,
      city,
      bookingUrl,
      distanceMi: Number(distance.toFixed(1)),
      favorite: fav.includes(id),
      tracking: tracking.results.some((t) => t.course_id === id) && !expired(w, course.tz),
      times,
      status: result.status === 'fulfilled' ? 'ok' : 'error',
    };
  });
  return {
    courses: cards.sort(
      (a, b) =>
        Number(b.favorite) - Number(a.favorite) ||
        Number(!!b.times.length) - Number(!!a.times.length) ||
        a.distanceMi - b.distanceMi,
    ),
  };
}

async function addTracker(request: Request, db: D1Database, user: number) {
  const data = await json(request);
  const course = courseFor(data.courseId);
  const w = parseWindow(data, course.tz);
  check(!expired(w, course.tz), 'This window has ended.');
  await expire(db, Date.now(), user);
  const args = [user, course.id, w.date, w.from, w.to, w.players];
  // Check the limit and favorite in the same statement as the insert.
  await db
    .prepare(
      `INSERT OR IGNORE INTO trackers(user_id,course_id,date,start_time,end_time,players)
    SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM favorites WHERE user_id=? AND course_id=?)
    AND (SELECT COUNT(*) FROM trackers WHERE user_id=? AND expired_at IS NULL)<20`,
    )
    .bind(...args, user, course.id, user)
    .run();
  const tracker = (await list(db, user)).find(
    (t) =>
      t.courseId === course.id &&
      t.date === w.date &&
      t.from === w.from &&
      t.to === w.to &&
      t.players === w.players,
  );
  if (tracker) return tracker;
  if (!(await favorites(db, user)).includes(course.id))
    throw new ApiError(409, 'not_favorite', 'Favorite this course to track it.');
  throw new ApiError(409, 'tracker_limit', 'You already have 20 active trackers.');
}

async function route(request: Request, env: Env) {
  const url = new URL(request.url);
  const { pathname: path } = url;
  const method = request.method;
  const db = env.DB;
  const missing = new ApiError(404, 'not_found', 'Route not found.');
  if (!path.startsWith('/api/') || (path.startsWith('/api/dev/') && env.DEV !== '1')) throw missing;
  if (method === 'POST' && ['/api/profiles', '/api/profiles/restore'].includes(path))
    return profile(request, env, path.endsWith('/restore'));

  const user = await authenticate(request, db);
  const ok = { ok: true };
  switch (method + ' ' + path) {
    case 'GET /api/search':
      return search(env, user, url.searchParams);
    case 'GET /api/me':
      return db.prepare('SELECT name FROM users WHERE id=?').bind(user).first();
    case 'PATCH /api/me': {
      const name = profileName((await json(request)).name);
      await db.prepare('UPDATE users SET name=? WHERE id=?').bind(name, user).run();
      return { name };
    }
    case 'GET /api/favorites':
      return { favorites: await favorites(db, user) };
    case 'GET /api/trackers':
      await expire(db, Date.now(), user);
      return { trackers: await list(db, user) };
    case 'POST /api/trackers':
      return addTracker(request, db, user);
    case 'GET /api/push/key':
      return { publicKey: env.VAPID_PUBLIC_KEY };
    case 'POST /api/push/subscribe': {
      const d = await device(await json(request));
      await db
        .prepare(
          `INSERT INTO push_subscriptions VALUES(?,?,?,?) ON CONFLICT(endpoint)
        DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth`,
        )
        .bind(d.endpoint, user, d.p256dh, d.auth)
        .run();
      return ok;
    }
    case 'POST /api/push/unsubscribe': {
      const { endpoint } = await json(request);
      check(typeof endpoint === 'string' && endpoint, 'Missing endpoint.');
      await db
        .prepare('DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?')
        .bind(endpoint, user)
        .run();
      return ok;
    }
    case 'POST /api/push/test': {
      const { endpoint } = request.body ? await json(request) : {};
      check(endpoint === undefined || typeof endpoint === 'string', 'Invalid endpoint.');
      const sent = await notify(
        env,
        user,
        { title: 'Tee Times', body: 'Notifications are on.', url: './', tag: 'test' },
        endpoint,
      );
      if (!sent)
        throw new ApiError(
          502,
          'push_failed',
          'No notification delivered. Try enabling notifications again.',
        );
      return { sent };
    }
    case 'POST /api/dev/demo-open': {
      const { courseId, date, time, spots } = await json(request);
      const course = courseFor(courseId);
      check(
        course.provider === 'demo' && course.providerConfig.mode === 'full',
        'Choose a full demo course.',
      );
      validDate(date, course.tz);
      validTime(time);
      count(spots);
      await db.batch([
        db
          .prepare('INSERT OR REPLACE INTO demo_openings VALUES(?,?,?,?)')
          .bind(course.id, date, time, spots),
        db.prepare('DELETE FROM availability_cache WHERE course_id=? AND date=?').bind(course.id, date),
      ]);
      return ok;
    }
  }
  const fav = path.match(/^\/api\/favorites\/([^/]+)$/);
  if (fav && ['PUT', 'DELETE'].includes(method)) {
    const { id } = courseFor(fav[1]);
    await db
      .prepare(
        method === 'PUT'
          ? 'INSERT OR IGNORE INTO favorites VALUES(?,?)'
          : 'DELETE FROM favorites WHERE user_id=? AND course_id=?',
      )
      .bind(user, id)
      .run();
    return ok;
  }
  const tracker = path.match(/^\/api\/trackers\/(\d+)$/);
  if (tracker && method === 'DELETE') {
    const result = await db
      .prepare('DELETE FROM trackers WHERE user_id=? AND id=?')
      .bind(user, tracker[1])
      .run();
    if (!result.meta.changes) throw new ApiError(404, 'unknown_tracker', 'Tracker not found.');
    return ok;
  }
  if (
    fav ||
    tracker ||
    /^\/api\/(me|favorites|trackers|search|profiles(\/restore)?|push\/(key|subscribe|unsubscribe|test)|dev\/demo-open)$/.test(
      path,
    )
  )
    throw new ApiError(405, 'method', 'Method not allowed.');
  throw missing;
}

export default {
  async fetch(request: Request, env: Env) {
    const headers = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' });
    try {
      const origin = request.headers.get('Origin');
      if (origin) {
        const allowed = env.ALLOWED_ORIGINS.split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (
          !allowed.includes(origin) &&
          !(env.DEV === '1' && /^http:\/\/localhost(:\d+)?$/.test(origin))
        )
          throw new ApiError(403, 'origin', 'Origin not allowed.');
        headers.set('Access-Control-Allow-Origin', origin);
      }
      if (request.method === 'OPTIONS') {
        headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
        headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        return new Response(null, { status: 204, headers });
      }
      const result = await route(request, env);
      return Response.json(result, {
        status: request.url.endsWith('/api/profiles') ? 201 : 200,
        headers,
      });
    } catch (err) {
      if (!(err instanceof ApiError)) console.error(err);
      const { status, code, message } =
        err instanceof ApiError
          ? err
          : new ApiError(500, 'internal', 'Something went wrong. Try again.');
      return Response.json({ error: { code, message } }, { status, headers });
    }
  },
  async scheduled(_event: ScheduledController, env: Env) {
    await runTrackers(env);
  },
} satisfies ExportedHandler<Env>;
