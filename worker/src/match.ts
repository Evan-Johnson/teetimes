const filler = new Set('the a an at of and golf club course courses country cc gc'.split(' '));

function tokens(value: string) {
  return (
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .match(/[a-z0-9]+/g) ?? []
  );
}

function close(a: string, b: string) {
  const min = Math.min(a.length, b.length);
  const limit = min >= 8 ? 2 : 1;
  if (min < 4 || Math.abs(a.length - b.length) > limit) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const row = [i + 1];
    for (let j = 0; j < b.length; j++)
      row.push(Math.min(row[j] + 1, prev[j + 1] + 1, prev[j] + Number(a[i] !== b[j])));
    prev = row;
  }
  return prev[b.length] <= limit;
}

export function nameMatches(query: string, name: string): boolean {
  const all = tokens(query);
  const terms = all.filter((t) => !filler.has(t));
  const words = tokens(name);
  const joined = words.join('');
  return (terms.length ? terms : all).every(
    (t) =>
      (t.length >= 3 && joined.includes(t)) ||
      words.some(
        (w) => (t.length >= 2 && w.startsWith(t)) || (w.length >= 4 && t.startsWith(w)) || close(t, w),
      ),
  );
}
