import { env as bindings } from 'cloudflare:workers';
import { applyD1Migrations, createScheduledController, type D1Migration } from 'cloudflare:test';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import worker from '../src';
import { expired, localNow, type Env } from '../src/common';
import { availability, matching } from '../src/availability';
import { demo } from '../src/connectors/demo';
import { courses } from '../src/courses';
import { decode, encode, encrypt, keyJwk, utf8 } from '../src/push';
import { runTrackers } from '../src/trackers';

const { DB, MIGRATIONS } = bindings as unknown as { DB: D1Database; MIGRATIONS: D1Migration[] };
const env: Env = {
  DB,
  DEV: '1',
  ALLOWED_ORIGINS: 'https://owner.github.io, https://tee.example',
  INVITE_CODE: 'demo',
  VAPID_PUBLIC_KEY: '',
  VAPID_PRIVATE_KEY: '',
  VAPID_SUBJECT: 'mailto:test@example.com',
};
const date = localNow('America/Denver', Date.now() + 86400000).slice(0, 10);
const window = { date, from: '08:00', to: '10:00', players: 4 };
const watch = { ...window, courseId: 'foxglove' };
const search = '/search?zip=80202&radius=25&date=' + date + '&from=08:00&to=10:00&players=4';
let token = '';
const subtle = crypto.subtle;
const curve = { name: 'ECDH', namedCurve: 'P-256' };
const ua = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
const auth = 'BTBZMqHH6r4Tts7J_aSIgg';
const endpoint = 'https://fcm.googleapis.com/fcm/send/mock';
const subscription = { endpoint, keys: { p256dh: ua, auth } };

