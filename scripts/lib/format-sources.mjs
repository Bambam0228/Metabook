// Parsers for the extra Modern / Standard / Legacy / Pauper sources: metagame.info, MTGGoldfish,
// mtgresults.com, MTGDecks and TopDecked. Same page layouts for every format.
// Each takes the text a site serves (TopDecked: the page after it has rendered) and returns plain data.

const decode = (s) =>
  String(s ?? '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/\s+/g, ' ')
    .trim();
const strip = (s) => decode(String(s).replace(/<[^>]+>/g, ' '));
const WUBRG = 'WUBRG';
const sortColors = (cs) => [...new Set(cs)].filter((c) => WUBRG.includes(c)).sort((a, b) => WUBRG.indexOf(a) - WUBRG.indexOf(b)).join('');
const ldBlocks = (html) =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => {
    try {
      const j = JSON.parse(m[1]);
      return (Array.isArray(j) ? j : [j]).flatMap((x) => x['@graph'] || [x]);
    } catch {
      return [];
    }
  });

/** "4 Card\n…\n\nSideboard\n2 Card" (MTGO / Arena export) → {main, side}. Section words are skipped. */
export function parseExport(text) {
  const main = [], side = [];
  let inSide = false;
  for (const raw of decode(String(text).replace(/\n/g, '\u0001')).split('\u0001')) {
    const line = raw.trim();
    if (!line) { if (main.length) inSide = true; continue; } // MTGO exports mark the sideboard with a blank line
    if (/^(sideboard|side ?board:?)$/i.test(line)) { inSide = true; continue; }
    const m = /^(\d+)x?\s+(.+?)(?:\s+\([A-Z0-9]{2,6}\)\s+[\w-]+)?$/.exec(line);
    if (m) (inSide ? side : main).push([Number(m[1]), m[2]]);
  }
  return { main, side };
}
const count = (rows) => rows.reduce((a, [q]) => a + q, 0);

/** "WINNER", "FINALIST", "TOP 4", "1st", "3–4", "5-8", "4 - 0" → first rank of that band (null for X-0 records) */
export function rankOf(label) {
  const l = decode(label).toUpperCase();
  if (/^\d+\s+-\s+\d+(?:\s+-\s+\d+)?$/.test(l)) return null; // a "4 - 0" match record, not a placing
  if (/WINNER|^1ST$|^1$/.test(l)) return 1;
  if (/FINALIST|^2ND$|^2$/.test(l)) return 2;
  let m = /TOP\s*(\d+)/.exec(l);
  if (m) return { 4: 3, 8: 5, 16: 9, 32: 17 }[m[1]] || null;
  m = /^(\d+)\s*(?:ST|ND|RD|TH)?(?:\s*[–-]\s*\d+)?$/.exec(l);
  return m ? Number(m[1]) : null;
}

// ---------- metagame.info ----------
/** /en-us/mtg/tournaments/top-8/pauper?page=N → [{url, name, date}] */
export function miList(html) {
  const list = ldBlocks(html).find((x) => x.mainEntity?.itemListElement)?.mainEntity.itemListElement || [];
  return list.map((it) => ({ url: it.url, name: decode(it.name), date: /(\d{4}-\d{2}-\d{2})$/.exec(it.url || '')?.[1] || null })).filter((x) => x.url);
}
/** tournament page → {name, date, players, location, online, decks:[{rank,label,name,player,main,side}]} */
export function miEvent(html) {
  const ev = ldBlocks(html).find((x) => x['@type'] === 'Event') || {};
  const heads = [...html.matchAll(/<h2 class="block text-2xl font-semibold">\s*([^<]+?)\s*<\/h2>\s*<\/div>\s*<span class="font-light">by ([^<]+)<\/span>/g)];
  const lists = [...html.matchAll(/data-copy-mtgo-deck-content-value="([^"]*)"/g)].map((m) => parseExport(m[1].replace(/&#10;/g, '\n')));
  const decks = heads.map((h, i) => {
    const [label, ...rest] = decode(h[1]).split(' - ');
    return { rank: rankOf(label), label: label.trim(), name: rest.join(' - ').trim() || 'Unknown', player: decode(h[2]), ...(lists[i] || { main: [], side: [] }) };
  });
  return {
    name: decode(ev.name),
    date: ev.startDate?.slice(0, 10) || null,
    players: Number(ev.attendee?.value) || null,
    location: decode(ev.location?.address || ev.location?.name || ''),
    online: /Online/i.test(ev.eventAttendanceMode || ''),
    decks,
  };
}

