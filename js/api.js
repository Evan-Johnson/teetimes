import { API_BASE } from './config.js';
import { read } from './store.js';

export async function api(path, method = 'GET', data) {
  const token = read('profile')?.token;
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (data) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(API_BASE + path, {
      method,
      headers,
      body: JSON.stringify(data),
      cache: 'no-store',
      // A cold search may need a ZIP lookup and four waves of six provider requests.
      signal: AbortSignal.timeout(path.startsWith('/search?') ? 45000 : 22000),
    });
  } catch (error) {
    if (!navigator.onLine) throw new Error('You’re offline. Reconnect and try again.');
    throw new Error(
      error.name === 'TimeoutError'
        ? 'Request timed out. Try again.'
        : 'Can’t reach Tee Times. Try again.',
    );
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    if (result?.error?.code === 'unauthorized') window.dispatchEvent(new Event('signout'));
    throw new Error(result?.error?.message || 'Unexpected response. Please try again.');
  }
  return result;
}
