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

const demos = [
  demo('juniper', 'Juniper Bend', 'Denver', 39.766, -105.05, 'normal'),
  demo('foxglove', 'Foxglove Links', 'Lakewood', 39.71, -105.12, 'full'),
  demo('kestrel', 'Kestrel Hollow', 'Arvada', 39.848, -105.12, 'sparse'),
  demo('silver', 'Silver Mesa', 'Golden', 39.737, -105.236, 'normal'),
];

function az(
  id: string,
  name: string,
  city: string,
  lat: number,
  lon: number,
  provider: string,
  bookingUrl: string,
  providerConfig: Course['providerConfig'],
): Course {
  return {
    id,
    name,
    city,
    lat,
    lon,
    provider,
    bookingUrl,
    providerConfig,
    state: 'AZ',
    tz: 'America/Phoenix',
  };
}

// Kenna /facilities supplies [longitude, latitude] and the response courseId.
// Use the shared clubhouse for Aguila 9 and McCormick Pine (misplaced pins).
function kenna(
  id: string,
  name: string,
  city: string,
  lat: number,
  lon: number,
  alias: string,
  facilityId: number,
  courseId: string,
  host = alias + '.book',
) {
  return az(id, name, city, lat, lon, 'teeitup', `https://${host}.teeitup.golf/?course=${facilityId}`, {
    alias,
    facilityId,
    courseId,
  });
}

