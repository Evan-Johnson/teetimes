import { api } from './api.js';
import { read, save } from './store.js';
import * as push from './push.js';

const local = ['localhost', '127.0.0.1'].includes(location.hostname);
if (local) document.querySelector('header').append(el('span', '', 'Demo'));

const main = document.querySelector('main');
const nav = document.querySelector('nav');
const notice = document.querySelector('#notice');
const dialog = document.querySelector('dialog');
let profile = read('profile');
let noticeTimer;
let lastSearch;
let page;

function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const child of children) {
    if (child instanceof Node) node.append(child);
    else if (child != null) node.append(document.createTextNode(String(child)));
  }
  return node;
}
const paths = {
  Search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6',
  Trackers: 'M5 10a7 7 0 0 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7M10 21h4',
  Settings:
    'M4 7h4m5 0h7M4 17h8m5 0h3M13 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0m4 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0',
  Star: 'M12 2l3 6.5 7 .9-5 5 1.3 7-6.3-3.5-6.3 3.5L7 14.4l-5-5 7-.9Z',
  Arrow: 'M4 12h16m-6-6 6 6-6 6',
  Trash: 'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', paths[name]);
  svg.append(p);
  return svg;
}
function button(label, cls, tap) {
  const node = el('button', cls, label);
  node.type = tap ? 'button' : 'submit';
  if (tap) node.onclick = tap;
  return node;
}
function field(form, title, name, type, value, options = {}) {
  const input = Array.isArray(type) ? el('select') : el('input');
  if (Array.isArray(type)) {
    for (const n of type) input.add(new Option(n + (name === 'radius' ? ' mi' : ''), n));
  } else input.type = type;
  Object.assign(input, { name, required: true, value, ...options });
  form.append(el('label', '', title, input));
  return input;
}
function message(text) {
  clearTimeout(noticeTimer);
  notice.textContent = text;
  notice.hidden = false;
  noticeTimer = setTimeout(() => {
    notice.hidden = true;
  }, 5200);
}
function status(text, error = false) {
  const node = el('p', error ? 'error' : 'muted', text);
  node.setAttribute('role', error ? 'alert' : 'status');
  return node;
}
async function pending(control, task, output) {
  if (control.disabled) return;
  control.disabled = true;
  control.setAttribute('aria-busy', 'true');
  if (output) output.replaceChildren();
  try {
    await task();
  } catch (error) {
    if (output?.isConnected) output.replaceChildren(status(error.message, true));
    else message(error.message);
  } finally {
    control.disabled = false;
    control.removeAttribute('aria-busy');
  }
}
function promptAction(title, description, action, task, danger = false) {
  const heading = el('h2', '', title);
  heading.id = 'question';
  const feedback = el('div');
  const cancel = button(danger ? 'Cancel' : 'Later', 'plain', () => dialog.close());
  const confirm = button(action, danger ? 'danger' : 'primary', () =>
    pending(
      confirm,
      async () => {
        cancel.disabled = true;
        try {
          await task();
          dialog.close();
        } finally {
          cancel.disabled = false;
        }
      },
      feedback,
    ),
  );
  dialog.replaceChildren(heading, el('p', 'muted', description), feedback, confirm, cancel);
  dialog.showModal();
}

function welcome(restore = false) {
  nav.hidden = true;
  document.body.classList.add('welcome');
  const form = el(
    'form',
    'intro',
    el('h1', '', restore ? 'Restore profile' : 'Create profile'),
    el(
      'p',
      'muted',
      restore
        ? 'Enter the sync code from Settings on your other device.'
        : 'Save your favorite courses and get alerts when tee times open up.',
    ),
  );
  if (restore)
    field(form, 'Sync code', 'syncCode', 'text', '', {
      placeholder: 'XXXX-XXXX-XXXX-XXXX',
      autoCapitalize: 'characters',
      autocomplete: 'off',
    });
  else {
    field(form, 'Name', 'name', 'text', '', {
      placeholder: 'Your name',
      maxLength: 60,
      autocomplete: 'given-name',
    });
    field(form, 'Invite code', 'invite', 'password', '', {
      placeholder: 'Enter your invite code',
      autocomplete: 'off',
    });
  }
  const submit = button(restore ? 'Restore profile' : 'Create profile', 'primary');
  submit.append(icon('Arrow'));
  const feedback = el('div');
  form.append(
    feedback,
    submit,
    button(restore ? 'Create a new profile' : 'I have a sync code', 'plain', () => welcome(!restore)),
  );
  form.onsubmit = (event) => {
    event.preventDefault();
    pending(
      submit,
      async () => {
        const data = Object.fromEntries(new FormData(form));
        const result = await api(restore ? '/profiles/restore' : '/profiles', 'POST', data);
        const raw = result.syncCode || data.syncCode;
        const syncCode = raw.toUpperCase().replace(/[\s-]/g, '').match(/.{4}/g).join('-');
        save('profile', { token: result.token, syncCode });
        profile = read('profile');
        history.replaceState(null, '', '#search');
        route();
      },
      feedback,
    );
  };
  main.replaceChildren(el('section', 'panel splash', el('div', 'landscape'), form));
}

