import type { Course } from '../courses';
import { request, slot, type Connector } from './types.ts';

interface Row {
  time: string;
  schedule_id: number;
  booking_class_id: number;
  holes: number;
  available_spots: number;
  minimum_players: number;
  maximum_players_per_booking: number;
  allowed_group_sizes: string[];
  green_fee?: number;
}
function params(course: Course, date: string) {
  const { schedule, bookingClass, weekend } = course.providerConfig;
  const day = new Date(date).getUTCDay();
  return {
    schedule_id: String(schedule),
    booking_class_id: String(weekend && (day === 0 || day >= 5) ? weekend : bookingClass),
    date: date.slice(5) + '-' + date.slice(0, 4),
  };
}

export function parseForeUp(rows: Row[], course: Course, date: string) {
  const query = params(course, date);
  const url = new URL(course.bookingUrl);
  url.search = new URLSearchParams(query).toString();
  return rows.flatMap((t) => {
    if (
      String(t.schedule_id) !== query.schedule_id ||
      String(t.booking_class_id) !== query.booking_class_id ||
      !t.time.startsWith(date + ' ')
    )
      throw new Error('Unexpected foreUP schedule');
    const spots = Math.min(t.available_spots, t.maximum_players_per_booking);
    const allowed = t.allowed_group_sizes
      .map(Number)
      .filter((n) => n >= t.minimum_players && n <= spots);
    return allowed.length
      ? [slot(t.time.slice(11, 16), spots, t.holes, t.green_fee, url.href, allowed)]
      : [];
  });
}

export const foreup: Connector = {
  id: 'foreup',
  async getTeeTimes(course, date) {
    const { date: day, schedule_id, booking_class_id } = params(course, date);
    const query = new URLSearchParams({
      time: 'all',
      date: day,
      holes: 'all',
      players: '0',
      booking_class: booking_class_id,
      schedule_id,
      'schedule_ids[]': schedule_id,
      specials_only: '0',
      api_key: 'no_limits',
    });
    const res = await request('https://foreupsoftware.com/index.php/api/booking/times?' + query, {
      'api-key': 'no_limits',
      'X-Requested-With': 'XMLHttpRequest',
    });
    return parseForeUp(await res.json(), course, date);
  },
};
