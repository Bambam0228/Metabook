// Run: node scripts/test-parse.mjs  — checks the parsers against saved MTGTop8 pages.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { parseFormatPage, parseEventPage, parseDeckList, parseRank, parseMtgoExport, countCards } from './lib/parse.mjs';
import { scoreArchetypes } from './lib/rank.mjs';

const fmt = parseFormatPage(readFileSync(new URL('./fixtures/format_MO.html', import.meta.url), 'utf8'));
assert.ok(fmt.length >= 20, `expected >=20 events, got ${fmt.length}`);
const ch = fmt.find((e) => e.id === 94075);
assert.equal(ch.name, 'MTGO Challenge 16');
assert.equal(ch.stars, 2);
assert.equal(ch.date, '2026-11-19');
const unity = fmt.find((e) => e.id === 93550);
assert.equal(unity.stars, 3);
assert.match(unity.location, /Hof/);

const ev = parseEventPage(readFileSync(new URL('./fixtures/event_MO.html', import.meta.url), 'utf8'));
assert.equal(ev.players, 33);
assert.equal(ev.date, '2026-11-19');
assert.equal(ev.stars, 2);
assert.equal(ev.decks.length, 4);
assert.deepEqual(ev.decks[0], { rank: 1, rankLabel: '1', deckId: 914269, name: 'Cosmogoyf', player: 'hellisreal' });
assert.equal(ev.decks[2].rank, 3);

const list = parseDeckList(readFileSync(new URL('./fixtures/event_MO.html', import.meta.url), 'utf8'));
assert.equal(list.main.length, 6);
assert.deepEqual(list.main[0], [4, 'Blackcleave Cliffs']);
assert.deepEqual(list.side[1], [3, 'Veil of Summer']);

const cmd = parseDeckList('<div class="O14">COMMANDER</div><div id="mdabc1" class="deck_line hover_tr">1 <span class="L14">Kinnan, Bonder Prodigy</span></div><div class="O14">1 CREATURES</div><div id="mdx2" class="deck_line hover_tr">1 <span class="L14">Birds of Paradise</span></div>');
assert.deepEqual(cmd.commanders, ['Kinnan, Bonder Prodigy']);
assert.equal(parseRank('9-16'), 9);

const exp = parseMtgoExport('4 Lightning Bolt\r\n56 Mountain\r\n\r\nSideboard\r\n15 Pyroblast\r\n');
assert.equal(countCards(exp.main), 60);
assert.equal(countCards(exp.side), 15);
const exp2 = parseMtgoExport('1 Sol Ring\n98 Island\n\n1 Kinnan, Bonder Prodigy\n');
assert.equal(countCards(exp2.main), 99);
assert.deepEqual(exp2.side, [[1, 'Kinnan, Bonder Prodigy']]);

// Ranking sanity
const today = '2026-11-20';
const events = [
  { id: 1, date: '2026-11-19', players: 64, stars: 2, name: 'Challenge', top: [
    { rank: 1, deckId: 11, name: 'Boros Aggro', colors: 'RW' },
    { rank: 2, deckId: 12, name: 'Amulet Titan', colors: 'G' },
  ] },
  { id: 2, date: '2026-11-18', players: 32, stars: 1, name: 'Local', top: [
    { rank: 1, deckId: 21, name: 'Boros Aggro', colors: 'RW' },
  ] },
  { id: 3, date: '2026-10-01', players: 32, stars: 1, name: 'Old', top: [
    { rank: 1, deckId: 31, name: 'Old Deck', colors: 'B' },
  ] },
];
const wk = scoreArchetypes(events, today, 7);
assert.equal(wk[0].name, 'Boros Aggro');
assert.equal(wk[0].wins, 2);
assert.ok(!wk.find((a) => a.name === 'Old Deck'));
console.log(`OK — ${fmt.length} events parsed, ${ev.decks.length} standings, ranking top: ${wk[0].name}`);

