import type { Course } from '../courses';
import { grouped, request, slot, type Schedule, type TeeTime } from './types.ts';

function booking(course: Course, date: string) {
  return (
    course.bookingUrl +
    (course.bookingUrl.includes('?') ? '&' : '?') +
    'teedate=' +
    date.replaceAll('-', '')
  );
}

function players(label: string) {
  const match = label.trim().match(/^(\d+)(?: (?:to|or) (\d+))? players?$/i);
  if (!match) throw new Error('Unknown Quick18 group size');
  return [1, 2, 3, 4].filter((n) => n >= Number(match[1]) && n <= Number(match[2] ?? match[1]));
}

function matrix(html: string, course: Course, date: string) {
  const times: TeeTime[] = [];
  const { courseId, publicRate } = course.providerConfig;
  const link = booking(course, date);
  const prefix = '/teetimes/course/' + courseId + '/teetime/' + date.replaceAll('-', '');
  for (const row of html.split(/<tr\b/i)) {
    if (!row.includes('mtrxTeeTimes')) continue;
    const label = row.match(/class="matrixPlayers">([^<]+)/)?.[1];
    const cell = row.split(/<td\b/i).find((c) => c.includes('?psid=' + publicRate + '&'));
    if (!cell) continue;
    const stamp = cell.split(prefix)[1]?.match(/^(\d\d)(\d\d)\?/);
    if (!label || !stamp) throw new Error('Unexpected Quick18 matrix row');
    const allowed = players(label);
    const price = cell.match(/class="mtrxPrice">\s*\$([\d.]+)/)?.[1];
    times.push(slot(stamp[1] + ':' + stamp[2], Math.max(...allowed), 18, Number(price), link, allowed));
  }
  if (!times.length && !/id="searchMatrix"[\s\S]*no tee times/i.test(html))
    throw new Error('Unknown Quick18 matrix');
  return times;
}

interface Row {
  options: {
    courseId: number;
    teeDateTime: string;
    holes: number;
    validPrices: { priceColumnId: string; effectivePrice: number; groupSize: string }[];
  }[];
}

export function parseQuick18(html: string, courses: Course[], date: string) {
  const result: Schedule = new Map(courses.map((c) => [c.id, []]));
  if (courses[0].providerConfig.matrix) {
    result.set(courses[0].id, matrix(html, courses[0], date));
    return result;
  }
  // The grid shows a range across membership tiers. Read the public price
  // in the page's JSON model, without running any page script.
  const json = html.match(/window\.teeTimeRows\s*=\s*(\[[^\r\n]*?\])\s*;/)?.[1];
  if (!json) throw new Error('Missing Quick18 grid');
  const rows: Row[] = JSON.parse(json);
  for (const row of rows) {
    for (const option of row.options) {
      const course = courses.find((c) => c.providerConfig.courseId === option.courseId);
      if (!course) continue;
      if (!option.teeDateTime.startsWith(date + 'T')) throw new Error('Unexpected Quick18 date');
      const rate = option.validPrices.find((p) => p.priceColumnId === course.providerConfig.publicRate);
      if (!rate) continue;
      const allowed = players(rate.groupSize);
      // The Snake is labeled 12 holes by Scottsdale CC but coded as 9.
      const holes = Number(course.providerConfig.holes ?? option.holes);
      result
        .get(course.id)!
        .push(
          slot(
            option.teeDateTime.slice(11, 16),
            Math.max(...allowed),
            holes,
            rate.effectivePrice,
            booking(course, date),
            allowed,
          ),
        );
    }
  }
  return result;
}

const base = (c: Course) => c.bookingUrl.split('?')[0];
export const quick18 = grouped('quick18', base, async (courses, date) => {
  const url =
    courses.length === 1
      ? booking(courses[0], date)
      : base(courses[0]) + '?teedate=' + date.replaceAll('-', '');
  const res = await request(url);
  return parseQuick18(await res.text(), courses, date);
});
