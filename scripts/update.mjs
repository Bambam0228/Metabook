#!/usr/bin/env node
// Daily updater: pulls new tournaments from MTGTop8 for every format (and EDHTop16 for cEDH),
// enriches cards with Scryfall (color identity + image id), rebuilds the rankings, and writes the
// cEDH hub (EDHTop16 commander stats, LearnCEDH performance, cEDH Decklist Database, r/CompetitiveEDH).
// Run: node scripts/update.mjs            (normal daily run)
//      MAX_NEW_EVENTS=10 node scripts/update.mjs   (quick test)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseFormatPage, parseEventPage, parseDeckList, parseMtgoExport, countCards } from './lib/parse.mjs';
import { buildCardIndex } from './lib/card-index.mjs';
import { topList, isMajor } from './lib/rank.mjs';
import * as C from './lib/cedh-sources.mjs';
import * as P from './lib/format-sources.mjs';

const ROOT = new URL('../data/', import.meta.url);
const UA = 'MetaGrimoire/1.0 (fan site; daily tournament digest)';
const BASE = 'https://www.mtgtop8.com/';

export const FORMATS = {
  cedh: { label: 'cEDH', code: 'cEDH' },
  modern: { label: 'Modern', code: 'MO' },
  standard: { label: 'Standard', code: 'ST' },
  legacy: { label: 'Legacy', code: 'LE' },
  pauper: { label: 'Pauper', code: 'PAU' },
};

const MAX_NEW_EVENTS = Number(process.env.MAX_NEW_EVENTS || 40); // per format per run
const LOOKBACK_DAYS = Number(process.env.LOOKBACK_DAYS || 35); // only fetch events this recent
const KEEP_EVENTS_DAYS = 120; // tournament history kept
const KEEP_LISTS_DAYS = 60; // decklists kept
const DELAY_MS = Number(process.env.DELAY_MS || 1100); // be polite to MTGTop8

const today = new Date().toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ageDays = (d) => (Date.parse(today) - Date.parse(d)) / 86400000;

async function get(url, tries = 3, encoding = 'windows-1252') {
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/json,*/*' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      await sleep(DELAY_MS);
      return new TextDecoder(encoding).decode(buf);
    } catch (e) {
      if (i === tries) throw new Error(`${url}: ${e.message}`);
      await sleep(DELAY_MS * 3 * i);
    }
  }
}

async function readJson(name, fallback) {
  try {
    return JSON.parse(await readFile(new URL(name, ROOT), 'utf8'));
  } catch {
    return fallback;
  }
}
const writeJson = (name, data) => writeFile(new URL(name, ROOT), JSON.stringify(data));

const getUtf8 = (url, tries) => get(url, tries, 'utf-8');

// Decklists are sharded so opening one deck downloads ~1/16 of a format's lists.
// MTGTop8 ids are numbers; EDHTop16 ids are strings ("t:abc…"). The app uses the same function.
export const SHARDS = 16;
export const shardOf = (id) => {
  if (/^\d+$/.test(String(id))) return Number(id) % SHARDS;
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % SHARDS;
};
async function readDecks(key) {
  const all = {};
  for (let i = 0; i < SHARDS; i++) Object.assign(all, await readJson(`decks/${key}-${i}.json`, {}));
  return all;
}
async function writeDecks(key, decks) {
  const shards = Array.from({ length: SHARDS }, () => ({}));
  for (const [id, l] of Object.entries(decks)) shards[shardOf(id)][id] = l;
  await Promise.all(shards.map((d, i) => writeJson(`decks/${key}-${i}.json`, d)));
}

// ---------- Scryfall enrichment ----------
async function enrichCards(names, cards) {
  const missing = [...names].filter((n) => !(n in cards));
  console.log(`Scryfall: ${missing.length} new card names`);
  const lookup = async (batch) => {
    const res = await fetch('https://api.scryfall.com/cards/collection', {
      method: 'POST',
      headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifiers: batch.map((name) => ({ name })) }),
    });
    await sleep(120);
    if (!res.ok) throw new Error(`Scryfall ${res.status}`);
    return res.json();
  };
  const store = (asked, c) => {
    const face = c.card_faces?.[0] || c;
    const type = face.type_line || c.type_line || '';
    cards[asked] = [c.id, (c.color_identity || []).join(''), /Land/.test(type) ? 1 : 0, c.cmc ?? 0, face.artist || c.artist || '', typeLetter(type)];
  };
  for (let i = 0; i < missing.length; i += 75) {
    const batch = missing.slice(i, i + 75);
    try {
      const out = await lookup(batch);
      const byName = new Map();
      for (const c of out.data || []) {
        byName.set(c.name.toLowerCase(), c);
        for (const f of c.card_faces || []) byName.set(f.name.toLowerCase(), c);
      }
      const retry = [];
      for (const n of batch) {
        const c = byName.get(n.toLowerCase()) || byName.get(n.split(/\s*\/\/?\s*/)[0].toLowerCase());
        if (c) store(n, c);
        else retry.push(n);
      }
      // split / adventure cards written as "A/B" — retry with front face only
      if (retry.length) {
        const fronts = retry.map((n) => n.split(/\s*\/\/?\s*/)[0]);
        const out2 = await lookup(fronts);
        const m2 = new Map((out2.data || []).map((c) => [c.name.split(' // ')[0].toLowerCase(), c]));
        retry.forEach((n, k) => {
          const c = m2.get(fronts[k].toLowerCase());
          if (c) store(n, c);
          else cards[n] = null; // unknown, don't retry every day
        });
      }
    } catch (e) {
      console.warn('Scryfall batch failed:', e.message);
    }
  }
}

