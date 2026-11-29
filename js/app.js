import { initTheatre, cover, reveal, PAGES, pageIcon } from './theatre.js';
import { COMBOS, WUBRG, parseColorQuery, suggestCombos, pipsHTML, symbolURL, comboName, comboByKey, sortKey, frameVars } from './colors.js';

/* =========================================================================
   Meta Grimoire: what's winning in cEDH, Modern, Standard, Legacy and Pauper.
   Tournament data: ./data/*.json, rebuilt every morning by scripts/update.mjs.
   Card data, art and prices: Scryfall, live.
   ========================================================================= */

const FORMATS = { cedh: 'cEDH', modern: 'Modern', standard: 'Standard', legacy: 'Legacy', pauper: 'Pauper' };
const FMT_KEYS = Object.keys(FORMATS);
const LEGAL_KEY = { cedh: 'commander', modern: 'modern', standard: 'standard', legacy: 'legacy', pauper: 'pauper' };
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const main = $('#main');
const store = {
  get(k, d) { try { const v = sessionStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const fmtDate = (iso) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const money = (v, cur = '$') => (v == null ? '–' : `${cur}${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const finish = (rank) => (rank === 1 ? 'Won' : rank === 2 ? 'Finished second at' : rank <= 4 ? 'Made top 4 at' : rank <= 8 ? 'Made top 8 at' : 'Made top 16 at');

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 1800);
}

/* ---------------- data ---------------- */
const EMBED = (() => { try { return JSON.parse(document.getElementById('embedded-data')?.textContent || 'null'); } catch { return null; } })();
const jsonCache = new Map();
function getJSON(url) {
  if (EMBED?.files && url in EMBED.files) return Promise.resolve(EMBED.files[url]);
  if (!jsonCache.has(url)) {
    const p = fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${url}: ${r.status}`))));
    jsonCache.set(url, p);
    p.catch(() => jsonCache.delete(url));
  }
  return jsonCache.get(url);
}
const loadMeta = () => getJSON('data/meta.json').catch(() => ({ updated: null, formats: {} }));
const loadEvents = (f) => getJSON(`data/events/${f}.json`).catch(() => []);
// Same sharding as scripts/update.mjs: MTGTop8 ids are numbers, EDHTop16 ids are strings.
const shardOf = (id) => {
  if (/^\d+$/.test(String(id))) return Number(id) % 16;
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 16;
};
const loadDeck = (f, id) => getJSON(`data/decks/${f}-${shardOf(id)}.json`).then((d) => d[id] || null).catch(() => null);
const loadHub = (f = 'cedh') => getJSON(`data/hubs/${f}.json`).catch(() => null);
const SOURCE = { mtgtop8: 'MTGTop8', edhtop16: 'EDHTop16', metagame: 'metagame.info', goldfish: 'MTGGoldfish', mtgresults: 'mtgresults.com' };
const HOSTS = { 'topdeck.gg': 'TopDeck.gg', 'mtggoldfish.com': 'MTGGoldfish', 'metagame.info': 'metagame.info', 'mtgresults.com': 'mtgresults.com', 'mtgtop8.com': 'MTGTop8', 'edhtop16.com': 'EDHTop16' };
const hostName = (url) => { try { return HOSTS[new URL(url).hostname.replace(/^www\./, '')] || 'the source'; } catch { return 'the source'; } };
const eventUrl = (ev) => ev?.url || (ev && /^\d+$/.test(String(ev.id)) ? `https://www.mtgtop8.com/event?e=${ev.id}` : null);
const sourceName = (ev) => SOURCE[ev?.source] || 'MTGTop8';
let cardsMap = {};
const cardsReady = getJSON('data/cards.json').then((m) => (cardsMap = m || {})).catch(() => {});

/* Scryfall, politely queued (about 10 requests a second at most, as their docs ask) */
let sfGate = Promise.resolve();
let sfLast = 0;
function sf(pathOrUrl, { fresh = false } = {}) {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `https://api.scryfall.com${pathOrUrl}`;
  if (!fresh && jsonCache.has(url)) return jsonCache.get(url);
  const gate = sfGate.then(async () => {
    const wait = sfLast + 100 - performance.now();
    if (wait > 0) await sleep(wait);
    sfLast = performance.now();
  });
  sfGate = gate.catch(() => {});
  const p = gate
    .then(() => fetch(url, { headers: { Accept: 'application/json' } }))
    .then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.details || `Scryfall answered ${r.status}`), { status: r.status });
      return j;
    });
  if (!fresh) {
    jsonCache.set(url, p);
    p.catch(() => jsonCache.delete(url));
  }
  return p;
}

const imgById = (id, ver = 'normal') => `https://cards.scryfall.io/${ver}/front/${id[0]}/${id[1]}/${id}.jpg`;
const imgByName = (name, ver = 'normal') => {
  const c = cardsMap[name];
  return c?.[0] ? imgById(c[0], ver) : `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}&format=image&version=${ver}`;
};
const faceImgs = (card, ver = 'normal') => {
  if (card.image_uris) return [card.image_uris[ver]];
  return (card.card_faces || []).map((f) => f.image_uris?.[ver]).filter(Boolean);
};

/* ---------------- hover preview: follows the pointer on rAF, image decoded before it shows ---------------- */
const preview = (() => {
  const el = $('#preview');
  const [front, back] = $$('img', el);
  const decoded = new Set();
  let target = null, shown = false, mx = 0, my = 0, raf = 0, touchMode = false;
  const dims = () => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const w = (matchMedia('(max-width: 860px)').matches ? 13.125 : 16.25) * rem;
    return { w: el.classList.contains('dfc') ? w * 2 + 8 : w, h: Math.round((w * 680) / 488) };
  };
  function place() {
    raf = 0;
    const { w, h } = dims();
    let x, y;
    if (touchMode) {
      x = (innerWidth - w) / 2;
      y = (innerHeight - h) / 2;
    } else {
      x = mx + 28;
      if (x + w > innerWidth - 10) x = mx - 28 - w;
      x = Math.max(10, x);
      y = Math.min(Math.max(my - h / 2, 10), innerHeight - h - 10);
    }
    el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }
  const urlsFor = (t) => (t.dataset.img ? [t.dataset.img, t.dataset.img2].filter(Boolean) : t.dataset.card ? [imgByName(t.dataset.card)] : []);
  function decode(url) {
    if (decoded.has(url)) return Promise.resolve();
    const im = new Image();
    im.decoding = 'async';
    im.src = url;
    return (im.decode ? im.decode() : new Promise((r) => (im.onload = r))).then(() => decoded.add(url)).catch(() => {});
  }
  function show(t, touch = false) {
    target = t;
    touchMode = touch;
    const [a, b] = urlsFor(t);
    if (!a) return;
    Promise.all([decode(a), b ? decode(b) : null]).then(() => {
      if (target !== t) return;
      front.src = a;
      el.classList.toggle('dfc', !!b);
      if (b) back.src = b;
      place();
      el.classList.add('show');
      shown = true;
    });
  }
  function hide() { target = null; shown = false; el.classList.remove('show'); }
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const t = e.target.closest?.('[data-card],[data-img]');
    if (!t || t === target) return;
    mx = e.clientX; my = e.clientY;
    show(t);
  });
  document.addEventListener('pointerout', (e) => {
    if (!target || e.pointerType === 'touch') return;
    if (e.relatedTarget?.closest?.('[data-card],[data-img]') !== target) hide();
  });
  document.addEventListener('pointermove', (e) => {
    mx = e.clientX; my = e.clientY;
    if (shown && !touchMode && !raf) raf = requestAnimationFrame(place);
  }, { passive: true });
  // phones: tap a card name to see it large, tap anywhere to put it away
  document.addEventListener('click', (e) => {
    if (!touchMode && !matchMedia('(hover: none)').matches) return;
    const t = e.target.closest?.('[data-card]');
    if (t && !t.closest('a,button') && t !== target) { show(t, true); return; }
    if (shown) hide();
  });
  addEventListener('scroll', () => { if (shown && touchMode) hide(); }, { passive: true });
  return { hide, warm: (urls) => urls.forEach((u) => decode(u)) };
})();

/* ---------------- official art in page heads (Scryfall art_crop, artist credited) ---------------- */
const ART_POOLS = {
  home: ['Ragavan, Nimble Pilferer', 'The One Ring', 'Force of Will', 'Sheoldred, the Apocalypse', "Thassa's Oracle", 'Orcish Bowmasters', 'Atraxa, Grand Unifier', 'Murktide Regent', "Urza's Saga", 'Emrakul, the Aeons Torn'],
  events: ['Elesh Norn, Mother of Machines', 'Teferi, Time Raveler', 'Solitude', 'Grief', 'Fury', 'Archon of Cruelty'],
  colors: ['Niv-Mizzet, Parun', 'Kenrith, the Returned King', 'Jodah, the Unifier', 'Omnath, Locus of Creation', 'Najeela, the Blade-Blossom', 'Tymna the Weaver'],
  cards: ['Jace, the Mind Sculptor', 'Mox Opal', 'Brainstorm', 'Lightning Bolt', 'Dark Ritual', 'Sol Ring'],
  modern: ['Ragavan, Nimble Pilferer', 'Solitude', "Urza's Saga", 'Primeval Titan', 'Orcish Bowmasters', 'Amulet of Vigor'],
  standard: ['Llanowar Elves', 'Kaito, Bane of Nightmares', 'Fabled Passage', 'Cut Down', 'Go for the Throat', 'Duress'],
  legacy: ['Force of Will', 'Brainstorm', 'Wasteland', 'Daze', 'Ponder', 'Sneak Attack'],
  pauper: ['Lightning Bolt', 'Counterspell', 'Kor Skyfisher', 'Ninja of the Deep Hours', 'Gurmag Angler', 'Moment\'s Peace', 'Spellstutter Sprite'],
  cedh: ["Thassa's Oracle", 'Demonic Consultation', 'Kinnan, Bonder Prodigy', 'Rhystic Study', 'Mana Crypt', 'Ad Nauseam', 'Underworld Breach'],
  deck: ['Wrenn and Six', 'Thoughtseize', 'Snapcaster Mage', 'Fable of the Mirror-Breaker', 'Ponder', 'Counterspell', 'Tolarian Terror', 'Myr Enforcer'],
};
async function loadArt(scope) {
  const box = $(`[data-art="${scope}"]`, main);
  if (!box) return;
  const pool = ART_POOLS[scope];
  if (!pool) return;
  const name = pool[Math.floor(Math.random() * pool.length)];
  try {
    const c = await sf(`/cards/named?exact=${encodeURIComponent(name)}`);
    const face = c.image_uris ? c : c.card_faces?.[0];
    const url = face?.image_uris?.art_crop;
    if (!url) return;
    await new Promise((res, rej) => { const i = new Image(); i.onload = res; i.onerror = rej; i.src = url; });
    const art = $('.head-art', box);
    art.style.backgroundImage = `url("${url}")`;
    art.classList.add('ready');
    const credit = $('.credit', box);
    credit.innerHTML = `<a href="${esc(c.scryfall_uri)}" target="_blank" rel="noopener" data-img="${esc(faceImgs(c)[0])}">${esc(c.name)}</a>, illustrated by ${esc(face.artist || c.artist)}. © Wizards of the Coast`;
    credit.hidden = false;
  } catch {}
}
const headHTML = (scope, left, right = '') => `
  <div class="head" data-art="${scope}">
    <div class="head-art"></div>
    <div class="wrap head-inner"><div>${left}</div><div>${right}</div></div>
    <p class="credit" hidden></p>
  </div>`;

/* ---------------- three random cards, a fresh three on every page switch ---------------- */
const RANDOM_Q = encodeURIComponent('game:paper -is:funny -t:basic -is:token (r:r or r:m)');
const handBuf = [];
let handFill = null;
// One search page (175 cards, from a random spot in price order so names and sets mix) feeds the
// hand for the whole visit: a single request instead of one /cards/random call per card.
let randPool = null; // a promise, shared by every caller until its cards run out
async function nextRandomCard() {
  const cur = randPool;
  if (cur && !(await cur).length && randPool === cur) randPool = null;
  randPool ??= (async () => {
    const page = 1 + Math.floor(Math.random() * 40);
    const r = await sf(`/cards/search?q=${RANDOM_Q}&unique=cards&order=usd&page=${page}`).catch(() => sf(`/cards/search?q=${RANDOM_Q}&unique=cards&order=usd`)).catch(() => ({}));
    return shuffle((r.data || []).filter((c) => faceImgs(c)[0]));
  })();
  return (await randPool).pop();
}
async function fetchRandomCard() {
  const c = await nextRandomCard();
  if (!c) return null;
  const imgs = faceImgs(c);
  if (!imgs[0]) return null;
  await new Promise((r) => { const i = new Image(); i.onload = r; i.onerror = r; i.src = imgs[0]; });
  return { name: c.name, img: imgs[0], img2: imgs[1], card: c };
}
function refillHand() {
  if (handFill) return handFill;
  handFill = (async () => {
    while (handBuf.length < 6) {
      const c = await fetchRandomCard().catch(() => null);
      if (c) handBuf.push(c); else break;
    }
  })().finally(() => (handFill = null));
  return handFill;
}
async function renderHand(box) {
  if (!box) return;
  box.innerHTML = '<div class="fcard"></div><div class="fcard"></div><div class="fcard"></div>';
  const picks = handBuf.splice(0, 3);
  if (picks.length < 3) {
    const more = await Promise.all(Array.from({ length: 3 - picks.length }, () => fetchRandomCard().catch(() => null)));
    picks.push(...more.filter(Boolean));
  }
  if (!box.isConnected) { handBuf.unshift(...picks); return; }
  $$('.fcard', box).forEach((el, i) => {
    const p = picks[i];
    if (!p) return;
    el.innerHTML = `<img src="${esc(p.img)}" alt="${esc(p.name)}" decoding="async">`;
    el.dataset.img = p.img;
    if (p.img2) el.dataset.img2 = p.img2;
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.addEventListener('click', () => openCard(p.card));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') openCard(p.card); });
    setTimeout(() => el.classList.add('in'), 80 * i);
  });
  refillHand(); // load the next three now so the next switch is instant
}

/* ---------------- page size: scales every rem-based measure together ---------------- */
const ZOOM_STEPS = [0.8, 0.87, 0.93, 1, 1.07, 1.15];
const BASE_PCT = 93.75; // design default: 15px text on a 16px browser
function setZoom(i, save = true) {
  i = Math.max(0, Math.min(ZOOM_STEPS.length - 1, i));
  document.documentElement.style.fontSize = `${BASE_PCT * ZOOM_STEPS[i]}%`;
  const out = $('.zoom output');
  if (out) out.textContent = `${Math.round(ZOOM_STEPS[i] * 100)}%`;
  $$('.zoom button').forEach((b) => (b.disabled = (b.dataset.z === '-1' && i === 0) || (b.dataset.z === '1' && i === ZOOM_STEPS.length - 1)));
  if (save) try { localStorage.setItem('pageZoom', String(i)); } catch {}
  setZoom.i = i;
}
$('.topbar').insertAdjacentHTML('beforeend', '<div class="zoom" role="group" aria-label="Page size"><button data-z="-1" aria-label="Make the page smaller">−</button><output aria-live="polite"></output><button data-z="1" aria-label="Make the page larger">+</button></div>');
$$('.zoom button').forEach((b) => b.addEventListener('click', () => setZoom(setZoom.i + Number(b.dataset.z))));
setZoom((() => { try { const v = localStorage.getItem('pageZoom'); return v == null ? 3 : Number(v); } catch { return 3; } })(), false);
initTheatre({ setZoom, zoomIndex: () => setZoom.i, zoomSteps: ZOOM_STEPS });

/* ---------------- router ---------------- */
let viewKeys = null; // per-view keyboard handler
/* =========================================================================
   Things kept on this device (the session store above forgets when the tab closes)
   ========================================================================= */
