import type { Connector, TeeTime } from './types';

export const demo: Connector = {
  id: 'demo',
  async getTeeTimes(course, date, { DB }) {
    const { mode } = course.providerConfig;
    if (mode === 'full') {
      const { results } = await DB.prepare(
        'SELECT time,spots FROM demo_openings WHERE course_id=? AND date=? ORDER BY time',
      )
        .bind(course.id, date)
        .all<{ time: string; spots: number }>();
      return results.map((t) => ({ ...t, price: 58, holes: 18 }));
    }

    let seed = 2166136261;
    for (const c of course.id + date) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    const random = (max: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % max;
    const times: TeeTime[] = [];
    for (let hour = 6; hour < 19; hour++) {
      if (mode === 'sparse' && hour !== 7 && hour !== 15) continue;
      const time = String(hour).padStart(2, '0') + ':' + random(6) + '0';
      times.push({
        time,
        spots: hour % 3 === 0 ? 4 : 1 + random(4),
        price: 42 + random(35),
        holes: hour >= 17 ? 9 : 18,
      });
    }
    return times;
  },
};