// C creature, P planeswalker, B battle, L land, I instant, S sorcery, A artifact, E enchantment
const typeLetter = (t) => (/Creature/.test(t) ? 'C' : /Planeswalker/.test(t) ? 'P' : /Battle/.test(t) ? 'B' : /Land/.test(t) ? 'L' : /Instant/.test(t) ? 'I' : /Sorcery/.test(t) ? 'S' : /Artifact/.test(t) ? 'A' : /Enchantment/.test(t) ? 'E' : 'O');

const WUBRG = 'WUBRG';
const sortColors = (set) => [...set].sort((a, b) => WUBRG.indexOf(a) - WUBRG.indexOf(b)).join('');

function deckColors(list, cards, fmtKey) {
  if (!list) return null;
  const set = new Set();
  let cmdrs = list.c?.length ? list.c : null;
  if (!cmdrs && fmtKey === 'cedh' && list.s?.length && list.s.length <= 2) cmdrs = list.s.map((x) => x[1]);
  if (cmdrs) {
    for (const n of cmdrs) for (const ch of cards[n]?.[1] || '') set.add(ch);
    return sortColors(set);
  }
  let known = 0;
  for (const [, n] of list.m || []) {
    const c = cards[n];
    if (!c) continue;
    known++;
    if (c[2] === 1) continue; // lands don't define a deck's colors
    for (const ch of c[1]) set.add(ch);
  }
  return known ? sortColors(set) : null;
}

// Signature card for an archetype: the nonland card its lists share most, discounted when it is a
// format-wide staple (Thoughtseize, Force of Will...). cEDH uses the commander.
function signatureCard(entry, events, decks, cards, days, fmtKey) {
  const norm = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const recent = events.filter((e) => ageDays(e.date) < days);
  const all = [], mine = [];
  for (const e of recent) for (const d of e.top) {
    const l = decks[d.deckId];
    if (!l) continue;
    all.push(l);
    if (norm(d.name) === entry.key) mine.push(l);
  }
  if (!mine.length) return null;
  const pick = (name) => (cards[name] ? { name, id: cards[name][0], artist: cards[name][4] || '' } : null);
  if (fmtKey === 'cedh') {
    const c = mine.find((l) => l.c?.length)?.c[0];
    if (c && pick(c)) return pick(c);
  }
  const freq = new Map();
  for (const l of all) for (const n of new Set(l.m.map((x) => x[1]))) freq.set(n, (freq.get(n) || 0) + 1);
  const score = new Map();
  for (const l of mine) for (const [q, n] of l.m) {
    if (!cards[n] || cards[n][2] === 1) continue;
    score.set(n, (score.get(n) || 0) + q);
  }
  let best = null, bestS = -1;
  for (const [n, s] of score) {
    const v = s / (1 + 3 * ((freq.get(n) || 0) / all.length));
    if (v > bestS) { bestS = v; best = n; }
  }
  return best ? pick(best) : null;
}