const keep = {
  get(k, d) { try { const v = localStorage.getItem(`mg.${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`mg.${k}`, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(`mg.${k}`); } catch {} },
};
// One key per card for matching lists and collections: lower case, front face only.
const cardKey = (n) => String(n).toLowerCase().split(/\s*\/\/?\s*/)[0].trim();
const BASIC_KEYS = new Set(['plains', 'island', 'swamp', 'mountain', 'forest', 'wastes', 'snow-covered plains', 'snow-covered island', 'snow-covered swamp', 'snow-covered mountain', 'snow-covered forest', 'snow-covered wastes']);

/* =========================================================================
   PRICES: the cheapest printing of each card, from Scryfall (cheapest:usd / cheapest:tix)
   ========================================================================= */
const priceCache = new Map(); // card name -> { usd, tix }
async function priceCards(names) {
  const need = [...new Set(names)].filter((n) => !priceCache.has(n));
  if (!need.length) return priceCache;
  for (const n of need) priceCache.set(n, { usd: null, tix: null });
  const pick = (kind) => async (chunk) => {
    const q = `(${chunk.map((n) => `!"${n.replace(/"/g, '')}"`).join(' or ')}) cheapest:${kind}`;
    try {
      let page = await sf(`/cards/search?q=${encodeURIComponent(q)}`);
      const found = [...page.data];
      while (page.has_more) { page = await sf(page.next_page); found.push(...page.data); }
      const byKey = new Map();
      for (const c of found) {
        byKey.set(c.name.toLowerCase(), c);
        for (const f of c.card_faces || []) if (!byKey.has(f.name.toLowerCase())) byKey.set(f.name.toLowerCase(), c);
      }
      for (const n of chunk) {
        const c = byKey.get(n.toLowerCase()) || byKey.get(cardKey(n));
        if (!c) continue;
        const p = priceCache.get(n);
        if (kind === 'usd') {
          const v = c.prices?.usd ?? c.prices?.usd_foil ?? c.prices?.usd_etched;
          p.usd = v == null ? null : Number(v);
          // The same answer carries what the curve needs, so fill any gap in the card table too.
          if (!cardsMap[n]?.[5]) {
            const face = c.card_faces?.[0] || c;
            const type = face.type_line || c.type_line || '';
            cardsMap[n] = [c.id, (c.color_identity || []).join(''), /Land/.test(type) ? 1 : 0, c.cmc ?? 0, face.artist || c.artist || '', typeLetter(type)];
          }
        } else {
          p.tix = c.prices?.tix == null ? null : Number(c.prices.tix);
        }
      }
    } catch {}
  };
  const chunks = [];
  for (let i = 0; i < need.length; i += 20) chunks.push(need.slice(i, i + 20));
  for (const c of chunks) await pick('usd')(c);
  for (const c of chunks) await pick('tix')(c);
  return priceCache;
}
const tix = (v) => (v == null ? '–' : `${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} tix`);

/* =========================================================================
   EXPORTS: Arena, MTGO and Moxfield
   ========================================================================= */
function exportList(list, kind) {
  const cmd = list.c || [];
  const cset = new Set(cmd);
  const body = list.m.filter(([, n]) => !cset.has(n));
  const side = list.s || [];
  // MTGO writes split cards as "Fire/Ice"; Arena and Moxfield use "Fire // Ice".
  const nm = (n) => (kind === 'mtgo' ? n.replace(/\s*\/\/\s*/g, '/') : n);
  const lines = (rows) => rows.map(([q, n]) => `${q} ${nm(n)}`);
  if (kind === 'mtgo') {
    // MTGO's text import: main deck, a blank line, then the sideboard. A commander goes in the sideboard.
    const sb = [...cmd.map((n) => [1, n]), ...side];
    return [...lines(body), ...(sb.length ? ['', ...lines(sb)] : [])].join('\r\n');
  }
  return [
    ...(cmd.length ? ['Commander', ...lines(cmd.map((n) => [1, n])), ''] : []),
    'Deck', ...lines(body),
    ...(side.length ? ['', 'Sideboard', ...lines(side)] : []),
  ].join('\n');
}
const fileSafe = (s) => String(s || 'decklist').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'decklist';
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
async function copyText(text, ok) {
  try { await navigator.clipboard.writeText(text); toast(ok); return true; } catch { toast('Your browser blocked copying. Try the download instead.'); return false; }
}

/* =========================================================================
   DECK STATS: price, mana curve and card types, drawn under the deck's header
   ========================================================================= */
const TYPE_NAMES = { C: 'Creatures', I: 'Instants', S: 'Sorceries', E: 'Enchantments', A: 'Artifacts', P: 'Planeswalkers', B: 'Battles', L: 'Lands', O: 'Other' };
function deckStatsHTML() {
  return `<section class="block wrap dstats" aria-label="Deck statistics">
    <div class="ds-grid">
      <div class="ds-box ds-price"><h3>Price</h3>
        <p class="ds-big" id="dsUsd"><span class="soft">Pricing…</span></p>
        <p class="ds-sub" id="dsTix"></p>
        <ol class="ds-top" id="dsTop"></ol>
        <p class="fine">Cheapest printing of every card, main deck and sideboard, from Scryfall's daily prices.</p></div>
      <div class="ds-box ds-curve"><h3>Mana curve</h3><div class="curve" id="dsCurve"></div><p class="ds-sub" id="dsAvg"></p></div>
      <div class="ds-box ds-types"><h3>Card types</h3><ul class="types" id="dsTypes"></ul></div>
      <div class="ds-box ds-export"><h3>Take it with you</h3>
        <div class="ex-list">
          <button class="ex" type="button" data-exp="arena"><b>Copy for Arena</b><span>Then in Arena: Decks, Import.</span></button>
          <button class="ex" type="button" data-exp="mtgo"><b>Download for MTGO</b><span>A .txt file for MTGO's deck import.</span></button>
          <button class="ex" type="button" data-exp="moxfield"><b>Copy and open Moxfield</b><span>Create a deck there, choose Import and paste.</span></button>
        </div></div>
    </div>
  </section>`;
}
async function fillDeckStats(list, name, token) {
  const rows = [...list.m, ...(list.s || [])];
  const names = [...new Set(rows.map(([, n]) => n))];
  const missing = names.filter((n) => !cardsMap[n]?.[5]);
  if (missing.length) await enrichCards(missing);
  if (stale(token)) return;
  const info = (n) => cardsMap[n] || [];
  const land = (n) => info(n)[2] === 1 || info(n)[5] === 'L';

  // curve: main-deck spells, commander included
  const spells = list.m.filter(([, n]) => !land(n));
  const buckets = Array(8).fill(0);
  let mvSum = 0, mvN = 0;
  for (const [q, n] of spells) {
    const v = Math.max(0, Math.round(info(n)[3] ?? 0));
    buckets[Math.min(v, 7)] += q;
    mvSum += v * q; mvN += q;
  }
  const top = Math.max(1, ...buckets);
  $('#dsCurve').innerHTML = buckets.map((c, i) => `<span class="cv" style="--h:${(c / top).toFixed(3)}" title="${plural(c, 'card')} at mana value ${i === 7 ? '7 or more' : i}"><b>${c || ''}</b><i></i><em>${i === 7 ? '7+' : i}</em></span>`).join('');
  $('#dsAvg').textContent = mvN ? `Average mana value ${(mvSum / mvN).toFixed(2)} across ${plural(mvN, 'spell')}.` : '';

  // types: main deck, each card counted once by its main type
  const byType = new Map();
  for (const [q, n] of list.m) {
    const t = land(n) ? 'L' : info(n)[5] || 'O';
    byType.set(t, (byType.get(t) || 0) + q);
  }
  const totalMain = countRows(list.m) || 1;
  const order = ['C', 'I', 'S', 'E', 'A', 'P', 'B', 'O', 'L'].filter((t) => byType.get(t));
  $('#dsTypes').innerHTML = order.map((t) => `<li><span>${TYPE_NAMES[t]}</span><span class="tb"><i style="--w:${(byType.get(t) / totalMain).toFixed(3)}"></i></span><b>${byType.get(t)}</b></li>`).join('');

  // price
  await priceCards(names);
  if (stale(token)) return;
  let usd = 0, t = 0, noUsd = 0;
  const each = [];
  for (const [q, n] of rows) {
    const p = priceCache.get(n) || {};
    if (p.usd == null) noUsd += q; else { usd += p.usd * q; each.push([n, p.usd * q, q, p.usd]); }
    if (p.tix != null) t += p.tix * q;
  }
  $('#dsUsd').innerHTML = `${money(usd)}<span class="soft"> paper</span>`;
  $('#dsTix').textContent = `${tix(t)} on MTGO${noUsd ? `. ${plural(noUsd, 'card')} had no paper price.` : '.'}`;
  const dear = each.sort((a, b) => b[1] - a[1]).slice(0, 5);
  $('#dsTop').innerHTML = dear.map(([n, sum, q, one]) => `<li><button type="button" class="cline" data-card="${esc(n)}"><span class="q">${q}</span><span class="nm">${esc(n)}</span><span class="pr">${money(sum)}</span></button></li>`).join('');
  void name;
}
function wireExports(list, name) {
  $$('[data-exp]').forEach((b) => b.addEventListener('click', async () => {
    const k = b.dataset.exp;
    if (k === 'arena') return copyText(exportList(list, 'arena'), 'Copied in Arena format');
    if (k === 'mtgo') { download(`${fileSafe(name)}.txt`, exportList(list, 'mtgo')); return toast('Saved a .txt for MTGO'); }
    // Moxfield can't be filled from another site, so copy the list and open Moxfield for the paste.
    const tab = window.open('https://www.moxfield.com/', '_blank', 'noopener');
    await copyText(exportList(list, 'moxfield'), 'Copied. On Moxfield, create a deck, choose Import and paste.');
    void tab;
  }));
}

/* =========================================================================
   ARCHETYPE PAGE: every recent finish, how its share moved, and the cards its lists agree on
   ========================================================================= */
const archHref = (fmt, name) => `#/arch/${fmt}/${encodeURIComponent(name)}`;
const mondayOf = (iso) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
async function viewArch([fmt, name], token) {
  if (!FORMATS[fmt] || !name) return viewEvents([fmt], token);
  const [events, meta] = await Promise.all([loadEvents(fmt), loadMeta(), cardsReady]);
  if (stale(token)) return;
  const key = name.toLowerCase();
  const finishes = [];
  for (const ev of events) for (const d of ev.top) if (d.name.toLowerCase() === key) finishes.push({ ev, d });
  finishes.sort((a, b) => b.ev.date.localeCompare(a.ev.date) || a.d.rank - b.d.rank);
  const shown = finishes[0]?.d.name || name;
  const colors = finishes.find((x) => x.d.colors)?.d.colors;
  const wins = finishes.filter((x) => x.d.rank === 1).length;
  const top8 = finishes.filter((x) => x.d.rank <= 8).length;
  const evCount = new Set(finishes.map((x) => x.ev.id)).size;
  const rankIn = (w) => (meta.formats?.[fmt]?.top?.[w] || []).find((a) => a.name.toLowerCase() === key);
  const rw = rankIn('week'), rm = rankIn('month');
  const standing = [rw && `number ${rw.rank} this week`, rm && `number ${rm.rank} this month`].filter(Boolean).join(' and ');
  const bestList = finishes.find((x) => x.d.deckId != null);

  main.innerHTML = `
    ${headHTML('deck', `
      <a class="back" href="#/events/${fmt}">${FORMATS[fmt]} tournaments</a>
      <h1>${esc(shown)} ${pipsHTML(colors, 30)}</h1>
      <p class="lede">${finishes.length
        ? `${plural(top8, 'top 8 finish', 'top 8 finishes')} and ${plural(wins, 'win')} across ${plural(evCount, `${FORMATS[fmt]} tournament`)} in the last 120 days${standing ? `. It's ${standing} in the top 10` : ''}.`
        : `No ${FORMATS[fmt]} finishes for this archetype in the last 120 days.`}</p>
      <div class="actions">${bestList ? `<a class="btn" href="${deckHref(fmt, bestList.d.deckId, bestList.ev.id)}">Open the newest list</a>` : ''}<a class="btn quiet" href="#home/${fmt}">${FORMATS[fmt]} top 10</a></div>`)}
    ${finishes.length ? `
    <section class="block wrap">
      <div class="block-head"><div><h2>Share of top 8s, week by week</h2>
        <p>Each bar is the archetype's part of every top 8 slot we tracked that week. Hover a bar for the numbers.</p></div></div>
      <div class="sharechart" id="sharechart"></div>
    </section>
    <section class="block wrap">
      <div class="block-head"><div><h2>What the lists agree on</h2><p id="agreeNote">Reading the newest lists…</p></div>
        <span class="seg" role="group" aria-label="Part of the deck"><button data-part="m" aria-pressed="true">Main deck</button><button data-part="s" aria-pressed="false">Sideboard</button></span></div>
      <div id="agree"></div>
    </section>
    <section class="block wrap">
      <div class="block-head"><div><h2>Every finish</h2><p>Newest first. Each opens its list, or its tournament when no list was published.</p></div></div>
      <div class="ledger" id="finishes"></div>
    </section>` : `<section class="block wrap"><div class="note">Try the <a href="#/events/${fmt}">${FORMATS[fmt]} tournaments</a> for the names in use right now.</div></section>`}`;
  loadArt('deck');
  if (!finishes.length) return;

  // weekly share of top 8 slots
  const slots = new Map(), mine = new Map();
  for (const ev of events) {
    const w = mondayOf(ev.date);
    const n = ev.top.filter((d) => d.rank <= 8).length;
    slots.set(w, (slots.get(w) || 0) + n);
    mine.set(w, (mine.get(w) || 0) + ev.top.filter((d) => d.rank <= 8 && d.name.toLowerCase() === key).length);
  }
  const weeks = [...slots.keys()].sort();
  const pts = weeks.map((w) => ({ w, n: mine.get(w) || 0, of: slots.get(w), s: slots.get(w) ? (mine.get(w) || 0) / slots.get(w) : 0 }));
  const max = Math.max(0.05, ...pts.map((p) => p.s));
  const nice = Math.ceil(max * 20) / 20; // round up to 5%
  const W = 720, H = 200, L = 36, B = 26, bw = (W - L) / Math.max(1, pts.length);
  const y = (s) => H - B - (s / nice) * (H - B - 8);
  const label = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const every = Math.max(1, Math.ceil(pts.length / 8));
  $('#sharechart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Weekly share of top 8 slots for ${esc(shown)}">
    ${[0, 0.5, 1].map((f) => `<g class="grid"><line x1="${L}" x2="${W}" y1="${y(nice * f)}" y2="${y(nice * f)}"/><text x="${L - 6}" y="${y(nice * f) + 4}" text-anchor="end">${Math.round(nice * f * 100)}%</text></g>`).join('')}
    ${pts.map((p, i) => `<g class="bar${p.n ? '' : ' none'}"><title>Week of ${label(p.w)}: ${p.n} of ${p.of} top 8 slots (${(p.s * 100).toFixed(1)}%)</title>
      <rect x="${(L + i * bw + bw * 0.16).toFixed(1)}" y="${y(p.s).toFixed(1)}" width="${(bw * 0.68).toFixed(1)}" height="${Math.max(p.n ? 2 : 1, H - B - y(p.s)).toFixed(1)}" rx="2"/>
      ${i % every === 0 ? `<text class="x" x="${(L + i * bw + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${label(p.w)}</text>` : ''}</g>`).join('')}
  </svg>`;

  // finishes
  $('#finishes').innerHTML = finishes.slice(0, 80).map(({ ev, d }) => `
    <a class="row" href="${deckHref(fmt, d.deckId, ev.id)}" style="${frameVars(d.colors || colors)}">
      <span class="stripe"></span>
      <span class="main"><strong>${esc(d.rankLabel ? (/^\d+$/.test(String(d.rankLabel)) ? ordinal(d.rank) : d.rankLabel) : ordinal(d.rank))}</strong> <span>${esc(ev.name)}${d.player ? `, ${playerLink(d.player)}` : ''}${d.deckId == null ? ' (no list published)' : ''}</span></span>
      <span class="side">${fmtDate(ev.date)}<br>${sourceName(ev)}</span>
    </a>`).join('');

  // card agreement across the newest 20 lists
  const ids = [...new Set(finishes.filter((x) => x.d.deckId != null).map((x) => x.d.deckId))].slice(0, 20);
  const lists = (await Promise.all(ids.map((id) => loadDeck(fmt, id)))).filter(Boolean);
  if (stale(token)) return;
  let part = 'm';
  const draw = () => {
    if (!lists.length) { $('#agreeNote').textContent = 'No lists are stored for this archetype yet.'; $('#agree').innerHTML = ''; return; }
    const tally = new Map();
    for (const l of lists) {
      const seen = new Map();
      for (const [q, n] of part === 'm' ? l.m : l.s || []) seen.set(n, (seen.get(n) || 0) + q);
      for (const [n, q] of seen) { const t = tally.get(n) || { n, lists: 0, copies: 0 }; t.lists++; t.copies += q; tally.set(n, t); }
    }
    const all = [...tally.values()].sort((a, b) => b.lists - a.lists || b.copies - a.copies || a.n.localeCompare(b.n));
    const N = lists.length;
    const groups = [
      ['Core', 'In at least three quarters of the lists.', all.filter((t) => t.lists / N >= 0.75)],
      ['Flex', 'In a quarter to three quarters of the lists.', all.filter((t) => t.lists / N >= 0.25 && t.lists / N < 0.75)],
      ['Spice', 'Rare picks, in fewer than a quarter.', all.filter((t) => t.lists / N < 0.25).slice(0, 16)],
    ].filter(([, , g]) => g.length);
    $('#agreeNote').textContent = `From the newest ${plural(N, 'stored list')}. Copies is the average among lists that play the card.`;
    $('#agree').innerHTML = groups.length ? `<div class="agree">${groups.map(([t, sub, g]) => `<div class="ag-col"><h3>${t}</h3><p class="soft">${sub}</p>
      <ol>${g.map((c) => `<li><button type="button" class="ag" data-card="${esc(c.n)}" title="See every printing of ${esc(c.n)}">
        <span class="nm">${esc(c.n)}</span><span class="cp">${(c.copies / c.lists).toFixed(1)}×</span>
        <span class="pc"><i style="--w:${(c.lists / N).toFixed(3)}"></i></span><span class="of">${c.lists}/${N}</span></button></li>`).join('')}</ol></div>`).join('')}</div>`
      : '<div class="note">These lists have no sideboard.</div>';
  };
  draw();
  $$('[data-part]').forEach((b) => b.addEventListener('click', () => { part = b.dataset.part; $$('[data-part]').forEach((x) => x.setAttribute('aria-pressed', x === b)); draw(); }));
  $('#agree').addEventListener('click', (e) => { const t = e.target.closest('[data-card]'); if (t) location.hash = `#/printings/${encodeURIComponent(t.dataset.card)}`; });
}
const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };

/* =========================================================================
   WHAT CAN I BUILD: your collection against every top-10 list
   ========================================================================= */
function splitCSV(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}
function parseCollection(text) {
  const own = new Map();
  const add = (name, q) => {
    const n = String(name || '').replace(/\s+\([A-Za-z0-9]{2,6}\)(\s+[\w★-]+)?(\s+\*[A-Z]\*)*\s*$/, '').replace(/\s+\*[A-Z]\*\s*$/, '').replace(/\s+\[[^\]]+\]\s*$/, '').trim();
    if (!n || !(q > 0)) return;
    const k = cardKey(n);
    own.set(k, (own.get(k) || 0) + q);
  };
  const lines = String(text).split(/\r?\n/).filter((l) => l.trim());
  const head = lines[0] ? splitCSV(lines[0]).map((s) => s.trim().toLowerCase()) : [];
  const ni = head.findIndex((c) => ['name', 'card name', 'card', 'cardname'].includes(c));
  if (ni >= 0 && head.length > 1) {
    const qi = head.findIndex((c) => ['count', 'quantity', 'qty', 'amount', 'have'].includes(c));
    for (const l of lines.slice(1)) { const c = splitCSV(l); add(c[ni], qi >= 0 ? parseInt(c[qi], 10) : 1); }
  } else {
    for (const raw of lines) {
      const l = raw.trim();
      if (/^(deck|sideboard|commander|companion|maybeboard|about|name\b)/i.test(l) || /^(\/\/|#)/.test(l) || /:$/.test(l)) continue;
      const m = l.match(/^(\d+)\s*x?\s+(.+)$/i);
      m ? add(m[2], parseInt(m[1], 10)) : add(l, 1);
    }
  }
  return own;
}
async function viewBuild(_, token) {
  const meta = await loadMeta();
  if (stale(token)) return;
  const saved = keep.get('collection', null);
  const win = store.get('buildWin', 'month');
  const fmtPick = store.get('buildFmt', 'all');
  const withSide = store.get('buildSide', true);

  main.innerHTML = `
    ${headHTML('cards', `
      <h1>What can I build?</h1>
      <p class="lede">Add the cards you own and see how close you are to every deck in the top 10s, with what's missing and what it costs. Your collection stays in this browser; nothing is uploaded.</p>`)}
    <section class="block wrap">
      <div class="build-in">
        <div class="bi-paste">
          <label for="coll"><h2>Your collection</h2></label>
          <p class="soft">Paste lines like <code>4 Lightning Bolt</code>, or drop a CSV or text export from Moxfield, Archidekt, Deckbox, ManaBox or Dragon Shield. Moxfield links can't be read by other sites, so use its export.</p>
          <textarea class="field" id="coll" rows="7" placeholder="4 Lightning Bolt&#10;2 Ragavan, Nimble Pilferer&#10;1 The One Ring" spellcheck="false"></textarea>
          <div class="actions">
            <button class="btn" id="cSave">Use these cards</button>
            <label class="btn quiet" for="cFile">Upload a file<input type="file" id="cFile" accept=".csv,.txt,text/csv,text/plain" hidden></label>
            <button class="btn quiet" id="cClear" ${saved ? '' : 'hidden'}>Forget my collection</button>
          </div>
          <p class="cstat" id="cStat" aria-live="polite"></p>
        </div>
      </div>
    </section>
    <section class="block wrap" id="buildOut" hidden>
      <div class="block-head"><div><h2>Closest decks</h2><p id="bNote"></p></div>
        <div class="b-opts">
          <span class="seg" role="group" aria-label="Format"><button data-bfmt="all" aria-pressed="${fmtPick === 'all'}">All</button>${FMT_KEYS.map((f) => `<button data-bfmt="${f}" aria-pressed="${fmtPick === f}">${FORMATS[f]}</button>`).join('')}</span>
          <span class="seg" role="group" aria-label="Time window"><button data-bwin="week" aria-pressed="${win === 'week'}">Week</button><button data-bwin="month" aria-pressed="${win === 'month'}">Month</button></span>
          <label class="chk"><input type="checkbox" id="bSide" ${withSide ? 'checked' : ''}> Count sideboards</label>
        </div></div>
      <div id="bList"></div>
    </section>`;
  loadArt('cards');

  let own = saved ? new Map(saved.cards) : null;
  const stat = () => {
    if (!own) { $('#cStat').textContent = ''; return; }
    const total = [...own.values()].reduce((a, b) => a + b, 0);
    $('#cStat').textContent = `${total.toLocaleString()} cards (${own.size.toLocaleString()} different)${saved || keep.get('collection') ? ', saved in this browser' : ''}. Basic lands always count as owned.`;
  };
  const use = (text) => {
    const m = parseCollection(text);
    if (!m.size) { toast('No cards found in that. Use lines like “4 Lightning Bolt”.'); return; }
    own = m;
    const ok = keep.set('collection', { at: new Date().toISOString(), cards: [...m] });
    $('#cClear').hidden = false;
    if (!ok) toast('Too large to save in this browser. It works until you close the tab.');
    stat();
    run();
  };
  $('#cSave').addEventListener('click', () => use($('#coll').value));
  $('#cFile').addEventListener('change', async (e) => { const f = e.target.files?.[0]; if (f) use(await f.text()); e.target.value = ''; });
  $('#cClear').addEventListener('click', () => { keep.del('collection'); own = null; $('#cClear').hidden = true; $('#buildOut').hidden = true; $('#coll').value = ''; stat(); toast('Collection forgotten'); });
  $$('[data-bfmt]').forEach((b) => b.addEventListener('click', () => { store.set('buildFmt', b.dataset.bfmt); $$('[data-bfmt]').forEach((x) => x.setAttribute('aria-pressed', x === b)); run(); }));
  $$('[data-bwin]').forEach((b) => b.addEventListener('click', () => { store.set('buildWin', b.dataset.bwin); $$('[data-bwin]').forEach((x) => x.setAttribute('aria-pressed', x === b)); run(); }));
  $('#bSide').addEventListener('change', (e) => { store.set('buildSide', e.target.checked); run(); });

  let runId = 0;
  async function run() {
    if (!own) return;
    const id = ++runId;
    $('#buildOut').hidden = false;
    $('#bList').innerHTML = '<div class="loading">Checking every top-10 list…</div>';
    const w = store.get('buildWin', 'month'), fp = store.get('buildFmt', 'all'), side = store.get('buildSide', true);
    const fmts = fp === 'all' ? FMT_KEYS : [fp];
    const jobs = fmts.flatMap((f) => (meta.formats?.[f]?.top?.[w] || []).filter((a) => a.best?.deckId != null).map((a) => ({ f, a })));
    const results = (await Promise.all(jobs.map(async ({ f, a }) => {
      const l = await loadDeck(f, a.best.deckId);
      if (!l) return null;
      const need = new Map();
      for (const [q, n] of [...l.m, ...(side ? l.s || [] : [])]) need.set(n, (need.get(n) || 0) + q);
      let total = 0, got = 0;
      const miss = [];
      for (const [n, q] of need) {
        const k = cardKey(n);
        const have = BASIC_KEYS.has(k) ? q : Math.min(q, own.get(k) || 0);
        total += q; got += have;
        if (have < q) miss.push([q - have, n]);
      }
      return { f, a, total, got, miss };
    }))).filter(Boolean);
    if (id !== runId || stale(token)) return;
    results.sort((x, y) => y.got / y.total - x.got / x.total || x.miss.length - y.miss.length);
    $('#bNote').textContent = results.length ? `${plural(results.length, 'top-10 list')}, closest first. Open one to see what's missing.` : '';
    $('#bList').innerHTML = results.length ? `<div class="ledger builds">${results.map((r, i) => {
      const pct = Math.round((r.got / r.total) * 100);
      const missCount = r.total - r.got;
      return `<details class="bd" style="${frameVars(r.a.colors)}" data-i="${i}">
        <summary class="row"><span class="stripe"></span>
          <span class="main"><strong>${esc(r.a.name)}</strong> ${pipsHTML(r.a.colors, 16)}<span>${FORMATS[r.f]}, number ${r.a.rank} this ${w}. You have ${r.got} of ${r.total} cards.</span></span>
          <span class="side"><span class="meter" style="--p:${(r.got / r.total).toFixed(3)}"><i></i></span><b class="pctn">${pct}%</b><br><span class="mc" data-cost="${i}">${missCount ? `${plural(missCount, 'card')} missing` : 'Ready to sleeve up'}</span></span>
        </summary>
        <div class="bd-body">
          ${r.miss.length ? `<ol class="misslist">${r.miss.sort((a, b) => a[1].localeCompare(b[1])).map(([q, n]) => `<li><button type="button" class="cline" data-card="${esc(n)}"><span class="q">${q}</span><span class="nm">${esc(n)}</span><span class="pr" data-p="${esc(n)}"></span></button></li>`).join('')}</ol>` : '<p class="soft">You own every card in this list.</p>'}
          <div class="actions"><a class="btn sm" href="${deckHref(r.f, r.a.best.deckId, r.a.best.eventId)}">Open the list</a><a class="btn quiet sm" href="${archHref(r.f, r.a.name)}">Archetype page</a>${r.miss.length ? `<button class="btn quiet sm" data-copymiss="${i}">Copy what's missing</button>` : ''}</div>
        </div></details>`;
    }).join('')}</div>` : '<div class="note">No top-10 lists are stored for this window yet.</div>';
    $$('[data-copymiss]').forEach((b) => b.addEventListener('click', () => copyText(results[b.dataset.copymiss].miss.map(([q, n]) => `${q} ${n}`).join('\n'), 'Copied the missing cards')));
    // prices for everything missing, then each deck's cost to finish
    await priceCards(results.flatMap((r) => r.miss.map(([, n]) => n)));
    if (id !== runId || stale(token)) return;
    results.forEach((r, i) => {
      if (!r.miss.length) return;
      const cost = r.miss.reduce((s, [q, n]) => s + q * (priceCache.get(n)?.usd || 0), 0);
      const el = $(`[data-cost="${i}"]`);
      if (el) el.textContent = `${plural(r.total - r.got, 'card')} missing, about ${money(cost)}`;
    });
    $$('[data-p]').forEach((el) => { const p = priceCache.get(el.dataset.p)?.usd; el.textContent = p == null ? '' : money(p); });
  }
  $('#bList').addEventListener('click', (e) => { const t = e.target.closest('[data-card]'); if (t) location.hash = `#/printings/${encodeURIComponent(t.dataset.card)}`; });
  stat();
  if (own) run();
}

/* =========================================================================
   NEW SINCE YOUR LAST VISIT
   The snapshot of the previous visit is read once per session, so the marks stay put while you browse.
   ========================================================================= */
let visitPrev;
function sinceLastVisit(meta) {
  if (visitPrev !== undefined) return visitPrev;
  const held = store.get('visitPrev', null);
  if (held) visitPrev = held.v;
  else {
    visitPrev = keep.get('visit', null);
    store.set('visitPrev', { v: visitPrev });
  }
  if (meta.updated) {
    keep.set('visit', {
      at: new Date().toISOString(),
      f: Object.fromEntries(FMT_KEYS.map((f) => {
        const F = meta.formats?.[f] || {};
        return [f, { ev: (F.recent || []).map((e) => String(e.id)), week: (F.top?.week || []).map((a) => a.name), month: (F.top?.month || []).map((a) => a.name) }];
      })),
    });
  }
  return visitPrev;
}
const isNewEvent = (prev, f, id) => !!prev?.f?.[f] && !prev.f[f].ev.includes(String(id));
function moveTag(prev, fmt, win, a) {
  const before = prev?.f?.[fmt]?.[win];
  if (!before?.length) return '';
  const i = before.indexOf(a.name);
  if (i < 0) return '<span class="vtag new">New since your visit</span>';
  const m = i + 1 - a.rank;
  return m > 0 ? `<span class="vtag up">Up ${m} since your visit</span>` : m < 0 ? `<span class="vtag down">Down ${-m} since your visit</span>` : '';
}
function visitBanner(prev, meta) {
  if (!prev?.f) return '';
  const when = new Date(prev.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const per = FMT_KEYS.map((f) => {
    const F = meta.formats?.[f] || {};
    const fresh = (F.recent || []).filter((e) => isNewEvent(prev, f, e.id)).length;
    const before = prev.f[f]?.week || [];
    const entered = (F.top?.week || []).filter((a) => before.length && !before.includes(a.name)).length;
    return { f, fresh, entered, capped: fresh >= (F.recent || []).length && fresh > 0 };
  });
  const anyNew = per.some((p) => p.fresh || p.entered);
  if (!anyNew) return `<div class="visit wrap quiet-visit"><p>Nothing new since your last visit (${esc(when)}). Results update every morning.</p></div>`;
  return `<div class="visit wrap" role="status"><p><b>Since your last visit</b> <span class="soft">(${esc(when)})</span></p>
    <ul>${per.filter((p) => p.fresh || p.entered).map((p) => `<li><a href="#home/${p.f}">${FORMATS[p.f]}</a>: ${[
      p.fresh && `${p.capped ? `${p.fresh}+` : p.fresh} new ${p.fresh === 1 ? 'winner' : 'winners'}`,
      p.entered && `${plural(p.entered, 'deck')} new in the weekly top 10`,
    ].filter(Boolean).join(', ')}</li>`).join('')}</ul></div>`;
}

/* =========================================================================
   SAMPLE HAND: draw seven from the list, London mulligan, draw for the turn
   ========================================================================= */
const rand = (n) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = rand(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
function sampleHandHTML() {
  return `<section class="block wrap shand" aria-label="Sample hand">
    <div class="block-head"><div><h2>Sample hand</h2><p id="shStatus">Shuffle up and draw seven, as many times as you like.</p></div>
      <div class="actions sh-actions">
        <button class="btn" id="shNew">Draw 7</button>
        <button class="btn quiet" id="shMull" hidden>Mulligan</button>
        <button class="btn quiet" id="shDraw" hidden>Draw a card</button>
      </div></div>
    <div class="sh-zone" id="shZone" hidden><div class="sh-cmd" id="shCmd"></div><div class="sh-hand" id="shHand" aria-live="polite"></div></div>
  </section>`;
}
function wireSampleHand(list) {
  const cmd = list.c || [];
  const cset = new Set(cmd);
  const pool = list.m.filter(([, n]) => !cset.has(n)).flatMap(([q, n]) => Array(q).fill(n));
  const land = (n) => cardsMap[n]?.[2] === 1 || cardsMap[n]?.[5] === 'L';
  let lib = [], hand = [], mulls = 0, bottom = 0, turn = 0;
  const status = () => {
    const lands = hand.filter(land).length;
    const msg = bottom
      ? `Mulligan to ${7 - mulls}: tap ${plural(bottom, 'card')} to put on the bottom.`
      : `${turn ? `Drew ${plural(turn, 'card')}. ` : ''}${plural(hand.length, 'card')} in hand, ${plural(lands, 'land')}. ${lib.length} left in the library.${mulls ? ` Mulliganed ${mulls === 1 ? 'once' : `${mulls} times`}.` : ''}`;
    $('#shStatus').textContent = msg;
    $('#shMull').hidden = !hand.length || bottom > 0 || turn > 0 || mulls >= 6;
    $('#shDraw').hidden = !hand.length || bottom > 0 || !lib.length;
  };
  const cardHTML = (n, i, fresh) => `<button type="button" class="sh-card${fresh ? ' fresh' : ''}" data-card="${esc(n)}" data-i="${i}" style="--k:${i}" aria-label="${esc(n)}"><img src="${esc(imgByName(n))}" alt="" decoding="async" draggable="false"></button>`;
  const draw = (freshFrom = 0) => {
    $('#shHand').innerHTML = hand.map((n, i) => cardHTML(n, i, i >= freshFrom)).join('');
    $('#shHand').classList.toggle('picking', bottom > 0);
    if (!REDUCED.matches) $$('.sh-card.fresh', $('#shHand')).forEach((c, k) => c.animate(
      [{ transform: 'translateY(-2.5rem) rotate(-8deg)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 380, delay: k * 55, easing: 'cubic-bezier(.22,.8,.26,1)', fill: 'backwards' }));
    status();
  };
  const deal = () => { lib = shuffle([...pool]); hand = lib.splice(0, 7); turn = 0; bottom = mulls; draw(); };
  $('#shZone').hidden = true;
  $('#shCmd').innerHTML = cmd.map((n) => `<figure class="sh-c" data-card="${esc(n)}"><img src="${esc(imgByName(n))}" alt="${esc(n)}" decoding="async"><figcaption>Command zone</figcaption></figure>`).join('');
  $('#shNew').addEventListener('click', () => { mulls = 0; $('#shZone').hidden = false; $('#shNew').textContent = 'New hand'; deal(); });
  $('#shMull').addEventListener('click', () => { mulls++; deal(); });
  $('#shDraw').addEventListener('click', () => { if (!lib.length) return; turn++; hand.push(lib.shift()); draw(hand.length - 1); });
  $('#shHand').addEventListener('click', (e) => {
    const b = e.target.closest('.sh-card');
    if (!b) return;
    if (bottom > 0) { lib.push(hand.splice(Number(b.dataset.i), 1)[0]); bottom--; draw(hand.length); return; }
    location.hash = `#/printings/${encodeURIComponent(b.dataset.card)}`;
  });
}

/* =========================================================================
   WHERE IT'S PLAYED: which archetypes run a card, from data/card-index.json
   ========================================================================= */
const loadCardIndex = () => getJSON('data/card-index.json').catch(() => null);
async function fillWherePlayed(box, cardName, token) {
  const idx = await loadCardIndex();
  if (stale(token) || !box.isConnected) return;
  if (!idx?.c) { box.innerHTML = ''; return; }
  let rows = idx.c[cardName];
  if (!rows) {
    const k = cardKey(cardName);
    const hit = Object.keys(idx.c).find((n) => cardKey(n) === k);
    rows = hit ? idx.c[hit] : null;
  }
  const head = `<div class="block-head"><div><h2>Where it's played</h2><p>Top 8 lists from the last ${idx.days} days that run it, by format. The bar is the share of that archetype's lists.</p></div></div>`;
  if (!rows?.length) { box.innerHTML = `${head}<div class="note">No stored top 8 list from the last ${idx.days} days plays this card.</div>`; return; }
  const byFmt = new Map();
  for (const [ap, lists, copies] of rows) {
    const [arch, fi, total] = idx.a[ap];
    const f = idx.f[fi];
    if (!byFmt.has(f)) byFmt.set(f, []);
    byFmt.get(f).push({ arch, lists, total, avg: copies / lists });
  }
  const order = FMT_KEYS.filter((f) => byFmt.has(f));
  box.innerHTML = `${head}<div class="played">${order.map((f) => `<div class="pl-fmt"><h3>${FORMATS[f]}</h3><ol>${byFmt.get(f).map((r) => `
    <li><a href="${archHref(f, r.arch)}"><span class="nm">${esc(r.arch)}</span>
      <span class="pc"><i style="--w:${(r.lists / r.total).toFixed(3)}"></i></span>
      <span class="of">${r.lists} of ${plural(r.total, 'list')}${f === 'cedh' ? '' : `, ${r.avg.toFixed(1)} ${r.avg.toFixed(1) === '1.0' ? 'copy' : 'copies'}`}</span></a></li>`).join('')}</ol></div>`).join('')}</div>`;
}

/* =========================================================================
   PLAYER PAGE: every finish by one player, across formats
   ========================================================================= */
const playerHref = (name) => `#/player/${encodeURIComponent(name)}`;
const playerLink = (name) => (name ? `<span class="plink" role="link" tabindex="0" data-player="${esc(name)}">${esc(name)}</span>` : '');
const loadAllEvents = () => Promise.all(FMT_KEYS.map((f) => loadEvents(f).then((evs) => evs.map((ev) => ({ ...ev, f })))));
async function viewPlayer([name], token) {
  if (!name) return viewEvents([], token);
  const all = (await loadAllEvents()).flat();
  if (stale(token)) return;
  const key = name.trim().toLowerCase();
  const rows = [];
  for (const ev of all) for (const d of ev.top) if ((d.player || '').trim().toLowerCase() === key) rows.push({ ev, d });
  rows.sort((a, b) => b.ev.date.localeCompare(a.ev.date) || a.d.rank - b.d.rank);
  const shown = rows[0]?.d.player || name;
  const wins = rows.filter((r) => r.d.rank === 1).length;
  const top8 = rows.filter((r) => r.d.rank <= 8).length;
  const fmts = [...new Set(rows.map((r) => r.ev.f))];
  const arch = new Map();
  for (const r of rows) { const k = `${r.ev.f}|${r.d.name}`; arch.set(k, (arch.get(k) || 0) + 1); }
  const favs = [...arch].sort((a, b) => b[1] - a[1]).slice(0, 6);
  main.innerHTML = `
    ${headHTML('events', `
      <a class="back" href="#/events/${fmts[0] || 'modern'}">Tournaments</a>
      <h1>${esc(shown)}</h1>
      <p class="lede">${rows.length
        ? `${plural(rows.length, 'finish', 'finishes')} we tracked in the last 120 days: ${plural(wins, 'win')} and ${plural(top8, 'top 8')}, in ${fmts.map((f) => FORMATS[f]).join(', ')}.`
        : 'No tracked finishes for this player in the last 120 days. Names are matched exactly as the sites print them.'}</p>`)}
    ${rows.length ? `
    <section class="block wrap">
      <div class="block-head"><div><h2>Decks played most</h2></div></div>
      <div class="favs">${favs.map(([k, n]) => { const [f, a] = k.split('|'); return `<a class="fav" href="${archHref(f, a)}"><b>${esc(a)}</b><span>${FORMATS[f]}, ${plural(n, 'finish', 'finishes')}</span></a>`; }).join('')}</div>
    </section>
    <section class="block wrap">
      <div class="block-head"><div><h2>Every finish</h2><p>Newest first. Each opens the list, or the tournament when no list was published.</p></div></div>
      <div class="ledger">${rows.slice(0, 120).map(({ ev, d }) => `
        <a class="row" href="${deckHref(ev.f, d.deckId, ev.id)}" style="${frameVars(d.colors)}">
          <span class="stripe"></span>
          <span class="main"><strong>${esc(d.name)}</strong> ${pipsHTML(d.colors, 16)}<span>${esc(ordinal(d.rank))} at ${esc(ev.name)}${d.deckId == null ? ' (no list published)' : ''}</span></span>
          <span class="side">${FORMATS[ev.f]}<br>${fmtDate(ev.date)}</span>
        </a>`).join('')}</div>
    </section>` : ''}`;
  loadArt('events');
}
// Player names sit inside rows that are links themselves, so they are spans that navigate on their own.
document.addEventListener('click', (e) => {
  const p = e.target.closest?.('[data-player]');
  if (!p) return;
  e.preventDefault();
  e.stopPropagation();
  location.hash = playerHref(p.dataset.player);
}, true);
document.addEventListener('keydown', (e) => {
  const p = e.target.closest?.('[data-player]');
  if (p && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); location.hash = playerHref(p.dataset.player); }
});

/* =========================================================================
   SEARCH EVERYTHING: decks, players, tournaments, cards and pages from one box
   ========================================================================= */
const PAGES_FIND = [...FMT_KEYS.map((f) => [`${FORMATS[f]} staples`, `#/staples/${f}`]), ['Meta, the top 10', '#home'], ['Tournaments', '#events'], ['Meta hubs', '#hub'], ['Colors', '#colors'], ['Card lookup', '#cards'], ['What can I build?', '#build']];
let findIndex = null;
async function buildFindIndex() {
  if (findIndex) return findIndex;
  const all = (await loadAllEvents()).flat();
  const decks = new Map(), players = new Map();
  const events = [];
  for (const ev of all) {
    events.push({ t: ev.name, s: `${FORMATS[ev.f]}, ${fmtDate(ev.date)}`, h: `#/events/${ev.f}/${encodeURIComponent(ev.id)}`, n: ev.players || 0 });
    for (const d of ev.top) {
      const k = `${ev.f}|${d.name}`;
      const a = decks.get(k) || { t: d.name, f: ev.f, n: 0, colors: d.colors };
      a.n++; decks.set(k, a);
      if (d.player) {
        const p = players.get(d.player.toLowerCase()) || { t: d.player, n: 0, f: new Set() };
        p.n++; p.f.add(ev.f); players.set(d.player.toLowerCase(), p);
      }
    }
  }
  findIndex = {
    decks: [...decks.values()].map((a) => ({ t: a.t, s: `${FORMATS[a.f]} archetype, ${plural(a.n, 'finish', 'finishes')}`, h: archHref(a.f, a.t), n: a.n, colors: a.colors })),
    players: [...players.values()].map((p) => ({ t: p.t, s: `${plural(p.n, 'finish', 'finishes')} in ${[...p.f].map((f) => FORMATS[f]).join(', ')}`, h: playerHref(p.t), n: p.n })),
    events,
  };
  return findIndex;
}
function rankHits(list, q, max) {
  const out = [];
  for (const it of list) {
    const t = it.t.toLowerCase();
    const i = t.indexOf(q);
    if (i < 0) continue;
    const score = (i === 0 ? 3 : /\W/.test(t[i - 1]) ? 2 : 1) * 1000 + Math.min(it.n, 999);
    out.push([score, it]);
  }
  return out.sort((a, b) => b[0] - a[0]).slice(0, max).map(([, it]) => it);
}
const finder = (() => {
  document.body.insertAdjacentHTML('beforeend', `<div class="finder" id="finder" hidden>
    <div class="fd-box" role="dialog" aria-modal="true" aria-label="Search everything">
      <div class="fd-in"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m15.5 15.5 5 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
        <input id="fdq" type="search" role="combobox" aria-expanded="true" aria-controls="fdl" aria-autocomplete="list" placeholder="Search decks, players, tournaments and cards" autocomplete="off" spellcheck="false"></div>
      <div class="fd-list" id="fdl" role="listbox"></div>
      <p class="fd-hint"><kbd>↑</kbd><kbd>↓</kbd> to move, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to close. Press <kbd>/</kbd> anywhere to search.</p>
    </div></div>`);
  const el = $('#finder'), q = $('#fdq'), box = $('#fdl');
  let items = [], at = 0, seq = 0, cards = [], back = null;
  const paint = () => {
    $$('.fd-item', box).forEach((x, i) => { x.setAttribute('aria-selected', String(i === at)); if (i === at) x.scrollIntoView({ block: 'nearest' }); });
    q.setAttribute('aria-activedescendant', items.length ? `fd-${at}` : '');
  };
  const render = (groups) => {
    items = [];
    box.innerHTML = groups.filter(([, l]) => l.length).map(([label, l]) => `<div class="fd-group" role="presentation"><p class="fd-g">${label}</p>${l.map((it) => {
      const i = items.push(it) - 1;
      return `<a class="fd-item" id="fd-${i}" role="option" href="${esc(it.h)}" data-i="${i}">${it.colors !== undefined ? pipsHTML(it.colors, 14) : ''}<b>${esc(it.t)}</b><span>${esc(it.s)}</span></a>`;
    }).join('')}</div>`).join('') || (q.value.trim() ? '<p class="fd-none">Nothing matches that. Try part of a deck, player or card name.</p>' : '');
    at = Math.min(at, Math.max(0, items.length - 1));
    paint();
  };
  const search = async () => {
    const id = ++seq;
    const s = q.value.trim().toLowerCase();
    if (!s) { at = 0; render([['Pages', PAGES_FIND.map(([t, h]) => ({ t, s: 'Page', h, n: 0 }))]]); return; }
    const ix = await buildFindIndex();
    if (id !== seq) return;
    const groups = () => [
      ['Decks', rankHits(ix.decks, s, 6)],
      ['Players', rankHits(ix.players, s, 5)],
      ['Cards', cards],
      ['Tournaments', rankHits(ix.events, s, 5)],
      ['Pages', rankHits(PAGES_FIND.map(([t, h]) => ({ t, s: 'Page', h, n: 0 })), s, 3)],
    ];
    cards = [];
    at = 0;
    render(groups());
    if (s.length < 2) return;
    try {
      const r = await sf(`/cards/autocomplete?q=${encodeURIComponent(s)}`);
      if (id !== seq) return;
      cards = (r.data || []).slice(0, 5).map((n) => ({ t: n, s: 'Card, every printing and where it is played', h: `#/printings/${encodeURIComponent(n)}`, n: 0 }));
      render(groups());
    } catch {}
  };
  const open = () => {
    if (!el.hidden) return;
    back = document.activeElement;
    el.hidden = false;
    document.documentElement.classList.add('gm-lock');
    q.value = '';
    search();
    requestAnimationFrame(() => q.focus());
    buildFindIndex();
  };
  const close = () => {
    if (el.hidden) return;
    el.hidden = true;
    document.documentElement.classList.remove('gm-lock');
    back?.focus?.({ preventScroll: true });
  };
  const go = (i) => { const it = items[i]; if (!it) return; close(); location.hash = it.h; };
  q.addEventListener('input', debounce(search, 120));
  q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(items.length - 1, at + 1); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, at - 1); paint(); }
    else if (e.key === 'Enter') { e.preventDefault(); go(at); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') e.preventDefault(); // the box keeps focus while open
  });
  box.addEventListener('pointermove', (e) => { const a = e.target.closest('.fd-item'); if (a && Number(a.dataset.i) !== at) { at = Number(a.dataset.i); paint(); } });
  box.addEventListener('click', (e) => { const a = e.target.closest('.fd-item'); if (!a) return; e.preventDefault(); go(Number(a.dataset.i)); });
  el.addEventListener('pointerdown', (e) => { if (e.target === el) close(); });
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !el.hidden) return;
    const typing = e.target.closest?.('input, textarea, select, [contenteditable="true"]');
    if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); open(); }
  });
  document.addEventListener('mg:search', open);
  $$('.topfind').forEach((b) => b.addEventListener('click', open));
  return { open, close };
})();

/* =========================================================================
   FORMAT STAPLES: the most-played cards in each format's recent top 8 lists
   ========================================================================= */
const staplesHref = (fmt) => `#/staples/${fmt}`;
const STAPLE_KINDS = [
  ['all', 'All cards', () => true],
  ['creatures', 'Creatures', (t) => t === 'C'],
  ['spells', 'Instants and sorceries', (t) => t === 'I' || t === 'S'],
  ['permanents', 'Other permanents', (t) => t === 'A' || t === 'E' || t === 'P' || t === 'B'],
  ['lands', 'Lands', (t) => t === 'L'],
];
async function viewStaples([fmtArg], token) {
  const fmt = FORMATS[fmtArg] ? fmtArg : store.get('homeFmt', 'modern');
  const idx = await loadCardIndex();
  await cardsReady;
  if (stale(token)) return;
  const fi = idx?.f?.indexOf(fmt) ?? -1;
  const rows = fi >= 0 ? idx.s?.[fi] || [] : [];
  const total = fi >= 0 ? idx.n?.[fi] || 0 : 0;
  const kind = STAPLE_KINDS.some(([k]) => k === store.get('stapleKind')) ? store.get('stapleKind') : 'all';
  main.innerHTML = `
    ${headHTML('cards', `
      <h1>${FORMATS[fmt]} staples</h1>
      <p class="lede">${total ? `The cards that show up most across ${plural(total, `${FORMATS[fmt]} top 8 list`)} from the last ${idx.days} days. Basic lands are left out.` : `No ${FORMATS[fmt]} top 8 lists are stored for the last 60 days yet.`}</p>
      <div class="actions"><a class="btn quiet" href="#home/${fmt}">${FORMATS[fmt]} top 10</a><a class="btn quiet" href="#hub/${fmt}">${FORMATS[fmt]} hub</a></div>`)}
    <section class="block wrap">
      <div class="block-head"><div><h2 id="stTitle"></h2><p id="stNote"></p></div>
        <div class="b-opts">
          <span class="seg" role="group" aria-label="Format">${FMT_KEYS.map((f) => `<a class="segl${f === fmt ? " on" : ""}" href="${staplesHref(f)}"${f === fmt ? " aria-current=\"page\"" : ""}>${FORMATS[f]}</a>`).join('')}</span>
          <span class="seg" role="group" aria-label="Card type">${STAPLE_KINDS.map(([k, label]) => `<button data-kind="${k}" aria-pressed="${k === kind}">${label === 'Instants and sorceries' ? 'Spells' : label === 'Other permanents' ? 'Permanents' : label === 'All cards' ? 'All' : label}</button>`).join('')}</span>
        </div></div>
      <div id="staples"></div>
    </section>`;
  loadArt('cards');
  if (!rows.length) { $('#staples').innerHTML = '<div class="note">Staples appear after the daily update has stored some top 8 lists for this format.</div>'; return; }
  const missing = rows.map(([n]) => n).filter((n) => !cardsMap[n]?.[5]);
  if (missing.length) await enrichCards(missing);
  if (stale(token)) return;
  const typeOf = (n) => (cardsMap[n]?.[2] === 1 ? 'L' : cardsMap[n]?.[5] || 'O');
  const draw = (k) => {
    const [, label, test] = STAPLE_KINDS.find(([x]) => x === k);
    const list = rows.filter(([n]) => test(typeOf(n))).slice(0, 60);
    $('#stTitle').textContent = k === 'all' ? 'Most played' : label;
    $('#stNote').textContent = list.length ? `Share of the ${plural(total, 'list')} that run each card, main deck or sideboard, and the average number of copies when they do.` : '';
    if (!list.length) { $('#staples').innerHTML = '<div class="note">No cards of this type in the most-played list.</div>'; return; }
    const pct = (l) => Math.round((l / total) * 100);
    const top = list.slice(0, 8), rest = list.slice(8);
    $('#staples').innerHTML = `
      <ol class="st-top">${top.map(([n, l, q], i) => `<li><button type="button" class="st-card" data-card="${esc(n)}" aria-label="${esc(n)}, in ${pct(l)}% of lists">
        <img src="${esc(imgByName(n))}" alt="" loading="lazy" decoding="async"><span class="st-rank">${i + 1}</span>
        <span class="st-cap"><b>${pct(l)}%</b> of lists${fmt === 'cedh' ? '' : `, ${(q / l).toFixed(1)} copies`}</span></button></li>`).join('')}</ol>
      ${rest.length ? `<ol class="st-rest" start="9">${rest.map(([n, l, q], i) => `<li><button type="button" class="st-row" data-card="${esc(n)}">
        <span class="r">${i + 9}</span><span class="nm">${esc(n)}</span><span class="ty">${TYPE_NAMES[typeOf(n)]?.replace(/s$/, '').replace(/ie$/, 'y') || ''}</span>
        <span class="pc"><i style="--w:${(l / total).toFixed(3)}"></i></span><span class="of">${pct(l)}%</span>${fmt === 'cedh' ? '' : `<span class="cp">${(q / l).toFixed(1)}×</span>`}</button></li>`).join('')}</ol>` : ''}`;
  };
  draw(kind);
  $$('[data-kind]').forEach((b) => b.addEventListener('click', () => { store.set('stapleKind', b.dataset.kind); $$('[data-kind]').forEach((x) => x.setAttribute('aria-pressed', x === b)); draw(b.dataset.kind); }));
  $('#staples').addEventListener('click', (e) => { const t = e.target.closest('[data-card]'); if (t) location.hash = `#/printings/${encodeURIComponent(t.dataset.card)}`; });
}

/* =========================================================================
   SPICY PICKS: cards in this list that few other lists of the archetype play
   ========================================================================= */
let spicyNow = new Map(); // card -> { n, of }, for the deck on screen
const spicyTag = (n) => (spicyNow.has(n) ? `<span class="spice" title="In ${spicyNow.get(n).n} of ${spicyNow.get(n).of} other lists of this archetype">Spicy</span>` : '');
function spicyHTML() {
  return `<section class="block wrap spicy" id="spicy" hidden aria-live="polite">
    <div class="sp-box"><div class="sp-head"><h3>Spicy picks</h3><p class="soft" id="spNote"></p></div><ol class="sp-list" id="spList"></ol></div>
  </section>`;
}
async function fillSpicy(fmt, id, list, entry, token) {
  spicyNow = new Map();
  if (!entry) return;
  const events = await loadEvents(fmt);
  const key = entry.name.toLowerCase();
  const ids = [];
  for (const ev of events) for (const d of ev.top) if (d.name.toLowerCase() === key && d.deckId != null && String(d.deckId) !== String(id) && !ids.includes(d.deckId)) ids.push(d.deckId);
  const others = (await Promise.all(ids.slice(0, 20).map((x) => loadDeck(fmt, x)))).filter(Boolean);
  if (stale(token)) return;
  if (others.length < 4) return; // too few lists to call anything unusual
  const plays = new Map();
  for (const l of others) for (const n of new Set([...l.m, ...(l.s || [])].map(([, x]) => x))) plays.set(n, (plays.get(n) || 0) + 1);
  const cmd = new Set(list.c || []);
  const mine = new Map();
  for (const [q, n] of [...list.m, ...(list.s || [])]) if (!cmd.has(n) && !BASIC_KEYS.has(cardKey(n))) mine.set(n, (mine.get(n) || 0) + q);
  const picks = [...mine].map(([n, q]) => ({ n, q, k: plays.get(n) || 0 })).filter((p) => p.k / others.length < 0.25).sort((a, b) => a.k - b.k || a.n.localeCompare(b.n));
  for (const p of picks) spicyNow.set(p.n, { n: p.k, of: others.length });
  const box = $('#spicy');
  if (!box) return;
  box.hidden = false;
  $('#spNote').textContent = picks.length
    ? `Cards that fewer than a quarter of the ${plural(others.length, `other ${entry.name} list`)} play.`
    : `Nothing off-script: every card here shows up in at least a quarter of the ${plural(others.length, `other ${entry.name} list`)}.`;
  $('#spList').innerHTML = picks.slice(0, 12).map((p) => `<li><button type="button" class="sp" data-card="${esc(p.n)}"><img src="${esc(imgByName(p.n))}" alt="" loading="lazy" decoding="async">
    <span><b>${p.q} ${esc(p.n)}</b><span class="soft">${p.k ? `in ${p.k} of ${others.length} other lists` : 'in none of the other lists'}</span></span></button></li>`).join('');
  // tag them in the list view too
  $$('#deckbody .cline').forEach((b) => { if (spicyNow.has(b.dataset.card) && !$('.spice', b)) b.insertAdjacentHTML('beforeend', spicyTag(b.dataset.card)); });
}

/* =========================================================================
   METAGAME BREAKDOWN: share of top 8 slots by archetype, for the home page window
   ========================================================================= */
async function drawBreakdown(meta, fmt, win) {
  const box = $('#breakdown');
  if (!box) return;
  const events = await loadEvents(fmt);
  if (!box.isConnected || store.get('homeFmt', 'modern') !== fmt || store.get('homeWin', 'week') !== win) return;
  const last = events.reduce((m, e) => (e.date > m ? e.date : m), '');
  if (!last) { box.innerHTML = ''; return; }
  const days = win === 'week' ? 7 : 30;
  const from = new Date(new Date(`${last}T12:00:00Z`).getTime() - (days - 1) * 86400000).toISOString().slice(0, 10);
  const counts = new Map();
  let slots = 0, evs = 0;
  for (const ev of events) {
    if (ev.date < from) continue;
    evs++;
    for (const d of ev.top) {
      if (d.rank > 8) continue;
      slots++;
      const c = counts.get(d.name) || { name: d.name, n: 0, wins: 0, colors: d.colors };
      c.n++; if (d.rank === 1) c.wins++;
      counts.set(d.name, c);
    }
  }
  if (!slots) { box.innerHTML = ''; return; }
  const ranked = [...counts.values()].sort((a, b) => b.n - a.n || b.wins - a.wins || a.name.localeCompare(b.name));
  const shown = ranked.slice(0, 12);
  const other = ranked.slice(12).reduce((s, c) => s + c.n, 0);
  const max = Math.max(...shown.map((c) => c.n), other);
  const pct = (n) => `${((n / slots) * 100).toFixed(n / slots < 0.1 ? 1 : 0)}%`;
  box.innerHTML = `
    <div class="block-head"><div><h2>Metagame breakdown</h2>
      <p>Share of the ${plural(slots, 'top 8 slot')} across ${plural(evs, 'tournament')} in the ${win === 'week' ? 'last 7 days' : 'last 30 days'} of results. Hover a bar for the counts.</p></div></div>
    <ol class="mb">${shown.map((c) => `<li><a href="${archHref(fmt, c.name)}" title="${esc(c.name)}: ${c.n} of ${slots} top 8 slots, ${plural(c.wins, 'win')}">
      <span class="mb-nm">${esc(c.name)} ${pipsHTML(c.colors, 14)}</span>
      <span class="mb-bar"><i style="--w:${(c.n / max).toFixed(4)}"></i></span>
      <span class="mb-v">${pct(c.n)}</span></a></li>`).join('')}
      ${other ? `<li class="mb-other"><span title="${plural(ranked.length - 12, 'other archetype')}: ${other} of ${slots} top 8 slots"><span class="mb-nm">${plural(ranked.length - 12, 'other deck')}</span>
      <span class="mb-bar"><i style="--w:${(other / max).toFixed(4)}"></i></span><span class="mb-v">${pct(other)}</span></span></li>` : ''}</ol>`;
}

addEventListener('keydown', (e) => { if (!e.target.closest('input, textarea') && $('#modal').hidden) viewKeys?.(e); });
const routes = { home: viewHome, events: viewEvents, deck: viewDeck, colors: viewColors, cards: viewCards, printings: viewPrintings, hub: viewHub, cedh: (a, t) => viewHub(['cedh'], t), arch: viewArch, build: viewBuild, player: viewPlayer, staples: viewStaples };
let renderToken = 0, lastRoute = null;
async function router() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const name = routes[parts[0]] ? parts[0] : 'home';
  $$('.mainnav a').forEach((a) => {
    const on = a.dataset.nav === (name === 'deck' ? 'events' : name === 'printings' ? 'cards' : name === 'cedh' ? 'hub' : name === 'arch' ? 'home' : name === 'staples' ? 'cards' : name === 'player' ? 'events' : name);
    a.classList.toggle('active', on);
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
  preview.hide();
  closeModal();
  viewKeys = null;
  const token = ++renderToken;
  // Switching tabs inside the same page (a hub's format, say) keeps the old content and scroll
  // position on screen until the new one is ready, so nothing collapses in between.
  const inPlace = name === lastRoute && (name === 'hub' || name === 'cedh');
  lastRoute = name;
  await cover(name); // the theme's page transition closes over the old page
  if (token !== renderToken) return;
  const keepY = scrollY;
  if (!inPlace) main.innerHTML = '<div class="loading">Loading…</div>';
  try {
    await routes[name](parts.slice(1), token);
  } catch (e) {
    console.error(e);
    if (token === renderToken) main.innerHTML = `<div class="wrap note">This page couldn't load: ${esc(e.message)}. Reload to try again.</div>`;
  }
  if (token === renderToken) {
    renderHand($('[data-flair]', main));
    if (!$('.event.flash', main)) scrollTo({ top: inPlace ? keepY : 0, behavior: 'instant' });
    reveal(name);
  }
}
const stale = (token) => token !== renderToken;
addEventListener('hashchange', router);

/* ---------------- shared bits ---------------- */
// With no stored list, a deck link opens its tournament's standings instead (or the format's list).
const deckHref = (fmt, id, evId) => (id != null ? `#/deck/${fmt}/${encodeURIComponent(id)}` : evId ? `#/events/${fmt}/${encodeURIComponent(evId)}` : `#/events/${fmt}`);
const fmtSeg = (active, base) => `<nav class="seg" aria-label="Format">${FMT_KEYS.map((f) => `<a href="${base}${f}" class="${active === f ? 'on' : ''}" ${active === f ? 'aria-current="page"' : ''}>${FORMATS[f]}</a>`).join('')}</nav>`;
const noData = () => `<div class="note">No tournament data yet. In the GitHub repo, open the Actions tab and run “Daily meta update”. After that first run it updates itself every morning.</div>`;
const artUrl = (id) => imgById(id, 'art_crop');

/* =========================================================================
   HOME
   ========================================================================= */
async function viewHome([fmtArg], token) {
  if (FORMATS[fmtArg]) store.set('homeFmt', fmtArg);
  const meta = await loadMeta();
  if (stale(token)) return;
  const fmt = store.get('homeFmt', 'modern');
  const win = store.get('homeWin', 'week');
  const revealed = store.get('revealed', false);
  const total = Object.values(meta.formats || {}).reduce((a, f) => a + (f.events || 0), 0);
  const opt = (kind, v, label, on) => `<button class="opt" data-${kind}="${v}" aria-pressed="${on}">${label}</button>`;

  main.innerHTML = `
    ${headHTML('home', `
      <h1 class="say">What's winning in
        ${FMT_KEYS.map((f) => opt('fmt', f, FORMATS[f], f === fmt)).join(' <span class="sep">/</span> ')}
        this ${opt('win', 'week', 'week', win === 'week')} <span class="sep">/</span> ${opt('win', 'month', 'month', win === 'month')}</h1>
      <p class="stamp">${EMBED?.sample ? 'Preview build with sample tournament results. Card search, art, previews and prices are live from Scryfall.' : meta.updated ? `Updated ${new Date(meta.updated).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}, from ${plural(total, 'tournament')}.` : 'Waiting for the first tournament sync.'}</p>`,
    `<div class="hand" data-flair aria-label="Three random cards"></div>
      <div class="deal-row"><p>Three random cards. Switch pages for three more.</p>
        <button class="btn" id="reveal">${revealed ? 'Jump to the top 10' : 'Reveal the top 10'}</button></div>`)}
    ${visitBanner(sinceLastVisit(meta), meta)}
    <nav class="chapters wrap" id="chapters" aria-label="Explore the grimoire"></nav>
    <section class="block wrap" id="top10" ${revealed ? '' : 'hidden'}>
      <div class="block-head"><div><h2 id="t10title"></h2>
        <p>Ranked by wins and top 8 finishes, weighted by event size, with extra credit for majors and qualifiers. Each card opens the archetype's best list; the links under them open the archetype's own page.</p></div>
        <a class="btn quiet sm" id="hublink" href="#hub/${fmt}">${fmt === 'cedh' ? 'Commander stats in the cEDH hub' : `Metagame share in the ${FORMATS[fmt]} hub`}</a></div>
      <div class="top10" id="top10list"></div>
      <p class="archlinks" id="archlinks"></p>
      <div class="breakdown" id="breakdown"></div>
    </section>
    <section class="block wrap">
      <div class="block-head"><h2>Latest winners</h2><a href="#/events/${fmt}">All ${FORMATS[fmt]} tournaments</a></div>
      <div id="winners"></div>
    </section>`;
  loadArt('home');

  // Every part of the site, laid out on the home page as chapters of the grimoire.
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];
  const chapters = (f) => {
    const F = FORMATS[f], n = meta.formats?.[f]?.events || 0;
    const facts = {
      home: `This ${store.get('homeWin', 'week')}'s ten strongest ${F} decks, dealt as cards.`,
      events: n ? `${plural(n, `${F} tournament`)} with full decklists, from five sites.` : `Every ${F} tournament from the last 120 days.`,
      hub: f === 'cedh' ? 'Most played commanders, over-performers and curated cEDH lists.' : `${F} metagame share from MTGDecks and TopDecked.`,
      colors: 'Search winning decks by colors: Boros, Grixis, Glint-Eye and every other pair, shard and wedge.',
      cards: 'Every printing of any card in a binder, with normal and foil prices.',
      build: keep.get('collection') ? 'Your collection against every top-10 list: what you can build and what it costs to finish.' : 'Add your collection and see which top-10 decks you can build, and what the rest costs.',
    };
    const href = { home: '#top10', events: `#/events/${f}`, hub: `#hub/${f}`, colors: '#colors', cards: '#cards', build: '#build' };
    return PAGES.map((pg, i) => `<a class="chapter" href="${href[pg.key]}" ${pg.key === 'home' ? 'data-reveal' : ''} style="--i:${i}">
        <span class="ch-num" aria-hidden="true">${ROMAN[i]}</span>
        <span class="ch-ico">${pageIcon(pg.icon)}</span>
        <span class="ch-word">${pg.key === 'home' ? 'Top 10' : esc(pg.sub)}</span>
        <span class="ch-fact">${esc(facts[pg.key])}</span>
      </a>`).join('');
  };
  $('#chapters').innerHTML = chapters(fmt);
  $('#chapters').addEventListener('click', (e) => {
    if (!e.target.closest('[data-reveal]')) return;
    e.preventDefault();
    $('#reveal').click();
  });

  const sync = () => {
    $$('[data-fmt]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.fmt === store.get('homeFmt', 'modern')));
    $$('[data-win]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.win === store.get('homeWin', 'week')));
    const hf = store.get('homeFmt', 'modern'), hl = $('#hublink');
    $('#chapters').innerHTML = chapters(hf);
    hl.href = `#hub/${hf}`;
    hl.textContent = hf === 'cedh' ? 'Commander stats in the cEDH hub' : `Metagame share in the ${FORMATS[hf]} hub`;
    if (!$('#top10').hidden) drawTop10(meta);
  };
  $$('[data-fmt]').forEach((b) => b.addEventListener('click', () => { store.set('homeFmt', b.dataset.fmt); sync(); }));
  $$('[data-win]').forEach((b) => b.addEventListener('click', () => { store.set('homeWin', b.dataset.win); sync(); }));
  $('#reveal').addEventListener('click', () => {
    const sec = $('#top10');
    const first = sec.hidden;
    sec.hidden = false;
    store.set('revealed', true);
    $('#reveal').textContent = 'Jump to the top 10';
    drawTop10(meta);
    if (first) deal($('#top10list'), $('[data-flair]'));
    setTimeout(() => sec.scrollIntoView({ behavior: REDUCED.matches ? 'auto' : 'smooth', block: 'start' }), first ? 420 : 0);
  });
  if (revealed) drawTop10(meta);

  const winners = FMT_KEYS.flatMap((f) => (meta.formats?.[f]?.recent || []).slice(0, 2).map((ev) => ({ f, ev }))).filter((x) => x.ev.winner);
  $('#winners').innerHTML = winners.length
    ? `<div class="ledger winners">${winners.map(({ f, ev }) => `
      <a class="row" href="${deckHref(f, ev.winner.deckId, ev.id)}" style="${frameVars(ev.winner.colors)}">
        <span class="stripe"></span>
        <span class="main"><strong>${esc(ev.winner.name)}</strong> ${pipsHTML(ev.winner.colors, 16)}${isNewEvent(sinceLastVisit(meta), f, ev.id) ? '<span class="vtag new">New</span>' : ''}<span>${esc(ev.winner.player)} won ${esc(ev.name)}${ev.major ? ', a major event' : ''}</span></span>
        <span class="side">${FORMATS[f]}<br>${fmtDate(ev.date)}</span>
      </a>`).join('')}</div>`
    : noData();
}

/* One archetype, drawn as a Magic card. Frame = color identity, art = its signature card. */
function archCard(a, fmt, win, prev = null) {
  const sentences = [
    a.wins ? `Won ${plural(a.wins, 'event')}, with ${plural(a.top8, 'top 8 finish', 'top 8 finishes')} across ${plural(a.events, 'tournament')} this ${win}.` : `${plural(a.top8, 'top 8 finish', 'top 8 finishes')} across ${plural(a.events, 'tournament')} this ${win}, still looking for a win.`,
    a.majorTop8 ? `<span class="extra">${a.majorTop8} of those came at majors or qualifiers.</span>` : '',
    a.trend === 'new' ? 'New to the top 10.' : a.trend > 0 ? `Up ${a.trend} from last ${win}.` : a.trend < 0 ? `Down ${-a.trend} from last ${win}.` : 'Holding its place.',
  ].filter(Boolean).join(' ');
  const flavor = a.best ? `<p class="flavor extra">${finish(a.best.rank)} ${esc(a.best.event)}${a.best.player ? `, piloted by ${esc(a.best.player)}` : ''}.</p>` : '';
  const art = a.sig
    ? `<img src="${esc(a.sig.id ? artUrl(a.sig.id) : imgByName(a.sig.name, 'art_crop'))}" alt="" loading="lazy" decoding="async">`
    : `<span class="noart" data-fill="${esc(a.best?.deckId ?? '')}" data-arch="${esc(a.name)}">${pipsHTML(a.colors, 40)}</span>`;
  const href = deckHref(fmt, a.best?.deckId, a.best?.eventId);
  // White and colorless frames are pale, so their footer text is dark, as on real cards.
  const pale = a.colors === '' || (a.colors && a.colors[0] === 'W' && a.colors.length <= 2);
  return `<a class="mcard${pale ? ' pale' : ''}" href="${href}" style="${frameVars(a.colors)}" aria-label="Number ${a.rank}, ${esc(a.name)}. ${a.wins} wins, ${a.top8} top 8 finishes. Open the best list.">
    <span class="frame">
      <span class="bar"><span class="name">${esc(a.name)}</span><span class="cost">${pipsHTML(a.colors, 14)}</span></span>
      <span class="art" ${a.sig ? `data-card="${esc(a.sig.name)}"` : ''}>${art}</span>
      <span class="bar type"><span>Archetype, ${FORMATS[fmt]}</span><span class="rank">#${a.rank}</span></span>
      <span class="textbox"><p>${sentences}</p>${flavor}</span>
      <span class="foot"><span ${a.sig && !a.sig.artist ? `data-sig="${esc(a.sig.name)}"` : ''}>${a.sig ? `${esc(a.sig.name)}${a.sig.artist ? `, illus. ${esc(a.sig.artist)}` : ''}` : ''}</span><span>© WotC</span></span>
    </span>
    <span class="pt" title="${a.wins} wins / ${a.top8} top 8 finishes">${a.wins}/${a.top8}</span>
    ${moveTag(prev, fmt, win, a)}
  </a>`;
}

function drawTop10(meta) {
  const fmt = store.get('homeFmt', 'modern');
  const win = store.get('homeWin', 'week');
  const list = meta.formats?.[fmt]?.top?.[win] || [];
  $('#t10title').textContent = `Top 10 ${FORMATS[fmt]} decks this ${win}`;
  const box = $('#top10list');
  if (!list.length) {
    box.innerHTML = meta.updated ? `<div class="note" style="grid-column:1/-1">No ${FORMATS[fmt]} results in this window yet.</div>` : `<div style="grid-column:1/-1">${noData()}</div>`;
    return;
  }
  const prev = sinceLastVisit(meta);
  box.innerHTML = list.map((a) => archCard(a, fmt, win, prev)).join('');
  $('#archlinks').innerHTML = `<span class="soft">Archetype pages:</span> ${list.map((a) => `<a href="${archHref(fmt, a.name)}">${esc(a.name)}</a>`).join('')}<a class="stl" href="${staplesHref(fmt)}">${FORMATS[fmt]} staples</a>`;
  drawBreakdown(meta, fmt, win);
  // art credit is required next to art crops; look up any artist the data doesn't carry
  // No signature card in the data: pick one from the archetype's best list and show its official art.
  $$('[data-fill]', box).forEach((el) => fillArt(el, fmt));
  $$('[data-sig]', box).forEach(async (el) => {
    try {
      const c = await sf(`/cards/named?exact=${encodeURIComponent(el.dataset.sig)}`);
      el.textContent = `${el.dataset.sig}, illus. ${(c.card_faces?.[0] || c).artist || c.artist}`;
    } catch {}
  });
}

const BASICS = /^(Snow-Covered )?(Plains|Island|Swamp|Mountain|Forest|Wastes)$/;
const GUILD = { wu: 'azorius', uw: 'azorius', ub: 'dimir', bu: 'dimir', br: 'rakdos', rb: 'rakdos', rg: 'gruul', gr: 'gruul', gw: 'selesnya', wg: 'selesnya', wb: 'orzhov', bw: 'orzhov', ur: 'izzet', ru: 'izzet', bg: 'golgari', gb: 'golgari', rw: 'boros', wr: 'boros', gu: 'simic', ug: 'simic' };
// "UB Faeries" = "Dimir Faeries", "Mono-Blue" = "Mono Blue"
const archKey = (n) => String(n || '').toLowerCase().replace(/^([wubrg]{2})\s/, (m, p) => `${GUILD[p] || p} `).replace(/[^a-z0-9]+/g, '');
async function fillArt(el, fmt) {
  await cardsReady;
  let list = el.dataset.fill ? await loadDeck(fmt, el.dataset.fill) : null;
  if (!list) {
    // Any stored list of the same archetype will do.
    const key = archKey(el.dataset.arch);
    const hit = (await loadEvents(fmt)).flatMap((e) => e.top).find((d) => d.deckId != null && archKey(d.name) === key);
    if (hit) list = await loadDeck(fmt, hit.deckId);
  }
  let name = list?.c?.[0], artId = null;
  if (!list) {
    // No list anywhere: use the art MTGDecks or TopDecked show for this archetype.
    const hub = await loadHub(fmt);
    const k = archKey(el.dataset.arch), rows = [...(hub?.mtgdecks || []), ...(hub?.topdecked || [])].filter((r) => r.art || r.card);
    const row = rows.find((r) => archKey(r.name) === k) || rows.find((r) => archKey(r.name).includes(k) || k.includes(archKey(r.name)));
    if (!row) return;
    artId = row.art || null;
    name = row.card || null;
  } else if (!name) {
    const score = new Map();
    for (const [q, n] of list.m) {
      const c = cardsMap[n];
      if (BASICS.test(n) || c?.[2] === 1 || c?.[5] === 'L') continue;
      score.set(n, (score.get(n) || 0) + q + (c && (c[5] === 'C' || c[5] === 'P') ? 0.5 : 0)); // favour creatures and walkers on ties
    }
    name = [...score].sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  if (!name && !artId) return;
  try {
    const c = await sf(artId ? `/cards/${artId}` : `/cards/named?${list ? 'exact' : 'fuzzy'}=${encodeURIComponent(name)}`); // hub names can be URL slugs
    const face = c.image_uris ? c : c.card_faces?.[0];
    const url = face?.image_uris?.art_crop;
    if (!url) return;
    const art = el.parentElement;
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.src = url;
    await img.decode().catch(() => {});
    el.replaceWith(img);
    art.dataset.card = c.name;
    const foot = art.closest('.frame')?.querySelector('.foot > span');
    if (foot) foot.textContent = `${c.name}, illus. ${face.artist || c.artist}`;
  } catch {}
}

/* The one choreographed moment: the ten cards are dealt out of the hand. */
function deal(grid, from) {
  if (REDUCED.matches || !grid || !from) return;
  const f = from.getBoundingClientRect();
  const fx = f.left + f.width / 2, fy = f.top + f.height / 2;
  $$('.mcard', grid).forEach((c, i) => {
    const r = c.getBoundingClientRect();
    const dx = fx - (r.left + r.width / 2), dy = fy - (r.top + r.height / 2);
    c.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) rotate(${i % 2 ? 9 : -9}deg) scale(.42)`, opacity: 0 },
        { opacity: 1, offset: 0.2 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 760, delay: 120 + i * 65, easing: 'cubic-bezier(.22,.8,.26,1)', fill: 'backwards' },
    );
  });
}

/* =========================================================================
   TOURNAMENTS
   ========================================================================= */
async function viewEvents([fmtArg, openId], token) {
  const fmt = FORMATS[fmtArg] ? fmtArg : store.get('homeFmt', 'modern');
  const events = await loadEvents(fmt);
  if (stale(token)) return;
  main.innerHTML = `
    ${headHTML('events', `<h1>${FORMATS[fmt]} tournaments</h1><p class="lede">Every event tracked in the last 120 days. Open one to see its top finishers, then any deck for the full list.${fmt === 'cedh' ? ' cEDH results come from MTGTop8 and EDHTop16 (events of 24 players or more). <a href="#hub/cedh">Open the cEDH hub</a> for commander stats and curated lists.' : ''}${fmt !== 'cedh' ? ` Results come from MTGTop8, metagame.info, MTGGoldfish and mtgresults.com, with repeats merged. <a href="#hub/${fmt}">Open the ${FORMATS[fmt]} hub</a> for the metagame split.` : ''}</p>`, '<div class="hand small" data-flair></div>')}
    <section class="block wrap">
      <div class="block-head">${fmtSeg(fmt, '#/events/')}
        <input class="field" style="max-width:360px" id="evq" type="search" placeholder="Filter by event, deck or player" aria-label="Filter tournaments" autocomplete="off">
      </div>
      <div class="ledger" id="evlist"></div>
      <p style="text-align:center;margin-top:18px"><button class="btn quiet sm" id="more" hidden>Show 30 more</button></p>
    </section>`;
  loadArt('events');
  if (!events.length) { $('#evlist').outerHTML = noData(); return; }

  let filtered = events, shown = 0;
  const PAGE = 30;
  const row = (ev) => {
    const w = ev.top.find((d) => d.rank === 1) || ev.top[0];
    const facts = [ev.major && 'Major event', fmtDate(ev.date), ev.players && plural(ev.players, 'player'), ev.location, `via ${sourceName(ev)}`].filter(Boolean).join(', ');
    return `<div class="event" data-ev="${esc(ev.id)}">
      <div class="row click" role="button" tabindex="0" aria-expanded="false" style="${frameVars(w?.colors)}">
        <span class="stripe"></span>
        <span class="main"><strong>${esc(ev.name)}</strong><span>${esc(facts)}</span></span>
        ${w ? `<span class="side">Won by <b style="color:var(--text);font-weight:600">${esc(w.name)}</b> ${pipsHTML(w.colors, 16)}</span>` : ''}
      </div>
      <div class="standings">${ev.top.map((d) => {
        const inner = `<span class="r">${esc(d.rankLabel || d.rank)}</span><span>${esc(d.name)}</span><span>${pipsHTML(d.colors, 16)}</span><span class="pl">${playerLink(d.player)}</span>`;
        return d.deckId != null ? `<a class="standing" href="${deckHref(fmt, d.deckId)}">${inner}</a>` : `<div class="standing nolist" title="No decklist stored for this finish">${inner}</div>`;
      }).join('')}
        ${EMBED?.sample || !eventUrl(ev) ? '' : `<p class="fine" style="margin:8px 10px 0"><a href="${esc(eventUrl(ev))}" target="_blank" rel="noopener">Open this event on ${sourceName(ev)}</a></p>`}
      </div></div>`;
  };
  const draw = (reset) => {
    if (reset) { $('#evlist').innerHTML = ''; shown = 0; }
    const next = filtered.slice(shown, shown + PAGE);
    $('#evlist').insertAdjacentHTML('beforeend', next.map(row).join('') || (shown ? '' : '<p class="note" style="border:0;margin:0">Nothing matches that filter. Try a deck name like “Murktide” or a player.</p>'));
    shown += next.length;
    $('#more').hidden = shown >= filtered.length;
  };
  draw(true);
  $('#more').addEventListener('click', () => draw(false));
  const toggle = (rowEl) => {
    const ev = rowEl.parentElement;
    ev.classList.toggle('open');
    rowEl.setAttribute('aria-expanded', ev.classList.contains('open'));
  };
  // Arriving from a deck with no stored list: open that tournament and bring it into view.
  const at = openId ? events.findIndex((ev) => String(ev.id) === openId) : -1;
  if (at >= 0) {
    while (shown <= at) draw(false);
    const el = $$('.event', $('#evlist')).find((x) => x.dataset.ev === openId);
    if (el) {
      toggle($('.row.click', el));
      el.classList.add('flash');
      requestAnimationFrame(() => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    }
  }
  $('#evlist').addEventListener('click', (e) => { const r = e.target.closest('.row.click'); if (r) toggle(r); });
  $('#evlist').addEventListener('keydown', (e) => { const r = e.target.closest('.row.click'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(r); } });
  $('#evq').addEventListener('input', debounce((e) => {
    const q = e.target.value.trim().toLowerCase();
    filtered = !q ? events : events.filter((ev) => ev.name.toLowerCase().includes(q) || ev.top.some((d) => d.name.toLowerCase().includes(q) || d.player.toLowerCase().includes(q)));
    draw(true);
    if (q) $$('.row.click', $('#evlist')).slice(0, 5).forEach(toggle);
  }, 180));
}

/* =========================================================================
   cEDH HUB: every cEDH source on one page
   ========================================================================= */
const pct = (v, d = 1) => (v == null ? '–' : `${(v * 100).toFixed(d)}%`);
const agoDays = (iso) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / 86400000) : null);
const ext = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noopener">${text}</a>`;

// Art crops need their artist named next to them. Look each up once it scrolls into view.
const creditObserver = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
  for (const en of entries) {
    if (!en.isIntersecting) continue;
    creditObserver.unobserve(en.target);
    const imgs = $$('img[data-artid], img[data-artname]', en.target);
    Promise.all(imgs.map((i) => sf(i.dataset.artid ? `/cards/${i.dataset.artid}` : `/cards/named?fuzzy=${encodeURIComponent(i.dataset.artname)}`).then((c) => (c.card_faces?.[0] || c).artist || c.artist).catch(() => null)))
      .then((artists) => {
        const names = [...new Set(artists.filter(Boolean))];
        if (names.length) $('.cr-credit', en.target).textContent = `illus. ${names.join(' & ')}`;
      });
  }
}, { rootMargin: '200px' }) : null;
const creditArts = (root) => creditObserver && $$('.cr-art', root).forEach((el) => creditObserver.observe(el));

async function viewCedh(_, token) {
  const [hub, events, meta] = await Promise.all([loadHub(), loadEvents('cedh'), loadMeta()]);
  if (stale(token)) return;
  const win = store.get('hubWin', 'month');
  const src = hub?.sources || {};

  // A commander links to our newest stored top-8 list for it, when there is one.
  const latestList = new Map();
  for (const ev of events) for (const d of ev.top) if (d.deckId != null && !latestList.has(d.name)) latestList.set(d.name, d.deckId);

  main.innerHTML = `
    ${headHTML('cedh', `
      ${hubSeg('cedh')}
      <h1>cEDH, from every table</h1>
      <p class="lede">Commander results gathered each morning from EDHTop16 and MTGTop8, over-performers from LearnCEDH, curated lists from the cEDH Decklist Database, and the week's talk on r/CompetitiveEDH.</p>
      <div class="actions"><a class="btn" href="#/events/cedh">All cEDH tournaments</a><a class="btn quiet" href="#home/cedh">cEDH top 10</a><a class="btn quiet" href="#/staples/cedh">cEDH staples</a></div>`)}

    <section class="block wrap">
      <div class="block-head"><div><h2>Most played commanders</h2>
        <p>EDHTop16's numbers for events of every size. Conversion is how often a commander's pilots reach the top cut.</p></div>
        <span class="seg" role="group" aria-label="Time window"><button data-hwin="month" aria-pressed="${win === 'month'}">Last month</button><button data-hwin="quarter" aria-pressed="${win === 'quarter'}">Last 3 months</button></span></div>
      <div id="cmdrs"></div>
    </section>

    <section class="block wrap">
      <div class="block-head"><div><h2>Latest winning decks</h2><p>Winners of the newest tracked events. Each opens the full 100-card list.</p></div><a href="#/events/cedh">Every cEDH event</a></div>
      <div id="hubwins"></div>
    </section>

    <section class="block wrap">
      <div class="block-head"><div><h2>Beating expectations</h2>
        <p>LearnCEDH's performance score. 100 is what an average deck in the same pods would achieve; the band is the likely range.</p></div></div>
      <div id="perf"></div>
    </section>

    <section class="block wrap">
      <div class="block-head"><div><h2>Curated competitive lists</h2>
        <p>The cEDH Decklist Database's competitive section, kept by deck experts. Open an entry for its summary and lists.</p></div>
        <input class="field" style="max-width:340px" id="ddbq" type="search" placeholder="Filter by commander or deck" aria-label="Filter curated lists" autocomplete="off"></div>
      <div id="ddb"></div>
    </section>

    <section class="block wrap">
      <div class="block-head"><div><h2>This week on r/CompetitiveEDH</h2><p>Top posts of the last seven days.</p></div>${ext('https://www.reddit.com/r/CompetitiveEDH/', 'Visit the subreddit')}</div>
      <div id="reddit"></div>
    </section>

    <section class="block wrap sources">
      <h2>Sources</h2>
      <ul>${[
        ['edhtop16', 'EDHTop16', 'https://edhtop16.com/', 'tournaments, standings, decklists and commander stats'],
        ['mtgtop8', 'MTGTop8', 'https://www.mtgtop8.com/format?f=cEDH', 'tournaments and decklists'],
        ['learncedh', 'LearnCEDH', 'https://learncedh.com/decks?sort=performance-desc', 'performance scores'],
        ['ddb', 'cEDH Decklist Database', 'https://cedh-decklist-database.com/', 'curated lists'],
        ['reddit', 'r/CompetitiveEDH', 'https://www.reddit.com/r/CompetitiveEDH/', 'community posts'],
      ].map(([k, name, href, what]) => {
        const s = k === 'mtgtop8' ? { ok: !!meta.updated, at: meta.updated } : src[k];
        const state = !s ? 'not checked yet' : s.ok ? `checked ${fmtDate(s.at)}` : `unavailable on the last check${s.at ? `, showing data from ${fmtDate(s.at)}` : ''}`;
        return `<li>${ext(href, name)} <span class="soft">for ${what}, ${state}.</span></li>`;
      }).join('')}</ul>
      <p class="fine">Card images and art © Wizards of the Coast, via Scryfall. Meta Grimoire is unofficial fan content and isn't endorsed by these sites.</p>
    </section>`;
  loadArt('cedh');

  // --- commanders
  const drawCmdrs = () => {
    const w = store.get('hubWin', 'month');
    const rows = hub?.commanders?.[w] || [];
    $$('[data-hwin]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.hwin === w));
    if (!rows.length) { $('#cmdrs').innerHTML = `<div class="note">EDHTop16 numbers arrive with the next daily update.</div>`; return; }
    const maxShare = Math.max(...rows.map((r) => r.metaShare));
    $('#cmdrs').innerHTML = `<ol class="cmdrs">${rows.slice(0, 20).map((r, i) => {
      const names = r.name.split(' / ');
      const deck = latestList.get(r.name);
      return `<li style="${frameVars(r.colors)}">
        <span class="cr-rank">${i + 1}</span>
        <span class="cr-art">${r.art.slice(0, 2).map((id, k) => `<img src="${esc(artUrl(id))}" alt="" loading="lazy" decoding="async" data-artid="${esc(id)}" data-card="${esc(names[k] || names[0])}">`).join('')}<em class="cr-credit"></em></span>
        <span class="cr-name">${deck != null ? `<a href="${deckHref('cedh', deck)}">${esc(r.name)}</a>` : `<strong>${esc(r.name)}</strong>`} ${pipsHTML(r.colors, 15)}
          <span><b class="m-share">${pct(r.metaShare)} of the field. </b>${plural(r.entries, 'entry', 'entries')}, ${plural(r.topCuts, 'top cut')}${deck != null ? ', newest list stored here' : ''}${r.path ? `, ${ext('https://edhtop16.com' + r.path, 'EDHTop16 breakdown')}` : ''}</span></span>
        <span class="cr-share" title="Meta share ${pct(r.metaShare)}"><i style="width:${(r.metaShare / maxShare) * 100}%"></i><b>${pct(r.metaShare)}</b></span>
        <span class="cr-conv"><b>${pct(r.conversion, 0)}</b><span>conversion</span></span>
      </li>`;
    }).join('')}</ol>`;
    creditArts($('#cmdrs'));
  };
  drawCmdrs();
  $$('[data-hwin]').forEach((b) => b.addEventListener('click', () => { store.set('hubWin', b.dataset.hwin); drawCmdrs(); }));

  // --- latest winners from our own cEDH events
  const wins = events.map((ev) => ({ ev, w: ev.top.find((d) => d.rank === 1) })).filter((x) => x.w).slice(0, 10);
  $('#hubwins').innerHTML = wins.length ? `<div class="ledger winners">${wins.map(({ ev, w }) => `
      <a class="row" href="${deckHref('cedh', w.deckId, ev.id)}" style="${frameVars(w.colors)}">
        <span class="stripe"></span>
        <span class="main"><strong>${esc(w.name)}</strong> ${pipsHTML(w.colors, 16)}<span>${esc(w.player)} won ${esc(ev.name)}${ev.players ? `, ${ev.players} players` : ''}</span></span>
        <span class="side">${fmtDate(ev.date)}<br>${sourceName(ev)}</span>
      </a>`).join('')}</div>` : noData();

  // --- LearnCEDH performance
  const perf = hub?.performance;
  if (!perf?.decks?.length) $('#perf').innerHTML = '<div class="note">LearnCEDH scores arrive with the next daily update.</div>';
  else {
    const rows = perf.decks.slice(0, 15);
    const lo = Math.min(60, ...rows.map((r) => r.low ?? r.score)), hi = Math.max(160, ...rows.map((r) => r.high ?? r.score));
    const x = (v) => ((v - lo) / (hi - lo)) * 100;
    const age = agoDays(perf.generatedAt);
    $('#perf').innerHTML = `
      ${age > 14 ? `<p class="stalenote">LearnCEDH last published these scores on ${fmtDate(perf.generatedAt)}, covering ${fmtDate(perf.window?.start)} to ${fmtDate(perf.window?.endExclusive)}. They refresh here when LearnCEDH publishes again.</p>` : ''}
      <div class="perf" style="--base:${x(100)}%">${rows.map((r) => `
        <div class="pf-row">
          <span class="pf-name" data-card="${esc(r.name.split(' / ')[0])}">${esc(r.name)}</span>
          <span class="pf-track" role="img" aria-label="Score ${r.score}, likely between ${r.low} and ${r.high}">
            <i class="band" style="left:${x(r.low ?? r.score)}%;width:${x(r.high ?? r.score) - x(r.low ?? r.score)}%"></i>
            <i class="dot" style="left:${x(r.score)}%"></i></span>
          <span class="pf-score"><b>${Math.round(r.score)}</b><span>${plural(r.entries, 'entry', 'entries')}</span></span>
        </div>`).join('')}
        <div class="pf-axis"><span></span><span class="pf-base"><em>100 is average</em></span><span></span></div>
      </div>
      <p class="fine">${ext('https://learncedh.com/decks?sort=performance-desc', 'See the full table and method on LearnCEDH')}.</p>`;
  }

  // --- DDB
  const ddb = hub?.ddb || [];
  const ddbRow = (d) => `<div class="event">
    <div class="row click" role="button" tabindex="0" aria-expanded="false" style="${frameVars(d.colors)}">
      <span class="stripe"></span>
      <span class="main"><strong>${esc(d.title)}</strong> ${pipsHTML(d.colors, 15)}<span>${esc(d.commanders.join(' and '))}</span></span>
      <span class="side">${plural(d.lists.length, 'list')}<br>updated ${fmtDate(d.updated)}</span>
    </div>
    <div class="standings ddb-body">
      ${d.art ? `<img class="ddb-art" src="${esc(imgById(d.art, 'small'))}" alt="${esc(d.commanders[0] || '')}" loading="lazy" data-card="${esc(d.commanders[0] || '')}">` : ''}
      <div><p>${esc(d.description)}</p>
        <p class="ddb-links">${d.lists.map((l) => ext(l.url, esc(l.name))).join('')}${d.discord ? ext(d.discord, 'Deck Discord') : ''}</p></div>
    </div></div>`;
  const drawDdb = (q = '') => {
    const hit = !q ? ddb : ddb.filter((d) => `${d.title} ${d.commanders.join(' ')}`.toLowerCase().includes(q));
    $('#ddb').innerHTML = !ddb.length ? '<div class="note">Curated lists arrive with the next daily update.</div>'
      : hit.length ? `<div class="ledger">${hit.map(ddbRow).join('')}</div>` : '<p class="note">No curated list matches that. Try a commander name like “Kinnan”.</p>';
  };
  drawDdb();
  $('#ddbq').addEventListener('input', debounce((e) => drawDdb(e.target.value.trim().toLowerCase()), 160));
  const toggle = (rowEl) => { const ev = rowEl.parentElement; ev.classList.toggle('open'); rowEl.setAttribute('aria-expanded', ev.classList.contains('open')); };
  $('#ddb').addEventListener('click', (e) => { const r = e.target.closest('.row.click'); if (r) toggle(r); });
  $('#ddb').addEventListener('keydown', (e) => { const r = e.target.closest('.row.click'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(r); } });

  // --- Reddit
  const posts = hub?.reddit || [];
  $('#reddit').innerHTML = posts.length ? `<ol class="posts">${posts.map((p) => `<li>
      <span class="pv">${p.score != null ? `<b>${p.score}</b>votes` : ''}</span>
      <span>${ext(p.url, esc(p.title))}<span class="soft">${[p.flair, p.author && `u/${esc(p.author)}`, fmtDate(p.date), p.comments != null && plural(p.comments, 'comment')].filter(Boolean).join(', ')}</span></span>
    </li>`).join('')}</ol>`
    : `<div class="note">Reddit didn't answer the last check. Posts show up here once it does; until then ${ext('https://www.reddit.com/r/CompetitiveEDH/top/?t=week', 'read the week\'s top posts on Reddit')}.</div>`;
}

/* Format hubs (Modern, Standard, Legacy, Pauper): metagame share from MTGDecks and TopDecked, plus the newest winners from every source. */
const hubSeg = (active) => `<nav class="seg hubseg" aria-label="Hub">${FMT_KEYS.map((k) => [k, FORMATS[k]]).map(([k, l]) => `<a href="#hub/${k}" class="${active === k ? 'on' : ''}" ${active === k ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
const fuzzyArt = (name) => `https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(name)}&format=image&version=art_crop`;

async function viewHub([which], token) {
  const f = FORMATS[which] ? which : store.get('hubFmt', 'cedh');
  store.set('hubFmt', f);
  return f === 'cedh' ? viewCedh([], token) : viewFormatHub(f, token);
}

const HUB_TITLE = { modern: 'Modern, the long game', standard: 'Standard, this rotation', legacy: 'Legacy, every card', pauper: 'Pauper, all commons' };
const MTGTOP8_CODE = { modern: 'MO', standard: 'ST', legacy: 'LE', pauper: 'PAU' };
const SLUG = { modern: ['modern', 'Modern'], standard: ['standard', 'Standard'], legacy: ['legacy', 'Legacy'], pauper: ['pauper', 'Pauper'] };

async function viewFormatHub(fmt, token) {
  const [hub, events, meta] = await Promise.all([loadHub(fmt), loadEvents(fmt), loadMeta()]);
  if (stale(token)) return;
  const src = hub?.sources || {};
  const pick = store.get('hubMeta', 'mtgdecks');
  const [lo, Up] = SLUG[fmt], F = FORMATS[fmt];

  main.innerHTML = `
    ${headHTML(fmt, `
      ${hubSeg(fmt)}
      <h1>${HUB_TITLE[fmt]}</h1>
      <p class="lede">${F} results gathered each morning from MTGTop8, metagame.info, MTGGoldfish and mtgresults.com, with the metagame split from MTGDecks and TopDecked.</p>
      <div class="actions"><a class="btn" href="#/events/${fmt}">All ${F} tournaments</a><a class="btn quiet" href="#home/${fmt}">${F} top 10</a><a class="btn quiet" href="#/staples/${fmt}">${F} staples</a></div>`)}

    <section class="block wrap">
      <div class="block-head"><div><h2>Metagame share</h2><p id="metanote"></p></div>
        <span class="seg" role="group" aria-label="Source"><button data-pmeta="mtgdecks" aria-pressed="${pick === 'mtgdecks'}">MTGDecks</button><button data-pmeta="topdecked" aria-pressed="${pick === 'topdecked'}">TopDecked</button></span></div>
      <div id="pmeta"></div>
    </section>

    <section class="block wrap">
      <div class="block-head"><div><h2>Latest winning decks</h2><p>Winners of the newest tracked events, paper and Magic Online. Each opens the full list when one was published.</p></div><a href="#/events/${fmt}">Every ${F} event</a></div>
      <div id="hubwins"></div>
    </section>

    <section class="block wrap sources">
      <h2>Sources</h2>
      <ul>${[
        ['mtgtop8', 'MTGTop8', `https://www.mtgtop8.com/format?f=${MTGTOP8_CODE[fmt]}`, 'tournaments and decklists'],
        ['metagame', 'metagame.info', `https://metagame.info/en-us/mtg/tournaments/top-8/${lo}`, 'top 8s and decklists'],
        ['goldfish', 'MTGGoldfish', `https://www.mtggoldfish.com/tournaments/${lo}#paper`, 'tournaments and decklists'],
        ['mtgresults', 'mtgresults.com', `https://mtgresults.com/tournaments/${lo}`, 'local tournaments and winning lists'],
        ['mtgdecks', 'MTGDecks', `https://mtgdecks.net/${Up}`, 'metagame share, tiers and win rates'],
        ['topdecked', 'TopDecked', `https://www.topdecked.com/metagame/${lo}`, 'metagame share and key cards'],
      ].map(([k, name, href, what]) => {
        const s = k === 'mtgtop8' ? { ok: !!meta.updated, at: meta.updated } : src[k];
        const state = !s ? 'not checked yet' : s.ok ? `checked ${fmtDate(s.at)}` : `unavailable on the last check${s.at ? `, showing data from ${fmtDate(s.at)}` : ''}`;
        return `<li>${ext(href, name)} <span class="soft">for ${what}, ${state}.</span></li>`;
      }).join('')}</ul>
      <p class="fine">Card images and art © Wizards of the Coast, via Scryfall. Meta Grimoire is unofficial fan content and isn't endorsed by these sites.</p>
    </section>`;
  loadArt(fmt);

  const drawMeta = () => {
    const which = store.get('hubMeta', 'mtgdecks');
    $$('[data-pmeta]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.pmeta === which));
    const rows = hub?.[which] || [];
    $('#metanote').textContent = which === 'mtgdecks'
      ? `MTGDecks counts every recent ${F} list it tracks. Conversion compares top-quarter finishes with how often a deck is played; above 1.00× means it beats its numbers.`
      : `TopDecked's share of recent competitive ${F} lists, with each archetype's key cards.`;
    if (!rows.length) {
      $('#pmeta').innerHTML = `<div class="note">${which === 'topdecked' ? 'TopDecked draws its page in the browser, so the daily update reads it with a headless browser. Its numbers show up after the next successful run.' : 'MTGDecks numbers arrive with the next daily update.'}</div>`;
      return;
    }
    const max = Math.max(...rows.map((r) => r.share));
    $('#pmeta').innerHTML = `<ol class="cmdrs pmeta">${rows.slice(0, 20).map((r, i) => {
      const art = r.art ? artUrl(r.art) : r.card ? fuzzyArt(r.card) : null;
      const sub = which === 'mtgdecks'
        ? [r.tier && `Tier ${r.tier}`, r.winRate && `${r.winRate}% win rate`, r.decks && plural(r.decks, 'list'), Math.abs(r.trend || 0) >= 0.05 ? `${r.trend > 0 ? 'up' : 'down'} ${Math.abs(r.trend).toFixed(1)} points` : null].filter(Boolean).join(', ')
        : r.cards.slice(0, 4).join(', ');
      return `<li style="${frameVars(r.colors)}">
        <span class="cr-rank">${i + 1}</span>
        <span class="cr-art">${art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async" ${r.art ? `data-artid="${esc(r.art)}"` : `data-artname="${esc(r.card)}"`} ${r.card || r.cards?.[0] ? `data-card="${esc(r.card || r.cards[0])}"` : ''}><em class="cr-credit"></em>` : ''}</span>
        <span class="cr-name">${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.name)}</a>` : `<strong>${esc(r.name)}</strong>`} ${pipsHTML(r.colors, 15)}<span><b class="m-share">${r.share.toFixed(1)}% of the field. </b>${esc(sub)}</span></span>
        <span class="cr-share" title="Meta share ${r.share}%"><i style="width:${(r.share / max) * 100}%"></i><b>${r.share.toFixed(1)}%</b></span>
        <span class="cr-conv">${which === 'mtgdecks' && r.conversion ? `<b>${r.conversion.toFixed(2)}×</b><span>conversion</span>` : `<b>${r.share.toFixed(1)}%</b><span>of the field</span>`}</span>
      </li>`;
    }).join('')}</ol>`;
    creditArts($('#pmeta'));
  };
  drawMeta();
  $$('[data-pmeta]').forEach((b) => b.addEventListener('click', () => { store.set('hubMeta', b.dataset.pmeta); drawMeta(); }));

  const wins = events.map((ev) => ({ ev, w: ev.top.find((d) => d.rank === 1) })).filter((x) => x.w).slice(0, 10);
  $('#hubwins').innerHTML = wins.length ? `<div class="ledger winners">${wins.map(({ ev, w }) => `
      <a class="row" href="${deckHref(fmt, w.deckId, ev.id)}" style="${frameVars(w.colors)}">
        <span class="stripe"></span>
        <span class="main"><strong>${esc(w.name)}</strong> ${pipsHTML(w.colors, 16)}<span>${w.player ? `${esc(w.player)} won` : 'Won'} ${esc(ev.name)}${ev.players ? `, ${ev.players} players` : ''}</span></span>
        <span class="side">${fmtDate(ev.date)}<br>${sourceName(ev)}</span>
      </a>`).join('')}</div>` : noData();
}

/* =========================================================================
   DECK
   ========================================================================= */
async function viewDeck([fmt, idStr], token) {
  if (!FORMATS[fmt]) return viewEvents([], token);
  const id = idStr;
  const [events, list] = await Promise.all([loadEvents(fmt), loadDeck(fmt, id), cardsReady]);
  if (stale(token)) return;
  let ev, entry;
  for (const e of events) { const d = e.top.find((x) => String(x.deckId) === id); if (d) { ev = e; entry = d; break; } }
  let mode = store.get('deckMode', 'text');
  if (!['text', 'stacks', 'table'].includes(mode)) mode = 'text';
  const story = entry
    ? `${finish(entry.rank)} ${esc(ev.name)} on ${fmtDate(ev.date)}, piloted by ${playerLink(entry.player) || 'an unnamed player'}.${ev.players ? ` ${ev.players} players.` : ''}`
    : 'This list is older than the 60-day archive.';
  const isCmd = fmt === 'cedh';
  const total = list ? countRows(list.m) : 0;
  const side = list ? countRows(list.s) : 0;
  const need = isCmd ? 100 : 60;
  const countLine = !list ? '' : total >= need
    ? (isCmd ? `${total} cards, commander included.` : `${total}-card main deck${side ? ` and ${side}-card sideboard` : ''}.`)
    : `This list has ${total} cards instead of ${need}. The source page may be missing some; check it on ${sourceName(ev)}.`;
  const srcUrl = list?.src || (ev?.source && ev.source !== 'mtgtop8' ? eventUrl(ev) : ev ? `https://www.mtgtop8.com/event?e=${ev.id}&d=${id}` : null);
  const srcName = list?.src ? hostName(list.src) : sourceName(ev);

  main.innerHTML = `
    ${headHTML('deck', `
      <a class="back" href="#/events/${fmt}">${FORMATS[fmt]} tournaments</a>
      <h1>${esc(entry?.name || 'Decklist')} ${pipsHTML(entry?.colors, 30)}</h1>
      <p class="lede">${story}</p>
      ${list ? `<p class="count ${total >= need ? '' : 'warn'}">${countLine}</p>` : ''}
      <div class="actions">
        ${entry ? `<a class="btn quiet" href="${archHref(fmt, entry.name)}">Every ${esc(entry.name)} finish</a>` : ''}
        ${list ? `<button class="btn" id="copy">Copy decklist</button>
        <span class="seg" role="group" aria-label="View"><button data-mode="text" aria-pressed="${mode === 'text'}">List</button><button data-mode="stacks" aria-pressed="${mode === 'stacks'}">Stacks</button><button data-mode="table" aria-pressed="${mode === 'table'}">On the table</button></span>` : ''}
        ${EMBED?.sample || !srcUrl ? '' : `<a class="btn quiet" href="${esc(srcUrl)}" target="_blank" rel="noopener">Open on ${srcName}</a>`}
      </div>`, '<div class="hand small" data-flair></div>')}
    ${list ? deckStatsHTML() + spicyHTML() + sampleHandHTML() : ''}
    <section class="block wrap" id="deckbody"></section>`;
  loadArt('deck');
  spicyNow = new Map();
  if (list) { fillSpicy(fmt, id, list, entry, token); wireSampleHand(list); wireExports(list, entry?.name); fillDeckStats(list, entry?.name, token); $('.dstats').addEventListener('click', (e) => { const t = e.target.closest('[data-card]'); if (t) location.hash = `#/printings/${encodeURIComponent(t.dataset.card)}`; }); }
  if (!list) { $('#deckbody').innerHTML = `<div class="note">This decklist isn't stored here anymore. Open it on ${srcName} instead.</div>`; return; }
  let deckOpen = () => {};

  const info = (n) => cardsMap[n] || null; // [id, colorIdentity, isLand, cmc, artist, type]
  const isLand = (n) => info(n)?.[2] === 1 || info(n)?.[5] === 'L';
  const mv = (n) => info(n)?.[3];
  const byCmc = (a, b) => (mv(a[1]) ?? 99) - (mv(b[1]) ?? 99) || a[1].localeCompare(b[1]);
  const cmdr = new Set(list.c || []);
  const body = list.m.filter(([, n]) => !cmdr.has(n));
  const groupsNow = () => [
    ['Commander', list.m.filter(([, n]) => cmdr.has(n))],
    ['Spells', body.filter(([, n]) => !isLand(n)).sort(byCmc)],
    ['Lands', body.filter(([, n]) => isLand(n)).sort((a, b) => a[1].localeCompare(b[1]))],
    ['Sideboard', [...list.s].sort(byCmc)],
  ].filter(([, g]) => g.length);
  const featured = list.c?.[0] || body.find(([, n]) => !isLand(n))?.[1] || list.m[0][1];

  // 60-card decks are laid out by mana value; cEDH by card type, in the order players sort them
  const mvColumns = (rows) => {
    const by = new Map();
    for (const r of rows) {
      const v = mv(r[1]);
      const k = v == null ? 'Spells' : v <= 1 ? '1 or less' : v >= 6 ? '6+' : String(v);
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(r);
    }
    return ['1 or less', '2', '3', '4', '5', '6+', 'Spells'].filter((k) => by.has(k)).map((k) => [k === 'Spells' ? k : `Mana value ${k}`, by.get(k).sort((a, b) => a[1].localeCompare(b[1]))]);
  };
  const TYPE_ORDER = [['C', 'Creatures'], ['I', 'Instants'], ['S', 'Sorceries'], ['E', 'Enchantments'], ['A', 'Artifacts'], ['P', 'Planeswalkers'], ['B', 'Battles'], ['O', 'Other']];
  const typeColumns = (rows) => {
    const by = new Map();
    for (const r of rows) {
      const t = info(r[1])?.[5] || 'O';
      if (!by.has(t)) by.set(t, []);
      by.get(t).push(r);
    }
    return TYPE_ORDER.filter(([t]) => by.has(t)).map(([t, label]) => [label, by.get(t).sort(byCmc)]);
  };
  const layout = () => {
    const g = Object.fromEntries(groupsNow());
    const cols = [];
    if (g.Commander) cols.push(['Commander', g.Commander]);
    cols.push(...(isCmd ? typeColumns(g.Spells || []) : mvColumns(g.Spells || [])));
    if (g.Lands) cols.push(['Lands', g.Lands]);
    return { cols, side: g.Sideboard || [] };
  };

  const listHTML = () => `<div class="deck-layout"><div class="sheet">${groupsNow().map(([t, g]) => `
      <h4>${t}<span>${countRows(g)}</span></h4>${g.map(([q, n]) => `<button type="button" class="cline" data-card="${esc(n)}" title="See every printing of ${esc(n)}"><span class="q">${q}</span><span class="nm">${esc(n)}</span>${spicyTag(n)}</button>`).join('')}`).join('')}
    </div><div class="featured"><img id="feat" src="${esc(imgByName(featured))}" alt="${esc(featured)}" decoding="async"></div></div>`;

  const stacksHTML = () => {
    const { cols, side } = layout();
    if (side.length) cols.push(['Sideboard', side]);
    return `<div class="stacks">${cols.map(([t, g]) => `<div class="stack-col"><h3>${t}</h3><p>${plural(countRows(g), 'card')}</p>
      <div class="stack">${g.map(([q, n]) => `<figure class="sc ${q > 1 ? 'many' : ''}" data-card="${esc(n)}" tabindex="0" role="button" aria-label="${esc(n)}, see every printing"><img loading="lazy" decoding="async" src="${esc(imgByName(n))}" alt="${esc(n)}">${q > 1 ? `<figcaption class="q">${q}</figcaption>` : ''}</figure>`).join('')}</div></div>`).join('')}</div>`;
  };

  const tableHTML = () => {
    const { cols, side } = layout();
    let i = 0;
    const pile = (rows) => rows.map(([q, n]) => Array.from({ length: q }, (_, k) => `<img class="tc ${k ? 'copy' : ''}" style="--i:${i++}" data-card="${esc(n)}" src="${esc(imgByName(n))}" alt="${k ? '' : esc(n)}" decoding="async" draggable="false">`).join('')).join('');
    const zone = ([t, rows], extra = '') => `<div class="tzone ${extra}"><h4>${t}<span>${countRows(rows)}</span></h4><div class="tpile">${pile(rows)}</div></div>`;
    const tallest = Math.max(...[...cols, ['', side]].map(([, r]) => countRows(r) + r.length * 2));
    const fit = Math.min(0.95, Math.max(0.64, 1.25 - tallest / 90)) * (matchMedia('(max-width: 860px)').matches ? 0.6 : 1);
    return `<div class="tscene ${tallest > 40 ? 'tall' : ''}" style="--rx:50deg;--rz:-4deg;--tz:${fit.toFixed(2)}">
      <div class="table3d"><div class="mat" style="${frameVars(entry?.colors)}">
        <div class="mat-title">${esc(entry?.name || 'Decklist')}</div>
        <div class="zones">${cols.map((c) => zone(c, c[0] === 'Commander' ? 'cmd' : c[0] === 'Lands' ? 'lands' : '')).join('')}${side.length ? zone(['Sideboard', side], 'sb') : ''}</div>
        <div class="d20" aria-hidden="true"><span>${isCmd ? 40 : 20}</span></div>
      </div></div>
      <div class="tcontrols">
        <span class="seg" role="group" aria-label="Camera"><button data-cam="flat">From above</button><button data-cam="angled" aria-pressed="true">Seated</button><button data-cam="low">Low angle</button></span>
        <span class="seg" role="group" aria-label="Table zoom"><button data-tz="-1" aria-label="Zoom out">−</button><button data-tz="1" aria-label="Zoom in">+</button></span>
        <button class="btn quiet sm" id="redeal">Deal again</button>
        <span class="soft">Drag the table to turn it. Hover a card to read it, click it to see every printing.</span>
      </div>
    </div>`;
  };

  const dealTable = () => {
    if (REDUCED.matches) return;
    const scene = $('.tscene');
    scene?.classList.add('dealing');
    const falls = $$('.tc', $('#deckbody')).map((c) => {
      const i = Number(c.style.getPropertyValue('--i'));
      return c.animate([{ transform: 'translate3d(0, -18rem, 14rem) rotate(-14deg)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'none', opacity: 1 }],
        { duration: 520, delay: Math.min(i * 14, 1400), easing: 'cubic-bezier(.22,.8,.26,1)', fill: 'backwards' }).finished;
    });
    Promise.allSettled(falls).then(() => scene?.classList.remove('dealing'));
  };
  const wireTable = () => {
    const scene = $('.tscene');
    const st = { rx: 50, rz: -4, tz: parseFloat(scene.style.getPropertyValue('--tz')) };
    // Turn the table by writing its transform directly, at most once a frame. Changing inherited
    // variables on the scene made every card re-style on each pointer move.
    const table = $('.table3d', scene);
    let queued = 0;
    const apply = () => {
      if (queued) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        table.style.transform = `translate(-50%, -50%) rotateX(${st.rx}deg) rotateZ(${st.rz}deg) scale(${st.tz})`;
      });
    };
    let drag = null;
    scene.addEventListener('pointerdown', (e) => { if (e.target.closest('.tcontrols')) return; drag = { x: e.clientX, y: e.clientY, rx: st.rx, rz: st.rz, card: e.target.closest('[data-card]')?.dataset.card }; scene.setPointerCapture(e.pointerId); scene.classList.add('grabbing'); });
    scene.addEventListener('pointermove', (e) => {
      if (!drag) return;
      st.rz = Math.max(-40, Math.min(40, drag.rz + (e.clientX - drag.x) * 0.18));
      st.rx = Math.max(0, Math.min(68, drag.rx - (e.clientY - drag.y) * 0.18));
      apply();
    });
    const end = (e) => {
      const tap = drag && e.type === 'pointerup' && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6 && drag.card;
      const name = tap ? drag.card : null;
      drag = null;
      scene.classList.remove('grabbing');
      if (name) deckOpen(name);
    };
    scene.addEventListener('pointerup', end);
    scene.addEventListener('pointercancel', end);
    const CAMS = { flat: [0, 0], angled: [50, -4], low: [64, 8] };
    $$('[data-cam]', scene).forEach((b) => b.addEventListener('click', () => {
      [st.rx, st.rz] = CAMS[b.dataset.cam];
      scene.classList.add('easing');
      apply();
      setTimeout(() => scene.classList.remove('easing'), 600);
      $$('[data-cam]', scene).forEach((x) => x.setAttribute('aria-pressed', x === b));
    }));
    $$('[data-tz]', scene).forEach((b) => b.addEventListener('click', () => { st.tz = Math.max(0.4, Math.min(1.6, st.tz + Number(b.dataset.tz) * 0.12)); scene.classList.add('easing'); apply(); setTimeout(() => scene.classList.remove('easing'), 400); }));
    $('#redeal').addEventListener('click', dealTable);
  };

  const draw = async () => {
    const m = store.get('deckMode', 'text');
    const box = $('#deckbody');
    if (m !== 'text') {
      const names = [...new Set([...list.m, ...list.s].map(([, n]) => n))];
      if (names.some((n) => !cardsMap[n]?.[0] || !cardsMap[n]?.[5])) {
        box.innerHTML = '<div class="loading">Sorting the cards…</div>';
        await enrichCards(names);
        if (stale(token) || store.get('deckMode', 'text') !== m) return;
      }
    }
    box.innerHTML = m === 'text' ? listHTML() : m === 'stacks' ? stacksHTML() : tableHTML();
    if (m === 'table') { wireTable(); dealTable(); }
  };
  const openPrintings = (name) => {
    preview.hide();
    store.set('printingsBack', { name, hash: location.hash, label: `${entry?.name || 'Decklist'} decklist` });
    location.hash = `#/printings/${encodeURIComponent(name)}`;
  };
  $('#deckbody').addEventListener('click', (e) => {
    if (e.target.closest('.tscene')) return; // the table handles its own taps (it can be dragged)
    const t = e.target.closest('[data-card]');
    if (t) openPrintings(t.dataset.card);
  });
  $('#deckbody').addEventListener('keydown', (e) => {
    const t = e.target.closest('figure[data-card]');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openPrintings(t.dataset.card); }
  });
  deckOpen = openPrintings;
  await draw();
  $('#deckbody').addEventListener('pointerover', (e) => {
    const t = e.target.closest('[data-card]');
    const feat = $('#feat');
    if (t && feat) feat.src = imgByName(t.dataset.card);
  });
  preview.warm(list.m.slice(0, 12).map(([, n]) => imgByName(n)));
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    store.set('deckMode', b.dataset.mode);
    $$('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    draw();
  }));
  $('#copy').addEventListener('click', async () => {
    const lines = [
      ...(list.c?.length ? ['Commander', ...list.c.map((n) => `1 ${n}`), ''] : []),
      ...body.map(([q, n]) => `${q} ${n}`),
      ...(list.s.length ? ['', 'Sideboard', ...list.s.map(([q, n]) => `${q} ${n}`)] : []),
    ];
    try { await navigator.clipboard.writeText(lines.join('\n')); toast('Decklist copied'); } catch { toast('Your browser blocked copying. Select the list instead.'); }
  });
}

/* =========================================================================
   COLORS: the color pie
   ========================================================================= */
const PLACE = (r) => (r === 1 ? 10 : r === 2 ? 7 : r <= 4 ? 5 : r <= 8 ? 3 : 1);
const PIE_ANGLE = { W: -90, U: -18, B: 54, R: 126, G: 198 };
async function viewColors([arg], token) {
  const selected = arg != null && arg !== '' ? (arg === 'C' ? '' : parseColorQuery(arg) ?? sortKey(arg)) : null;
  const mode = store.get('colorMode', 'exact');
  const fsel = store.get('colorFmt', 'all');
  const combo = selected != null ? comboByKey(selected) : null;

  main.innerHTML = `
    ${headHTML('colors', `<h1>Find decks by color</h1><p class="lede">Pick colors on the pie, or type a name: a guild like Boros or Izzet, a shard like Grixis or Esper, a wedge, a four-color name like Glint-Eye, or just “UR”.</p>`, '<div class="hand small" data-flair></div>')}
    <section class="block wrap">
      <div class="pie-layout">
        <div class="pie" role="group" aria-label="Color pie">
          ${WUBRG.map((c) => { const a = (PIE_ANGLE[c] * Math.PI) / 180; return `<button class="mana" data-mana="${c}" aria-pressed="${selected != null && selected.includes(c)}" aria-label="${c}" style="left:${50 + 41 * Math.cos(a)}%;top:${50 + 41 * Math.sin(a)}%"><img src="${symbolURL(c)}" alt=""></button>`; }).join('')}
          <div class="center"><div><strong>${selected != null ? esc(combo?.name || selected) : 'Pick colors'}</strong><span>${selected != null ? (combo?.group && combo.group !== combo.name ? esc(combo.group) : '') : 'or type a name'}</span></div></div>
          ${selected != null ? '<button class="clear" id="clear">Clear</button>' : ''}
        </div>
        <div>
          <div class="searchbar">
            <input class="field" id="cq" type="search" placeholder="Boros, Esper, sans green, UR…" aria-label="Color combination" autocomplete="off" value="${selected != null ? esc(comboName(selected)) : ''}">
            <div class="suggest" id="csug" hidden></div>
          </div>
          <div class="filters">
            <div><span class="lbl">Match</span><span class="seg"><button data-cmode="exact" aria-pressed="${mode === 'exact'}">Exactly these colors</button><button data-cmode="includes" aria-pressed="${mode === 'includes'}">At least these colors</button></span></div>
            <div><span class="lbl">Format</span><span class="seg">${['all', ...FMT_KEYS].map((f) => `<button data-cfmt="${f}" aria-pressed="${fsel === f}">${f === 'all' ? 'All' : FORMATS[f]}</button>`).join('')}</span></div>
            <div><button class="btn quiet sm" data-mana="C" aria-pressed="${selected === ''}"><img src="${symbolURL('C')}" alt="" width="16" height="16"> Colorless decks</button></div>
          </div>
        </div>
      </div>
    </section>
    <section class="block wrap" id="cresults" ${selected == null ? 'hidden' : ''}></section>
    <section class="block wrap">
      <div class="block-head"><h2>Every color combination</h2></div>
      <div class="index">${['Colorless', 'Mono', 'Guilds', 'Shards', 'Wedges', 'Four-Color', 'Five-Color'].map((g) => `
        <section><h3>${g === 'Mono' ? 'One color' : g}</h3>${COMBOS.filter((c) => c.group === g).map((c) => `
          <a class="${selected === c.key ? 'on' : ''}" href="#/colors/${c.key || 'C'}">${pipsHTML(c.key, 16)} ${esc(c.name)}</a>`).join('')}</section>`).join('')}
      </div>
    </section>`;
  loadArt('colors');

  const go = (key) => { location.hash = `#/colors/${key === '' ? 'C' : key}`; };
  const input = $('#cq'), sug = $('#csug');
  let hi = -1;
  input.addEventListener('input', () => {
    const list = suggestCombos(input.value);
    hi = -1;
    sug.hidden = !list.length;
    sug.innerHTML = list.map((c) => `<button data-key="${c.key || 'C'}">${pipsHTML(c.key, 16)} ${esc(c.name)} <span class="soft">${c.group}</span></button>`).join('');
  });
  input.addEventListener('keydown', (e) => {
    const btns = $$('button', sug);
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && btns.length) {
      e.preventDefault();
      hi = (hi + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length;
      btns.forEach((b, i) => b.classList.toggle('hi', i === hi));
    } else if (e.key === 'Enter') {
      if (hi >= 0 && btns[hi]) return btns[hi].click();
      const k = parseColorQuery(input.value);
      if (k != null) go(k); else toast(`“${input.value}” isn't a color combination name`);
    } else if (e.key === 'Escape') sug.hidden = true;
  });
  sug.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) location.hash = `#/colors/${b.dataset.key}`; });
  input.addEventListener('blur', () => setTimeout(() => (sug.hidden = true), 150));
  $$('[data-mana]').forEach((b) => b.addEventListener('click', () => {
    const c = b.dataset.mana;
    if (c === 'C') return go('');
    const cur = new Set(selected || '');
    cur.has(c) ? cur.delete(c) : cur.add(c);
    const k = sortKey([...cur].join(''));
    k ? go(k) : (location.hash = '#/colors');
  }));
  $('#clear')?.addEventListener('click', () => (location.hash = '#/colors'));
  $$('[data-cmode]').forEach((b) => b.addEventListener('click', () => { store.set('colorMode', b.dataset.cmode); router(); }));
  $$('[data-cfmt]').forEach((b) => b.addEventListener('click', () => { store.set('colorFmt', b.dataset.cfmt); router(); }));
  if (selected == null) return;

  const box = $('#cresults');
  box.innerHTML = '<div class="loading">Searching the archive…</div>';
  const fmts = fsel === 'all' ? FMT_KEYS : [fsel];
  const all = await Promise.all(fmts.map((f) => loadEvents(f).then((evs) => evs.map((e) => ({ ...e, f })))));
  if (stale(token)) return;
  const match = (c) => c != null && (mode === 'exact' ? c === selected : [...selected].every((x) => c.includes(x)));
  const decks = [];
  for (const ev of all.flat()) for (const d of ev.top) if (match(d.colors)) decks.push({ ...d, ev });
  decks.sort((a, b) => b.ev.date.localeCompare(a.ev.date) || a.rank - b.rank);
  const now = Date.now();
  const arch = new Map();
  for (const d of decks) {
    if ((now - Date.parse(d.ev.date)) / 864e5 > 30) continue;
    const k = `${d.ev.f}|${d.name.toLowerCase()}`;
    const a = arch.get(k) || { name: d.name, f: d.ev.f, colors: d.colors, score: 0, wins: 0, top8: 0, best: d };
    a.score += PLACE(d.rank);
    if (d.rank === 1) a.wins++;
    if (d.rank <= 8) a.top8++;
    if (d.rank < a.best.rank) a.best = d;
    arch.set(k, a);
  }
  const archList = [...arch.values()].sort((a, b) => b.score - a.score).slice(0, 12);
  const where = `${mode === 'exact' ? 'Exactly' : 'At least'} ${selected === '' ? 'colorless' : `these colors`}, ${fsel === 'all' ? 'every format' : FORMATS[fsel]}.`;
  box.innerHTML = `
    <div class="block-head"><div><h2>${esc(combo?.name || selected)} decks ${pipsHTML(selected, 28)}</h2><p>${where}</p></div></div>
    <div class="split">
      <div><h3>Best archetypes, last 30 days</h3>
        ${archList.length ? `<div class="ledger">${archList.map((a) => `
          <a class="row" href="${deckHref(a.f, a.best.deckId, a.best.eventId)}" style="${frameVars(a.colors)}"><span class="stripe"></span>
            <span class="main"><strong>${esc(a.name)}</strong><span>${FORMATS[a.f]}, ${plural(a.wins, 'win')}, ${plural(a.top8, 'top 8')}</span></span>
            <span class="side">${pipsHTML(a.colors, 16)}</span></a>`).join('')}</div>` : '<div class="note">No archetypes in these colors made a top 8 in the last 30 days. Try “At least these colors”.</div>'}
      </div>
      <div><h3>Recent finishes</h3>
        ${decks.length ? `<div class="ledger">${decks.slice(0, 40).map((d) => `
          <a class="standing" href="${deckHref(d.ev.f, d.deckId)}"><span class="r">${esc(d.rankLabel || d.rank)}</span><span>${esc(d.name)} <span class="soft">${FORMATS[d.ev.f]}</span></span><span>${pipsHTML(d.colors, 16)}</span><span class="pl">${fmtDate(d.ev.date)}</span></a>`).join('')}</div>` : '<div class="note">No tournament decks found in these colors yet.</div>'}
      </div>
    </div>`;
}

