import { expect, it } from 'vitest';
import { nameMatches } from '../src/match';

it.each([
  ['The Lakes', 'Greenfield Lakes Golf Course'],
  ['The Lakes', 'Ahwatukee Lakes Golf Club'],
  ['awhatukee', 'Ahwatukee Golf Club'],
  ['ahwatuke', 'Ahwatukee Golf Club'],
  ['papago gc', 'Papago Golf Club'],
  ['papgo', 'Papago Golf Club'],
  ['mccormick', 'McCormick Ranch – Pine'],
  ['mccormick', 'McCormick Ranch – Palm'],
  ['long bow', 'Longbow Golf Club'],
  ['lake', 'Greenfield Lakes Golf Course'],
  ['duke', 'The Duke at Rancho El Dorado'],
  ['golf club', 'Papago Golf Club'],
  ['49er golf club', 'Forty Niner Country Club (49er)'],
  ['forty niner', 'Forty Niner Country Club (49er)'],
  ['PÁ-pa', 'Papago Golf Club'],
])('matches %s against %s', (query, name) => {
  expect(nameMatches(query, name)).toBe(true);
});

it.each([
  ['The Lakes', 'Ahwatukee Golf Club'],
  ['xyz', 'Greenfield Lakes Golf Course'],
  ['the lakes ranch', 'Greenfield Lakes Golf Course'],
  ['golf club', 'Viewpoint Executive'],
])('rejects %s against %s', (query, name) => {
  expect(nameMatches(query, name)).toBe(false);
});
