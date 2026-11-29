/* =========================================================================
   Theatre: the game-style shell around Meta Grimoire.
   Three looks inspired by the menus of Persona 5 ("Phantom", black-red, Rakdos),
   Persona 3 Reload ("Tide", deep blue, Island) and Metaphor: ReFantazio
   ("Fantasia", ink and gold, Plains), plus the original "Classic" look.
   Everything here is original: shapes are CSS/SVG, sounds are synthesized live
   with WebAudio, and the only pictures are official Magic art from Scryfall,
   shown unaltered and credited to the artist.
   ========================================================================= */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const store = {
  get(k, d) { try { const v = localStorage.getItem(`mg.${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`mg.${k}`, JSON.stringify(v)); } catch {} },
};

export const THEMES = {
  phantom: {
    name: 'Phantom', mana: ['B', 'R'], tag: 'Black and red. Steal the meta.',
    blurb: 'Jagged red and black, ransom-note titles and a heist-card swagger.',
    fonts: 'family=Anton&family=Archivo+Black&family=Bitter:wght@900&family=Fira+Sans:ital,wght@0,400;0,600;1,400',
    art: ['Liliana of the Veil', 'Kolaghan, the Storm\'s Fury', 'Bloodghast', 'Kroxa, Titan of Death\'s Hunger'],
  },
  tide: {
    name: 'Tide', mana: ['U'], tag: 'Deep blue. Every turn is a full moon.',
    blurb: 'Cool blues, a cascading italic menu, rising bubbles and a moon calendar.',
    fonts: 'family=Montserrat:ital,wght@0,400;0,600;0,800;1,300;1,800',
    art: ['Jace, the Mind Sculptor', 'Murktide Regent', 'Thassa, God of the Sea', 'Brazen Borrower'],
  },
  fantasia: {
    name: 'Fantasia', mana: ['W'], tag: 'Ink and gold. Write your legend.',
    blurb: 'A storybook of ink washes, parchment ribbons and gilded frames.',
    fonts: 'family=Cardo:ital,wght@0,400;0,700;1,400&family=Crimson+Text:ital,wght@0,400;0,600;1,400',
    art: ['Elspeth, Sun\'s Champion', 'Emeria, the Sky Ruin', 'Serra Angel', 'Solitude'],
  },
  classic: {
    name: 'Classic', mana: [], tag: 'The original grimoire.',
    blurb: 'The calm umber-and-brass look the site started with.',
    fonts: null, art: [],
  },
};
const DEFAULT_THEME = 'fantasia';
const ORDER = ['fantasia', 'phantom', 'tide', 'classic'];

const MENU = [
  { key: 'home', href: '#home', word: 'Meta', sub: "What's winning", desc: 'The top 10 decks of the week and month in every format, dealt out as cards, with the newest winners.', icon: 'crown' },
  { key: 'events', href: '#events', word: 'Events', sub: 'Tournaments', desc: '120 days of results from MTGTop8, EDHTop16, metagame.info, MTGGoldfish and mtgresults.com, with full decklists.', icon: 'cup' },
  { key: 'hub', href: '#hub', word: 'Hubs', sub: 'Meta hubs', desc: 'One page per format: metagame share from MTGDecks and TopDecked, commander stats, curated cEDH lists.', icon: 'compass' },
  { key: 'colors', href: '#colors', word: 'Colors', sub: 'Color pie', desc: 'Find winning decks by color identity, from Boros to Glint-Eye to five-color.', icon: 'pie' },
  { key: 'cards', href: '#cards', word: 'Cards', sub: 'Card lookup', desc: 'Every printing of any card in a binder, with normal and foil prices.', icon: 'card' },
  { key: 'build', href: '#build', word: 'Build', sub: 'What can I build?', desc: 'Your collection against every top-10 list: how close you are and what the rest costs.', icon: 'build' },
];
export const PAGES = MENU;
const ICONS = {
  build: '<rect x="5" y="14" width="22" height="32" rx="3" opacity=".5"/><rect x="15" y="6" width="22" height="32" rx="3" fill="none" stroke="currentColor" stroke-width="4"/><path d="M38 30h5v8h8v5h-8v8h-5v-8h-8v-5h8z"/>',
  crown: '<path d="M6 40 10 16l10 12 8-18 8 18 10-12 4 24z"/><rect x="6" y="43" width="40" height="5" rx="1"/>',
  cup: '<path d="M14 8h24v8c0 9-5 15-12 16-7-1-12-7-12-16zM14 12H6c0 7 4 11 9 12M38 12h8c0 7-4 11-9 12"/><path d="M22 32h8v6h6v6H16v-6h6z"/>',
  compass: '<circle cx="26" cy="26" r="19" fill="none" stroke="currentColor" stroke-width="4"/><path d="m26 9 5 17-5 17-5-17z"/><path d="m9 26 17-5 17 5-17 5z" opacity=".55"/>',
  pie: '<circle cx="26" cy="9" r="6"/><circle cx="42" cy="21" r="6"/><circle cx="36" cy="41" r="6"/><circle cx="16" cy="41" r="6"/><circle cx="10" cy="21" r="6"/>',
  card: '<rect x="9" y="5" width="26" height="36" rx="3" fill="none" stroke="currentColor" stroke-width="4"/><circle cx="33" cy="33" r="9" fill="none" stroke="currentColor" stroke-width="4"/><path d="m39 39 8 8" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>',
  gear: '<path d="M22 4h8l1 6 5 2 5-4 6 6-4 5 2 5 6 1v8l-6 1-2 5 4 5-6 6-5-4-5 2-1 6h-8l-1-6-5-2-5 4-6-6 4-5-2-5-6-1v-8l6-1 2-5-4-5 6-6 5 4 5-2z"/><circle cx="26" cy="26" r="8" fill="var(--gm-gear-hole, #000)"/>',
};
const icon = (k) => `<svg viewBox="0 0 52 52" aria-hidden="true" fill="currentColor">${ICONS[k]}</svg>`;
export const pageIcon = icon;

/* ---------------- state ---------------- */
let theme = store.get('theme', null);
let opts = { sound: store.get('sound', true), volume: store.get('volume', 0.55), fx: store.get('fx', true) };
let hooks = { setZoom: () => {}, zoomIndex: () => 3, zoomSteps: [1], sfArt: null };
let menuOpen = false, here = 'home', firstRender = true;
const isGame = () => theme && theme !== 'classic';
const motionOK = () => !REDUCED.matches && opts.fx;

/* =========================================================================
   SOUND: every effect is synthesized, nothing is downloaded
   ========================================================================= */
const sfx = (() => {
  let ctx = null, master = null, echo = null, last = 0;
  const ensure = () => {
    if (!opts.sound) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = opts.volume * 0.5;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp).connect(ctx.destination);
      // a short feedback echo for the water and bell sounds
      echo = ctx.createDelay(0.5);
      echo.delayTime.value = 0.13;
      const fb = ctx.createGain();
      fb.gain.value = 0.28;
      const wet = ctx.createGain();
      wet.gain.value = 0.35;
      echo.connect(fb).connect(echo);
      echo.connect(wet).connect(master);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  };
  const env = (g, t, a, peak, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
  const tone = (type, f0, f1, t, a, d, peak, { wet = false, detune = 0, q = null } = {}) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + a + d);
    o.detune.value = detune;
    env(g, t, a, peak, d);
    let node = o.connect(g);
    if (q) { const f = ctx.createBiquadFilter(); f.type = q.type; f.frequency.value = q.f; f.Q.value = q.q || 1; node = node.connect(f); }
    node.connect(master);
    if (wet) node.connect(echo);
    o.start(t);
    o.stop(t + a + d + 0.05);
  };
  let noiseBuf = null;
  const noise = (t, dur, peak, type, f0, f1, q = 1, wet = false) => {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf;
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.02, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(master);
    if (wet) g.connect(echo);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  };
  // Karplus-Strong plucked string, rendered into a buffer: the harp of the Fantasia look
  const pluck = (t, freq, peak = 0.5, len = 1.4) => {
    const sr = ctx.sampleRate, n = Math.floor(sr * len), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
    const p = Math.max(2, Math.round(sr / freq)), ring = new Float32Array(p);
    for (let i = 0; i < p; i++) ring[i] = Math.random() * 2 - 1;
    let idx = 0;
    for (let i = 0; i < n; i++) {
      const nx = (idx + 1) % p;
      const v = 0.497 * (ring[idx] + ring[nx]);
      d[i] = ring[idx];
      ring[idx] = v;
      idx = nx;
    }
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buf;
    g.gain.value = peak;
    s.connect(g).connect(master);
    g.connect(echo);
    s.start(t);
  };
  const PENTA = [392, 440, 523.25, 587.33, 659.25, 783.99, 880];
  const SETS = {
    phantom: {
      move(t) { noise(t, 0.05, 0.35, 'highpass', 3500, 6000, 0.7); tone('square', 1480, 1100, t, 0.002, 0.04, 0.08); },
      confirm(t) { noise(t, 0.16, 0.5, 'bandpass', 900, 5200, 1.2); tone('square', 660, 0, t, 0.002, 0.07, 0.12); tone('square', 990, 0, t + 0.06, 0.002, 0.09, 0.12); tone('sine', 120, 50, t, 0.004, 0.18, 0.5); },
      open(t) { noise(t, 0.28, 0.45, 'bandpass', 400, 4200, 0.9); tone('sawtooth', 220, 880, t, 0.01, 0.2, 0.07, { q: { type: 'lowpass', f: 2400 } }); tone('sine', 90, 40, t + 0.18, 0.004, 0.26, 0.6); },
      close(t) { noise(t, 0.2, 0.35, 'bandpass', 4000, 500, 0.9); tone('square', 520, 260, t, 0.002, 0.1, 0.06); },
      swipe(t) { noise(t, 0.32, 0.5, 'bandpass', 600, 6000, 0.8); tone('sine', 70, 40, t + 0.22, 0.004, 0.22, 0.55); },
      tap(t) { tone('square', 1800, 1200, t, 0.001, 0.025, 0.05); },
    },
    tide: {
      move(t) { tone('sine', 880, 1320, t, 0.004, 0.09, 0.22, { wet: true }); },
      confirm(t) { [1046.5, 1568, 2093].forEach((f, i) => tone('sine', f, 0, t + i * 0.035, 0.004, 0.9, 0.16, { wet: true })); tone('triangle', 523.25, 0, t, 0.005, 0.5, 0.1, { wet: true }); },
      open(t) { noise(t, 0.7, 0.35, 'lowpass', 300, 2600, 0.6, true); tone('sine', 196, 392, t, 0.2, 0.6, 0.12, { wet: true }); },
      close(t) { noise(t, 0.45, 0.28, 'lowpass', 2400, 300, 0.6, true); tone('sine', 392, 196, t, 0.02, 0.35, 0.1, { wet: true }); },
      swipe(t) { noise(t, 0.6, 0.38, 'lowpass', 400, 3000, 0.7, true); [0, 0.1, 0.2].forEach((d) => tone('sine', 700 + Math.random() * 500, 1500, t + 0.15 + d, 0.003, 0.08, 0.1, { wet: true })); },
      tap(t) { tone('sine', 1500, 2100, t, 0.003, 0.05, 0.08, { wet: true }); },
    },
    fantasia: {
      move(t) { pluck(t, PENTA[Math.floor(Math.random() * PENTA.length)] * 2, 0.32, 0.8); },
      confirm(t) { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => pluck(t + i * 0.055, f, 0.4, 1.4)); },
      open(t) { noise(t, 0.35, 0.3, 'bandpass', 1800, 3600, 0.6); [0, 0.11].forEach((d) => noise(t + d, 0.09, 0.22, 'highpass', 2500, 0, 0.5)); tone('sine', 110, 0, t + 0.05, 0.01, 1.6, 0.35, { wet: true }); tone('sine', 277, 0, t + 0.05, 0.01, 1.1, 0.08, { wet: true }); },
      close(t) { noise(t, 0.28, 0.26, 'bandpass', 2600, 1400, 0.6); pluck(t, 392, 0.3, 0.8); },
      swipe(t) { noise(t, 0.4, 0.32, 'bandpass', 1200, 4200, 0.5); pluck(t + 0.2, 783.99, 0.28, 1); },
      tap(t) { pluck(t, 1567.98, 0.18, 0.5); },
    },
  };
  return {
    play(name) {
      if (!isGame() || !opts.sound) return;
      const now = performance.now();
      if ((name === 'move' || name === 'tap') && now - last < 55) return;
      last = now;
      const c = ensure();
      if (!c) return;
      try { SETS[theme]?.[name]?.(c.currentTime + 0.005); } catch {}
    },
    volume(v) { if (master) master.gain.value = v * 0.5; },
    unlock() { ensure(); },
  };
})();
export const playSound = (n) => sfx.play(n);

/* =========================================================================
   THEME: fonts, attributes, art
   ========================================================================= */
function loadFonts(t) {
  const spec = THEMES[t]?.fonts;
  if (!spec || $(`link[data-theme-font="${t}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = `https://fonts.googleapis.com/css2?${spec}&display=swap`;
  l.dataset.themeFont = t;
  document.head.append(l);
}
export function setTheme(t, { save = true } = {}) {
  if (!THEMES[t]) t = DEFAULT_THEME;
  theme = t;
  if (save) store.set('theme', t);
  document.documentElement.dataset.theme = t;
  loadFonts(t);
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.content = { phantom: '#0b0b0b', tide: '#06132f', fantasia: '#10171a', classic: '#1c1511' }[t];
  if ($('#gm')) buildMenuArt();
  syncConfig();
}

/* Official art for the menu: unaltered, credited. */
const artCache = new Map();
async function artFor(name) {
  if (artCache.has(name)) return artCache.get(name);
  const p = fetch(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}`, { headers: { Accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then((c) => {
      if (!c) return null;
      const face = c.image_uris ? c : c.card_faces?.[0];
      return face?.image_uris?.art_crop ? { url: face.image_uris.art_crop, name: c.name, artist: face.artist || c.artist, link: c.scryfall_uri } : null;
    })
    .catch(() => null);
  artCache.set(name, p);
  return p;
}
async function buildMenuArt() {
  const fig = $('#gm .gm-art');
  if (!fig || !isGame()) return;
  const pool = THEMES[theme].art;
  const a = await artFor(pool[Math.floor(Math.random() * pool.length)]);
  if (!a) return;
  const img = $('img', fig);
  img.onload = () => fig.classList.add('ready');
  img.src = a.url;
  $('figcaption', fig).innerHTML = `<a href="${esc(a.link)}" target="_blank" rel="noopener">${esc(a.name)}</a>, illus. ${esc(a.artist)}. © Wizards of the Coast`;
}

/* =========================================================================
   CALENDAR: the date, the moon, and which phase of the turn the day is in
   ========================================================================= */
function moon(date) {
  const synodic = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14);
  const age = (((date - ref) / 86400000) % synodic + synodic) % synodic;
  const names = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous', 'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
  return { age, frac: age / synodic, name: names[Math.floor(((age / synodic) * 8 + 0.5) % 8)] };
}
function turnPhase(h) {
  if (h >= 5 && h < 9) return 'Untap';
  if (h >= 9 && h < 12) return 'Upkeep';
  if (h >= 12 && h < 15) return 'Main Phase';
  if (h >= 15 && h < 19) return 'Combat';
  if (h >= 19 && h < 23) return 'Second Main';
  return 'End Step';
}
function moonSVG(frac) {
  // lit part drawn with two arcs: outer edge plus a terminator ellipse
  const r = 10, x = 12, y = 12, k = Math.cos(frac * 2 * Math.PI) * r;
  const waxing = frac < 0.5;
  const sweep1 = waxing ? 1 : 0, sweep2 = k > 0 ? (waxing ? 0 : 1) : (waxing ? 1 : 0);
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="${x}" cy="${y}" r="${r}" class="moon-dark"/><path class="moon-lit" d="M${x} ${y - r} A${r} ${r} 0 0 ${sweep1} ${x} ${y + r} A${Math.abs(k).toFixed(2)} ${r} 0 0 ${sweep2} ${x} ${y - r}z"/></svg>`;
}
function calendarHTML() {
  const d = new Date(), m = moon(d);
  const day = d.toLocaleDateString(undefined, { weekday: 'short' });
  return `<div class="cal-date"><span class="cal-m">${d.getMonth() + 1}</span><span class="cal-slash">/</span><span class="cal-d">${d.getDate()}</span><span class="cal-day">${esc(day)}</span></div>
    <div class="cal-moon" title="${esc(m.name)}">${moonSVG(m.frac)}<span>${esc(m.name)}</span></div>
    <div class="cal-phase">${turnPhase(d.getHours())}</div>`;
}

/* =========================================================================
   HUD, MENU, TITLE SCREEN
   ========================================================================= */
const LOC = { staples: 'Staples', player: 'Player', build: 'Build', arch: 'Archetype', home: 'Meta', events: 'Events', deck: 'Decklist', hub: 'Hubs', cedh: 'Hubs', colors: 'Colors', cards: 'Cards', printings: 'Cards' };

function buildShell() {
  ($('.topbar') || document.body.firstElementChild).insertAdjacentHTML('beforebegin', `
  <div class="hud" id="hud">
    <a class="hud-emblem" href="#home" aria-label="Meta Grimoire home">
      <svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 4 56 18v28L32 60 8 46V18z" fill="none" stroke="currentColor" stroke-width="5"/><path d="M32 16 42 32 32 48 22 32z" fill="currentColor"/></svg>
      <span class="hud-brand">Meta Grimoire</span>
    </a>
    <nav class="hud-nav" aria-label="Pages">${MENU.map((m) => `<a href="${m.href}" data-key="${m.key}"><span class="hn-ico">${icon(m.icon)}</span><span class="hn-word">${esc(m.word)}</span></a>`).join('')}</nav>
    <div class="hud-cal" id="hud-cal" aria-label="Today"></div>
    <button class="hud-find" id="hud-find" type="button" aria-label="Search everything (press /)" title="Search everything (/)"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m15.5 15.5 5 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
    <button class="hud-snd" id="hud-snd" type="button" aria-pressed="${opts.sound}" aria-label="Sound"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3z" fill="currentColor"/><path class="w1" d="M15.5 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="w2" d="M18.5 5.5a9 9 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="x" d="m16 9 6 6m0-6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
    <button class="hud-set" id="hud-set" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="gm" title="Settings: themes and sound"><span class="hs-ico">${icon('gear')}</span><span class="hs-word">Settings</span></button>
  </div>`);
  document.body.insertAdjacentHTML('beforeend', `
  <div class="gm config" id="gm" role="dialog" aria-modal="true" aria-label="Settings" hidden>
    <div class="gm-bg" aria-hidden="true"><i class="gm-l1"></i><i class="gm-l2"></i><i class="gm-l3"></i><i class="gm-l4"></i><i class="gm-burst"></i></div>
    <figure class="gm-art"><div class="gm-art-win"><img alt="" decoding="async"></div><figcaption></figcaption></figure>
    <div class="gm-cal" aria-hidden="true"></div>
    <section class="gm-config" aria-label="Themes and sound">
      <h2 class="gm-config-h">Settings</h2>
      <p class="gm-config-note">Fantasia is the site's look. The others are special themes you can switch to any time; your choice is remembered on this device.</p>
      <div class="gm-themes" role="radiogroup" aria-label="Theme">
        ${ORDER.map((k) => `<button type="button" role="radio" class="gm-theme" data-theme-pick="${k}" aria-checked="false">
          <span class="gm-theme-swatch sw-${k}" aria-hidden="true"></span>
          <span class="gm-theme-name">${THEMES[k].name}${k === DEFAULT_THEME ? ' <small>default</small>' : ''}</span><span class="gm-theme-tag">${esc(THEMES[k].blurb)}</span></button>`).join('')}
      </div>
      <div class="gm-rows">
        <label class="gm-row"><span>Sound</span><input type="checkbox" id="cfg-sound"><i class="tog" aria-hidden="true"></i></label>
        <label class="gm-row"><span>Volume</span><input type="range" id="cfg-vol" min="0" max="1" step="0.05"></label>
        <label class="gm-row"><span>Effects</span><input type="checkbox" id="cfg-fx"><i class="tog" aria-hidden="true"></i></label>
        <div class="gm-row"><span>Page size</span><span class="gm-zoom"><button type="button" data-cz="-1" aria-label="Smaller">−</button><output id="cfg-zoom"></output><button type="button" data-cz="1" aria-label="Larger">+</button></span></div>
        <button type="button" class="gm-row gm-title-btn" id="cfg-title"><span>Theme showcase</span><span aria-hidden="true">▸</span></button>
      </div>
    </section>
    <button class="gm-close" type="button" aria-label="Close settings">×</button>
  </div>

  <div class="gt" id="gt" aria-hidden="true"><i class="gt-1"></i><i class="gt-2"></i><i class="gt-3"></i><i class="gt-4"></i><b class="gt-word"></b></div>
  <div class="gfx" id="gfx" aria-hidden="true"></div>
  <div class="amb" id="amb" aria-hidden="true">${'<i></i>'.repeat(9)}</div>`);
}

function syncCalendar() {
  const html = calendarHTML();
  $('#hud-cal').innerHTML = html;
  $('#gm .gm-cal').innerHTML = html;
}

export function openSettings() {
  if (menuOpen) return;
  menuOpen = true;
  const gm = $('#gm');
  syncCalendar();
  syncConfig();
  buildMenuArt();
  gm.hidden = false;
  gm.classList.remove('closing');
  void gm.offsetWidth;
  gm.classList.add('open');
  document.documentElement.classList.add('gm-lock');
  $('#hud-set').setAttribute('aria-expanded', 'true');
  ($('.gm-theme[aria-checked="true"]', gm) || $('.gm-close', gm)).focus({ preventScroll: true });
  sfx.play('open');
}
export async function closeSettings({ sound = true } = {}) {
  if (!menuOpen) return;
  menuOpen = false;
  const gm = $('#gm');
  gm.classList.remove('open');
  gm.classList.add('closing');
  document.documentElement.classList.remove('gm-lock');
  $('#hud-set').setAttribute('aria-expanded', 'false');
  if (sound) sfx.play('close');
  await sleep(motionOK() ? 260 : 0);
  if (!menuOpen) { gm.hidden = true; gm.classList.remove('closing'); }
  $('#hud-set').focus({ preventScroll: true });
}
function syncConfig() {
  const gm = $('#gm');
  if (!gm) return;
  $$('.gm-theme', gm).forEach((b) => b.setAttribute('aria-checked', String(b.dataset.themePick === theme)));
  $('#cfg-sound').checked = opts.sound;
  $('#cfg-vol').value = opts.volume;
  $('#cfg-fx').checked = opts.fx;
  const z = hooks.zoomIndex();
  $('#cfg-zoom').textContent = `${Math.round(hooks.zoomSteps[z] * 100)}%`;
  $('#hud-snd').setAttribute('aria-pressed', String(opts.sound));
}

function wireMenu() {
  const gm = $('#gm');
  $('#hud-set').addEventListener('click', () => (menuOpen ? closeSettings() : openSettings()));
  $('.gm-close', gm).addEventListener('click', () => closeSettings());
  gm.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return closeSettings(); }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) && e.target.classList.contains('gm-theme')) {
      e.preventDefault();
      const list = $$('.gm-theme', gm), k = list.indexOf(e.target) + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1);
      list[(k + list.length) % list.length].focus();
      sfx.play('move');
    }
    // keep focus inside the panel
    if (e.key === 'Tab') {
      const f = $$('a, button, input', gm).filter((x) => x.offsetParent !== null);
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });
  // hovering the page links plays the theme's cursor sound
  $$('.hud-nav a').forEach((a) => {
    a.addEventListener('pointerenter', () => sfx.play('move'));
    a.addEventListener('click', (e) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (a.dataset.key !== sectionOf(here)) navArmed = true; // same section: just switch, no transition
    });
  });
  // Opening a deck (a top-10 card, a winner, any deck in a list) also plays the transition,
  // including when it opens the deck's tournament because no list was published.
  document.addEventListener('click', (e) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href^="#/deck/"], a[href^="#/arch/"], a.mcard, #hubwins a.row, .winners a.row');
    if (a && a.getAttribute('href') !== location.hash) navArmed = true;
  });
  $$('.gm-theme', gm).forEach((b) => {
    b.addEventListener('click', () => { setTheme(b.dataset.themePick); sfx.play('confirm'); burstAt(b.getBoundingClientRect()); });
    b.addEventListener('pointerenter', () => sfx.play('move'));
  });
  $('#cfg-sound').addEventListener('change', (e) => { opts.sound = e.target.checked; store.set('sound', opts.sound); syncConfig(); sfx.play('confirm'); });
  $('#cfg-vol').addEventListener('input', (e) => { opts.volume = Number(e.target.value); store.set('volume', opts.volume); sfx.volume(opts.volume); });
  $('#cfg-vol').addEventListener('change', () => sfx.play('tap'));
  $('#cfg-fx').addEventListener('change', (e) => { opts.fx = e.target.checked; store.set('fx', opts.fx); document.documentElement.classList.toggle('fx-off', !opts.fx); sfx.play('confirm'); });
  $$('[data-cz]', gm).forEach((b) => b.addEventListener('click', () => { hooks.setZoom(hooks.zoomIndex() + Number(b.dataset.cz)); syncConfig(); sfx.play('tap'); }));
  $('#cfg-title').addEventListener('click', () => { closeSettings({ sound: false }); showTitle(); });
  $('#hud-find').addEventListener('click', () => { sfx.play('confirm'); document.dispatchEvent(new CustomEvent('mg:search')); });
  $('#hud-snd').addEventListener('click', () => { opts.sound = !opts.sound; store.set('sound', opts.sound); syncConfig(); sfx.play('tap'); });

}