/* =========================================================================
   CARD LOOKUP: a collector's binder
   ========================================================================= */
const countRows = (rows) => rows.reduce((a, [q]) => a + q, 0);
const typeLetter = (t = '') => (/Creature/.test(t) ? 'C' : /Planeswalker/.test(t) ? 'P' : /Battle/.test(t) ? 'B' : /Land/.test(t) ? 'L' : /Instant/.test(t) ? 'I' : /Sorcery/.test(t) ? 'S' : /Artifact/.test(t) ? 'A' : /Enchantment/.test(t) ? 'E' : 'O');

/* Fill in Scryfall ids, types and mana values for card names the stored data doesn't cover. */
async function enrichCards(names) {
  const need = names.filter((n) => !cardsMap[n]?.[0] || !cardsMap[n]?.[5]);
  for (let i = 0; i < need.length; i += 15) {
    const chunk = need.slice(i, i + 15);
    const q = chunk.map((n) => `!"${n.replace(/"/g, '')}"`).join(' or ');
    try {
      let page = await sf(`/cards/search?q=${encodeURIComponent(q)}&unique=cards`);
      const found = [...page.data];
      while (page.has_more) { page = await sf(page.next_page); found.push(...page.data); }
      const byName = new Map();
      for (const c of found) {
        byName.set(c.name.toLowerCase(), c);
        for (const f of c.card_faces || []) byName.set(f.name.toLowerCase(), c);
      }
      for (const n of chunk) {
        const c = byName.get(n.toLowerCase()) || byName.get(n.split(/\s*\/\/?\s*/)[0].toLowerCase());
        if (!c) continue;
        const face = c.card_faces?.[0] || c;
        const type = face.type_line || c.type_line || '';
        const old = cardsMap[n] || [];
        cardsMap[n] = [c.id, (c.color_identity || []).join(''), /Land/.test(type) ? 1 : 0, c.cmc ?? old[3] ?? 0, face.artist || c.artist || '', typeLetter(type)];
      }
    } catch {}
  }
}

