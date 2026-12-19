import type { Course } from '../courses';
import { grouped, request, slot, type Schedule } from './types.ts';

interface Page {
  status: string;
  teetimes: {
    course: { uuid: string; holes: number };
    date: string;
    start_time: string;
    min_player_size: number;
    max_player_size: number;
    frozen: boolean;
    default_price?: { green_fee: number; bookable_holes: number; affiliation_type: string };
  }[];
}

export function parseChronogolf(data: Page, courses: Course[], date: string) {
  if (!['open', 'closed'].includes(data.status) || !Array.isArray(data.teetimes))
    throw new Error('Unknown Chronogolf status');
  const result: Schedule = new Map(courses.map((c) => [c.id, []]));
  for (const t of data.teetimes) {
    const course = courses.find((c) => c.providerConfig.uuid === t.course.uuid);
    if (!course || t.date !== date) throw new Error('Unexpected Chronogolf course or date');
    if (t.frozen || !t.max_player_size) continue;
    const rate = t.default_price;
    const price = rate?.affiliation_type === 'Public' ? rate.green_fee : undefined;
    const allowed = [1, 2, 3, 4].filter((n) => n >= t.min_player_size && n <= t.max_player_size);
    result
      .get(course.id)!
      .push(
        slot(
          t.start_time,
          t.max_player_size,
          rate?.bookable_holes ?? t.course.holes,
          price,
          course.bookingUrl + '&date=' + date,
          allowed,
        ),
      );
  }
  return result;
}

export const MAX_PAGES = 5;
export const chronogolf = grouped(
  'chronogolf',
  (c) => String(c.providerConfig.club),
  async (courses, date) => {
    const ids = courses.map((c) => c.providerConfig.uuid).join(',');
    const result: Schedule = new Map(courses.map((c) => [c.id, []]));
    const signal = AbortSignal.timeout(8000);
    for (let page = 1; page <= MAX_PAGES; page++) {
      const res = await request(
        'https://www.chronogolf.com/marketplace/v2/teetimes?start_date=' +
          date +
          '&course_ids=' +
          ids +
          '&page=' +
          page,
        { Accept: 'application/json' },
        signal,
      );
      const data = await res.json<Page>();
      for (const [id, times] of parseChronogolf(data, courses, date)) result.get(id)!.push(...times);
      if (data.teetimes.length < 24) return result;
    }
    // Never treat a truncated day as sold out (would also erase tracker hits).
    throw new Error('Chronogolf page budget exceeded');
  },
);