// Sites spell the same archetype differently ("UB Faeries", "Dimir Faeries"; "Mono-Blue", "Mono Blue").
const PAIRS = { WU: 'Azorius', UW: 'Azorius', UB: 'Dimir', BU: 'Dimir', BR: 'Rakdos', RB: 'Rakdos', RG: 'Gruul', GR: 'Gruul', GW: 'Selesnya', WG: 'Selesnya', WB: 'Orzhov', BW: 'Orzhov', UR: 'Izzet', RU: 'Izzet', BG: 'Golgari', GB: 'Golgari', RW: 'Boros', WR: 'Boros', GU: 'Simic', UG: 'Simic' };
export function canonicalName(name) {
  return String(name || '')
    .trim()
    .replace(/^(?:Mono)[- ](White|Blue|Black|Red|Green)\b/i, (_, c) => `Mono-${c[0].toUpperCase()}${c.slice(1).toLowerCase()}`)
    .replace(/^([WUBRG]{2})\s+(?=\S)/, (m, p) => (PAIRS[p] ? `${PAIRS[p]} ` : m));
}

// ---------- diagnostics ----------
let lastFormatHtml = '';
// When a format page yields nothing, print what the page looked like so the Action log shows why.
function diagnose(label, html) {
  if (!html) return console.warn(`${label}: no format page could be fetched`);
  const i = html.search(/event\?e=\d+/);
  console.warn(`${label}: 0 events parsed from a ${html.length}-byte page. ` +
    (i < 0 ? `No event links found. Page starts: ${JSON.stringify(html.slice(0, 300))}` : `Around the first event link: ${JSON.stringify(html.slice(Math.max(0, i - 200), i + 400))}`));
}

// ---------- EDHTop16 (cEDH) ----------
const E16 = 'https://edhtop16.com';
const E16_MIN_SIZE = Number(process.env.E16_MIN_SIZE || 24);
const E16_MAX_NEW = Number(process.env.E16_MAX_NEW || 30);
const E16_LISTS = 8; // decklists fetched per event (top 8)
const edhCards = {}; // card data carried by EDHTop16 lists, used if Scryfall misses a name
const words = (s) => new Set(String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length > 2));
function sameEvent(a, b) {
  if (Math.abs(Date.parse(a.date) - Date.parse(b.date)) > 86400000) return false;
  const x = words(a.name), y = words(b.name);
  const inter = [...x].filter((w) => y.has(w)).length;
  return inter / Math.max(1, Math.min(x.size, y.size)) >= 0.6;
}

async function addEdhTop16(events, decks) {
  const known = new Set(events.map((e) => String(e.id)));
  let list = [];
  try {
    list = C.edhTournaments(await getUtf8(`${E16}/tournaments?minSize=${E16_MIN_SIZE}&timePeriod=ONE_MONTH&sortBy=DATE`));
  } catch (e) {
    return console.warn(`EDHTop16: tournament list failed: ${e.message}`);
  }
  const todo = list
    .filter((t) => C.edhCounts(t, E16_MIN_SIZE) && ageDays(t.date) <= LOOKBACK_DAYS && ageDays(t.date) >= 0)
    .filter((t) => !known.has(`e16:${t.tid}`))
    .filter((t) => !events.some((e) => e.source !== 'edhtop16' && sameEvent(e, t)))
    .slice(0, E16_MAX_NEW);
  console.log(`cEDH (EDHTop16): ${list.length} listed, ${todo.length} new`);
  for (const t of todo) {
    try {
      const info = C.edhTournament(await getUtf8(`${E16}/tournament/${encodeURIComponent(t.tid)}`));
      const top = info.standings.filter((s) => s.rank && s.rank <= 16);
      if (!top.length) continue;
      const rows = [];
      for (const s of top) {
        const deckId = s.listPath ? `t:${s.listPath.split('/').pop()}` : null;
        if (deckId && s.rank <= E16_LISTS) {
          try {
            const l = C.edhDecklist(await getUtf8(E16 + s.listPath));
            const n = l ? countCards(l.main) : 0;
            if (n) {
              decks[deckId] = { m: l.main, s: [], c: l.commanders, n, ok: n >= 100, src: s.source };
              Object.assign(edhCards, l.cards);
            }
          } catch (e) {
            console.warn(`EDHTop16 list ${s.listPath}: ${e.message}`);
          }
        }
        rows.push({ rank: s.rank, rankLabel: String(s.rank), deckId: deckId && decks[deckId] ? deckId : null, name: s.commander, player: s.player, record: s.wins != null ? `${s.wins}-${s.losses}-${s.draws}` : null });
      }
      events.push({
        id: `e16:${t.tid}`,
        source: 'edhtop16',
        url: `${E16}/tournament/${encodeURIComponent(t.tid)}`,
        name: info.name || t.name,
        location: '',
        date: info.date || t.date,
        players: info.size || t.size,
        stars: C.edhStars(info.size || t.size),
        top: rows,
      });
    } catch (e) {
      console.warn(`EDHTop16 event ${t.tid} skipped: ${e.message}`);
    }
  }
}