/*
  The binder. Two 9-pocket pages side by side (one on phones). Turning a page is a real 3D leaf:
  the leaf's front is the page you're leaving, its back is the page you land on, and it swings
  around the binding. Images for the next spread are loaded before the leaf moves.
*/
function mountBinder(el, { total, load, pocket, onOpen }) {
  const wide = matchMedia('(min-width: 1000px)');
  const per = () => (wide.matches ? 18 : 9);
  let spread = 0, busy = false;
  const byIdx = new Map();
  const pageHTML = (list, base) => `<div class="bpage">${Array.from({ length: 9 }, (_, i) => {
    const it = list[i];
    if (!it) return '<span class="pocket empty" aria-hidden="true"></span>';
    byIdx.set(base + i, it);
    return pocket(it, base + i);
  }).join('')}</div>`;
  async function pagesFor(s) {
    const n = per(), from = s * n;
    const list = await load(from, n);
    return (n === 18 ? [list.slice(0, 9), list.slice(9, 18)] : [list]).map((l, k) => pageHTML(l, from + k * 9));
  }
  const lastSpread = () => Math.max(0, Math.ceil(total / per()) - 1);
  function frame(pages) {
    const n = per(), totalPages = Math.max(1, Math.ceil(total / 9));
    const first = spread * (n / 9) + 1, last = Math.min(first + n / 9 - 1, totalPages);
    el.innerHTML = `<div class="binder ${n === 9 ? 'single' : ''}">${pages.join('')}</div>
      <div class="binder-nav"><button class="btn quiet sm" data-turn="-1" ${spread ? '' : 'disabled'}>Previous page</button>
        <span>${first === last ? `Page ${first}` : `Pages ${first} and ${last}`} of ${totalPages}</span>
        <button class="btn quiet sm" data-turn="1" ${spread < lastSpread() ? '' : 'disabled'}>Next page</button></div>`;
  }
  const warm = (html) => {
    const urls = [...html.matchAll(/ src="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
    return Promise.race([Promise.all(urls.map((u) => new Promise((r) => { const im = new Image(); im.onload = im.onerror = r; im.src = u; }))), sleep(1200)]);
  };
  async function render() { frame(await pagesFor(spread)); }
  async function goTo(target) {
    if (busy || target < 0 || target > lastSpread() || target === spread) return;
    busy = true;
    const dir = target > spread ? 1 : -1;
    const [oldPages, newPages] = await Promise.all([pagesFor(spread), pagesFor(target)]);
    await warm(newPages.join(''));
    spread = target;
    const book = $('.binder', el);
    if (REDUCED.matches || !book || !el.isConnected) { frame(newPages); busy = false; return; }
    const blank = '<div class="bpage reverse"></div>';
    let base, front, back, kind, from, to;
    if (newPages.length === 2 && dir > 0) { base = [oldPages[0], newPages[1]]; front = oldPages[1]; back = newPages[0]; kind = 'right'; from = 0; to = -180; }
    else if (newPages.length === 2) { base = [newPages[0], oldPages[1]]; front = oldPages[0]; back = newPages[1]; kind = 'left'; from = 0; to = 180; }
    else if (dir > 0) { base = [newPages[0]]; front = oldPages[0]; back = blank; kind = 'single'; from = 0; to = -180; }
    else { base = [oldPages[0]]; front = newPages[0]; back = blank; kind = 'single'; from = -180; to = 0; }
    // The turning page is cut into vertical strips. Each frame, every strip is placed at the end of the
    // previous one with a slightly different angle, so the page bends like a real binder page.
    const ref = $('.bpage', book);
    const W = ref.offsetWidth, H = ref.offsetHeight, N = 8, sw = W / N;
    const shownPages = $$('.bpage', book);
    const look = (p) => { const cs = getComputedStyle(p); return `padding:${cs.padding};box-shadow:${cs.boxShadow};border-radius:${cs.borderRadius}`; };
    const leftLook = look(shownPages[0]), rightLook = look(shownPages[shownPages.length - 1]);
    const styled = (html, st) => html.replace('<div class="bpage"', `<div class="bpage" style="${st}"`);
    if (newPages.length === 2) {
      front = styled(front, kind === 'right' ? rightLook : leftLook);
      back = styled(back, kind === 'right' ? leftLook : rightLook);
    } else { front = styled(front, leftLook); back = styled(back, leftLook); }
    const fromRight = kind === 'left';
    let strips = '';
    for (let k = 0; k < N; k++) {
      const fOff = fromRight ? W - (k + 1) * sw : k * sw;
      const bOff = fromRight ? k * sw : W - (k + 1) * sw;
      strips += `<div class="strip" style="width:${sw + (k < N - 1 ? 3 : 0)}px"><div class="face"><div class="slice" style="width:${W}px;height:${H}px;left:${-fOff}px">${front}</div><div class="slice" hidden style="width:${W}px;height:${H}px;left:${-bOff}px">${back}</div></div><div class="lite"><i class="ls"></i><i class="lg up"></i><i class="lg down"></i></div></div>`;
    }
    book.innerHTML = `${base.join('')}<div class="cast ${kind}"></div><div class="leaf ${kind} ${fromRight ? 'rtl' : ''}">${strips}</div>`;
    const leaf = $('.leaf', book);
    const segs = $$('.strip', leaf);
    const faces = $$('.face', leaf);
    const lites = $$('.lite', leaf).map((l) => [...l.children]); // [solid, rising gradient, falling gradient]
    const shadeOf = (deg) => 0.5 * (1 - Math.abs(Math.cos((deg * Math.PI) / 180)));
    const flipped = new Array(N).fill(false);
    const cast = $('.cast', book);
    const D = 1150;
    const side = fromRight ? -1 : 1; // which way "out from the binding" is on screen
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const lerp = (a, b, t) => a + (b - a) * t;
    // curl over time: outer edge leads while peeling, trails while falling, flutters flat
    const curl = (t) => (t < 0.2 ? lerp(0, 1, t / 0.2) : t < 0.5 ? lerp(1, 0.15, (t - 0.2) / 0.3) : t < 0.78 ? lerp(0.15, -0.9, (t - 0.5) / 0.28) : t < 0.92 ? lerp(-0.9, 0.25, (t - 0.78) / 0.14) : lerp(0.25, 0, (t - 0.92) / 0.08));
    const dirSign = Math.sign(to - from);
    await new Promise((done) => {
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / D);
        const baseAngle = from + (to - from) * ease(t);
        const lift = Math.sin(Math.PI * t) * 26; // px toward the viewer at mid-turn
        const c = curl(t) * dirSign * 5.5; // degrees added per strip
        let x = 0, z = lift * 0.25;
        for (let k = 0; k < N; k++) {
          const ang = baseAngle + c * k;
          const rad = (ang * Math.PI) / 180;
          segs[k].style.transform = `translate3d(${side * x}px, 0, ${z}px) rotateY(${ang}deg)`;
          // past vertical we're looking at the back of the strip: show the new page there, un-mirrored
          const past = Math.abs(ang) > 90;
          if (past !== flipped[k]) {
            flipped[k] = past;
            const [fs, bs] = faces[k].children;
            fs.hidden = past;
            bs.hidden = !past;
            faces[k].style.transform = past ? 'scaleX(-1)' : '';
          }
          // one continuous light gradient across the curve: each strip blends into the next one's shade
          const a1 = shadeOf(ang), a2 = shadeOf(baseAngle + c * (k + 1));
          // Shading is three fixed black layers whose opacities change, so the strips never repaint:
          // a solid layer at the lighter end's shade, plus a gradient sized so both edges match exactly.
          const [ls, up, down] = lites[k], lo = Math.min(a1, a2);
          ls.style.opacity = lo.toFixed(3);
          up.style.opacity = a2 > a1 ? ((a2 - a1) / (1 - a1)).toFixed(3) : '0';
          down.style.opacity = a1 > a2 ? ((a1 - a2) / (1 - a2)).toFixed(3) : '0';
          x += sw * Math.cos(rad);
          z += -side * sw * Math.sin(rad);
        }
        if (cast) cast.style.opacity = String(Math.max(0, 0.6 * (1 - t * 1.6)));
        if (t < 1 && el.isConnected) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
    frame(newPages);
    busy = false;
  }
  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-turn]');
    if (t) return goTo(spread + Number(t.dataset.turn));
    const p = e.target.closest('.pocket[data-idx]');
    if (p) onOpen(byIdx.get(Number(p.dataset.idx)), Number(p.dataset.idx));
  });
  let swipe = null;
  el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') swipe = e.clientX; });
  el.addEventListener('pointerup', (e) => { if (swipe != null && Math.abs(e.clientX - swipe) > 60) goTo(spread + (e.clientX < swipe ? 1 : -1)); swipe = null; });
  wide.addEventListener('change', () => { if (el.isConnected) { spread = 0; render(); } });
  return {
    render,
    turn: (d) => goTo(spread + d),
    async jumpTo(idx) {
      const target = Math.floor(idx / per());
      if (target !== spread) await goTo(target);
      const p = $(`.pocket[data-idx="${idx}"]`, el);
      if (p) { p.classList.remove('found'); void p.offsetWidth; p.classList.add('found'); p.focus({ preventScroll: true }); p.scrollIntoView({ block: 'nearest', behavior: REDUCED.matches ? 'auto' : 'smooth' }); }
    },
  };
}