// ---------- MTGGoldfish ----------
/** /tournaments/pauper → [{id, name, date, rows:[{label, rank, deckId, name, player, colors}]}] */
export function gfList(html) {
  const out = [];
  const re = /<h4>\s*<a href="https:\/\/www\.mtggoldfish\.com\/tournament\/(\d+)">([^<]+)<\/a>\s*<nobr>on (\d{4}-\d{2}-\d{2})<\/nobr>\s*<\/h4>\s*<table[^>]*>([\s\S]*?)<\/table>/g;
  let m;
  while ((m = re.exec(html))) {
    const [, id, name, date, table] = m;
    const rows = [...table.matchAll(/<tr[^>]*>\s*<td class="column-place">\s*([^<]*?)\s*<\/td>([\s\S]*?)<\/tr>/g)].map(([, label, rest]) => {
      const deck = /deck\/(\d+)#paper">([^<]+)</.exec(rest);
      const mana = /aria-label="mana cost: ([^"]*)"/.exec(rest)?.[1] || '';
      return {
        label: decode(label),
        rank: rankOf(label), // null for "4 - 0" records; the caller decides what those mean
        deckId: deck?.[1] || null,
        name: decode(deck?.[2] || 'Unknown'),
        player: decode(/\/player\/[^"]*">([^<]+)</.exec(rest)?.[1] || ''),
        colors: sortColors(mana.split(' ').map((w) => ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' })[w])),
      };
    });
    out.push({ id: Number(id), name: decode(name), date, rows });
  }
  return out;
}
/** /deck/ID → {main, side} from the deck table's data attributes */
export function gfDeck(html) {
  let t = html.slice(html.indexOf('deck-view-deck-table'));
  t = t.slice(0, t.indexOf('</table>'));
  const sb = t.search(/>\s*Sideboard/);
  const main = [], side = [];
  for (const m of t.matchAll(/data-card-name="([^"]+)" data-card-quantity="(\d+)"/g)) (sb >= 0 && m.index > sb ? side : main).push([Number(m[2]), decode(m[1])]);
  return { main, side };
}

// ---------- mtgresults.com ----------
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
/** "Nov 23" → newest date on or before today */
export function mrDate(label, today) {
  const m = /([A-Z][a-z]{2})\w*\s+(\d{1,2})(?:,\s*(\d{4}))?/.exec(label || '');
  if (!m || MONTHS[m[1]] == null) return null;
  const t = new Date(`${today}T12:00:00Z`);
  let y = m[3] ? Number(m[3]) : t.getUTCFullYear();
  let d = new Date(Date.UTC(y, MONTHS[m[1]], Number(m[2]), 12));
  if (!m[3] && d > t) d = new Date(Date.UTC(y - 1, MONTHS[m[1]], Number(m[2]), 12));
  return d.toISOString().slice(0, 10);
}
/** /tournaments/pauper → [{id, name, online, location, players, date}] */
export function mrList(html, today) {
  return [...html.matchAll(/<tr data-tournament-id="(\w+)"[\s\S]*?<\/tr>/g)].map(([row, id]) => ({
    id,
    name: decode(/<strong>([^<]+)<\/strong>/.exec(row)?.[1]),
    online: /data-col="support"[^>]*>\s*Online/.test(row),
    location: decode(/data-col="location"[^>]*>([^<]*)</.exec(row)?.[1] || '').replace(/^-$/, ''),
    players: Number(/title="(\d+) players"/.exec(row)?.[1]) || null,
    date: mrDate(/data-col="date"[^>]*>([^<]+)</.exec(row)?.[1], today),
  }));
}
/** tournament page → {name, players, standings:[{rank,label,name,colors}], winner:{main,side}|null} */
export function mrEvent(html) {
  const standings = [...html.matchAll(/data-deck-trigger="(\w+)"[\s\S]*?<span class="medal[^"]*"[^>]*>([^<]+)<\/span>[\s\S]*?deck-selector__name"[^>]*>\s*([^<]+?)\s*<\/span>([\s\S]*?)<\/button>/g)].map(([, key, label, name, rest]) => ({
    key,
    label: decode(label),
    rank: rankOf(label),
    name: decode(name),
    colors: sortColors([...rest.matchAll(/ms-([wubrg]) ms-cost/g)].map((x) => x[1].toUpperCase())),
  }));
  const meta = decode(/tournament-header__meta"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1]?.replace(/<br[^>]*>/g, ' · ') || '');
  // The page renders only the first list; its MTGO export sits on the copy button.
  const mtgo = [...html.matchAll(/data-deck-export-copy="([^"]*)"[^>]*aria-label="Copy the decklist in MTGO format"/g)][0]?.[1];
  const winner = mtgo ? parseExport(mtgo.replace(/&#10;/g, '\n')) : null;
  return {
    name: decode(/<h1[^>]*>([^<]+)<\/h1>/.exec(html)?.[1]),
    players: Number(/(\d+) players/.exec(meta)?.[1]) || null,
    standings,
    winner: winner && count(winner.main) >= 60 ? winner : null,
  };
}

// ---------- MTGDecks ----------
/** /Pauper → [{name, share, trend, tier, winRate, conversion, decks, colors, card, url}] */
export function mdMeta(html) {
  return [...html.matchAll(/<tr[^>]*class="\s*tier-[^"]*"[^>]*>([\s\S]*?)<\/tr>/g)]
    .map(([, row]) => {
      const link = /<strong name="([^"]+)">\s*<a href="([^"]+)"/.exec(row);
      if (!link) return null;
      const share = /meta-share hidden-xs">\s*([\d.]+)%/.exec(row);
      const nums = [...row.matchAll(/<td class="sort number[^"]*"[^>]*>([\s\S]*?)<\/td>/g)].map((x) => strip(x[1]));
      const img = /img\/card\/\w+\/cropped\/([a-z0-9-]+?)-[a-z]*\d+[a-z]*\.jpg/.exec(row)?.[1]; // collector numbers can carry letters (dz251)
      return {
        name: decode(link[1]),
        url: link[2],
        share: share ? Number(share[1]) : null,
        trend: Number((/text-(?:success|danger)">\s*([+-][\d.]+)%/.exec(row) || [])[1]) || 0,
        tier: strip(/<span class="badge"[^>]*>\s*([A-Z])\s*<\/span>/.exec(row)?.[1] || '') || null,
        winRate: Number(/(\d+)%/.exec(nums[0] || '')?.[1]) || null,
        conversion: Number(/([\d.]+)x/.exec(nums[1] || '')?.[1]) || null,
        decks: Number(nums[2]) || null,
        colors: monoColor(link[1]) ?? sortColors([...row.matchAll(/ms-cost ms-([wubrg])/g)].map((x) => x[1].toUpperCase())),
        card: img ? img.replace(/-/g, ' ') : null,
      };
    })
    .filter((x) => x && x.share != null && !/^rogue$/i.test(x.name));
}

const monoColor = (name) => ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' })[/^mono[- ](white|blue|black|red|green)\b/i.exec(name)?.[1]?.toLowerCase()] ?? null;

// ---------- TopDecked (client-rendered: parse the page after it has rendered) ----------
/** /metagame/pauper → [{name, share, colors, cards:[names], art}] */
export function tdMeta(html) {
  const arts = [...html.matchAll(/cards\.scryfall\.io%2Fart_crop%2Ffront%2F\w%2F\w%2F([0-9a-f-]{36})/g)].map((m) => ({ at: m.index, id: m[1] }));
  const tops = [...html.matchAll(/tile-item__img-top-right/g)].map((m) => m.index);
  return tops
    .map((start, i) => {
      const seg = html.slice(start, tops[i + 1] ?? start + 20000);
      const name = /class="tile-item__title"[^>]*>\s*([^<]+?)\s*</.exec(seg)?.[1];
      const share = /([\d.]+)%/.exec(strip(seg.slice(0, 600)))?.[1];
      if (!name || !share) return null;
      const art = arts.filter((a) => a.at < start && a.at > (tops[i - 1] ?? -1)).pop(); // only this tile's own art
      return {
        name: decode(name),
        share: Number(share),
        colors: sortColors([...seg.slice(0, seg.indexOf('tile-item__title')).matchAll(/#icon-([WUBRG])"/g)].map((x) => x[1])),
        cards: strip(/class="tile-item__description"[^>]*>([\s\S]*?)<\/div>/.exec(seg)?.[1] || '').split(/\s*,\s*/).filter(Boolean).slice(0, 6),
        art: art ? art.id : null,
      };
    })
    .filter(Boolean);
}

// ---------- shared ----------
/** Do two event records describe the same tournament? Same day (±1), similar name, compatible size and winner. */
const words = (s) => new Set(String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length > 2 && !/^20\d\d$/.test(w)));
const arch = (s) => String(s || '').toLowerCase().replace(/[^a-z]+/g, '');
export function sameEvent(a, b) {
  if (!a.date || !b.date || Math.abs(Date.parse(a.date) - Date.parse(b.date)) > 86400000) return false;
  if (a.players && b.players && Math.abs(a.players - b.players) > Math.max(2, 0.1 * Math.max(a.players, b.players))) return false;
  const wa = a.winner && arch(a.winner), wb = b.winner && arch(b.winner);
  if (wa && wb && !wa.includes(wb) && !wb.includes(wa)) return false;
  const x = words(a.name), y = words(b.name);
  const inter = [...x].filter((w) => y.has(w)).length;
  return inter / Math.max(1, Math.min(x.size, y.size)) >= 0.6;
}
export { count as countRows };
