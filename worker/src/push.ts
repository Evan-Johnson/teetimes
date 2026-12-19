import { check, type Env } from './common';

export const utf8 = (s: string) => new TextEncoder().encode(s);
export const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export const decode = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
};
const subtle = crypto.subtle;
const ecdh = { name: 'ECDH', namedCurve: 'P-256' };

export function keyJwk(raw: Uint8Array, d: string): JsonWebKey {
  return { kty: 'EC', crv: 'P-256', x: encode(raw.slice(1, 33)), y: encode(raw.slice(33)), d };
}
async function hkdf(secret: ArrayBuffer, salt: Uint8Array, info: Uint8Array, length: number) {
  const key = await subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8);
}
export interface Device {
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface Payload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export async function device(input: Record<string, unknown>): Promise<Device> {
  const { endpoint, keys } = input;
  check(
    typeof endpoint === 'string' && endpoint.length <= 2048 && URL.canParse(endpoint),
    'Invalid endpoint.',
  );
  const url = new URL(endpoint);
  check(
    url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.hash &&
      !url.port &&
      /^(fcm\.googleapis\.com|(?:[\w-]+\.)*push\.apple\.com|(?:[\w-]+\.)*push\.services\.mozilla\.com|(?:[\w-]+\.)*notify\.windows\.com)$/.test(
        url.hostname,
      ),
    'Unsupported push service.',
  );
  const { auth, p256dh } = (keys ?? {}) as Record<string, unknown>;
  check(
    typeof auth === 'string' &&
      /^[\w-]{22}$/.test(auth) &&
      typeof p256dh === 'string' &&
      /^[\w-]{87}$/.test(p256dh),
    'Invalid subscription keys.',
  );
  try {
    await subtle.importKey('raw', decode(p256dh), ecdh, false, []);
  } catch {
    check(false, 'Invalid device key.');
  }
  return { endpoint, auth, p256dh };
}

// RFC 8291, one final aes128gcm record. Only vector tests supply fixed material.
export async function encrypt(
  plaintext: Uint8Array,
  keys: Pick<Device, 'auth' | 'p256dh'>,
  fixed?: { salt: Uint8Array; pub: Uint8Array; privateKey: CryptoKey },
) {
  if (plaintext.length > 3993) throw new Error('Push payload exceeds 4096 bytes');
  const ua = decode(keys.p256dh);
  const recipient = await subtle.importKey('raw', ua, ecdh, false, []);
  if (!fixed) {
    const pair = (await subtle.generateKey(ecdh, true, ['deriveBits'])) as CryptoKeyPair;
    const pub = new Uint8Array((await subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
    fixed = { pub, privateKey: pair.privateKey, salt: crypto.getRandomValues(new Uint8Array(16)) };
  }
  const { pub, privateKey, salt } = fixed;
  const agreement = { name: 'ECDH', public: recipient };
  const shared = await subtle.deriveBits(agreement, privateKey, 256);
  const ikm = await hkdf(shared, decode(keys.auth), concat(utf8('WebPush: info\0'), ua, pub), 32);
  const cek = await hkdf(ikm, salt, utf8('Content-Encoding: aes128gcm\0'), 16);
  const iv = await hkdf(ikm, salt, utf8('Content-Encoding: nonce\0'), 12);
  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    concat(plaintext, Uint8Array.of(2)),
  );
  return concat(salt, Uint8Array.of(0, 0, 16, 0, 65), pub, new Uint8Array(encrypted));
}

async function authorization(endpoint: string, env: Env) {
  const pub = env.VAPID_PUBLIC_KEY;
  const key = await subtle.importKey(
    'jwk',
    keyJwk(decode(pub), env.VAPID_PRIVATE_KEY),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 43200,
    sub: env.VAPID_SUBJECT,
  };
  const input = encode(utf8('{"typ":"JWT","alg":"ES256"}')) + '.' + encode(utf8(JSON.stringify(claims)));
  const sig = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(input));
  return 'vapid t=' + input + '.' + encode(new Uint8Array(sig)) + ', k=' + pub;
}

export async function notify(env: Env, user: number, payload: Payload, target?: string) {
  const { results } = await env.DB.prepare(
    `SELECT endpoint,p256dh,auth FROM push_subscriptions
    WHERE user_id=? AND (? IS NULL OR endpoint=?)`,
  )
    .bind(user, target ?? null, target ?? null)
    .all<Device>();
  // Keep up to four devices per tracker inline. Larger fan-outs run in
  // bounded, independent invocations, without dropping devices or hits.
  if (env.INVENTORY && results.length > 4) {
    let sent = 0;
    for (let i = 0; i < results.length; i += 24) {
      const stub = env.INVENTORY.getByName('push-' + user);
      sent += await stub.deliver(user, payload, results.slice(i, i + 24));
    }
    return sent;
  }
  return deliver(env, user, payload, results);
}

export async function deliver(env: Env, user: number, payload: Payload, devices: Device[]) {
  const stale: D1PreparedStatement[] = [];
  let sent = 0;
  for (let i = 0; i < devices.length; i += 6) {
    const attempts = await Promise.allSettled(
      devices.slice(i, i + 6).map(async (d) => {
        const body = await encrypt(utf8(JSON.stringify(payload)), d);
        const response = await fetch(d.endpoint, {
          method: 'POST',
          redirect: 'manual',
          body,
          signal: AbortSignal.timeout(8000),
          headers: {
            Authorization: await authorization(d.endpoint, env),
            TTL: '3600',
            Urgency: 'high',
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
          },
        });
        await response.body?.cancel();
        if ([404, 410].includes(response.status)) {
          stale.push(
            env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?').bind(
              d.endpoint,
              user,
            ),
          );
        }
        if (!response.ok) throw new Error('Push service status ' + response.status);
      }),
    );
    for (const result of attempts) {
      if (result.status === 'rejected') console.warn('Push failed', result.reason?.message);
    }
    sent += attempts.filter((r) => r.status === 'fulfilled').length;
  }
  if (stale.length) await env.DB.batch(stale);
  return sent;
}