const priceOf = (c) => c.prices?.usd ?? c.prices?.usd_foil ?? c.prices?.usd_etched ?? null;
function pocketHTML(c, idx, label = c.name) {
  const [a, b] = faceImgs(c);
  const price = priceOf(c);
  const foilOnly = c.finishes && !c.finishes.includes('nonfoil');
  return `<button class="pocket ${foilOnly ? 'foil' : ''}" data-idx="${idx}" data-img="${esc(a || '')}" ${b ? `data-img2="${esc(b)}"` : ''} aria-label="${esc(label)}${price ? `, ${money(price)}` : ''}">
    <img loading="lazy" decoding="async" src="${esc(a || '')}" alt="">${price ? `<span class="sticker">${money(price)}</span>` : ''}</button>`;
}

function searchForm(q, placeholder) {
  return `<form class="searchbar" id="cform" autocomplete="off" role="search">
      <input class="field" id="cardq" type="search" aria-label="Card name or Scryfall search" placeholder="${placeholder}" value="${esc(q)}">
      <div class="suggest" id="asug" hidden></div>
    </form>`;
}
function wireSearch(onPickName) {
  const input = $('#cardq'), sug = $('#asug');
  let hi = -1;
  input.addEventListener('input', debounce(async () => {
    const v = input.value.trim();
    if (v.length < 2) { sug.hidden = true; return; }
    try {
      const r = await sf(`/cards/autocomplete?q=${encodeURIComponent(v)}`);
      if (input.value.trim() !== v) return;
      hi = -1;
      sug.innerHTML = r.data.slice(0, 8).map((n) => `<button type="button" data-n="${esc(n)}" data-card="${esc(n)}">${esc(n)}</button>`).join('');
      sug.hidden = !r.data.length;
    } catch {}
  }, 160));
  input.addEventListener('keydown', (e) => {
    const btns = $$('button', sug);
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && btns.length) {
      e.preventDefault();
      hi = (hi + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length;
      btns.forEach((b, i) => b.classList.toggle('hi', i === hi));
    } else if (e.key === 'Escape') sug.hidden = true;
  });
  sug.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { preview.hide(); onPickName(b.dataset.n); } });
  input.addEventListener('blur', () => setTimeout(() => (sug.hidden = true), 150));
  $('#cform').addEventListener('submit', (e) => {
    e.preventDefault();
    const btns = $$('button', sug);
    if (hi >= 0 && btns[hi]) return btns[hi].click();
    const v = input.value.trim();
    if (v) location.hash = `#/cards/${encodeURIComponent(v)}`;
  });
  return input;
}

