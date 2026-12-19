import { api } from './api.js';

export const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
export const supported =
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const registration = navigator.serviceWorker?.register('./sw.js').catch(() => null);

async function manager() {
  if (!supported)
    throw new Error(
      'Push is unavailable here. On iPhone, install and open Tee Times from your Home Screen.',
    );
  if (!(await registration)) throw new Error('Could not start notifications. Reload and try again.');
  const ready = await navigator.serviceWorker.ready;
  return ready.pushManager;
}
export async function current() {
  if (!supported || Notification.permission !== 'granted') return null;
  return (await manager()).getSubscription();
}
export async function enable() {
  // Invoke from the tap handler before awaiting any registration or API calls.
  if (supported && (await Notification.requestPermission()) !== 'granted') {
    throw new Error('Notifications are off. Allow notifications in your device or browser settings.');
  }
  const push = await manager();
  const { publicKey } = await api('/push/key');
  const bytes = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
    c.charCodeAt(0),
  );
  const old = await push.getSubscription();
  const subscription =
    old || (await push.subscribe({ userVisibleOnly: true, applicationServerKey: bytes }));
  try {
    await api('/push/subscribe', 'POST', subscription);
  } catch (error) {
    if (!old) await subscription.unsubscribe();
    throw error;
  }
  return subscription;
}
export async function disable(subscription) {
  await api('/push/unsubscribe', 'POST', { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}
