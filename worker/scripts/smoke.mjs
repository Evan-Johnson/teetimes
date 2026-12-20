// Exercise the actual DOM handlers against the local servers.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { API_BASE } from '../../js/config.js';

assert.equal(API_BASE, 'http://localhost:8787/api', 'Only run against local Wrangler');
const url = 'http://localhost:8080/teetimes/';
const html = await fetch(url).then((r) => r.text());
const { window } = new JSDOM(html, { url });
for (const k of [
  'window',
  'document',
  'navigator',
  'Node',
  'location',
  'history',
  'localStorage',
  'FormData',
  'Option',
]) {
  Object.defineProperty(globalThis, k, { configurable: true, value: window[k] });
}
globalThis.matchMedia = () => ({ matches: false });
window.scrollTo = () => {};
window.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
window.HTMLDialogElement.prototype.close = function () {
  this.open = false;
};

const $ = (selector) => document.querySelector(selector);
async function until(condition) {
  for (let i = 0; i < 240; i++) {
    if (condition()) return;
    await delay(50);
  }
  throw new Error(
    'Timed out waiting for ' + condition + ' ' + ($('.error')?.textContent || $('#notice').textContent),
  );
}
await import('../../js/app.js');
$('[name=name]').value = 'Demo tester';
$('[name=invite]').value = process.env.INVITE_CODE || 'local-golf';
$('form').requestSubmit();
await until(() => $('[name=near]'));
assert.equal($('[name=near]').value, '80202');
assert.equal($('[name=radius]').value, '25');
assert.equal(new Date($('[name=date]').value).getUTCDay(), 6);
let date;
for (let day = 40; day <= 59; day++) {
  date = new Date(Date.now() + day * 86400000).toISOString().slice(0, 10);
  $('[name=date]').value = date;
  $('form').requestSubmit();
  await until(() => document.querySelectorAll('article').length === 4 && !$('.filters button').disabled);
  if (!$('[aria-label="Favorite Foxglove Links"]').closest('article').querySelector('.slot')) break;
}
assert.equal($('.slot').target, '_blank');
$('[aria-label="Favorite Foxglove Links"]').click();
await until(() => $('article button.secondary'));
assert.equal($('article h3').textContent, 'Foxglove Links');
$('article button.secondary').click();
await until(() => $('dialog').open);
assert.match($('#question').textContent, /opening alerts/);
$('dialog .plain').click();
assert.match($('article').textContent, /Tracking/);
$('a[href="#trackers"]').click();
await until(() => $('.matches'));
assert.equal($('.matches').textContent, 'No times found');

const session = (await import('../../js/store.js')).read('profile');
const response = await fetch(API_BASE + '/dev/demo-open', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + session.token },
  body: JSON.stringify({ courseId: 'foxglove', date, time: '08:10', spots: 4 }),
});
assert.equal(response.status, 200);
const run = await fetch('http://localhost:8787/cdn-cgi/handler/scheduled');
assert.equal(run.status, 200);
$('a[href="#trackers"]').click();
await until(() => $('.matches')?.textContent === '8:10 AM');
$('a[href="#settings"]').click();
await until(() => $('[name=name]'));
assert.equal($('[name=name]').value, 'Demo tester');
assert.equal($('code').textContent, session.syncCode);
$('a[href="#search"]').click();
await until(() => $('article .slot'));
assert.equal($('article h3').textContent, 'Foxglove Links');
assert.equal($('article .slot strong').textContent, '8:10 AM');
$('a[href="#trackers"]').click();
await until(() => $('.matches'));
$('article .square').click();
$('dialog .danger').click();
await until(() => $('.blank'));
console.log(
  'Passed local profile → search → favorite → tracker prompt → demo opening → cron → trackers → settings → search.',
);
window.close();
