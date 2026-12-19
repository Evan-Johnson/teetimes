import { availability, matching } from './availability';
import { byId, courses } from './courses';
import { displayTime, localNow, type Env, type Window } from './common';
import { notify } from './push';

interface Tracker extends Window {
  id: number;
  courseId: string;
  userId: number;
  lastCheckedAt: number | null;
  expiredAt: number | null;
  hits: string;
  failures: number;
}
const select = `SELECT t.id,t.user_id AS userId,t.course_id AS courseId,date,
  start_time AS "from",end_time AS "to",players,last_checked_at AS lastCheckedAt,
  expired_at AS expiredAt,coalesce(failures,0) AS failures,
  (SELECT json_group_array(time) FROM tracker_hits WHERE tracker_id=t.id) AS hits
  FROM trackers t LEFT JOIN course_health h ON h.course_id=t.course_id`;

export async function expire(db: D1Database, now: number, user?: number) {
  const queries = courses.map((c) =>
    db
      .prepare(
        `UPDATE trackers SET expired_at=?
    WHERE expired_at IS NULL AND course_id=? AND date||' '||end_time<=?
      AND (? IS NULL OR user_id=?)`,
      )
      .bind(now, c.id, localNow(c.tz, now), user ?? null, user ?? null),
  );
  queries.push(db.prepare('DELETE FROM trackers WHERE expired_at<=?').bind(now - 7 * 86400000));
  await db.batch(queries);
}

export async function list(db: D1Database, user: number) {
  const { results } = await db
    .prepare(select + ' WHERE t.user_id=? ORDER BY date,start_time')
    .bind(user)
    .all<Tracker>();
  return results.map(({ userId, hits, failures, ...row }) => ({
    ...row,
    name: byId.get(row.courseId)?.name ?? row.courseId,
    tz: byId.get(row.courseId)?.tz,
    times: (JSON.parse(hits) as string[]).sort(),
    status: row.expiredAt ? 'expired' : failures >= 5 ? 'failing' : 'active',
  }));
}

function body(w: Window, times: string[]) {
  const day = new Date(w.date).toUTCString().split(' ');
  const date = day[0].slice(0, -1) + ' ' + day[2] + ' ' + Number(day[1]);
  return (
    date +
    ' · ' +
    times.map(displayTime).join(', ') +
    ' · ' +
    w.players +
    (w.players === 1 ? ' player' : ' players')
  );
}

async function checkGroup(env: Env, group: Tracker[], now: number) {
  const course = byId.get(group[0].courseId)!;
  const all = await availability(course, group[0].date, env);
  const checks = group.map((t) => {
    const times = matching(all, t);
    const current = JSON.stringify(times.map((slot) => slot.time));
    // RETURNING makes a concurrent check claim only genuinely new times.
    const statements = [
      env.DB.prepare('UPDATE trackers SET last_checked_at=? WHERE id=? AND expired_at IS NULL').bind(
        now,
        t.id,
      ),
      env.DB.prepare(
        'DELETE FROM tracker_hits WHERE tracker_id=? AND time NOT IN (SELECT value FROM json_each(?))',
      ).bind(t.id, current),
      env.DB.prepare(
        `INSERT OR IGNORE INTO tracker_hits
        SELECT trackers.id,value FROM trackers,json_each(?) WHERE trackers.id=? AND expired_at IS NULL
        RETURNING time`,
      ).bind(current, t.id),
    ];
    return { t, times, statements };
  });
  const results = await env.DB.batch<{ time: string }>(checks.flatMap((c) => c.statements));
  for (const [index, { t, times }] of checks.entries()) {
    const added = results[index * 3 + 2];
    const fresh = added.results.map((row) => row.time).sort();
    if (fresh.length)
      await notify(env, t.userId, {
        title: course.name,
        body: body(t, fresh),
        tag: 'tracker-' + t.id,
        url: times.find((slot) => slot.time === fresh[0])?.bookingUrl ?? course.bookingUrl,
      });
  }
}

export async function runTrackers(env: Env, now = Date.now()) {
  const db = env.DB;
  await expire(db, now);
  await db.batch([
    db.prepare('DELETE FROM rate_limits WHERE resets<=?').bind(now),
    db.prepare('DELETE FROM availability_cache WHERE expires<?').bind(now - 86400000),
  ]);
  // A failed attempt advances scheduling priority without changing the
  // tracker's last successful check. Other courses can't be starved by errors.
  const { results } = await db
    .prepare(
      select +
        ` WHERE t.expired_at IS NULL
    ORDER BY max(coalesce(t.last_checked_at,0),coalesce((
      SELECT expires-60000 FROM availability_cache a
      WHERE a.course_id=t.course_id AND a.date=t.date AND a.data IS NULL AND a.lease IS NULL
    ),0)),t.id`,
    )
    .all<Tracker>();
  const groups = new Map<string, Tracker[]>();
  for (const t of results) {
    const key = t.courseId + '/' + t.date;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }
  // Bound connector traffic and concurrent connections on the free plan.
  const pending = Array.from(groups.values()).slice(0, 6);
  while (pending.length) {
    await Promise.all(
      pending.splice(0, 4).map(async (group) => {
        try {
          await checkGroup(env, group, now);
        } catch (err) {
          console.error('Tracker check failed', group[0].courseId, err);
        }
      }),
    );
  }
}