async function viewCards([q = ''], token) {
  main.innerHTML = `
    ${headHTML('cards', `<h1>Card lookup</h1><p class="lede">Search any Magic card. Pick one and its binder opens with every printing ever made, each with its price.</p>`, '<div class="hand small" data-flair></div>')}
    <section class="block wrap">
      ${searchForm(q, 'Card name, or a Scryfall search like t:dragon c:r')}
      <p class="fine">Scryfall search syntax works here too, for example <a href="#/cards/${encodeURIComponent('id:grixis t:legendary t:creature')}">id:grixis t:legendary t:creature</a>.</p>
    </section>
    <section class="block wrap" id="cres" style="padding-top:0"></section>`;
  loadArt('cards');
  const input = wireSearch((name) => (location.hash = `#/printings/${encodeURIComponent(name)}`));
  if (!q) { input.focus(); return; }

  const res = $('#cres');
  res.innerHTML = '<div class="loading">Searching Scryfall…</div>';
  let page;
  try {
    page = await sf(`/cards/search?q=${encodeURIComponent(q)}&unique=cards&order=name`);
  } catch (e) {
    if (stale(token)) return;
    res.innerHTML = `<div class="note">${e.status === 404 ? `No cards match “${esc(q)}”. Check the spelling, or search part of the name.` : esc(e.message)}</div>`;
    return;
  }
  if (stale(token)) return;
  if (page.total_cards === 1) { location.replace(`#/printings/${encodeURIComponent(page.data[0].name)}`); return; }
  const all = [...page.data];
  let more = page.has_more ? page.next_page : null;
  const load = async (from, n) => {
    while (all.length < from + n && more) { const p = await sf(more); all.push(...p.data); more = p.has_more ? p.next_page : null; }
    return all.slice(from, from + n);
  };
  res.innerHTML = `<div class="block-head"><div><h2>${plural(page.total_cards, 'card')}</h2><p>Pick a card to open its binder of every printing. Turn pages with the arrow keys or the buttons.</p></div></div><div id="binder"></div>`;
  const binder = mountBinder($('#binder'), { total: page.total_cards, load, pocket: (c, i) => pocketHTML(c, i), onOpen: (c) => (location.hash = `#/printings/${encodeURIComponent(c.name)}`) });
  await binder.render();
  viewKeys = (e) => { if (e.key === 'ArrowRight') binder.turn(1); if (e.key === 'ArrowLeft') binder.turn(-1); };
}