// Plain dates keep the chosen day independent of the device's UTC offset.
const dayAt = (date, delta) => new Date(Date.parse(date) + delta * 86400000).toISOString().slice(0, 10);
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Phoenix' }).format(new Date());
function defaults() {
  const now = today();
  const saturday = dayAt(now, 6 - new Date(now).getUTCDay() || 7);
  const values = read('query', {
    near: local ? '80202' : '',
    from: '08:00',
    to: '12:00',
    players: 2,
    radius: 25,
  });
  if (!values.date || values.date < now) values.date = saturday;
  return values;
}
function clock(value) {
  const h = Number(value.slice(0, 2));
  return (h % 12 || 12) + value.slice(2) + (h < 12 ? ' AM' : ' PM');
}
function day(date) {
  return new Date(date).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}
const players = (n) => n + (Number(n) === 1 ? ' player' : ' players');
const details = (w) => clock(w.from) + ' – ' + clock(w.to) + ' · ' + players(w.players);

function search() {
  const q = defaults();
  const form = el('form', 'panel filters');
  const near = field(form, 'City or ZIP', 'near', 'text', q.near ?? q.zip ?? '', {
    maxLength: 50,
    placeholder: 'Phoenix or 85048',
    autocomplete: 'off',
  });
  field(form, 'Course name', 'name', 'search', q.name ?? '', {
    required: false,
    maxLength: 60,
    placeholder: 'Any course',
    autocomplete: 'off',
    enterKeyHint: 'search',
  });
  field(form, 'Radius', 'radius', [10, 25, 50], q.radius);
  field(form, 'Date', 'date', 'date', q.date, { min: today(), max: dayAt(today(), 60) });
  field(form, 'Players', 'players', [1, 2, 3, 4], q.players);
  const from = field(form, 'Earliest', 'from', 'time', q.from, { step: 600 });
  const to = field(form, 'Latest', 'to', 'time', q.to, { step: 600 });
  const submit = button('Find tee times', 'primary');
  submit.prepend(icon('Search'));
  form.append(submit);
  const results = el('section', 'results');
  const summary = el(
    'p',
    'hint',
    (local ? 'Demo courses are near Denver, CO (80202). ' : '') + 'Times are local to the course.',
  );
  page.append(el('h1', '', 'Search'), form, summary, results);
  form.oninput = () => {
    to.setCustomValidity('');
    results.replaceChildren();
    lastSearch = null;
    summary.hidden = false;
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (from.value >= to.value) {
      to.setCustomValidity('Latest time must be after earliest time.');
      to.reportValidity();
      return;
    }
    const params = new URLSearchParams(new FormData(form));
    const snapshot = String(params);
    const name = params.get('name').trim();
    if (name) params.set('name', name);
    else params.delete('name');
    const query = Object.fromEntries(params);
    const w = { ...query, players: Number(query.players) };
    const render = (cards) => {
      if (!cards.length) {
        results.replaceChildren(
          status(
            name
              ? `No courses matching “${name}” within ${query.radius} miles. Try a wider radius or a different name.`
              : 'No courses in this radius. Try a wider radius or another city or ZIP code.',
          ),
        );
        return;
      }
      cards.sort(
        (a, b) =>
          Number(b.favorite) - Number(a.favorite) ||
          Number(!!b.times.length) - Number(!!a.times.length) ||
          a.distanceMi - b.distanceMi,
      );
      const title = cards.length + (cards.length === 1 ? ' course' : ' courses');
      results.replaceChildren(
        el('h2', '', title),
        el('p', 'muted', day(w.date) + ' · ' + details(w)),
        ...cards.map((c) => courseCard(c, w, () => render(cards))),
      );
    };
    pending(
      submit,
      async () => {
        save('query', query);
        results.replaceChildren(status('Checking nearby courses…'));
        const { courses } = await api('/search?' + params);
        if (String(new URLSearchParams(new FormData(form))) !== snapshot) return;
        lastSearch = query;
        summary.hidden = true;
        render(courses);
        if (near.isConnected && document.activeElement === submit)
          results.scrollIntoView({ block: 'start' });
      },
      results,
    );
  };
  if (lastSearch && q.date === lastSearch.date) form.requestSubmit();
}

