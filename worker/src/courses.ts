export interface Course {
  id: string;
  name: string;
  city: string;
  state: string;
  lat: number;
  lon: number;
  tz: string;
  provider: string;
  providerConfig: Record<string, unknown>;
  bookingUrl: string;
}

function demo(
  id: string,
  name: string,
  city: string,
  lat: number,
  lon: number,
  mode: 'normal' | 'sparse' | 'full',
): Course {
  return {
    id,
    name,
    city,
    lat,
    lon,
    state: 'CO',
    tz: 'America/Denver',
    provider: 'demo',
    providerConfig: { mode },
    bookingUrl: 'https://example.com/#' + id,
  };
}

export const courses = [
  demo('juniper', 'Juniper Bend', 'Denver', 39.766, -105.05, 'normal'),
  demo('foxglove', 'Foxglove Links', 'Lakewood', 39.71, -105.12, 'full'),
  demo('kestrel', 'Kestrel Hollow', 'Arvada', 39.848, -105.12, 'sparse'),
  demo('silver', 'Silver Mesa', 'Golden', 39.737, -105.236, 'normal'),
];
export const byId = new Map(courses.map((c) => [c.id, c]));

export function miles(a: { lat: number; lon: number }, b: Course) {
  const r = Math.PI / 180;
  const h =
    Math.sin(((a.lat - b.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((a.lon - b.lon) * r) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
