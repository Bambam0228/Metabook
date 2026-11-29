// Parsers for the extra cEDH sources: EDHTop16, cEDH Decklist Database, LearnCEDH and r/CompetitiveEDH.
// Each takes the raw text a source serves and returns plain data; fetching lives in update.mjs.

const decode = (s) =>
  String(s ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();

// ---------- EDHTop16 ----------
// Pages are server-rendered with Relay; the query results sit in
// <script id="_R_">window.__router_ops = [[operation, response], ...]</script> as a JS literal.
export function routerOps(html) {
  const m = /<script id="_R_">([\s\S]*?)<\/script>/.exec(html);
  if (!m) return [];
  let js = m[1].slice(m[1].indexOf('=') + 1).trim().replace(/;\s*$/, '');
  js = js.replace(/(?<=[:[,])undefined(?=[,\]}])/g, 'null');
  try {
    return JSON.parse(js).map((op) => op?.[1]).filter(Boolean);
  } catch {
    return [];
  }
}
const pick = (ops, key) => ops.find((r) => r && r[key] != null)?.[key];
const scryId = (url) => /\/([0-9a-f]{8}-[0-9a-f-]{27})\.jpg/.exec(url || '')?.[1] || null;
const day = (iso) => String(iso || '').slice(0, 10);

/** /tournaments → [{tid, name, size, date}] */
export function edhTournaments(html) {
  const t = pick(routerOps(html), 'tournaments');
  return (t?.edges || []).map(({ node: n }) => ({ tid: n.TID, name: decode(n.name), size: n.size || 0, date: day(n.tournamentDate) }));
}

/** /tournament/{TID} → {tid, name, size, date, bracketUrl, standings:[{rank,player,commander,listPath,wins,losses,draws,art}]} */
export function edhTournament(html) {
  const ops = routerOps(html);
  const ts = ops.map((r) => r.tournament).filter(Boolean);
  const head = ts.find((t) => t.TID) || {};
  const entries = ts.find((t) => t.entries)?.entries || [];
  return {
    tid: head.TID,
    name: decode(head.name),
    size: head.size || 0,
    date: day(head.tournamentDate),
    bracketUrl: head.bracketUrl || null,
    standings: entries.map((e) => ({
      rank: e.standing,
      player: decode(e.player?.name) || 'Unknown player',
      commander: e.commander?.name || 'Unknown commander',
      listPath: e.decklistUrl || null,
      source: e.decklist || null,
      wins: e.wins ?? null,
      losses: e.losses ?? null,
      draws: e.draws ?? null,
      art: scryId(e.commander?.cards?.[0]?.imageUrls?.[0]),
    })),
  };
}

/** /tournament/{TID}/decklist/{id} → {commanders:[name], main:[[qty,name]], cards:{name:[id,ci,land,cmc,'',type]}} */
export function edhDecklist(html) {
  const te = pick(routerOps(html), 'tournamentEntry');
  if (!te) return null;
  const commanders = (te.commander?.cards || []).map((c) => c.name).filter(Boolean);
  const cards = {};
  const note = (c) => {
    if (!c?.name) return;
    const type = c.type || '';
    cards[c.name] = [scryId(c.cardPreviewImageUrl), (c.colorId || '').replace(/[^WUBRG]/g, ''), /Land/.test(type) ? 1 : 0, cmcOf(c.manaCost), '', typeLetter(type)];
  };
  (te.commander?.cards || []).forEach(note);
  const main = commanders.map((n) => [1, n]);
  for (const it of te.decklistItems || []) {
    if (!it.card?.name) continue;
    note(it.card);
    if (commanders.includes(it.card.name)) continue;
    main.push([it.count || 1, it.card.name]);
  }
  return { commanders, main, cards, price: te.priceUsd ?? null };
}

/** home page with ?timePeriod=… → [{name, colors, entries, topCuts, conversion, metaShare, winRate, art:[ids], path}] */
export function edhCommanders(html) {
  const c = pick(routerOps(html), 'commanders');
  return (c?.edges || []).map(({ node: n }) => ({
    name: n.name,
    colors: n.colorId === 'C' ? '' : n.colorId || '',
    entries: n.stats?.count ?? 0,
    topCuts: n.stats?.topCuts ?? 0,
    conversion: n.stats?.conversionRate ?? 0,
    metaShare: n.stats?.metaShare ?? 0,
    winRate: n.stats?.winRate ?? 0,
    art: (n.cards || []).map((x) => scryId(x.imageUrls?.[0])).filter(Boolean),
    path: n.breakdownUrl || null,
  }));
}

function cmcOf(cost) {
  let n = 0;
  for (const [, s] of String(cost || '').matchAll(/\{([^}]+)\}/g)) {
    if (/^\d+$/.test(s)) n += Number(s);
    else if (!/^[XYZ]$/.test(s)) n += 1;
  }
  return n;
}
export const typeLetter = (t) => (/Creature/.test(t) ? 'C' : /Planeswalker/.test(t) ? 'P' : /Battle/.test(t) ? 'B' : /Land/.test(t) ? 'L' : /Instant/.test(t) ? 'I' : /Sorcery/.test(t) ? 'S' : /Artifact/.test(t) ? 'A' : /Enchantment/.test(t) ? 'E' : 'O');