// ---------- loose HTML (live MTGTop8 serves unquoted attributes) ----------
{
  const { parseFormatPage: pf, parseEventPage: pe } = await import('./lib/parse.mjs');
  const fmtHtml = readFileSync(new URL('./fixtures/format_MO.html', import.meta.url), 'utf8');
  const evHtml = readFileSync(new URL('./fixtures/event_MO.html', import.meta.url), 'utf8');
  const unq = (h) => h.replace(/<[a-zA-Z][^>]*>/g, (t) => t.replace(/="([^"\s<>]*)"/g, '=$1'));
  assert.equal(pf(unq(fmtHtml)).length, fmt.length, 'format page with unquoted attributes');
  assert.equal(pe(unq(evHtml)).decks.length, ev.decks.length, 'event page with unquoted attributes');
}

// ---------- cEDH sources ----------
{
  const S = await import('./lib/cedh-sources.mjs');
  const fx = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
  const ts = S.edhTournaments(fx('edh_tournaments.html'));
  assert.ok(ts.length >= 50 && ts[0].tid && ts[0].date, 'EDHTop16 tournaments');
  assert.ok(!S.edhCounts({ name: 'Budget Brawlers Season 2: $75', size: 40 }), 'budget events excluded');
  const t = S.edhTournament(fx('edh_tournament.html'));
  assert.equal(t.standings.length, t.size);
  assert.equal(t.standings[0].rank, 1);
  assert.ok(t.standings[0].listPath.startsWith('/tournament/'));
  const d = S.edhDecklist(fx('edh_decklist.html'));
  assert.equal(d.main.reduce((a, [q]) => a + q, 0), 100, 'EDHTop16 list has 100 cards with commander');
  assert.equal(d.main[0][1], d.commanders[0]);
  const c = S.edhCommanders(fx('edh_home.html'));
  assert.ok(c.length >= 10 && c[0].entries > 0 && c[0].art.length);
  const ddb = S.parseDDB(fx('ddb.html'));
  assert.equal(ddb.filter((x) => x.section === 'COMPETITIVE').length, 2);
  assert.ok(ddb.every((x) => x.title && x.commanders.length));
  assert.ok(ddb.find((x) => x.lists.length && /moxfield/.test(x.lists[0].url)));
  const p = S.learnPerformance(fx('learn_performance.json'));
  assert.ok(p.generatedAt && p.decks[0].score > 0 && p.decks[0].high >= p.decks[0].low);
  const r = S.learnRanked(fx('learn_ranked.json'));
  assert.ok(r.recent.length && r.recent[0].commander);
  const rj = S.redditJson(fx('reddit.json'));
  assert.equal(rj.length, 1, 'stickied post skipped');
  assert.equal(S.redditRss(fx('reddit.rss'))[0].title, rj[0].title);
  console.log(`OK — cEDH sources: ${ts.length} EDHTop16 events, ${c.length} commanders, ${ddb.length} DDB entries, ${p.decks.length} LearnCEDH rows`);
}

// ---------- Pauper sources (real pages saved Nov 24, 2026, gzipped) ----------
{
  const { gunzipSync } = await import('node:zlib');
  const P = await import('./lib/format-sources.mjs');
  const fx = (f) => gunzipSync(readFileSync(new URL(`./fixtures/formats/${f}.html.gz`, import.meta.url))).toString('utf8');
  const ml = P.miList(fx('metagameinfo'));
  assert.ok(ml.length >= 10 && ml[0].date && ml[0].url.startsWith('https://metagame.info/'), 'metagame.info list');
  const me = P.miEvent(fx('mi_event'));
  assert.equal(me.date, '2026-11-22');
  assert.equal(me.players, 16);
  assert.equal(me.decks[0].rank, 1);
  assert.ok(me.decks.every((d) => P.countRows(d.main) >= 60 && d.player), 'metagame.info lists complete');
  const gl = P.gfList(fx('goldfish'));
  const ch = gl.find((e) => /Challenge/.test(e.name));
  assert.ok(ch && ch.rows[0].rank === 1 && ch.rows[0].deckId && ch.rows[0].player, 'Goldfish challenge standings');
  assert.equal(gl.find((e) => /League/.test(e.name)).rows[0].rank, null, 'league records are not placings');
  const gd = P.gfDeck(fx('gf_deck'));
  assert.deepEqual([P.countRows(gd.main), P.countRows(gd.side)], [60, 15]);
  const mr = P.mrList(fx('mtgresults'), '2026-11-24');
  assert.ok(mr.length >= 10 && mr.every((e) => e.date && e.date <= '2026-11-24'), 'mtgresults list');
  assert.equal(P.mrDate('Dec 30', '2026-01-02'), '2025-12-30', 'year rollover');
  const mre = P.mrEvent(fx('mr_event'));
  assert.equal(mre.players, 48);
  assert.equal(mre.standings[0].rank, 1);
  assert.deepEqual([P.countRows(mre.winner.main), P.countRows(mre.winner.side)], [60, 15]);
  const md = P.mdMeta(fx('mtgdecks'));
  assert.ok(md.length >= 15 && md[0].share > 0 && md[0].tier, 'MTGDecks meta');
  assert.ok(md.filter((d) => /^Mono[- ]Red/i.test(d.name)).every((d) => d.colors === 'R'));
  const td = P.tdMeta(fx('topdecked'));
  assert.ok(td.length >= 10 && td[0].share > 0 && td[0].cards.length && td[0].art, 'TopDecked meta');
  assert.ok(P.sameEvent({ name: 'MTGO Pauper Challenge 32 #12858958', date: '2026-11-23', players: 61 }, { name: 'Pauper Challenge 32 2026-11-23', date: '2026-11-23', players: 60 }));
  assert.ok(!P.sameEvent({ name: 'Pauper Challenge 32', date: '2026-11-23', winner: 'Dimir Faeries' }, { name: 'Pauper Challenge 32 (1)', date: '2026-11-23', winner: 'Bogles' }));
  console.log(`OK — Pauper sources: ${ml.length} metagame.info, ${gl.length} Goldfish, ${mr.length} mtgresults events, ${md.length} MTGDecks and ${td.length} TopDecked archetypes`);
}