beforeAll(async () => {
  await applyD1Migrations(DB, MIGRATIONS);
  const pair = (await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  env.VAPID_PUBLIC_KEY = encode(
    new Uint8Array((await subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer),
  );
  env.VAPID_PRIVATE_KEY = ((await subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey).d!;
});
beforeEach(async () => {
  token = '';
  await DB.batch(
    ['users', 'rate_limits', 'availability_cache', 'course_health', 'zip_cache', 'demo_openings'].map(
      (table) => DB.prepare('DELETE FROM ' + table),
    ),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function api(path: string, method = 'GET', data?: unknown, status = 200, custom = env) {
  const request = new Request('https://worker.example/api' + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const response = await worker.fetch(request, custom);
  const body = await response.json<any>();
  expect(response.status, JSON.stringify(body)).toBe(status);
  if (status >= 400)
    expect(body.error).toMatchObject({ code: expect.any(String), message: expect.any(String) });
  return body;
}
async function create() {
  const result = await api('/profiles', 'POST', { name: 'Sam', invite: 'demo' }, 201);
  token = result.token;
  return result;
}
const favorite = () => api('/favorites/foxglove', 'PUT');
const track = () => api('/trackers', 'POST', watch);
const open = (time = '08:10') =>
  api('/dev/demo-open', 'POST', { courseId: watch.courseId, date, time, spots: 4 });
const job = () => worker.scheduled(createScheduledController(), env);

it('filters local times, including the start and the end, by available spots', () => {
  const times = ['07:50', '08:00', '08:20', '09:50', '10:00'].map((time, i) => ({
    time,
    spots: i === 2 ? 3 : 4,
  }));
  expect(matching(times, window)).toEqual([times[1], times[3], times[4]]);
});
it('uses Denver winter and summer offsets across UTC midnight', () => {
  for (const [month, hour] of [
    ['01', '06'],
    ['07', '05'],
  ]) {
    const w = { date: '2026-' + month + '-11', to: '23:30' };
    const end = Date.parse('2026-' + month + '-12T' + hour + ':30Z');
    expect(expired(w, 'America/Denver', end - 1)).toBe(false);
    expect(expired(w, 'America/Denver', end)).toBe(true);
  }
});
it('matches the entire RFC 8291 Appendix A record byte for byte', async () => {
  const pub = decode(
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  );
  const privateKey = await subtle.importKey(
    'jwk',
    keyJwk(pub, 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
    curve,
    false,
    ['deriveBits'],
  );
  const result = await encrypt(utf8('When I grow up, I want to be a watermelon'), subscription.keys, {
    pub,
    privateKey,
    salt: decode('DGv6ra1nlYgDCS1FRnbzlw'),
  });
  expect(encode(result.slice(0, 86))).toBe(
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  );
  expect(encode(result.slice(86))).toBe(
    '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ',
  );
});
it('protects profiles, stores only hashes and allows independent restored sessions', async () => {
  await api('/me', 'GET', undefined, 401);
  await api('/profiles', 'POST', { name: 'Sam', invite: 'oops' }, 403);
  await api('/profiles/restore', 'POST', { syncCode: 'oops' }, 401);
  const { syncCode, token: first } = await create();
  expect(first).toMatch(/^[\w-]{43}$/);
  expect(syncCode).toMatch(/^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/);
  expect(await DB.prepare('SELECT sync_hash FROM users').first('sync_hash')).not.toBe(
    syncCode.replaceAll('-', ''),
  );
  expect(await DB.prepare('SELECT token_hash FROM tokens').first('token_hash')).not.toBe(first);
  token = (await api('/profiles/restore', 'POST', { syncCode })).token;
  expect(token).not.toBe(first);
  await api('/me', 'PATCH', { name: 'Taylor' });
  token = first;
  expect(await api('/me')).toEqual({ name: 'Taylor' });
});
it('shares a ten attempt limit between create and restore', async () => {
  for (let i = 0; i < 10; i++) await api('/profiles/restore', 'POST', { syncCode: 'abc' }, 401);
  await api('/profiles', 'POST', { name: 'Sam', invite: 'demo' }, 429);
});
it('checks CORS on preflights and responses, with dev-only localhost', async () => {
  for (const [origin, dev, status] of [
    ['https://tee.example', '0', 204],
    ['http://localhost:8080', '1', 204],
    ['http://localhost:8080', '0', 403],
    ['http://localhost.attacker.com', '1', 403],
  ] as const) {
    const req = new Request('https://worker.example/api/me', { method: 'OPTIONS', headers: { origin } });
    const response = await worker.fetch(req, { ...env, DEV: dev });
    expect(response.status).toBe(status);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(status === 204 ? origin : null);
  }
  const res = await worker.fetch(
    new Request('https://worker.example/api/me', { headers: { origin: 'https://tee.example' } }),
    env,
  );
  expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://tee.example');
});
it('rejects invalid search values, unknown ZIPs and production demo changes', async () => {
  await create();
  for (const [key, value] of Object.entries({
    zip: 'abc12',
    date: '2000-01-01',
    players: '5',
    from: '10:00',
    to: '24:00',
    radius: '20',
  }))
    await api(search + '&' + key + '=' + value, 'GET', undefined, 400);
  await api(search + '&date=2099-01-01', 'GET', undefined, 400);
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
  expect((await api(search, 'GET', undefined, 404)).error.code).toBe('unknown_zip');
  await api('/dev/demo-open', 'POST', {}, 404, { ...env, DEV: '0' });
});
it('requires favorites, deduplicates at the limit, isolates users and cascades deletion', async () => {
  await create();
  await api('/trackers', 'POST', watch, 409);
  await favorite();
  const first = await track();
  for (let i = 1; i < 20; i++)
    await api('/trackers', 'POST', { ...watch, from: '08:' + String(i).padStart(2, '0') });
  expect(await track()).toEqual(first);
  await api('/trackers', 'POST', { ...watch, from: '08:30' }, 409);
  const previous = token;
  await create();
  await api('/trackers/' + first.id, 'DELETE', undefined, 404);
  expect((await api('/favorites')).favorites).toEqual([]);
  token = previous;
  await api('/favorites/foxglove', 'DELETE');
  expect((await api('/trackers')).trackers).toEqual([]);
});
it('expires trackers at the window end and removes them after seven days', async () => {
  await create();
  await favorite();
  await track();
  const end = Date.parse(date + 'T18:00Z');
  await runTrackers(env, end);
  expect((await api('/trackers')).trackers[0].status).toBe('expired');
  await runTrackers(env, end + 7 * 86400000);
  expect((await api('/trackers')).trackers).toEqual([]);
});
it('coalesces concurrent cache misses and refreshes expired data', async () => {
  const spy = vi.spyOn(demo, 'getTeeTimes');
  await Promise.all([1, 2, 3].map(() => availability(courses[0], date, env)));
  expect(spy).toHaveBeenCalledTimes(1);
  await DB.prepare('UPDATE availability_cache SET expires=0').run();
  await availability(courses[0], date, env);
  expect(spy).toHaveBeenCalledTimes(2);
});
it('isolates connector errors, preserves checks and reports failure and recovery', async () => {
  await create();
  await favorite();
  await track();
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ places: [{ latitude: '39.75', longitude: '-105' }] }),
  );
  const original = demo.getTeeTimes;
  const spy = vi.spyOn(demo, 'getTeeTimes').mockImplementation(async (c, d, e) => {
    if (c.id === 'foxglove') throw new Error('provider offline');
    return original(c, d, e);
  });
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { courses: cards } = await api(search);
  expect(cards.map((c: any) => c.status)).toEqual(['error', 'ok', 'ok', 'ok']);
  for (let i = 0; i < 4; i++) {
    await DB.prepare('DELETE FROM availability_cache').run();
    await job();
  }
  expect(log).toHaveBeenCalledTimes(4);
  expect((await api('/trackers')).trackers[0]).toMatchObject({ status: 'failing', lastCheckedAt: null });
  spy.mockRestore();
  await open();
  await job();
  expect((await api('/trackers')).trackers[0]).toMatchObject({ status: 'active', times: ['08:10'] });
});

// Act as the browser using the RFC receiver key, with the sender key and salt
// read from the actual request body, independent of the production HKDF helper.
async function receive(data: Uint8Array) {
  const receiver = await subtle.importKey(
    'jwk',
    keyJwk(decode(ua), 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'),
    curve,
    false,
    ['deriveBits'],
  );
  const pub = data.slice(21, 86);
  const sender = await subtle.importKey('raw', pub, curve, false, []);
  const params = { name: 'ECDH', public: sender };
  const shared = await subtle.deriveBits(params, receiver, 256);
  const derive = async (material: ArrayBuffer, salt: Uint8Array, info: Uint8Array, bits: number) => {
    const key = await subtle.importKey('raw', material, 'HKDF', false, ['deriveBits']);
    return subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bits);
  };
  const ikm = await derive(
    shared,
    decode(auth),
    new Uint8Array([...utf8('WebPush: info\0'), ...decode(ua), ...pub]),
    256,
  );
  const salt = data.slice(0, 16);
  const raw = await derive(ikm, salt, utf8('Content-Encoding: aes128gcm\0'), 128);
  const iv = await derive(ikm, salt, utf8('Content-Encoding: nonce\0'), 96);
  const key = await subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const payload = await subtle.decrypt({ name: 'AES-GCM', iv }, key, data.slice(86));
  return JSON.parse(new TextDecoder().decode(payload.slice(0, -1)));
}

it('tracks a full course, decrypts a signed push, suppresses repeats and notifies after reappearance', async () => {
  const network = vi.spyOn(globalThis, 'fetch').mockImplementation(async (target) => {
    if (String(target) === 'https://api.zippopotam.us/us/80202')
      return Response.json({ places: [{ latitude: '39.75', longitude: '-105' }] });
    return new Response(null, { status: 201 });
  });
  await create();
  await favorite();
  const cards = (await api(search)).courses;
  expect(cards).toHaveLength(4);
  expect(cards[0]).toMatchObject({
    id: 'foxglove',
    times: [],
    favorite: true,
    status: 'ok',
    tracking: false,
  });
  const tracker = await track();
  await api('/push/subscribe', 'POST', subscription);
  expect((await api(search)).courses[0].tracking).toBe(true);
  expect(network).toHaveBeenCalledTimes(1);
  network.mockClear();
  await open();
  await open('08:20');
  await job();
  expect(network).toHaveBeenCalledTimes(1);
  const [target, init] = network.mock.calls[0];
  expect(target).toBe(endpoint);
  expect(init?.method).toBe('POST');
  const headers = new Headers(init?.headers);
  expect(headers.get('TTL')).toBe('3600');
  expect(headers.get('Urgency')).toBe('high');
  expect(headers.get('Content-Encoding')).toBe('aes128gcm');
  const [header, claims, sig] = headers.get('Authorization')!.split('t=')[1].split(',')[0].split('.');
  const key = await subtle.importKey(
    'raw',
    decode(env.VAPID_PUBLIC_KEY),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
  expect(
    await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      decode(sig),
      utf8(header + '.' + claims),
    ),
  ).toBe(true);
  expect(JSON.parse(new TextDecoder().decode(decode(claims))).aud).toBe(new URL(endpoint).origin);
  const day = new Date(date)
    .toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
    .replace(',', '');
  expect(await receive(init!.body as Uint8Array)).toEqual({
    title: 'Foxglove Links',
    body: day + ' · 8:10 AM, 8:20 AM · 4 players',
    url: cards[0].bookingUrl,
    tag: 'tracker-' + tracker.id,
  });
  await job();
  expect(network).toHaveBeenCalledTimes(1);
  await DB.prepare('DELETE FROM demo_openings WHERE time=?').bind('08:10').run();
  await DB.prepare('DELETE FROM availability_cache').run();
  await job();
  expect((await api('/trackers')).trackers[0].times).toEqual(['08:20']);
  await open();
  await job();
  expect(network).toHaveBeenCalledTimes(2);
  expect((await receive(network.mock.calls[1][1]!.body as Uint8Array)).body).toBe(
    day + ' · 8:10 AM · 4 players',
  );
  await api('/trackers/' + tracker.id, 'DELETE');
  expect(await DB.prepare('SELECT count(*) n FROM tracker_hits').first('n')).toBe(0);
});

it('upserts subscriptions, fans out, drops 404/410 devices and supports unsubscribe', async () => {
  await create();
  const network = vi.spyOn(globalThis, 'fetch').mockImplementation(
    async (target) =>
      new Response(null, {
        status: String(target).endsWith('/404') ? 404 : String(target).endsWith('/410') ? 410 : 201,
      }),
  );
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  for (const suffix of ['', '', '/404', '/410']) {
    await api('/push/subscribe', 'POST', { ...subscription, endpoint: endpoint + suffix });
  }
  expect(await api('/push/test', 'POST')).toEqual({ sent: 1 });
  expect(network).toHaveBeenCalledTimes(3);
  expect(await DB.prepare('SELECT count(*) n FROM push_subscriptions').first('n')).toBe(1);
  await api('/push/unsubscribe', 'POST', { endpoint });
  expect(await DB.prepare('SELECT count(*) n FROM push_subscriptions').first('n')).toBe(0);
});

it('shares a course fetch among windows and users, retaining only matching hits', async () => {
  await create();
  await favorite();
  await track();
  await api('/trackers', 'POST', { ...watch, from: '09:00' });
  await create();
  await favorite();
  await api('/trackers', 'POST', { ...watch, players: 2 });
  await open();
  await api('/dev/demo-open', 'POST', { courseId: 'foxglove', date, time: '09:10', spots: 2 });
  const spy = vi.spyOn(demo, 'getTeeTimes');
  await job();
  expect(spy).toHaveBeenCalledTimes(1);
  const { results } = await DB.prepare('SELECT time FROM tracker_hits ORDER BY tracker_id,time').all();
  expect(results).toEqual([{ time: '08:10' }, { time: '08:10' }, { time: '09:10' }]);
  expect((await api('/trackers')).trackers[0].times).toEqual(['08:10', '09:10']);
});

it('limits work per tick and advances to the oldest unchecked date', async () => {
  await create();
  await favorite();
  for (let i = 0; i < 7; i++) {
    const next = new Date(Date.parse(date) + i * 86400000).toISOString().slice(0, 10);
    await api('/trackers', 'POST', { ...watch, date: next });
  }
  const spy = vi.spyOn(demo, 'getTeeTimes');
  await job();
  expect(spy).toHaveBeenCalledTimes(6);
  expect((await api('/trackers')).trackers[6].lastCheckedAt).toBeNull();
  await job();
  expect(spy).toHaveBeenCalledTimes(7);
  expect((await api('/trackers')).trackers[6].lastCheckedAt).toBeTypeOf('number');
});

it('persists ZIP coordinates, limits distance, and returns an empty list far away', async () => {
  await create();
  const network = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ places: [{ latitude: '39.75', longitude: '-105' }] }))
    .mockResolvedValueOnce(Response.json({ places: [{ latitude: '40.75', longitude: '-74' }] }));
  const near = (await api(search.replace('radius=25', 'radius=10'))).courses;
  expect(near).toHaveLength(3);
  expect(near[0].id).toBe('juniper');
  expect(near[0].times[0].bookingUrl).toBe(near[0].bookingUrl);
  expect((await api(search)).courses).toHaveLength(4);
  expect(network).toHaveBeenCalledTimes(1);
  expect((await api(search.replace('80202', '10001'))).courses).toEqual([]);
});

it('hides demo courses, stale favorites and trackers outside DEV=1', async () => {
  await create();
  await favorite();
  await track();
  const prod = { ...env, DEV: undefined };
  await DB.prepare("INSERT INTO zip_cache VALUES('80202',39.75,-105)").run();
  expect((await api(search, 'GET', undefined, 200, prod)).courses).toEqual([]);
  expect((await api('/favorites', 'GET', undefined, 200, prod)).favorites).toEqual([]);
  expect((await api('/trackers', 'GET', undefined, 200, prod)).trackers).toEqual([]);
  await api('/favorites/foxglove', 'PUT', undefined, 404, prod);
  await api('/trackers', 'POST', watch, 404, prod);
  const spy = vi.spyOn(demo, 'getTeeTimes');
  await runTrackers(prod);
  expect(spy).not.toHaveBeenCalled();
});

it('bounds a cold Phoenix search and shares a single cache read and write batch', async () => {
  await create();
  await DB.prepare("INSERT INTO zip_cache VALUES ('85281',33.42,-111.94)").run();
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    if (String(url).includes('quick18.com') || String(url).includes('play18.com')) {
      return new Response(
        String(url).includes('searchmatrix')
          ? '<div id="searchMatrix">No tee times</div>'
          : 'window.teeTimeRows = [];',
      );
    }
    return Response.json([]);
  });
  const query = search.replace('80202', '85281').replace('radius=25', 'radius=50');
  const read = vi.spyOn(DB, 'prepare');
  const batch = vi.spyOn(DB, 'batch');
  const first = (await api(query)).courses;
  expect(first).toHaveLength(32);
  expect(first.filter((c: any) => c.status === 'ok')).toHaveLength(30);
  const farthest = first.at(-1);
  expect(farthest.status).toBe('skipped');
  expect(fetch.mock.calls.length).toBeLessThanOrEqual(24);
  expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(22);
  expect(read.mock.calls.filter(([sql]) => sql.includes('FROM availability_cache'))).toHaveLength(1);
  expect(batch).toHaveBeenCalledTimes(1);
  fetch.mockClear();
  await api(query);
  expect(fetch).not.toHaveBeenCalled();
  await api('/favorites/' + farthest.id, 'PUT');
  const next = (await api(query)).courses;
  expect(next[0]).toMatchObject({ id: farthest.id, status: 'ok', favorite: true });
  expect(next.filter((c: any) => c.status === 'skipped')).toHaveLength(2);
  expect(fetch).toHaveBeenCalledTimes(1);
  // Favoriting every course is safe even if the normal cutoff is exceeded.
  await DB.batch(
    first.map((c: any) =>
      DB.prepare('INSERT OR IGNORE INTO favorites SELECT id,? FROM users').bind(c.id),
    ),
  );
  expect((await api(query)).courses.every((c: any) => c.favorite && c.status === 'ok')).toBe(true);
});

