const prefix = 'tee-times:' + new URL('../', import.meta.url).pathname;
export function read(key, fallback = null) {
  try {
    return JSON.parse(localStorage.getItem(prefix + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
export function save(key, value) {
  try {
    localStorage.setItem(prefix + key, JSON.stringify(value));
  } catch {
    throw new Error('Allow site storage to save your profile and searches.');
  }
}