export const phoenix: Course[] = [
  kenna(
    'ahwatukee',
    'Ahwatukee Golf Club',
    'Phoenix',
    33.334042,
    -111.98184,
    'ahwatukee-country-club',
    1294,
    '54f14bc50c8ad60378b01638',
    'ahwatukee-golf-club.book',
  ),
  kenna(
    'ahwatukee-lakes',
    'Ahwatukee Lakes Golf Club',
    'Phoenix',
    33.32925,
    -111.989243,
    'ahwatukee-lakes-golf-club',
    556,
    '54f14b740c8ad60378b0105b',
  ),
  kenna(
    'arizona-grand',
    'Arizona Grand Golf Course',
    'Phoenix',
    33.375756,
    -111.971668,
    'arizona-grand-golf-course',
    12,
    '54f146e37bb759125cba2114',
    'arizona-grand-golf-course.book-v2',
  ),
  kenna(
    'legacy',
    'The Legacy Golf Club',
    'Phoenix',
    33.385106,
    -112.01924,
    'the-legacy-golf-club',
    57,
    '54f14b320c8ad60378b00bce',
    'the-legacy-golf-club.book-v2',
  ),
  kenna(
    'aguila-18',
    'Aguila Golf Course (18)',
    'Phoenix',
    33.369882,
    -112.134704,
    'city-of-phoenix-golf-courses',
    287,
    '54f14b510c8ad60378b00df6',
  ),
  kenna(
    'aguila-9',
    'Aguila Golf Course (9)',
    'Phoenix',
    33.369882,
    -112.134704,
    'city-of-phoenix-golf-courses',
    4322,
    '54f14cd40c8ad60378b02e7c',
  ),
  kenna(
    'encanto-18',
    'Encanto Golf Course (18)',
    'Phoenix',
    33.479279,
    -112.091268,
    'city-of-phoenix-golf-courses',
    289,
    '54f14b520c8ad60378b00dfa',
  ),
  kenna(
    'encanto-9',
    'Encanto Golf Course (9)',
    'Phoenix',
    33.4736632,
    -112.0962846,
    'city-of-phoenix-golf-courses',
    4323,
    '54f14cd40c8ad60378b02e7e',
  ),
  kenna(
    'palo-verde',
    'Palo Verde (9)',
    'Phoenix',
    33.508272,
    -112.101726,
    'city-of-phoenix-golf-courses',
    3209,
    '54f14c690c8ad60378b024e3',
  ),
  kenna(
    'cave-creek',
    'Cave Creek Golf Course',
    'Phoenix',
    33.623869,
    -112.099504,
    'city-of-phoenix-golf-courses',
    288,
    '54f14b520c8ad60378b00df8',
  ),
  kenna(
    'dobson',
    'Dobson Ranch Golf Course',
    'Mesa',
    33.3751825,
    -111.8782339,
    'dobson-ranch',
    6501,
    '54f14dca0c8ad60378b0437d',
  ),
  kenna(
    'longbow',
    'Longbow Golf Club',
    'Mesa',
    33.473549,
    -111.709886,
    'tgg-public-golfers',
    3021,
    '54f14c590c8ad60378b02370',
    'thompson-golf-group-public.book',
  ),
  kenna(
    'power-ranch',
    'Power Ranch Golf Club',
    'Gilbert',
    33.2605228,
    -111.6941837,
    'tgg-public-golfers',
    1519,
    '54f15379f18d8a4b15fe2ca8',
    'thompson-golf-group-public.book',
  ),
  kenna(
    'las-sendas',
    'Las Sendas Golf Club',
    'Mesa',
    33.492403,
    -111.673513,
    'las-sendas-golf-club',
    21,
    '54f146e37bb759125cba2108',
  ),
  kenna(
    'mccormick-pine',
    'McCormick Ranch – Pine',
    'Scottsdale',
    33.549856,
    -111.918352,
    'mccormick-ranch',
    7078,
    '54f14e100c8ad60378b04873',
  ),
  kenna(
    'mccormick-palm',
    'McCormick Ranch – Palm',
    'Scottsdale',
    33.549856,
    -111.918352,
    'mccormick-ranch',
    1356,
    '54f14bcc0c8ad60378b016d3',
  ),
  kenna(
    'coronado',
    'Coronado Golf Course (9)',
    'Scottsdale',
    33.479391,
    -111.917532,
    'coronado-golf-course',
    5042,
    '54f14d270c8ad60378b035db',
    'coronado-golf-course.book-v2',
  ),
  kenna(
    'silverado',
    'Scottsdale Silverado Golf Club',
    'Scottsdale',
    33.538924,
    -111.918034,
    'silverado-golf-club',
    59,
    '54f14b320c8ad60378b00bd2',
  ),
  kenna(
    'sunbird',
    'SunBird Golf Club',
    'Chandler',
    33.214132,
    -111.809235,
    'sunbird-golf-club',
    1963,
    '54f14c050c8ad60378b01c08',
  ),
  kenna(
    'greenfield',
    'Greenfield Lakes Golf Course',
    'Gilbert',
    33.335844,
    -111.735459,
    'greenfield-lakes-golf-course',
    4481,
    '54f14ce50c8ad60378b02ff4',
  ),
  kenna(
    'desert-sands',
    'Desert Sands Golf Course',
    'Mesa',
    33.3803,
    -111.6721,
    'desert-sands-golf-course',
    4283,
    '54f14ccf0c8ad60378b02e1e',
  ),
  kenna(
    'viewpoint',
    'Viewpoint Executive',
    'Mesa',
    33.4536,
    -111.6479,
    '02f1c68d-dece-4d30-8241-16944f76d758',
    13255,
    '555e8e47b30c3c030031f191',
  ),
  kenna(
    'forty-niner',
    'Forty Niner Country Club (49er)',
    'Tucson',
    32.250875,
    -110.736038,
    'forty-niner-country-club',
    302,
    '54f14b530c8ad60378b00e19',
  ),
  // Census address matches for foreUP and Quick18, except Papago and Duke
  // (OpenStreetMap contributors via Nominatim, https://osm.org/copyright).
  az(
    'painted-mountain',
    'Painted Mountain Golf Resort',
    'Mesa',
    33.45193,
    -111.6974,
    'foreup',
    'https://foreupsoftware.com/index.php/booking/21954/9443#teetimes',
    { schedule: 9443, bookingClass: 12668 },
  ),
  az(
    'lone-tree',
    'Lone Tree Golf Club',
    'Chandler',
    33.216802,
    -111.783836,
    'foreup',
    'https://foreupsoftware.com/index.php/booking/21985/9516#teetimes',
    { schedule: 9516, bookingClass: 12762 },
  ),
  az(
    'gcu',
    'Grand Canyon University Golf Course',
    'Phoenix',
    33.495139,
    -112.186578,
    'foreup',
    'https://foreupsoftware.com/index.php/booking/22280/10325#teetimes',
    { schedule: 10325, bookingClass: 51499, weekend: 51497 },
  ),
  az(
    'gcu-9',
    'Grand Canyon University – Back 9 & Breakfast',
    'Phoenix',
    33.495139,
    -112.186578,
    'foreup',
    'https://foreupsoftware.com/index.php/booking/22280/10325?booking_class_id=50075&schedule_id=10325#teetimes',
    { schedule: 10325, bookingClass: 50075 },
  ),
  az(
    'duke',
    'The Duke at Rancho El Dorado',
    'Maricopa',
    33.079152,
    -112.022895,
    'quick18',
    'https://duke.quick18.com/teetimes/searchmatrix',
    { courseId: 18526, publicRate: '14586', matrix: true },
  ),
  az(
    'papago',
    'Papago Golf Club',
    'Phoenix',
    33.457792,
    -111.960281,
    'quick18',
    'https://papago.quick18.com/book',
    { courseId: 1057, publicRate: 'PG12333' },
  ),
  az(
    'orange-tree',
    'Orange Tree Golf Club',
    'Scottsdale',
    33.582714,
    -111.960493,
    'quick18',
    'https://orangetree.quick18.com/book',
    { courseId: 1478, publicRate: 'PG12386' },
  ),
  az(
    'augusta',
    'Augusta Ranch Golf Club',
    'Mesa',
    33.373086,
    -111.632658,
    'quick18',
    'https://augustaranch.play18.com/book',
    { courseId: 1247, publicRate: 'PG12344' },
  ),
  az(
    'roadrunner',
    'Scottsdale CC – Roadrunner (18)',
    'Scottsdale',
    33.590319,
    -111.908724,
    'quick18',
    'https://scottsdalecc.quick18.com/book?courseid=1770',
    { courseId: 1770, publicRate: 'PG12275' },
  ),
  az(
    'snake',
    'Scottsdale CC – Snake (12)',
    'Scottsdale',
    33.590319,
    -111.908724,
    'quick18',
    'https://scottsdalecc.quick18.com/book?courseid=1771',
    { courseId: 1771, publicRate: 'PG12275', holes: 12 },
  ),
];
export const courses = [...demos, ...phoenix];
export const byId = new Map(courses.map((c) => [c.id, c]));
export function catalog(dev?: string) {
  return dev === '1' ? courses : phoenix;
}
export function enabled(id: string, dev?: string) {
  const course = byId.get(id);
  return course?.provider === 'demo' && dev !== '1' ? undefined : course;
}

export function miles(a: { lat: number; lon: number }, b: Course) {
  const r = Math.PI / 180;
  const h =
    Math.sin(((a.lat - b.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((a.lon - b.lon) * r) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