it('shares a single Kenna request between cron trackers and a search', async () => {
  await create();
  for (const courseId of ['aguila-9', 'aguila-18']) {
    await api('/favorites/' + courseId, 'PUT');
    await api('/trackers', 'POST', { ...watch, courseId });
  }
  const network = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json([]));
  await job();
  expect(network).toHaveBeenCalledOnce();
  expect(String(network.mock.calls[0][0])).toMatch(/facilityIds=(4322,287|287,4322)$/);
  await availability(
    courses.find((c) => c.id === 'aguila-9')!,
    date,
    env,
  );
  expect(network).toHaveBeenCalledOnce();
});

it('passes an authenticated search and scheduled check through the local Durable Object', async () => {
  await create();
  const bound = { ...env, INVENTORY: (bindings as unknown as Env).INVENTORY };
  expect(bound.INVENTORY).toBeDefined();
  await DB.prepare("INSERT INTO zip_cache VALUES ('85281',33.42,-111.94)").run();
  // Warm every production entry so the RPC executes without any network.
  await DB.batch(
    courses
      .filter((c) => c.provider !== 'demo')
      .map((c) =>
        DB.prepare("INSERT INTO availability_cache VALUES(?,?,?,NULL,'[]')").bind(
          c.id,
          date,
          Date.now() + 60000,
        ),
      ),
  );
  const result = await api(search.replace('80202', '85281'), 'GET', undefined, 200, bound);
  expect(result.courses.length).toBeGreaterThan(20);
  expect(result.courses[0].status).toBe('ok');
  await api('/favorites/dobson', 'PUT');
  await api('/trackers', 'POST', { ...watch, courseId: 'dobson' });
  await worker.scheduled(createScheduledController(), bound);
  expect((await api('/trackers')).trackers[0].lastCheckedAt).toBeTypeOf('number');
});