function courseCard(course, w, refresh) {
  const c = course;
  const favorite = button(icon('Star'), 'square' + (c.favorite ? ' gold' : ''), () => {
    const change = async () => {
      await api('/favorites/' + c.id, c.favorite ? 'DELETE' : 'PUT');
      c.favorite = !c.favorite;
      if (!c.favorite) c.tracking = false;
      refresh();
    };
    if (c.favorite)
      promptAction(
        'Remove ' + c.name + '?',
        'This also deletes all your trackers for this course.',
        'Remove favorite',
        change,
        true,
      );
    else pending(favorite, change);
  });
  favorite.setAttribute('aria-label', 'Favorite ' + c.name);
  favorite.setAttribute('aria-pressed', String(c.favorite));
  const card = el(
    'article',
    'panel card',
    el(
      'div',
      'row',
      el('div', '', el('h3', '', c.name), el('p', 'meta', c.city + ' · ' + c.distanceMi + ' mi')),
      favorite,
    ),
  );
  if (c.status === 'skipped') card.append(status('Not checked - narrow your radius'));
  else if (c.status === 'error') card.append(status("Couldn't check this course", true));
  else if (c.times.length) {
    const grid = el('div', 'slots');
    for (const time of c.times) {
      const meta = [
        time.price > 0 && '$' + (Number.isInteger(time.price) ? time.price : time.price.toFixed(2)),
        time.holes && time.holes + ' holes',
        time.spots + ' open',
      ].filter(Boolean);
      const slot = el(
        'a',
        'slot',
        el('strong', '', clock(time.time)),
        el('small', '', meta.join(' · ')),
      );
      const url = new URL(time.bookingUrl || c.bookingUrl);
      if (url.protocol === 'https:')
        Object.assign(slot, { href: url.href, target: '_blank', rel: 'noopener noreferrer' });
      grid.append(slot);
    }
    card.append(grid);
  } else {
    card.append(el('p', 'empty', 'No times in this window'));
    if (!c.favorite) card.append(el('p', 'meta', 'Favorite this course to track it'));
    else {
      const spec = { courseId: c.id, date: w.date, from: w.from, to: w.to, players: w.players };
      const toggle = button(c.tracking ? 'Undo' : 'Track this slot', 'secondary', () =>
        pending(toggle, async () => {
          if (c.tracking) {
            const { trackers } = await api('/trackers');
            const found = trackers.find((t) => Object.entries(spec).every(([k, v]) => t[k] === v));
            if (found) await api('/trackers/' + found.id, 'DELETE');
            c.tracking = false;
            refresh();
            return;
          }
          await api('/trackers', 'POST', spec);
          c.tracking = true;
          refresh();
          const prompted = 'prompted-' + profile.syncCode;
          if (!read(prompted) && !(await push.current())) {
            save(prompted, true);
            promptAction(
              'Get opening alerts?',
              push.supported
                ? 'Turn on notifications for this device to hear when a matching tee time opens.'
                : 'Push requires a supported browser. On iPhone, use Share → Add to Home Screen, then open the app and turn on notifications in Settings.',
              push.supported ? 'Turn on notifications' : 'Got it',
              async () => {
                if (push.supported) {
                  await push.enable();
                  message('Notifications enabled.');
                }
              },
            );
          }
        }),
      );
      card.append(c.tracking ? el('div', 'row tracking', '✓ Tracking', toggle) : toggle);
    }
  }
  return card;
}

async function trackers(container) {
  container.append(el('h1', '', 'Trackers'));
  const body = el('div', '', status('Loading trackers…'));
  container.append(body);
  try {
    const { trackers: rows } = await api('/trackers');
    const active = rows.filter((t) => !t.expiredAt);
    const past = rows.filter((t) => t.expiredAt).reverse();
    body.replaceChildren();
    if (!active.length)
      body.append(
        el(
          'section',
          'panel blank',
          icon('Trackers'),
          el('h2', '', 'No active trackers'),
          el('p', 'muted', 'Favorite a course with no matching times, then tap “Track this slot”.'),
          button('Search courses', 'secondary', () => (location.hash = 'search')),
        ),
      );
    for (const group of [active, past]) {
      if (group === past && past.length) body.append(el('h2', 'past', 'Past'));
      for (const t of group) {
        const remove = button(icon('Trash'), 'square', () =>
          promptAction(
            'Delete tracker?',
            t.name + ' · ' + day(t.date) + ' · ' + details(t),
            'Delete tracker',
            async () => {
              await api('/trackers/' + t.id, 'DELETE');
              route();
            },
            true,
          ),
        );
        remove.setAttribute('aria-label', 'Delete tracker for ' + t.name);
        const checked = t.lastCheckedAt
          ? 'Last checked ' +
            new Date(t.lastCheckedAt).toLocaleString('en-US', {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
              hour12: true,
              timeZone: t.tz,
              timeZoneName: 'short',
            })
          : 'Not checked yet';
        const card = el(
          'article',
          'panel card' + (t.expiredAt ? ' expired' : ''),
          el('div', 'row', el('div', '', el('h3', '', t.name), el('p', 'meta', day(t.date))), remove),
          el('p', '', details(t)),
          el('p', 'matches', t.times.length ? t.times.map(clock).join(' · ') : 'No times found'),
          el('small', 'meta', checked),
        );
        if (t.status === 'failing')
          card.append(status('Repeated course check failures. We’ll keep trying.', true));
        body.append(card);
      }
    }
  } catch (error) {
    body.replaceChildren(status(error.message, true), button('Retry', 'secondary', route));
  }
}

