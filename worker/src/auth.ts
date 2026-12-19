import { ApiError, check, type Env } from './common';
import { encode, utf8 } from './push';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const digest = (value: string) => crypto.subtle.digest('SHA-256', utf8(value));
const hash = async (value: string) => encode(new Uint8Array(await digest(value)));

export async function json(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  check(body && typeof body === 'object' && !Array.isArray(body), 'Expected a JSON object.');
  return body as Record<string, unknown>;
}
export function profileName(value: unknown) {
  check(
    typeof value === 'string' && value.trim().length && value.trim().length <= 60,
    'Enter a name of 1–60 characters.',
  );
  return value.trim();
}
export async function profile(request: Request, env: Env, restore: boolean) {
  const db = env.DB;
  const now = Date.now();
  const counter = await db
    .prepare(
      `INSERT INTO rate_limits VALUES(?,?,1)
    ON CONFLICT(ip) DO UPDATE SET attempts=CASE WHEN resets<=? THEN 1 ELSE attempts+1 END,
      resets=CASE WHEN resets<=? THEN excluded.resets ELSE resets END RETURNING attempts`,
    )
    .bind(request.headers.get('CF-Connecting-IP') || 'local', now + 3600000, now, now)
    .first<number>('attempts');
  if (counter! > 10) throw new ApiError(429, 'rate_limited', 'Too many attempts. Try again in an hour.');

  const data = await json(request);
  const token = encode(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await hash(token);
  if (restore) {
    check(typeof data.syncCode === 'string', 'Enter your sync code.');
    const code = data.syncCode.toUpperCase().replace(/[\s-]/g, '');
    const result = await db
      .prepare('INSERT INTO tokens SELECT ?,id FROM users WHERE sync_hash=?')
      .bind(tokenHash, await hash(code))
      .run();
    if (!result.meta.changes) throw new ApiError(401, 'invalid_sync', 'Invalid sync code.');
    return { token };
  }
  if (
    !env.INVITE_CODE ||
    typeof data.invite !== 'string' ||
    !crypto.subtle.timingSafeEqual(await digest(data.invite), await digest(env.INVITE_CODE))
  ) {
    throw new ApiError(403, 'invalid_invite', 'Invalid invite code.');
  }
  const code = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => alphabet[b % 32]).join('');
  const syncHash = await hash(code);
  await db.batch([
    db.prepare('INSERT INTO users(name,sync_hash) VALUES(?,?)').bind(profileName(data.name), syncHash),
    db.prepare('INSERT INTO tokens SELECT ?,id FROM users WHERE sync_hash=?').bind(tokenHash, syncHash),
  ]);
  return { token, syncCode: code.match(/.{4}/g)!.join('-') };
}

export async function authenticate(request: Request, db: D1Database) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([\w-]{43})$/i)?.[1];
  const user =
    token &&
    (await db
      .prepare('SELECT user_id FROM tokens WHERE token_hash=?')
      .bind(await hash(token))
      .first<number>('user_id'));
  if (!user) throw new ApiError(401, 'unauthorized', 'Restore your profile with your sync code.');
  return user;
}