it('splits large tracker device lists into bounded deliveries without losing recipients', async () => {
  await create();
  await favorite();
  await track();
  await open();
  const devices = Array.from({ length: 27 }, (_, i) => endpoint + '-' + i);
  await DB.batch(
    devices.map((url) =>
      DB.prepare('INSERT INTO push_subscriptions SELECT ?,id,?,? FROM users').bind(url, ua, auth),
    ),
  );
  const deliver = vi.fn(
    async (_user: number, _payload: unknown, list: { endpoint: string }[]) => list.length,
  );
  const inventory = { getByName: () => ({ deliver }) } as unknown as Env['INVENTORY'];
  await runTrackers({ ...env, INVENTORY: inventory });
  expect(deliver.mock.calls.map((call) => call[2].length)).toEqual([24, 3]);
  expect(deliver.mock.calls.flatMap((call) => call[2].map((d) => d.endpoint)).sort()).toEqual(
    devices.sort(),
  );
});

it('requests only the matching in-radius facilities', async () => {
  await create();
  await DB.prepare("INSERT INTO zip_cache VALUES ('85048',33.3,-112)").run();
  const network = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json([]));
  const query = search + '&near=85048&name=The+Lakes';
  expect((await api(query)).courses).toMatchObject([
    { id: 'ahwatukee-lakes', status: 'ok' },
    { id: 'greenfield', status: 'ok' },
  ]);
  const ids = network.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('facilityIds'));
  expect(ids.sort()).toEqual(['4481', '556']);
  expect((await api(query + '&radius=10')).courses).toMatchObject([{ id: 'ahwatukee-lakes' }]);
});

