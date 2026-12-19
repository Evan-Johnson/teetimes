import type { Course } from '../courses';
import type { Env } from '../common';

export interface TeeTime {
  time: string; // HH:MM in the course's timezone
  price?: number;
  holes?: 9 | 12 | 18;
  spots: number;
  allowed?: number[];
  bookingUrl?: string;
}

export type Schedule = Map<string, TeeTime[]>;
export interface Connector {
  id: string;
  getTeeTimes(course: Course, date: string, env: Env): Promise<TeeTime[]>;
  groupKey?(course: Course): string;
  getGroup?(courses: Course[], date: string): Promise<Schedule>;
}

export function grouped(
  id: string,
  groupKey: NonNullable<Connector['groupKey']>,
  getGroup: NonNullable<Connector['getGroup']>,
): Connector {
  return {
    id,
    groupKey,
    getGroup,
    async getTeeTimes(course, date) {
      return (await getGroup([course], date)).get(course.id)!;
    },
  };
}

export async function request(
  url: string,
  headers: Record<string, string> = {},
  signal = AbortSignal.timeout(8000),
) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'TeeTimesPhoenix/1.0 (public golf availability finder)', ...headers },
    signal,
    redirect: 'manual',
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Booking site HTTP ' + response.status);
  }
  return response;
}

export function slot(
  time: string,
  spots: number,
  holes: number | undefined,
  amount: unknown,
  bookingUrl: string,
  allowed?: number[],
): TeeTime {
  time = time.padStart(5, '0');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isInteger(spots) || spots < 1)
    throw new Error('Invalid tee time');
  const price = typeof amount === 'number' && amount > 0 && Number.isFinite(amount) ? amount : undefined;
  return {
    time,
    spots,
    holes: holes === 9 || holes === 12 || holes === 18 ? holes : undefined,
    price,
    bookingUrl,
    allowed,
  };
}
