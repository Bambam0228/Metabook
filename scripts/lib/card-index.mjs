// Which decks play each card. Built from the stored top-8 lists of the last INDEX_DAYS days, so the
// card lookup can show "Where it's played" without downloading every decklist in the browser.
//
// Shape (kept compact; it is one file for all five formats):
// {
//   days: 60,
//   f: ['cedh', 'modern', …],              format keys, by position
//   a: [['Boros Energy', 1, 23], …],       archetype name, format position, number of lists
//   c: { 'Lightning Bolt': [[archPos, lists, copies], …] }   copies = total across those lists
//   n: [lists per format, by position],
//   s: [[['Lightning Bolt', lists, copies], …] per format position]   format staples, most played first
// }
// Per card, only the archetypes that play it most are kept (TOP_ARCHETYPES per format).
export const INDEX_DAYS = 60;
const TOP_ARCHETYPES = 6;
const STAPLES = 150;
const BASICS = /^(snow-covered )?(plains|island|swamp|mountain|forest|wastes)$/i;

export function buildCardIndex(results, today = new Date(), days = INDEX_DAYS) {
  const cutoff = new Date(today.getTime() - days * 86400000).toISOString().slice(0, 10);
  const fmts = Object.keys(results);
  const archs = [];
  const archPos = new Map();
  const perCard = new Map(); // card -> Map(archPos -> [lists, copies])
  const listsPerFmt = fmts.map(() => 0);
  const staples = fmts.map(() => new Map()); // card -> [lists, copies]
  fmts.forEach((f, fi) => {
    const { events, decks } = results[f];
    const seen = new Set();
    for (const ev of events) {
      if (ev.date < cutoff) continue;
      for (const d of ev.top) {
        if (d.rank > 8 || d.deckId == null) continue;
        const id = String(d.deckId);
        const l = decks[id];
        if (!l || seen.has(id)) continue;
        seen.add(id);
        const key = `${fi}|${d.name}`;
        if (!archPos.has(key)) { archPos.set(key, archs.length); archs.push([d.name, fi, 0]); }
        const ap = archPos.get(key);
        archs[ap][2]++;
        listsPerFmt[fi]++;
        const copies = new Map();
        for (const [q, n] of [...(l.m || []), ...(l.s || [])]) copies.set(n, (copies.get(n) || 0) + q);
        for (const [n, q] of copies) {
          const st = staples[fi].get(n) || [0, 0];
          st[0]++; st[1] += q;
          staples[fi].set(n, st);
          if (!perCard.has(n)) perCard.set(n, new Map());
          const m = perCard.get(n);
          const t = m.get(ap) || [0, 0];
          t[0]++; t[1] += q;
          m.set(ap, t);
        }
      }
    }
  });
  const c = {};
  for (const [n, m] of perCard) {
    const rows = [...m].map(([ap, [lists, copies]]) => [ap, lists, copies]);
    // keep the archetypes that play it most in each format
    const byFmt = new Map();
    for (const r of rows) {
      const fi = archs[r[0]][1];
      if (!byFmt.has(fi)) byFmt.set(fi, []);
      byFmt.get(fi).push(r);
    }
    c[n] = [...byFmt.values()].flatMap((rs) => rs.sort((x, y) => y[1] / archs[y[0]][2] - x[1] / archs[x[0]][2] || y[1] - x[1]).slice(0, TOP_ARCHETYPES));
  }
  const s = staples.map((m) => [...m].filter(([n]) => !BASICS.test(n)).sort((x, y) => y[1][0] - x[1][0] || y[1][1] - x[1][1] || x[0].localeCompare(y[0])).slice(0, STAPLES).map(([n, [l, q]]) => [n, l, q]));
  return { days, f: fmts, a: archs, c, n: listsPerFmt, s };
}