it('averages finite city coordinates and shares the normalized cache key', async () => {
  await create();
  const network = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      places: [
        { latitude: '32', longitude: '-110' },
        { latitude: '34', longitude: '-112' },
        { latitude: 'bad', longitude: '-115' },
      ],
    }),
  );
  for (const near of ['Paradise++Valley', 'Paradise+Valley,+AZ', 'paradise+valley+az'])
    await api(search + '&name=xyz&near=' + near);
  expect(network).toHaveBeenCalledOnce();
  expect(network.mock.calls[0][0]).toBe('https://api.zippopotam.us/us/az/paradise%20valley');
  expect(
    await DB.prepare("SELECT lat,lon FROM zip_cache WHERE zip='az/paradise valley'").first(),
  ).toEqual({ lat: 33, lon: -111 });
});

it('rejects invalid places, long names and unknown cities', async () => {
  await create();
  const network = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ places: [] }));
  for (const field of ['near=1234', 'near=bad!', 'near=', 'name=' + 'x'.repeat(61)])
    expect((await api(search + '&' + field, 'GET', undefined, 400)).error.code).toBe('invalid_input');
  expect(network).not.toHaveBeenCalled();
  for (const city of ['Unknown,+CO', 'Missing'])
    expect((await api(search + '&near=' + city, 'GET', undefined, 404)).error.code).toBe(
      'unknown_place',
    );
  expect(network.mock.calls[0][0]).toBe('https://api.zippopotam.us/us/co/unknown');
});
