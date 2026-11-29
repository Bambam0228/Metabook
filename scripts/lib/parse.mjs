// Parsers for MTGTop8 pages. Kept tolerant of absolute or relative links and &amp; vs &.

const decode = (s) =>
  String(s)
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The live site serves loose HTML (unquoted or single-quoted attributes, upper-case tags), while
 * our fixtures were saved normalized. Normalize first so one set of patterns fits both.
 */
export function normalizeHtml(html) {
  return String(html).replace(/<\/?[a-zA-Z][^>]*>/g, (tag) =>
    tag
      .replace(/^<(\/?)([a-zA-Z0-9]+)/, (_, sl, n) => `<${sl}${n.toLowerCase()}`)
      .replace(/(\s[\w:-]+)\s*=\s*'([^']*)'/g, '$1="$2"')
      .replace(/(\s[\w:-]+)\s*=\s*([^\s"'>]+)/g, (m, a, v) => (v.endsWith('/') && /\/>$/.test(tag) ? m : `${a}="${v}"`))
      .replace(/(\s[\w:-]+)\s*=\s*"/g, '$1="'),
  );
}

/** "19/11/26" -> "2026-11-19" */
export function parseDate(ddmmyy) {
  const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(ddmmyy || '');
  if (!m) return null;
  return `20${m[3]}-${m[2]}-${m[1]}`;
}

/** "1" -> 1, "3-4" -> 3, "5-8" -> 5, "9-16" -> 9 */
export function parseRank(txt) {
  const m = /^(\d+)/.exec(String(txt).trim());
  return m ? Number(m[1]) : null;
}

/** Events listed on a format page (format?f=XX). */
export function parseFormatPage(raw) {
  const html = normalizeHtml(raw);
  const out = new Map();
  const row =
    /<a href="(?:https?:\/\/www\.mtgtop8\.com\/)?event\?e=(\d+)&(?:amp;)?f=[\w]+">([^<]+)<\/a>(.*?)<\/td>\s*<td[^>]*>(.*?)<\/td>\s*<td[^>]*class="S12"[^>]*>\s*(\d{2}\/\d{2}\/\d{2})\s*<\/td>/gs;
  let m;
  while ((m = row.exec(html))) {
    const [, id, name, rest, starsTd, date] = m;
    if (out.has(id)) continue;
    const loc = /@\s*<a[^>]*>([^<]+)<\/a>/.exec(rest);
    out.set(id, {
      id: Number(id),
      name: decode(name),
      location: loc ? decode(loc[1]) : '',
      stars: (starsTd.match(/star\.png/g) || []).length,
      bigstar: /bigstar\.png/.test(starsTd),
      date: parseDate(date),
    });
  }
  // Fallback when the table layout changes: any event link followed by a dd/mm/yy date.
  if (!out.size) {
    const loose = /event\?e=(\d+)&(?:amp;)?f=\w+"[^>]*>([^<]+)<\/a>([\s\S]{0,800}?)(\d{2}\/\d{2}\/\d{2})/g;
    while ((m = loose.exec(html))) {
      if (out.has(m[1])) continue;
      out.set(m[1], { id: Number(m[1]), name: decode(m[2]), location: '', stars: (m[3].match(/star\.png/g) || []).length, bigstar: /bigstar\.png/.test(m[3]), date: parseDate(m[4]) });
    }
  }
  return [...out.values()];
}

/** Event page: header info + standings rows. */
export function parseEventPage(raw) {
  const html = normalizeHtml(raw);
  const info = {};
  const pd = /(\d+)\s+players\s*-\s*(\d{2}\/\d{2}\/\d{2})/.exec(html);
  if (pd) {
    info.players = Number(pd[1]);
    info.date = parseDate(pd[2]);
  } else {
    const d = /(?:Date|>)\s*:?\s*(\d{2}\/\d{2}\/\d{2})\s*</.exec(html);
    if (d) info.date = parseDate(d[1]);
  }
  const arch = /<div class="meta_arch"[^>]*>(.*?)<\/div>/s.exec(html);
  if (arch) info.stars = (arch[1].match(/star\.png/g) || []).length;

  const decks = [];
  const seen = new Set();
  const rowRe =
    /<div style="width:\s*42px;?"[^>]*class="S14"[^>]*>\s*([^<]+?)\s*<\/div>(.*?)class="player"[^>]*>([^<]+)<\/a>/gs;
  let m;
  while ((m = rowRe.exec(html))) {
    const [, rankTxt, mid, player] = m;
    const link = /event\?e=(\d+)&(?:amp;)?d=(\d+)[^"]*">([^<]+)<\/a>/.exec(
      mid.replace(/<a href="[^"]*"><img[^>]*><\/a>/g, ''),
    );
    if (!link) continue;
    const deckId = Number(link[2]);
    if (seen.has(deckId)) continue;
    seen.add(deckId);
    decks.push({
      rank: parseRank(rankTxt),
      rankLabel: decode(rankTxt),
      deckId,
      name: decode(link[3]),
      player: decode(player),
    });
  }
  return { ...info, decks };
}

/**
 * Decklist shown on an event page with &d=ID.
 * Returns { main:[[qty,name]], side:[[qty,name]], commanders:[name] }.
 */
export function parseDeckList(raw) {
  const html = normalizeHtml(raw);
  const main = [];
  const side = [];
  const commanders = [];
  let section = '';
  const tok =
    /<div class="O14"[^>]*>([^<]+)<\/div>|<div id="(md|sb)[^"]*"[^>]*class="deck_line[^"]*"[^>]*>\s*(\d+)\s*<span class="L14">([^<]+)<\/span>/g;
  let m;
  while ((m = tok.exec(html))) {
    if (m[1] !== undefined) {
      section = m[1].toUpperCase();
      continue;
    }
    const qty = Number(m[3]);
    const name = decode(m[4]);
    if (/COMMANDER/.test(section)) commanders.push(name);
    if (m[2] === 'sb') side.push([qty, name]);
    else main.push([qty, name]);
  }
  return { main, side, commanders };
}

/** MTGTop8 "mtgo?d=ID" text export: "4 Card Name" lines, then "Sideboard" (or a blank line) and the sideboard. */
export function parseMtgoExport(text) {
  const main = [], side = [];
  let inSide = false, seenMain = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { if (seenMain) inSide = true; continue; }
    if (/^sideboard/i.test(line)) { inSide = true; continue; }
    const m = /^(\d+)\s+(.+)$/.exec(line);
    if (!m) continue;
    (inSide ? side : main).push([Number(m[1]), decode(m[2])]);
    if (!inSide) seenMain = true;
  }
  return { main, side, commanders: [] };
}

export const countCards = (rows) => rows.reduce((a, [q]) => a + q, 0);
