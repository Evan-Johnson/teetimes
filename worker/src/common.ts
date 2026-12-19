export interface Env {
  DB: D1Database;
  INVENTORY?: DurableObjectNamespace<import('./index').Inventory>;
  DEV?: string;
  ALLOWED_ORIGINS: string;
  INVITE_CODE: string;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_SUBJECT: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ApiError(400, 'invalid_input', message);
}

export interface Window {
  date: string;
  from: string;
  to: string;
  players: number;
}

const clocks = new Map<string, Intl.DateTimeFormat>();
export function localNow(tz: string, now = Date.now()) {
  if (!clocks.has(tz))
    clocks.set(
      tz,
      new Intl.DateTimeFormat('sv-SE', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }),
    );
  return clocks.get(tz)!.format(now);
}
export function expired(w: Pick<Window, 'date' | 'to'>, tz: string, now = Date.now()) {
  return w.date + ' ' + w.to <= localNow(tz, now);
}
export function validDate(date: unknown, tz = 'America/Phoenix'): asserts date is string {
  const today = Date.parse(localNow(tz).slice(0, 10));
  check(
    typeof date === 'string' &&
      /^\d{4}-\d\d-\d\d$/.test(date) &&
      Date.parse(date) >= today &&
      Date.parse(date) <= today + 60 * 86400000 &&
      new Date(date).toISOString().slice(0, 10) === date,
    'Choose a date from today through 60 days ahead.',
  );
}
export function validTime(time: unknown): asserts time is string {
  check(typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time), 'Use HH:MM times.');
}
export function count(n: unknown): asserts n is number {
  check(typeof n === 'number' && [1, 2, 3, 4].includes(n), 'Choose 1–4 players.');
}
export function parseWindow({ date, from, to, players }: Record<string, unknown>, tz?: string): Window {
  validDate(date, tz);
  validTime(from);
  validTime(to);
  check(from < to, 'Earliest time must be before latest time.');
  count(players);
  return { date, from, to, players };
}
export function displayTime(time: string) {
  const h = Number(time.slice(0, 2));
  return (h % 12 || 12) + time.slice(2) + (h < 12 ? ' AM' : ' PM');
}
