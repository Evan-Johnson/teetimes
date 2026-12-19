import type { Course } from '../courses';
import { grouped, request, slot, type Schedule } from './types.ts';

interface Rate {
  name: string;
  holes: number;
  allowedPlayers: number[];
  greenFeeWalking?: number;
  greenFeeCart?: number;
  promotion?: { greenFeeWalking?: number; greenFeeCart?: number };
}
interface Day {
  courseId: string;
  teetimes: { teetime: string; minPlayers: number; maxPlayers: number; rates: Rate[] }[];
}

export function parseTeeItUp(days: Day[], courses: Course[], date: string) {
  const result: Schedule = new Map();
  if (!Array.isArray(days) || days.some((d) => !d.courseId || !Array.isArray(d.teetimes)))
    throw new Error('Invalid Kenna day');
  for (const course of courses) {
    // Hot Deals can carry GolfFacilityId 47. The parent courseId identifies the facility.
    const day = days.find((d) => d.courseId === course.providerConfig.courseId);
    if (!day && days.length) continue;
    const times = [];
    const clock = new Intl.DateTimeFormat('sv-SE', {
      timeZone: course.tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const link = course.bookingUrl + '&date=' + date;
    for (const t of day?.teetimes ?? []) {
      const local = clock.format(Date.parse(t.teetime));
      if (!local.startsWith(date) || !t.maxPlayers) continue;
      for (const r of t.rates) {
        if (/resident|member|card|military|senior|junior/i.test(r.name)) continue;
        const holes = /\b9 holes/i.test(r.name) ? 9 : r.holes;
        const allowed = r.allowedPlayers.filter((n) => n >= t.minPlayers && n <= t.maxPlayers);
        if (!allowed.length) continue;
        const cents =
          r.promotion?.greenFeeWalking ??
          r.promotion?.greenFeeCart ??
          r.greenFeeWalking ??
          r.greenFeeCart;
        times.push(
          slot(local.slice(-5), t.maxPlayers, holes, cents ? cents / 100 : undefined, link, allowed),
        );
      }
    }
    result.set(course.id, times);
  }
  return result;
}

export const teeitup = grouped(
  'teeitup',
  (c) => String(c.providerConfig.alias),
  async (courses, date) => {
    const ids = courses.map((c) => c.providerConfig.facilityId).join(',');
    const res = await request(
      'https://phx-api-be-east-1b.kenna.io/v2/tee-times?date=' + date + '&facilityIds=' + ids,
      { 'x-be-alias': String(courses[0].providerConfig.alias) },
    );
    return parseTeeItUp(await res.json(), courses, date);
  },
);
