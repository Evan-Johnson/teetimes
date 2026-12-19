import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

// Simulate the service-worker event boundary. Fail installation if the list of
// precached URLs does not resolve to files in this checkout.
const scope = 'https://local.example/teetimes/';
const root = fileURLToPath(new URL('../../', import.meta.url));
const events = new Map();
const entries = new Map();
let offline = false;
let notification;
let opened;
let focused = false;
const cache = {
  async addAll(urls) {
    for (const url of urls) {
      assert.ok(url.startsWith(scope));
      entries.set(url, new Response(await readFile(root + (url.slice(scope.length) || 'index.html'))));
    }
  },
  async match(url) {
    return entries.get(url)?.clone();
  },
  async put(url, response) {
    entries.set(url, response);
  },
};
const self = {
  addEventListener: (name, listener) => events.set(name, listener),
  registration: {
    scope,
    showNotification: async (title, options) => {
      notification = { title, ...options };
    },
  },
  skipWaiting: async () => {},
  clients: {
    matchAll: async () => [
      {
        url: scope,
        focus: () => {
          focused = true;
        },
      },
    ],
    openWindow: async (url) => {
      opened = url;
    },
  },
};
runInNewContext(await readFile(root + 'sw.js', 'utf8'), {
  self,
  URL,
  Response,
  caches: {
    open: async (name) => {
      assert.ok(name.includes('/teetimes/'));
      return cache;
    },
  },
  fetch: async () => {
    if (offline) throw new Error('offline');
    return new Response('new shell');
  },
});
function dispatch(name, event = {}) {
  let task;
  const respond = (promise) => {
    task = promise;
  };
  events.get(name)({ ...event, waitUntil: respond, respondWith: respond });
  return task;
}
await dispatch('install');
const get = (path) => dispatch('fetch', { request: new Request(scope + path) });
assert.equal(get('api/search'), undefined);
offline = true;
assert.match(await (await get('')).text(), /Tee Times/);
offline = false;
assert.equal(await (await get('')).text(), 'new shell');
offline = true;
assert.equal(await (await get('')).text(), 'new shell');
await dispatch('push');
assert.equal(notification.title, 'Tee Times');
const click = () => dispatch('notificationclick', { notification: { ...notification, close() {} } });
await click();
assert.equal(focused, true);
const payload = {
  title: 'Course',
  body: '8:10 AM',
  url: 'https://example.com/#course',
  tag: 'tracker-1',
};
await dispatch('push', { data: { json: () => payload } });
assert.equal(notification.body, payload.body);
await click();
assert.equal(opened, payload.url);
console.log(
  'Passed subpath precache, network-first refresh, offline fallback, API bypass, notification display and click routing.',
);
