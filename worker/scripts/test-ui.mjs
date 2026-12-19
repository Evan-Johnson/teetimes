// Simulate a GitHub Pages visit without contacting the deployed API.
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { window } = new JSDOM(readFileSync(new URL('../../index.html', import.meta.url), 'utf8'), {
  url: 'https://example.com/teetimes/',
});
for (const k of [
  'window',
  'document',
  'location',
  'navigator',
  'Node',
  'Option',
  'localStorage',
  'FormData',
  'history',
])
  Object.defineProperty(globalThis, k, { value: window[k], configurable: true });
globalThis.matchMedia = () => ({ matches: false });
window.HTMLDialogElement.prototype.close = function () {};
window.scrollTo = () => {};
const { save, read } = await import('../../js/store.js');
save('profile', { token: 'local' });
globalThis.fetch = async () =>
  Response.json({
    courses: [
      { name: 'No result', status: 'skipped', times: [] },
      {
        name: 'No price',
        status: 'ok',
        bookingUrl: 'https://example.com/',
        times: [
          { time: '10:00', spots: 4, price: 0 },
          { time: '11:00', spots: 2 },
        ],
      },
    ],
  });
await import('../../js/app.js');
const zip = document.querySelector('[name=zip]');
assert.equal(zip.value, '');
assert.doesNotMatch(document.body.textContent, /Demo|Denver|80202/);
zip.value = '85281';
document.querySelector('form').requestSubmit();
await new Promise((resolve) => setImmediate(resolve));
assert.match(document.body.textContent, /Not checked - narrow your radius/);
assert.doesNotMatch(document.body.textContent, /\$0/);
assert.equal(document.querySelectorAll('.slot').length, 2);
assert.equal(read('query').zip, '85281');
console.log(
  'Passed production DOM check for blank ZIP, remembered values, demo copy, unchecked status and absent prices.',
);