/* ---------- title screen ---------- */
function buildTitle() {
  document.body.insertAdjacentHTML('beforeend', `
  <div class="title" id="title" role="dialog" aria-modal="true" aria-labelledby="title-h" hidden>
    <div class="title-bg" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="title-inner">
      <p class="title-kicker">A daily almanac of winning decks</p>
      <h1 class="title-h" id="title-h"><span class="t1">Meta</span> <span class="t2">Grimoire</span></h1>
      <p class="title-q">Choose your colors</p>
      <div class="title-picks" role="radiogroup" aria-label="Look">
        ${ORDER.filter((k) => k !== 'classic').map((k, i) => `<button type="button" role="radio" class="title-pick tp-${k}" data-pick="${k}" aria-checked="false" style="--i:${i}">
          <span class="tp-card"><span class="tp-mana">${THEMES[k].mana.map((c) => `<img src="https://svgs.scryfall.io/card-symbols/${c}.svg" alt="${c}" width="26" height="26">`).join('')}</span>
          <span class="tp-name">${THEMES[k].name}</span><span class="tp-tag">${esc(THEMES[k].tag)}</span></span></button>`).join('')}
      </div>
      <p class="title-press"><span>Press <kbd>Enter</kbd> to begin</span></p>
      <button type="button" class="title-classic" data-pick="classic">Keep the classic look</button>
    </div>
  </div>`);
  const t = $('#title');
  const picks = $$('.title-pick', t);
  let sel = Math.max(0, picks.findIndex((p) => p.dataset.pick === theme));
  const mark = (i, sound = true) => {
    sel = (i + picks.length) % picks.length;
    picks.forEach((p, k) => p.setAttribute('aria-checked', String(k === sel)));
    t.dataset.preview = picks[sel].dataset.pick;
    document.documentElement.dataset.theme = picks[sel].dataset.pick; // live preview of the whole look
    loadFonts(picks[sel].dataset.pick);
    theme = picks[sel].dataset.pick;
    if (sound) sfx.play('move');
  };
  const go = (k) => {
    sfx.unlock();
    setTheme(k);
    sfx.play('confirm');
    store.set('titleSeen', true);
    t.classList.add('leaving');
    setTimeout(() => { t.hidden = true; t.classList.remove('leaving'); document.documentElement.classList.remove('gm-lock'); }, motionOK() ? 650 : 0);
    if (k !== 'classic') setTimeout(() => sfx.play('swipe'), 120);
  };
  picks.forEach((p, i) => {
    p.addEventListener('pointerenter', () => { if (sel !== i) { mark(i); p.focus({ preventScroll: true }); } });
    p.addEventListener('focus', () => mark(i, false));
    p.addEventListener('click', () => go(p.dataset.pick));
  });
  $('.title-classic', t).addEventListener('click', () => go('classic'));
  t.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); mark(sel + 1); picks[sel].focus(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); mark(sel - 1); picks[sel].focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { if (!e.target.closest('.title-classic')) { e.preventDefault(); go(picks[sel].dataset.pick); } }
    else if (e.key === 'Escape') { e.preventDefault(); go(store.get('theme', DEFAULT_THEME)); }
  });
  t.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
  showTitle.mark = mark;
}
export function showTitle() {
  const t = $('#title');
  t.hidden = false;
  document.documentElement.classList.add('gm-lock');
  const i = Math.max(0, $$('.title-pick', t).findIndex((p) => p.dataset.pick === theme));
  showTitle.mark(i, false);
  $$('.title-pick', t)[i].focus({ preventScroll: true });
}