// ---------- Modern / Standard / Legacy / Pauper: metagame.info, MTGGoldfish, mtgresults.com ----------
// Each site's name for the format, in its URLs.
const SITES = {
  modern: { mi: 'modern', gf: 'modern', mr: 'modern', md: 'Modern', td: 'modern' },
  standard: { mi: 'standard', gf: 'standard', mr: 'standard', md: 'Standard', td: 'standard' },
  legacy: { mi: 'legacy', gf: 'legacy', mr: 'legacy', md: 'Legacy', td: 'legacy' },
  pauper: { mi: 'pauper', gf: 'pauper', mr: 'pauper', md: 'Pauper', td: 'pauper' },
};
const EXTRA_MAX_NEW = Number(process.env.EXTRA_MAX_NEW || 12); // new events per site per format per run
const MIN_PLAYERS = 8;
const extraStatus = {}; // format -> site -> {ok, at | error}
const hash = (s) => { let h = 5381; for (const ch of String(s)) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0; return h.toString(36); };
const starsFor = (players) => (players >= 128 ? 3 : players >= 64 ? 2 : 1);
const NO_WINNER = /\bleague\b/i; // MTGO leagues publish 5-0 lists, not a bracket
const asCandidate = (e) => ({ name: e.name, date: e.date, players: e.players, winner: e.top?.find((r) => r.rank === 1)?.name || e.winner });

