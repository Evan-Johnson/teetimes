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
let params;
globalThis.fetch = async (url) => {
  params = new URL(url).searchParams;
  if (params.has('name')) return Response.json({ courses: [] });
  return Response.json({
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
};
await import('../../js/app.js');
const near = document.querySelector('[name=near]');
assert.equal(near.value, '');
assert.doesNotMatch(document.body.textContent, /Demo|Denver|80202/);
near.value = '85281';
document.querySelector('form').requestSubmit();
await new Promise((resolve) => setImmediate(resolve));
assert.match(document.body.textContent, /Not checked - narrow your radius/);
assert.doesNotMatch(document.body.textContent, /\$0/);
assert.equal(document.querySelectorAll('.slot').length, 2);
assert.equal(read('query').near, '85281');
assert.equal(params.get('near'), '85281');
assert.equal(params.has('name'), false);
const course = document.querySelector('[name=name]');
assert.equal(course.required, false);
course.value = ' The Lakes ';
near.value = 'Phoenix';
document.querySelector('form').requestSubmit();
await new Promise((resolve) => setImmediate(resolve));
assert.equal(params.get('name'), 'The Lakes');
assert.equal(read('query').name, 'The Lakes');
assert.equal(
  document.querySelector('.results').textContent,
  'No courses matching “The Lakes” within 25 miles. Try a wider radius or a different name.',
);
console.log('Passed production search form, course filter, empty state and result card checks.');