// ---------- the same sites for the other formats ----------
{
  const { gunzipSync } = await import('node:zlib');
  const P = await import('./lib/format-sources.mjs');
  const fx = (f) => gunzipSync(readFileSync(new URL(`./fixtures/formats/${f}.html.gz`, import.meta.url))).toString('utf8');
  const gm = P.gfList(fx('gf_modern'));
  assert.ok(gm.find((e) => /Challenge/.test(e.name))?.rows[0].rank === 1, 'Goldfish Modern');
  assert.ok(P.mrList(fx('mr_legacy'), '2026-11-24').length >= 10, 'mtgresults Legacy');
  const ms = P.mdMeta(fx('md_standard'));
  assert.ok(ms.length >= 15 && ms[0].share > 0, 'MTGDecks Standard');
  const tl = P.tdMeta(fx('td_legacy'));
  assert.ok(tl.length >= 10 && tl.every((t) => t.share > 0 && t.name), 'TopDecked Legacy');
  console.log(`OK — other formats: Goldfish Modern ${gm.length}, MTGDecks Standard ${ms.length}, TopDecked Legacy ${tl.length}`);
}

// card index: which archetypes play each card
{
  const { buildCardIndex } = await import('./lib/card-index.mjs');
  const idx = buildCardIndex({
    modern: {
      events: [{ id: 1, date: '2026-11-20', top: [{ rank: 1, name: 'Burn', deckId: 'a' }, { rank: 2, name: 'Burn', deckId: 'b' }, { rank: 3, name: 'Tron', deckId: 'c' }, { rank: 12, name: 'Tron', deckId: 'd' }] }],
      decks: { a: { m: [[4, 'Lightning Bolt']], s: [] }, b: { m: [[3, 'Lightning Bolt']], s: [[1, 'Lightning Bolt']] }, c: { m: [[4, 'Karn']], s: [] }, d: { m: [[4, 'Lightning Bolt']], s: [] } },
    },
  }, new Date('2026-11-25'));
  const bolt = idx.c['Lightning Bolt'];
  if (bolt?.length !== 1 || idx.a[bolt[0][0]][0] !== 'Burn' || bolt[0][1] !== 2 || bolt[0][2] !== 8 || idx.a[bolt[0][0]][2] !== 2) throw new Error(`card index: ${JSON.stringify(idx)}`);
  if (idx.n[0] !== 3 || idx.s[0][0][0] !== 'Lightning Bolt' || idx.s[0][0][1] !== 2 || idx.s[0][0][2] !== 8) throw new Error(`staples: ${JSON.stringify(idx.s)}`);
  console.log('OK — card index: Lightning Bolt in 2 of 2 Burn lists, top 16 finish ignored; staples ranked');
}