async function addExtraSources(fmtKey, events, decks) {
  const site = SITES[fmtKey];
  const track = (k, fn) => trackSite(fmtKey, k, fn);
  const known = new Set(events.map((e) => String(e.id)));
  const dup = (cand) => events.some((e) => P.sameEvent(asCandidate(e), cand));
  const fresh = (date) => date && ageDays(date) <= LOOKBACK_DAYS && ageDays(date) >= 0;
  const keepList = (id, l, src) => {
    const n = countCards(l.main);
    if (!n) return null;
    decks[id] = { m: l.main, s: l.side, c: [], n, ok: n >= 60, src };
    return id;
  };

  // 1. metagame.info: full top-8 lists and players on each event page
  await track('metagame', async () => {
    const list = [];
    for (let page = 1; page <= 3; page++) {
      const items = P.miList(await getUtf8(`https://metagame.info/en-us/mtg/tournaments/top-8/${site.mi}${page > 1 ? `?page=${page}` : ''}`));
      list.push(...items);
      if (!items.length || items.some((x) => x.date && !fresh(x.date))) break;
    }
    if (!list.length) throw new Error('no tournaments parsed');
    let added = 0;
    for (const it of list) {
      const id = `mi:${hash(it.url)}`;
      if (added >= EXTRA_MAX_NEW || known.has(id) || !fresh(it.date) || NO_WINNER.test(it.name)) continue;
      const ev = P.miEvent(await getUtf8(it.url));
      if (!ev.decks.length || (ev.players && ev.players < MIN_PLAYERS)) continue;
      const cand = { name: ev.name || it.name, date: ev.date || it.date, players: ev.players, winner: ev.decks.find((d) => d.rank === 1)?.name };
      if (dup(cand)) continue;
      events.push({
        id, source: 'metagame', url: it.url, name: cand.name, location: ev.online ? 'Magic Online' : ev.location, date: cand.date, players: ev.players, stars: starsFor(ev.players),
        top: ev.decks.filter((d) => d.rank && d.rank <= 16).map((d, i) => ({ rank: d.rank, rankLabel: d.label, deckId: keepList(`m:${hash(it.url)}${i}`, d, it.url), name: d.name, player: d.player })),
      });
      known.add(id);
      added++;
    }
    return added;
  });

  // 2. MTGGoldfish: standings on the list page, lists on each deck page
  await track('goldfish', async () => {
    const list = P.gfList(await getUtf8(`https://www.mtggoldfish.com/tournaments/${site.gf}`));
    if (!list.length) throw new Error('no tournaments parsed');
    let added = 0;
    for (const t of list) {
      const id = `gf:${t.id}`;
      if (added >= EXTRA_MAX_NEW || known.has(id) || !fresh(t.date) || NO_WINNER.test(t.name)) continue;
      // Events posted as Swiss records ("4 - 0") are listed in finishing order.
      const rows = t.rows.map((r, i) => ({ ...r, rank: r.rank ?? i + 1, label: r.rank ? r.label : `${i + 1} (${r.label})` }));
      if (!rows.length || dup({ name: t.name, date: t.date, winner: rows[0].name })) continue;
      const top = [];
      for (const r of rows.filter((x) => x.rank <= 16)) {
        let deckId = null;
        if (r.deckId && r.rank <= 8) {
          try {
            deckId = keepList(`g:${r.deckId}`, P.gfDeck(await getUtf8(`https://www.mtggoldfish.com/deck/${r.deckId}`)), `https://www.mtggoldfish.com/deck/${r.deckId}#paper`);
          } catch (e) {
            console.warn(`Goldfish deck ${r.deckId}: ${e.message}`);
          }
        }
        top.push({ rank: r.rank, rankLabel: r.label, deckId, name: r.name, player: r.player, ...(r.colors ? { colors: r.colors } : {}) });
      }
      events.push({ id, source: 'goldfish', url: `https://www.mtggoldfish.com/tournament/${t.id}`, name: t.name, location: '', date: t.date, players: null, stars: 1, top });
      known.add(id);
      added++;
    }
    return added;
  });

  // 3. mtgresults.com: standings for many local events, plus the winner's list
  await track('mtgresults', async () => {
    const list = P.mrList(await getUtf8(`https://mtgresults.com/tournaments/${site.mr}`), today);
    if (!list.length) throw new Error('no tournaments parsed');
    let added = 0;
    for (const t of list) {
      const id = `mr:${t.id}`;
      if (added >= EXTRA_MAX_NEW || known.has(id) || !fresh(t.date) || NO_WINNER.test(t.name) || (t.players || 0) < MIN_PLAYERS) continue;
      if (dup({ name: t.name, date: t.date, players: t.players })) continue;
      const url = `https://mtgresults.com/tournaments/${t.id}`;
      const ev = P.mrEvent(await getUtf8(url));
      const winner = ev.standings[0]?.name;
      if (!winner || dup({ name: t.name, date: t.date, players: t.players, winner }) || dup({ name: ev.name || t.name, date: t.date, players: ev.players || t.players, winner })) continue;
      events.push({
        id, source: 'mtgresults', url, name: ev.name || t.name, location: t.online ? `Online${t.location ? `, ${t.location}` : ''}` : t.location, date: t.date, players: ev.players || t.players, stars: starsFor(ev.players || t.players),
        top: ev.standings.filter((d) => d.rank && d.rank <= 16).map((d, i) => ({ rank: d.rank, rankLabel: d.label, deckId: i === 0 && ev.winner ? keepList(`r:${d.key}`, ev.winner, url) : null, name: d.name, player: '', ...(d.colors ? { colors: d.colors } : {}) })),
      });
      known.add(id);
      added++;
    }
    return added;
  });
}

async function trackSite(fmtKey, key, fn) {
  const st = (extraStatus[fmtKey] ||= {});
  const label = `${FORMATS[fmtKey].label} (${key})`;
  try {
    const n = await fn();
    st[key] = { ok: true, at: new Date().toISOString() };
    console.log(`${label}: ${n} new events`);
  } catch (e) {
    st[key] = { ok: false, error: e.message.slice(0, 160) };
    console.warn(`${label} failed: ${e.message}`);
  }
}

// TopDecked draws its page in the browser, so it needs one. The GitHub runner has Chrome; locally
// it is skipped unless playwright-core is installed.
let browser = null;
async function rendered(url, waitFor) {
  if (browser === null) {
    try {
      const { chromium } = await import('playwright-core');
      browser = await chromium.launch({ channel: 'chrome', headless: true });
    } catch (e) {
      browser = false;
      console.warn(`No headless browser (${e.message.split('\n')[0]}); rendered sources are skipped.`);
    }
  }
  if (!browser) throw new Error('no headless browser on this machine');
  const page = await browser.newPage({ userAgent: `Mozilla/5.0 (X11; Linux x86_64) Chrome/130 ${UA}` });
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForSelector(waitFor, { timeout: 30000 });
    await sleep(1500);
    return await page.content();
  } finally {
    await page.close();
  }
}