async function settings(container) {
  const account = el('section', 'panel card', status('Loading profile…'));
  const copy = button('Copy', 'secondary', () =>
    pending(copy, async () => {
      await navigator.clipboard.writeText(profile.syncCode);
      message('Sync code copied.');
    }),
  );
  const sync = el(
    'section',
    'panel card',
    el('h2', '', 'Sync code'),
    el('p', 'muted', 'Keep this private. It gives access to your profile on another device.'),
    el('div', 'row', el('code', '', profile.syncCode), copy),
  );
  const notifications = el('section', 'panel card', el('h2', '', 'Notifications'));
  container.append(el('h1', '', 'Settings'), account, sync, notifications);
  if (!push.installed)
    container.append(
      el(
        'section',
        'panel card',
        el('h2', '', 'Install Tee Times'),
        el(
          'p',
          'muted',
          'On iPhone, tap Share → Add to Home Screen. Push notifications only work when you open the installed app.',
        ),
        el('p', 'muted', 'On Android, choose Install app or Add to Home screen from the browser menu.'),
      ),
    );
  notificationControls(notifications);
  try {
    const { name } = await api('/me');
    const form = el('form', 'row');
    const input = field(form, 'Profile name', 'name', 'text', name, { maxLength: 60 });
    const submit = button('Save', 'secondary');
    form.append(submit);
    form.onsubmit = (event) => {
      event.preventDefault();
      pending(submit, async () => {
        const result = await api('/me', 'PATCH', { name: input.value });
        input.value = result.name;
        message('Name saved.');
      });
    };
    account.replaceChildren(form);
  } catch (error) {
    account.replaceChildren(status(error.message, true), button('Retry', 'secondary', route));
  }
}
async function notificationControls(section) {
  if (!push.supported) {
    section.append(
      status('Notifications are unavailable in this browser. On iPhone, first install the app.'),
    );
    return;
  }
  const controls = el('div', '', status('Checking this device…'));
  section.append(controls);
  function render(sub) {
    const toggle = button(sub ? 'Turn off' : 'Turn on', 'secondary', () =>
      pending(toggle, async () => {
        if (sub) {
          await push.disable(sub);
          render(null);
        } else render(await push.enable());
      }),
    );
    controls.replaceChildren(
      el('div', 'row', sub ? 'On for this device' : 'Off for this device', toggle),
    );
    if (sub) {
      const test = button('Send test notification', 'plain', () =>
        pending(test, async () => {
          await api('/push/test', 'POST', { endpoint: sub.endpoint });
          message('Test notification sent.');
        }),
      );
      controls.append(test);
    }
  }
  try {
    render(await push.current());
  } catch (error) {
    controls.replaceChildren(status(error.message, true), button('Retry', 'secondary', route));
  }
}

function route() {
  if (!profile) return welcome();
  document.body.classList.remove('welcome');
  dialog.close();
  const name = location.hash.slice(1);
  const tab = ['trackers', 'settings'].includes(name) ? name : 'search';
  page = el('div', 'view');
  main.replaceChildren(page);
  nav.hidden = false;
  nav.replaceChildren(
    ...['Search', 'Trackers', 'Settings'].map((title) => {
      const link = el('a', '', icon(title), title);
      link.href = '#' + title.toLowerCase();
      if (title.toLowerCase() === tab) {
        link.setAttribute('aria-current', 'page');
        link.onclick = (event) => {
          event.preventDefault();
          route();
        };
      }
      return link;
    }),
  );
  window.scrollTo(0, 0);
  ({ search, trackers, settings })[tab](page);
}
window.addEventListener('signout', () => {
  profile = null;
  save('profile', null);
  lastSearch = null;
  welcome(true);
});
window.addEventListener('hashchange', route);
window.addEventListener('offline', () => message('You’re offline. Reconnect to check times.'));
window.addEventListener('online', () => message('Back online.'));
route();
if (!navigator.onLine) message('You’re offline. Reconnect to check times.');