/** Which EDHTop16 events count as tournament results here: real competitive fields only. */
const CASUAL = /\b(budget|bracket\s*[1-4]|casual|precon|draft|sealed|cube|league night|commander (?:party|night)|pauper|proxy|kitchen|\$\s?\d{2,3}\b)/i;
export const edhCounts = (t, minSize = 24) => t.size >= minSize && !CASUAL.test(t.name);
export const edhStars = (size) => (size >= 100 ? 3 : size >= 48 ? 2 : 1);

// ---------- cEDH Decklist Database ----------
/** cedh-decklist-database.com → [{id, title, colors, section, commanders, lists:[{name,url}], description, updated, discord, art}] */
export function parseDDB(html) {
  const out = [];
  const re = /<li id="([\w-]+)" data-updated="([^"]*)" data-title="([^"]*)" data-colors="([^"]*)"[^>]*>([\s\S]*?)<div class="flex ddb-date-wrap">([\s\S]*?)<\/div>/g;
  let m;
  while ((m = re.exec(html))) {
    const [, id, updated, title, colors, body] = m;
    const section = decode(/<div class="ddb-section[^"]*">([\s\S]*?)<\/div>/.exec(body)?.[1] || '').toUpperCase();
    const commanders = [...body.matchAll(/<ul class="ddb-commanders">([\s\S]*?)<\/ul>/g)]
      .flatMap((u) => [...u[1].matchAll(/<li[^>]*>([^<]+)<\/li>/g)].map((x) => decode(x[1])));
    const listsBlock = /<ul class="ddb-decklists">([\s\S]*?)<\/ul>/.exec(body)?.[1] || '';
    const lists = [...listsBlock.matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((x) => ({
      url: x[1],
      name: decode(x[2].replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '')) || 'Decklist',
    }));
    const discord = /<a class="ddb-discord[^"]*"[^>]*href="([^"]+)"/.exec(body)?.[1] || null;
    out.push({
      id,
      title: decode(title),
      colors: [...new Set(colors.toUpperCase().replace(/[^WUBRG]/g, ''))].sort((x, y) => 'WUBRG'.indexOf(x) - 'WUBRG'.indexOf(y)).join(''),
      section: section || 'COMPETITIVE',
      commanders,
      lists,
      description: decode(/<div class="ddb-description">([\s\S]*?)<\/div>/.exec(body)?.[1] || ''),
      updated: day(updated),
      discord,
      art: (/<img data-src="([^"]+)"/.exec(body)?.[1] || '').match(/\/([0-9a-f]{8}-[0-9a-f-]{27})\./)?.[1] || null,
    });
  }
  return out;
}

// ---------- LearnCEDH ----------
/** deck-performance.json → {generatedAt, window, decks:[{name, score, low, high, entries, topCuts, events, pilots}]} */
export function learnPerformance(json) {
  const d = typeof json === 'string' ? JSON.parse(json) : json;
  return {
    generatedAt: d.generatedAt || null,
    window: d.window || null,
    decks: (d.data || []).map((x) => ({
      name: x.name,
      score: round(x.score, 1),
      low: round(x.interval?.[0] ?? x.interval?.low, 1),
      high: round(x.interval?.[1] ?? x.interval?.high, 1),
      entries: x.entries ?? null,
      topCuts: x.topCuts ?? null,
      events: x.events ?? null,
      pilots: x.pilots ?? null,
    })),
  };
}
/** ranked-decks.json → {lastUpdated, recent:[{commander, player, url, rank, event, size}]} */
export function learnRanked(json) {
  const d = typeof json === 'string' ? JSON.parse(json) : json;
  const recent = [];
  for (const [commander, rows] of Object.entries(d.recentTopDecks || {}))
    for (const r of rows || []) recent.push({ commander, player: decode(r.player), url: r.decklist, rank: r.standing, event: decode(r.tournamentName), size: r.tournamentSize });
  return { lastUpdated: d.lastUpdated || null, recent };
}
const round = (v, p) => (typeof v === 'number' ? Math.round(v * 10 ** p) / 10 ** p : null);

// ---------- r/CompetitiveEDH ----------
/** reddit .json listing → [{title, url, author, score, comments, date, flair}] */
export function redditJson(json) {
  const d = typeof json === 'string' ? JSON.parse(json) : json;
  return (d?.data?.children || [])
    .map((c) => c.data)
    .filter((p) => p && !p.stickied && !p.over_18)
    .map((p) => ({
      title: decode(p.title),
      url: `https://www.reddit.com${p.permalink}`,
      author: p.author,
      score: p.score ?? 0,
      comments: p.num_comments ?? 0,
      date: new Date((p.created_utc || 0) * 1000).toISOString().slice(0, 10),
      flair: decode(p.link_flair_text || ''),
    }));
}
/** reddit .rss (Atom) fallback → same shape without score */
export function redditRss(xml) {
  return [...String(xml).matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    title: decode(/<title>([\s\S]*?)<\/title>/.exec(e)?.[1]),
    url: /<link href="([^"]+)"/.exec(e)?.[1] || '',
    author: decode(/<name>\/?u\/([^<]+)<\/name>/.exec(e)?.[1] || ''),
    score: null,
    comments: null,
    date: day(/<(?:published|updated)>([^<]+)</.exec(e)?.[1]),
    flair: decode(/<category[^>]*label="([^"]*)"/.exec(e)?.[1] || ''),
  }));
}