/* Every printing of one card, in binder pockets. */
async function viewPrintings([name = ''], token) {
  if (!name) return viewCards([], token);
  const dir = store.get('printOrder', 'asc');
  main.innerHTML = '<div class="loading">Opening the binder…</div>';
  let first;
  try {
    first = await sf(`/cards/search?q=${encodeURIComponent(`!"${name.replace(/"/g, '')}" include:extras`)}&unique=prints&order=released&dir=${dir}`);
  } catch (e) {
    if (stale(token)) return;
    main.innerHTML = `<div class="wrap note" style="margin-top:2rem">${e.status === 404 ? `Scryfall has no card named “${esc(name)}”.` : esc(e.message)} <a href="#/cards">Back to card lookup</a></div>`;
    return;
  }
  if (stale(token)) return;
  const total = first.total_cards;
  const all = [...first.data];
  let more = first.has_more ? first.next_page : null;
  const load = async (from, n) => {
    while (all.length < from + n && more) { const p = await sf(more); all.push(...p.data); more = p.has_more ? p.next_page : null; }
    return all.slice(from, from + n);
  };
  const loadAll = async () => { while (more && all.length < 3000) await load(all.length, 175); return all; };
  const years = (list) => list.map((p) => p.released_at?.slice(0, 4)).filter(Boolean).sort();
  const ys = years(first.data);
  const card = first.data[0];

  main.innerHTML = `
    ${headHTML('cards', `
      ${(() => { const b = store.get('printingsBack', null); return b && b.name === name ? `<a class="back" href="${esc(b.hash)}">Back to the ${esc(b.label)}</a>` : '<a class="back" href="#/cards">Card lookup</a>'; })()}
      <h1>${esc(card.name)}</h1>
      <p class="lede">${plural(total, 'printing')}${ys.length ? `, ${dir === 'asc' ? `starting in ${ys[0]}` : `newest from ${ys.at(-1)}`}` : ''}. Flip through the whole binder, or find the one you want and jump straight to it.</p>
      <div class="actions">
        <span class="seg" role="group" aria-label="Order"><button data-order="asc" aria-pressed="${dir === 'asc'}">Oldest first</button><button data-order="desc" aria-pressed="${dir === 'desc'}">Newest first</button></span>
        <button class="btn quiet" id="details">Rules text and price table</button>
      </div>`, '<div class="hand small" data-flair></div>')}
    <section class="block wrap">
      <div class="searchbar find">
        <input class="field" id="findp" type="search" placeholder="Find a printing: set name, set code, year or collector number" aria-label="Find a printing" autocomplete="off">
        <div class="suggest" id="fsug" hidden></div>
      </div>
      <div id="binder" style="margin-top:1.4rem"></div>
    </section>
    <section class="block wrap" id="played"></section>`;
  fillWherePlayed($('#played'), card.name, token);
  loadArt('cards');
  const label = (p) => `${p.set_name}, ${p.released_at?.slice(0, 4) || ''}`;
  const binder = mountBinder($('#binder'), { total, load, pocket: (p, i) => pocketHTML(p, i, label(p)), onOpen: (p) => openCard(p) });
  await binder.render();
  viewKeys = (e) => { if (e.key === 'ArrowRight') binder.turn(1); if (e.key === 'ArrowLeft') binder.turn(-1); };
  $$('[data-order]').forEach((b) => b.addEventListener('click', () => { store.set('printOrder', b.dataset.order); router(); }));
  $('#details').addEventListener('click', () => openCard(card));

  const input = $('#findp'), sug = $('#fsug');
  let hits = [], hi = -1;
  const show = async () => {
    const v = input.value.trim().toLowerCase();
    if (!v) { sug.hidden = true; return; }
    const list = await loadAll();
    if (input.value.trim().toLowerCase() !== v) return;
    hits = list.map((p, i) => ({ p, i })).filter(({ p }) => `${p.set_name} ${p.set} ${p.collector_number} ${p.released_at} ${(p.frame_effects || []).join(' ')} ${p.promo ? 'promo' : ''}`.toLowerCase().includes(v)).slice(0, 8);
    hi = -1;
    sug.innerHTML = hits.length
      ? hits.map(({ p, i }) => `<button type="button" data-i="${i}" data-img="${esc(faceImgs(p)[0] || '')}">${esc(p.set_name)} <span class="soft">${esc(p.set.toUpperCase())} #${esc(p.collector_number)}, ${esc(p.released_at?.slice(0, 4))}${priceOf(p) ? `, ${money(priceOf(p))}` : ''}</span></button>`).join('')
      : '<p class="fine" style="padding:.6rem 1rem;margin:0">No printing matches that. Try a year like 1994 or a set code like LEA.</p>';
    sug.hidden = false;
  };
  input.addEventListener('input', debounce(show, 140));
  input.addEventListener('keydown', (e) => {
    const btns = $$('button', sug);
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && btns.length) {
      e.preventDefault();
      hi = (hi + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length;
      btns.forEach((b, i) => b.classList.toggle('hi', i === hi));
    } else if (e.key === 'Enter') { e.preventDefault(); (btns[hi] || btns[0])?.click(); }
    else if (e.key === 'Escape') sug.hidden = true;
  });
  sug.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    sug.hidden = true;
    preview.hide();
    binder.jumpTo(Number(b.dataset.i));
  });
  input.addEventListener('blur', () => setTimeout(() => (sug.hidden = true), 180));
}