/* =========================================================================
   TRANSITIONS between pages
   ========================================================================= */
let covering = null;
// The page transition plays only when a top-bar link takes you to a different section.
const SECTION = { deck: 'events', printings: 'cards', cedh: 'hub', arch: 'home', player: 'events', staples: 'cards' };
const sectionOf = (route) => SECTION[route] || route;
let navArmed = false;
export async function cover(route) {
  const armed = navArmed;
  navArmed = false;
  if (!armed || firstRender || !isGame() || !motionOK()) return;
  const gt = $('#gt');
  $('.gt-word', gt).textContent = LOC[route] || '';
  gt.classList.remove('reveal');
  void gt.offsetWidth;
  gt.classList.add('cover');
  sfx.play('swipe');
  covering = sleep({ phantom: 300, tide: 380, fantasia: 360 }[theme] || 300);
  await covering;
}
export function reveal(route) {
  here = route;
  const at = sectionOf(route);
  $$('.hud-nav a').forEach((a) => (a.dataset.key === at ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  decorate($('#main'));
  if (firstRender) { firstRender = false; return; }
  const gt = $('#gt');
  if (!gt.classList.contains('cover')) return;
  gt.classList.add('reveal');
  gt.classList.remove('cover');
  setTimeout(() => gt.classList.remove('reveal'), 700);
}

/* =========================================================================
   DECORATION: headings get the look of the theme
   ========================================================================= */
const RANSOM_FACES = ['f-a', 'f-b', 'f-c', 'f-d'];
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
export function decorate(root) {
  if (!root) return;
  $$('h1, .block-head h2', root).forEach((h) => { if (!h.dataset.text) h.dataset.text = h.textContent.trim(); });
  // Phantom: ransom-note page titles (plain-text headings only, so buttons inside titles keep working)
  $$('h1', root).forEach((h) => {
    if (h.querySelector('button, a, input') || h.classList.contains('say') || h.dataset.ransom) return;
    const text = h.textContent.replace(/\s+/g, ' ').trim();
    if (!text || text.length > 48) return;
    h.dataset.ransom = '1';
    seed = [...text].reduce((a, c) => a + c.charCodeAt(0), 7);
    let i = 0;
    const letters = text.split(' ').map((word) => `<span class="rn-word">${[...word].map((ch) => {
      i++;
      const f = RANSOM_FACES[Math.floor(rnd() * RANSOM_FACES.length)];
      const kind = i === 1 ? 'k-red' : rnd() < 0.42 ? 'k-inv' : rnd() < 0.18 ? 'k-red' : 'k-plain';
      return `<span class="rn ${f} ${kind}" style="--r:${(rnd() * 14 - 7).toFixed(1)}deg;--y:${(rnd() * 0.14 - 0.07).toFixed(2)}em;--s:${(0.86 + rnd() * 0.3).toFixed(2)}">${esc(ch)}</span>`;
    }).join('')}</span>`).join('<span class="rn-gap"> </span>');
    h.innerHTML = `<span class="rn-plain">${esc(text)}</span><span class="rn-note" aria-hidden="true">${letters}</span>`;
  });
}

/* =========================================================================
   PARTICLES: a burst where you click
   ========================================================================= */
const pool = [];
function burst(x, y, n = 9) {
  if (!isGame() || !motionOK()) return;
  const box = $('#gfx');
  for (let i = 0; i < n; i++) {
    const p = pool.pop() || document.createElement('i');
    p.className = `px px-${theme} v${i % 3}`;
    box.append(p);
    const ang = (Math.PI * 2 * i) / n + Math.random() * 0.6;
    const dist = 40 + Math.random() * 70;
    const up = theme === 'tide' ? -60 - Math.random() * 80 : 0;
    const dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist + up;
    const rot = (Math.random() * 540 - 270).toFixed(0);
    const a = p.animate(
      [
        { transform: `translate(${x}px, ${y}px) rotate(0deg) scale(${theme === 'tide' ? 0.3 : 1})`, opacity: 1 },
        { transform: `translate(${x + dx}px, ${y + dy}px) rotate(${rot}deg) scale(${theme === 'tide' ? 1 : 0.2})`, opacity: 0 },
      ],
      { duration: 520 + Math.random() * 380, easing: 'cubic-bezier(.15,.7,.3,1)' },
    );
    a.onfinish = () => { p.remove(); pool.push(p); };
  }
}
function burstAt(r) { burst(r.left + r.width / 2, r.top + r.height / 2, 12); }

/* Page-wide sound and particle hooks */
const HOVERABLE = '.btn, .opt, .seg button, .seg a, .mcard, .row, .standing, a.pocket, .pocket, .gm-theme, .hud-set, .hud-snd, .chapter, .title-pick, .cline, .suggest button, .cmdrs a, .posts a';
function wirePage() {
  document.addEventListener('pointerover', (e) => {
    const t = e.target.closest?.(HOVERABLE);
    if (!t || t === wirePage.last) return;
    wirePage.last = t;
    if (!t.closest('#gm')) sfx.play('tap');
  });
  document.addEventListener('pointerout', (e) => { if (!e.relatedTarget?.closest?.(HOVERABLE)) wirePage.last = null; });
  // While a finger or mouse button is down (dragging the 3D table, turning a binder page) the slow
  // background drift pauses, so all the frame time goes to what is being touched.
  let quietT = 0;
  const quiet = (on) => { clearTimeout(quietT); if (on) document.documentElement.classList.add('quiet'); else quietT = setTimeout(() => document.documentElement.classList.remove('quiet'), 1300); };
  document.addEventListener('pointerdown', () => quiet(true), { passive: true });
  document.addEventListener('pointerup', () => quiet(false), { passive: true });
  document.addEventListener('pointercancel', () => quiet(false), { passive: true });
  document.addEventListener('click', (e) => {
    const t = e.target.closest?.('a, button, [role="button"], .mcard, .row.click');
    if (!t || t.closest('#gm') || t.closest('#title')) return;
    burst(e.clientX, e.clientY);
    if (!t.closest('#hud')) sfx.play(t.matches('a[href^="#"]') ? 'confirm' : 'tap');
  }, true);
}

/* =========================================================================
   INIT
   ========================================================================= */
export function initTheatre(h) {
  hooks = { ...hooks, ...h };
  buildShell();
  buildTitle();
  wireMenu();
  wirePage();
  syncCalendar();
  setInterval(syncCalendar, 60000);
  document.documentElement.classList.toggle('fx-off', !opts.fx);
  // Everyone starts in Fantasia; other themes are chosen in Settings (or the showcase reached from there).
  setTheme(theme || DEFAULT_THEME, { save: !!theme });
}