async function buildFormatHub(fmtKey, prev) {
  const site = SITES[fmtKey];
  const hub = { sources: {} };
  const keep = (key, r, fallback) => {
    hub.sources[key] = r.status.ok ? r.status : { ...r.status, at: prev?.sources?.[key]?.at || null };
    return r.data ?? fallback;
  };
  const md = await settle(`MTGDecks ${site.md}`, async () => {
    let html;
    try {
      html = await getUtf8(`https://mtgdecks.net/${site.md}`, 2);
    } catch (e) {
      html = await rendered(`https://mtgdecks.net/${site.md}`, 'strong[name]'); // Cloudflare sometimes wants a real browser
    }
    const rows = P.mdMeta(html).slice(0, 30);
    if (!rows.length) throw new Error('no archetypes parsed');
    // MTGDecks names its art card by URL slug; resolve each once so the page gets a real Scryfall art id.
    const known = new Map((prev?.mtgdecks || []).filter((r) => r.slug && r.art).map((r) => [r.slug, r]));
    for (const r of rows) {
      r.slug = r.card;
      const hit = known.get(r.slug);
      if (hit) { r.card = hit.card; r.art = hit.art; continue; }
      if (!r.slug) continue;
      try {
        const res = await fetch(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(r.slug)}`, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
        await sleep(120);
        if (!res.ok) continue;
        const c = await res.json();
        r.card = c.name;
        r.art = c.id;
        r.artist = (c.card_faces?.[0] || c).artist || c.artist || '';
      } catch {}
    }
    return rows;
  });
  hub.mtgdecks = keep('mtgdecks', md, prev?.mtgdecks || null);
  const td = await settle(`TopDecked ${site.td}`, async () => {
    const rows = P.tdMeta(await rendered(`https://www.topdecked.com/metagame/${site.td}`, '.tile-item__title'));
    if (!rows.length) throw new Error('no archetypes parsed');
    return rows.slice(0, 30);
  });
  hub.topdecked = keep('topdecked', td, prev?.topdecked || null);
  for (const k of ['metagame', 'goldfish', 'mtgresults']) {
    const st = extraStatus[fmtKey]?.[k] || { ok: false, error: 'not run' };
    hub.sources[k] = st.ok ? st : { ...st, at: prev?.sources?.[k]?.at || null };
  }
  return hub;
}

// ---------- cEDH hub ----------
async function settle(name, fn) {
  try {
    const data = await fn();
    return { data, status: { ok: true, at: new Date().toISOString() } };
  } catch (e) {
    console.warn(`${name}: ${e.message}`);
    return { data: null, status: { ok: false, error: e.message.slice(0, 160) } };
  }
}

async function buildCedhHub(prev) {
  const hub = { sources: {} };
  const keep = (key, r, fallback) => {
    hub.sources[key] = r.status.ok ? r.status : { ...r.status, at: prev?.sources?.[key]?.at || null };
    return r.data ?? fallback;
  };
  const top = await settle('EDHTop16 commanders', async () => {
    const out = {};
    for (const [k, p] of [['month', 'ONE_MONTH'], ['quarter', 'THREE_MONTHS']]) out[k] = C.edhCommanders(await getUtf8(`${E16}/?timePeriod=${p}`)).slice(0, 40);
    if (!out.month.length) throw new Error('no commanders on the page');
    return out;
  });
  hub.commanders = keep('edhtop16', top, prev?.commanders || null);

  const perf = await settle('LearnCEDH', async () => {
    const raw = 'https://raw.githubusercontent.com/evanpierceunm/learncedh/main/';
    const p = C.learnPerformance(await getUtf8(`${raw}deck-performance.json`));
    return { generatedAt: p.generatedAt, window: p.window, decks: p.decks.filter((d) => d.entries >= 20).slice(0, 40) };
  });
  hub.performance = keep('learncedh', perf, prev?.performance || null);

  const ddb = await settle('cEDH Decklist Database', async () => {
    const all = C.parseDDB(await getUtf8('https://cedh-decklist-database.com/'));
    if (!all.length) throw new Error('no entries parsed');
    return all.filter((d) => d.section === 'COMPETITIVE').sort((a, b) => b.updated.localeCompare(a.updated));
  });
  hub.ddb = keep('ddb', ddb, prev?.ddb || null);

  // Reddit often refuses cloud servers; try JSON, then RSS, and keep yesterday's posts otherwise.
  const reddit = await settle('r/CompetitiveEDH', async () => {
    try {
      return C.redditJson(await getUtf8('https://www.reddit.com/r/CompetitiveEDH/top.json?t=week&limit=15', 1)).slice(0, 12);
    } catch {
      return C.redditRss(await getUtf8('https://www.reddit.com/r/CompetitiveEDH/top/.rss?t=week', 1)).slice(0, 12);
    }
  });
  hub.reddit = keep('reddit', reddit, prev?.reddit || null);
  return hub;
}

// ---------- main ----------
async function updateFormat(key, fmt, cards) {
  const events = await readJson(`events/${key}.json`, []);
  const decks = await readDecks(key);
  const known = new Set(events.map((e) => e.id));

  // 1. discover recent events
  const found = new Map();
  for (let page = 1; page <= 6; page++) {
    let list;
    try {
      lastFormatHtml = await get(`${BASE}format?f=${fmt.code}&cp=${page}`);
      list = parseFormatPage(lastFormatHtml);
    } catch (e) {
      console.warn(e.message);
      break;
    }
    if (!list.length) break;
    let fresh = 0;
    for (const ev of list) if (!found.has(ev.id)) { found.set(ev.id, ev); fresh++; }
    const oldest = list.reduce((a, e) => (e.date && e.date < a ? e.date : a), '9999');
    if (!fresh || ageDays(oldest) > LOOKBACK_DAYS) break;
  }
  const todo = [...found.values()]
    .filter((e) => !known.has(e.id) && e.date && ageDays(e.date) <= LOOKBACK_DAYS)
    .filter((e) => !/\bleague\b/i.test(e.name) || isMajor(e)) // MTGO leagues have no winner
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_NEW_EVENTS);
  console.log(`${fmt.label}: ${found.size} listed, ${todo.length} new`);

  // 2. fetch each new event + its top-8 lists
  for (const ev of todo) {
    try {
      const html = await get(`${BASE}event?e=${ev.id}&f=${fmt.code}`);
      const info = parseEventPage(html);
      const top = info.decks.filter((d) => d.rank && d.rank <= 8);
      if (!top.length) continue;
      for (const d of top) {
        const page = d === info.decks[0] ? html : await get(`${BASE}event?e=${ev.id}&d=${d.deckId}&f=${fmt.code}`);
        let l = parseDeckList(page);
        // Lists must be complete: 60+ main for constructed, 100 with the commander for cEDH.
        const need = key === 'cedh' ? 100 : 60;
        const total = (x) => countCards(x.main) + (key === 'cedh' && !x.commanders.length ? countCards(x.side) : 0);
        if (total(l) < need) {
          try {
            const exp = parseMtgoExport(await get(`${BASE}mtgo?d=${d.deckId}`));
            if (key === 'cedh' && exp.side.length && exp.side.length <= 2) {
              exp.commanders = exp.side.map(([, n]) => n);
              exp.main = [...exp.side, ...exp.main];
              exp.side = [];
            }
            if (total(exp) > total(l)) l = exp;
          } catch (e) {
            console.warn(`export for deck ${d.deckId} failed: ${e.message}`);
          }
        }
        if (l.main.length) decks[d.deckId] = { m: l.main, s: l.side, c: l.commanders, n: total(l), ok: total(l) >= need };
      }
      events.push({
        id: ev.id,
        source: 'mtgtop8',
        url: `${BASE}event?e=${ev.id}&f=${fmt.code}`,
        name: ev.name,
        location: ev.location,
        date: info.date || ev.date,
        players: info.players || null,
        stars: Math.max(ev.stars || 0, info.stars || 0),
        top: info.decks.filter((d) => d.rank && d.rank <= 16).map((d) => ({
          rank: d.rank, rankLabel: d.rankLabel, deckId: d.deckId, name: d.name, player: d.player,
        })),
      });
    } catch (e) {
      console.warn(`event ${ev.id} skipped: ${e.message}`);
    }
  }

  if (!found.size) diagnose(fmt.label, lastFormatHtml);

  // 2b. cEDH also takes EDHTop16, which tracks far more cEDH events than MTGTop8.
  if (key === 'cedh') await addEdhTop16(events, decks);
  if (SITES[key]) await addExtraSources(key, events, decks);

  // 3. retention
  const kept = events
    .filter((e) => ageDays(e.date) <= KEEP_EVENTS_DAYS)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.players || 0) - (a.players || 0) || String(b.id).localeCompare(String(a.id)));
  const listIds = new Set(kept.filter((e) => ageDays(e.date) <= KEEP_LISTS_DAYS).flatMap((e) => e.top.map((d) => String(d.deckId))));
  for (const id of Object.keys(decks)) if (!listIds.has(id)) delete decks[id];
  return { events: kept, decks };
}