/* ---------------- card details: rules text, legality, every printing with its prices ---------------- */
const symbolize = (txt) => esc(txt).replace(/\{([^}]+)\}/g, (_, s) => `<img src="${symbolURL(s.replace(/\//g, ''))}" alt="{${esc(s)}}">`);
let lastFocus = null;
function closeModal() {
  const m = $('#modal');
  if (m.hidden) return;
  m.hidden = true;
  document.body.style.overflow = '';
  lastFocus?.focus?.();
}
$('#modal').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); preview.hide(); } });

function legalityLine(card) {
  const by = { legal: [], not_legal: [], banned: [], restricted: [] };
  for (const f of FMT_KEYS) (by[card.legalities?.[LEGAL_KEY[f]]] || by.not_legal).push(FORMATS[f]);
  const join = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
  return [
    by.legal.length && `<span class="ok">Legal in ${join(by.legal)}.</span>`,
    by.banned.length && `<span class="no">Banned in ${join(by.banned)}.</span>`,
    by.restricted.length && `<span class="no">Restricted in ${join(by.restricted)}.</span>`,
    by.not_legal.length && `<span class="no">Not legal in ${join(by.not_legal)}.</span>`,
  ].filter(Boolean).join(' ');
}

async function openCard(card) {
  if (!card) return;
  preview.hide();
  lastFocus = document.activeElement;
  const m = $('#modal'), body = $('.modal-body', m);
  m.hidden = false;
  document.body.style.overflow = 'hidden';
  $('.modal-panel', m).scrollTop = 0;
  const faces = card.card_faces?.length && !card.image_uris ? card.card_faces : [card];
  const text = (card.card_faces || [card]).map((f) => `<b>${esc(f.name)}</b> ${symbolize(f.mana_cost || '')}\n<i>${esc(f.type_line || '')}</i>\n${symbolize(f.oracle_text || '')}${f.power != null ? `\n<b>${esc(f.power)}/${esc(f.toughness)}</b>` : ''}${f.loyalty ? `\nLoyalty ${esc(f.loyalty)}` : ''}`).join('\n\n');
  body.innerHTML = `<div class="cardview">
    <div class="imgs">${faceImgs(card, 'large').map((u, i) => `<img id="mimg${i}" src="${esc(u)}" alt="${esc(card.name)}" decoding="async">`).join('')}</div>
    <div>
      <h2 id="modal-title">${esc(card.name)}</h2>
      <p class="legal">${legalityLine(card)}</p>
      <div class="oracle">${text}</div>
      <p class="fine">Illustrated by ${esc(faces[0].artist || card.artist || 'an unknown artist')}. <a href="${esc(card.scryfall_uri)}" target="_blank" rel="noopener">View on Scryfall</a></p>
      <div id="values"><div class="loading" style="padding:16px">Loading every printing…</div></div>
      <div id="prints"></div>
    </div></div>`;
  $('.modal-x', m).focus();

  let prints = [];
  try {
    let page = await sf(card.prints_search_uri);
    prints = page.data;
    let n = 0;
    while (page.has_more && n++ < 12 && !m.hidden) { page = await sf(page.next_page); prints = prints.concat(page.data); }
  } catch (e) {
    $('#values').innerHTML = `<p class="fine">Printings couldn't load (${esc(e.message)}). Close and reopen the card to try again.</p>`;
    return;
  }
  if (m.hidden) return;
  const num = (v) => (v == null ? null : Number(v));
  const rows = prints.map((p) => ({
    p, set: p.set_name, code: p.set.toUpperCase(), cn: p.collector_number, rarity: p.rarity, date: p.released_at,
    usd: num(p.prices.usd), foil: num(p.prices.usd_foil), etched: num(p.prices.usd_etched), eur: num(p.prices.eur), tix: num(p.prices.tix),
  }));
  const lowest = (k) => rows.filter((r) => r[k] != null).sort((a, b) => a[k] - b[k])[0];
  const cheapN = lowest('usd'), cheapF = lowest('foil');
  const top = rows.map((r) => ({ r, v: Math.max(r.usd ?? 0, r.foil ?? 0, r.etched ?? 0) })).sort((a, b) => b.v - a.v)[0];
  const cell = (label, value, r) => `<div><small>${label}</small><b>${value}</b><em>${r ? `${esc(r.set)}, #${esc(r.cn)}` : 'No market price'}</em></div>`;
  $('#values').innerHTML = `<div class="values">
    ${cell('Cheapest non-foil', cheapN ? money(cheapN.usd) : '–', cheapN)}
    ${cell('Cheapest foil', cheapF ? money(cheapF.foil) : '–', cheapF)}
    ${cell('Most valuable printing', top?.v ? money(top.v) : '–', top?.v ? top.r : null)}
    <div><small>Printings</small><b>${rows.length}</b><em>${plural(prints.filter((p) => p.digital).length, 'digital-only printing')}</em></div>
  </div>`;

  let sortK = 'date', dir = -1, filter = '';
  $('#prints').insertAdjacentHTML('beforebegin', '<input class="field" id="pfilter" type="search" placeholder="Find a printing: set, year, number or rarity" aria-label="Filter printings" autocomplete="off" style="margin-bottom:.8rem">');
  const cols = [['set', 'Set'], ['cn', 'No.'], ['rarity', 'Rarity'], ['date', 'Released'], ['usd', 'Non-foil'], ['foil', 'Foil'], ['etched', 'Etched'], ['eur', 'EUR'], ['tix', 'MTGO tix']];
  const numeric = ['usd', 'foil', 'etched', 'eur', 'tix'];
  const drawTable = () => {
    const shown = filter ? rows.filter((r) => `${r.set} ${r.code} ${r.cn} ${r.date} ${r.rarity}`.toLowerCase().includes(filter)) : rows;
    const sorted = [...shown].sort((a, b) => {
      const x = a[sortK], y = b[sortK];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir;
    });
    $('#prints').innerHTML = `<div class="tablewrap"><table class="prints"><thead><tr>${cols.map(([k, l]) => `<th scope="col" data-k="${k}" class="${numeric.includes(k) ? 'num' : ''}" ${sortK === k ? `aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}>${l}${sortK === k ? (dir > 0 ? ' ▴' : ' ▾') : ''}</th>`).join('')}</tr></thead><tbody>
      ${sorted.length ? '' : `<tr><td colspan="9" class="soft" style="white-space:normal">No printing matches “${esc(filter)}”.</td></tr>`}
      ${sorted.map((r) => { const [a, b] = faceImgs(r.p); return `<tr class="${top?.v && r === top.r ? 'top' : ''} ${r.p.id === card.id ? 'current' : ''}" data-img="${esc(a || '')}" ${b ? `data-img2="${esc(b)}"` : ''} data-pid="${r.p.id}">
        <td><img class="set-ico" src="https://svgs.scryfall.io/sets/${esc(r.p.set)}.svg" alt="" loading="lazy" onerror="this.style.visibility='hidden'">${esc(r.set)} <span class="soft">${esc(r.code)}</span>${r.p.digital ? ' <span class="soft">(digital)</span>' : ''}</td>
        <td>${esc(r.cn)}</td><td style="text-transform:capitalize">${esc(r.rarity)}</td><td>${esc(r.date)}</td>
        <td class="num">${money(r.usd)}</td><td class="num">${money(r.foil)}</td><td class="num">${money(r.etched)}</td><td class="num">${money(r.eur, '€')}</td><td class="num">${r.tix == null ? '–' : r.tix}</td></tr>`; }).join('')}
      </tbody></table></div>
      <p class="fine">USD prices are TCGplayer market, EUR is Cardmarket, tix are Cardhoarder, all via Scryfall and refreshed about once a day. The highlighted row is the most valuable printing. Select a printing to see its art, or a column to sort.</p>`;
  };
  drawTable();
  $('#pfilter').addEventListener('input', debounce((e) => { filter = e.target.value.trim().toLowerCase(); drawTable(); }, 120));
  const cur = $('tr.current', $('#prints')), wrap = $('.tablewrap', $('#prints'));
  if (cur && wrap) wrap.scrollTop = Math.max(0, cur.offsetTop - wrap.clientHeight / 2 + cur.offsetHeight / 2);
  $('#prints').addEventListener('click', (e) => {
    const th = e.target.closest('th');
    if (th) { const k = th.dataset.k; dir = sortK === k ? -dir : (numeric.includes(k) || k === 'date' ? -1 : 1); sortK = k; drawTable(); return; }
    const tr = e.target.closest('tr[data-pid]');
    if (tr) {
      const p = rows.find((r) => r.p.id === tr.dataset.pid).p;
      faceImgs(p, 'large').forEach((u, i) => { const im = $(`#mimg${i}`); if (im) im.src = u; });
    }
  });
}

/* ---------------- start ---------------- */
if (EMBED?.sample) main.insertAdjacentHTML('beforebegin', '<p class="sample-bar">Sample tournament data for previewing the design. Real results replace it after the first daily update.</p>');
refillHand();
router();
