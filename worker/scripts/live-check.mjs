// Manual public-inventory smoke test, independent of D1 and Wrangler.
import { phoenix } from '../src/courses.ts';
import { teeitup } from '../src/connectors/teeitup.ts';
import { foreup } from '../src/connectors/foreup.ts';
import { quick18 } from '../src/connectors/quick18.ts';

const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Phoenix' }).format(
  Date.now() + 5 * 86400000,
);
console.log('Phoenix date', date);
for (const [provider, id] of [
  [teeitup, 'dobson'],
  [foreup, 'painted-mountain'],
  [quick18, 'papago'],
]) {
  const course = phoenix.find((c) => c.id === id);
  try {
    const slots = await provider.getTeeTimes(course, date);
    console.log(provider.id, course.name, new Set(slots.map((t) => t.time)).size, 'times');
  } catch (error) {
    console.error(provider.id, course.name, error.message, error.cause?.message ?? '');
    process.exitCode = 1;
  }
}
console.log('chronogolf skipped (Cloudflare HTTP 403 during initial live check)');