async function main() {
  await mkdir(new URL('events/', ROOT), { recursive: true });
  await mkdir(new URL('decks/', ROOT), { recursive: true });
  const cards = await readJson('cards.json', {});
  const results = {};
  for (const [key, fmt] of Object.entries(FORMATS)) results[key] = await updateFormat(key, fmt, cards);

  // card data for every list we keep
  const names = new Set();
  for (const { decks } of Object.values(results))
    for (const l of Object.values(decks)) for (const [, n] of [...l.m, ...l.s]) names.add(n);
  // cEDH standings without a list still name their commander(s); look those up for colors.
  for (const e of results.cedh.events) for (const d of e.top) for (const n of d.name.split(' / ')) names.add(n.trim());
  await enrichCards(names, cards);
  for (const n of names) if (!cards[n] && edhCards[n]?.[0]) cards[n] = edhCards[n];

  const prevMeta = await readJson('meta.json', null);
  const hubs = {};
  await mkdir(new URL('hubs/', ROOT), { recursive: true });
  for (const [file, build] of [['hubs/cedh.json', buildCedhHub], ...Object.keys(SITES).map((k) => [`hubs/${k}.json`, (prev) => buildFormatHub(k, prev)])]) {
    const prev = await readJson(file, null);
    hubs[file] = { prev, next: await build(prev) };
  }
  if (browser) await browser.close();

  const meta = { updated: prevMeta?.updated || null, formats: {} };
  for (const [key, fmt] of Object.entries(FORMATS)) {
    const { events, decks } = results[key];
    for (const ev of events) {
      ev.major = isMajor(ev);
      for (const d of ev.top) {
        if (key !== 'cedh') d.name = canonicalName(d.name);
        // cEDH archetypes are commanders: name them the same way whichever site the event came from.
        if (key === 'cedh' && decks[d.deckId]?.c?.length) d.name = [...decks[d.deckId].c].sort().join(' / ');
        let c = deckColors(decks[d.deckId], cards, key);
        if (c === null && key === 'cedh') {
          const parts = d.name.split(' / ').map((n) => cards[n.trim()]);
          if (parts.every(Boolean)) c = sortColors(new Set(parts.flatMap((x) => [...x[1]])));
        }
        if (c !== null) d.colors = c;
      }
    }
    await writeJson(`events/${key}.json`, events);
    await writeDecks(key, decks);
    meta.formats[key] = {
      label: fmt.label,
      events: events.length,
      lastEvent: events[0]?.date || null,
      recent: events.slice(0, 8).map(({ id, name, date, players, stars, major, top, source }) => ({
        id, name, date, players, stars, major, source, winner: top.find((d) => d.rank === 1) || top[0] || null,
      })),
      top: Object.fromEntries([['week', 7], ['month', 30]].map(([k, days]) => [k, topList(events, today, days).map((a) => ({
        ...a, sig: signatureCard(a, events, decks, cards, days, key),
      }))])),
    };
  }
  // which archetypes play each card, for the card lookup's "Where it's played"
  await writeJson('card-index.json', buildCardIndex(results, new Date()));
  // keep cards.json limited to names still in use
  const slim = {};
  for (const n of names) if (cards[n]) slim[n] = cards[n];
  await writeJson('cards.json', slim);
  // Only move the "updated" stamp when the data really changed, so quiet days make no commit.
  const sameData = prevMeta && JSON.stringify({ ...prevMeta, updated: null }) === JSON.stringify({ ...meta, updated: null });
  const now = new Date().toISOString();
  const okOnly = (src) => Object.fromEntries(Object.entries(src || {}).map(([k, v]) => [k, !!v?.ok]));
  let hubsSame = true;
  for (const [file, { prev, next }] of Object.entries(hubs)) {
    const out = { ...next, updated: prev?.updated || null };
    const same = prev && JSON.stringify({ ...prev, sources: okOnly(prev.sources), updated: null }) === JSON.stringify({ ...out, sources: okOnly(out.sources), updated: null });
    if (same) continue;
    hubsSame = false;
    out.updated = now;
    await writeJson(file, out);
  }
  meta.updated = sameData && hubsSame ? prevMeta.updated : now;
  await writeJson('meta.json', meta);
  console.log('Done.', Object.entries(meta.formats).map(([k, f]) => `${k}: ${f.events} events`).join(', '));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
