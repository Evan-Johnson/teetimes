import { afterEach, expect, it, vi } from 'vitest';
import { byId, phoenix } from '../src/courses';
import { groupsFor, matching } from '../src/availability';
import { parseTeeItUp, teeitup } from '../src/connectors/teeitup';
import { parseQuick18, quick18 } from '../src/connectors/quick18';
import { parseChronogolf } from '../src/connectors/chronogolf';
import { parseForeUp, foreup } from '../src/connectors/foreup';
import type { Env } from '../src/common';
import kenna from './fixtures/kenna.json';
import city from './fixtures/city.json';
import fore from './fixtures/foreup.json';
import chrono from './fixtures/chronogolf.json';
import duke from './fixtures/matrix.html?raw';
import scottsdale from './fixtures/scottsdalecc.html?raw';
import orange from './fixtures/orangetree.html?raw';

const date = '2026-12-23';
const get = (id: string) => byId.get(id)!;
const window = { date, from: '06:00', to: '18:00', players: 2 };
afterEach(() => {
  vi.restoreAllMocks();
});

it('uses local course day over UTC midnight, cents, remaining spots and public rates', () => {
  const dobson = get('dobson');
  const times = parseTeeItUp(kenna, [dobson], date).get(dobson.id)!;
  expect(times).toMatchObject([
    { time: '07:15', spots: 4, holes: 9, price: 34, bookingUrl: dobson.bookingUrl + '&date=' + date },
    { time: '08:27', spots: 1 },
    { time: '17:18', price: 69 },
  ]);
  const summer = JSON.parse(JSON.stringify(kenna).replaceAll('2026-12', '2026-06'));
  const denver = { ...dobson, tz: 'America/Denver' };
  expect(parseTeeItUp(summer, [denver], '2026-06-23').get('dobson')![0].time).toBe('08:15');
  expect(parseTeeItUp(summer, [dobson], '2026-06-23').get('dobson')![0].time).toBe('07:15');
});

it('groups six Phoenix facilities and splits returned days by ID, independent of order', async () => {
  const groups = groupsFor(phoenix.map((course) => ({ course, date })));
  expect(groups).toHaveLength(25);
  const muni = groups.find((g) => g.length === 6)!;
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json([...city].reverse()));
  const schedules = await teeitup.getGroup!(
    muni.map((l) => l.course),
    date,
  );
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(String(fetch.mock.calls[0][0])).toContain('facilityIds=287,4322,289,4323,3209,288');
  expect(fetch.mock.calls[0][1]?.headers).toMatchObject({
    'x-be-alias': 'city-of-phoenix-golf-courses',
  });
  expect(schedules.get('aguila-18')![0]).toMatchObject({ time: '13:52', spots: 3, holes: 18 });
  expect(schedules.get('aguila-9')![0]).toMatchObject({ time: '07:30', price: 16.5, holes: 9 });
  expect(groupsFor([...muni, { ...muni[0], date: '2026-12-24' }])).toHaveLength(2);
});

it('handles foreUP local times, class/date links, missing prices and weekday selection', async () => {
  const times = parseForeUp(fore, get('painted-mountain'), date);
  expect(times[0]).toMatchObject({ time: '07:30', price: 71, spots: 2, holes: 18 });
  expect(times[0].bookingUrl).toContain('booking_class_id=12668&date=12-23-2026#teetimes');
  expect(
    parseForeUp([{ ...fore[0], green_fee: 0 }], get('painted-mountain'), date)[0].price,
  ).toBeUndefined();
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json([]));
  for (const d of [date, '2026-12-25', '2026-12-27']) await foreup.getTeeTimes(get('gcu'), d, {} as Env);
  expect(
    fetch.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('booking_class')),
  ).toEqual(['51499', '51497', '51497']);
});

it('parses Chronogolf public local times and closed days offline', () => {
  const course = {
    ...get('dobson'),
    id: 'sample',
    providerConfig: { uuid: chrono.teetimes[0].course.uuid },
  };
  expect(parseChronogolf(chrono, [course], date).get('sample')).toMatchObject([
    { time: '07:36', price: 84.55, holes: 18, spots: 4 },
  ]);
  expect(parseChronogolf({ status: 'closed', teetimes: [] }, [course], date).get('sample')).toEqual([]);
});

it('reads only the public Duke matrix column and validates dates', () => {
  const courses = [get('duke')];
  expect(parseQuick18(duke, courses, date).get('duke')).toMatchObject([
    { time: '07:08', spots: 1, price: 105, bookingUrl: courses[0].bookingUrl + '?teedate=20261223' },
  ]);
  expect(() => parseQuick18(duke, courses, '2026-12-24')).toThrow();
});

it('splits the Quick18 grid, ignores card prices and respects group ranges', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(scottsdale));
  const grid = await quick18.getGroup!([get('snake'), get('roadrunner')], date);
  expect(fetch).toHaveBeenCalledOnce();
  expect(String(fetch.mock.calls[0][0])).toBe('https://scottsdalecc.quick18.com/book?teedate=20261223');
  expect(grid.get('snake')).toMatchObject([
    { time: '07:10', holes: 12, price: 39, bookingUrl: get('snake').bookingUrl + '&teedate=20261223' },
  ]);
  const road = grid.get('roadrunner')!;
  expect(road[0]).toMatchObject({ time: '07:12', price: 86, allowed: [2, 3, 4] });
  expect(matching(road, window)).toMatchObject([{ price: 73 }]);
  expect(matching([road[0]], { ...window, players: 1 })).toEqual([]);
  const prices = parseQuick18(orange, [get('orange-tree')], date);
  expect(prices.get('orange-tree')![0]).toMatchObject({ price: 92, spots: 2 });
  expect(() => parseQuick18('<html>offline</html>', [get('papago')], date)).toThrow();
});
