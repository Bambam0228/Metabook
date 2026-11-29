# Meta Grimoire

Daily-updated MTG tournament meta for **cEDH, Modern, Standard, Legacy and Pauper**.

- **Home**: the headline is the control (“What's winning in cEDH / Modern / Standard / Legacy / Pauper this week / month”). Three random cards sit next to it, with a new set on every page switch. **Reveal the top 10** deals the ten best archetypes out as real card frames: the frame color is the deck's color identity, the art is its signature card, and the P/T box shows wins/top 8s.
- **Tournaments**: 120 days of event history per format, with top-8 standings and full decklists (copy button, list or visual view).
- **Meta hubs**: one page per format, switchable at the top.
- **Modern, Standard, Legacy and Pauper hubs**: the metagame split from [MTGDecks](https://mtgdecks.net/Modern) (share, tier, win rate, conversion, trend) and [TopDecked](https://www.topdecked.com/metagame/modern) (share and key cards), plus the newest winners from every source.
- **cEDH hub**: everything cEDH on one page. Most played commanders with meta share and conversion (EDHTop16, last month or 3 months), latest winning decks, LearnCEDH's performance scores with their likely range, the cEDH Decklist Database's curated competitive lists, and the week's top posts on r/CompetitiveEDH. Each source shows when it was last checked.
- **Colors**: a clickable color pie, plus search by official color-combination names (Boros, Izzet, Grixis, Golgari, Esper, Glint-Eye, Yore-Tiller, Strixhaven college names, "sans green"…) or by toggling mana symbols, with exact or includes matching.
- **Card Lookup**: search any card (Scryfall syntax works). Results open in a collector's binder; picking a card opens **its own binder with every printing ever made**, oldest or newest first, with price stickers and a holo sheen on foil-only printings. Pages turn with a 3D page flip (buttons, arrow keys or swipe). **Find a printing** jumps straight to a set, year or collector number, and clicking any pocket opens the rules text plus a searchable price table (non-foil / foil / etched USD, EUR, TIX).
- **Decks**: every list is checked for completeness (60+ main for constructed, 100 with commander for cEDH). If MTGTop8's page is short, the updater falls back to its MTGO export, and incomplete lists are flagged. Views: **List**, **Stacks**, and **On the table**, a 3D wooden table with a playmat in the deck's colors and a d20. 60-card decks are laid out by mana value with lands and sideboard separate; cEDH decks are laid out commander, creatures, instants, sorceries, enchantments, artifacts, lands. Drag to turn the table.
- **Deck stats and exports**: every decklist shows its paper and MTGO price (cheapest printing of each card, from Scryfall's daily prices) with the five priciest cards, a mana curve and a card-type breakdown. **Copy for Arena**, **Download for MTGO** (.txt) and **Copy and open Moxfield** take the list with you.
- **Archetype pages** (`#/arch/<format>/<name>`): every finish in the last 120 days, the archetype's weekly share of top 8 slots, and what the newest 20 lists agree on (core, flex and spice cards, main deck or sideboard). Linked from each deck page and under the top 10.
- **What can I build?** (`#build`): paste or upload a collection (plain `4 Card Name` lines, or a CSV/text export from Moxfield, Archidekt, Deckbox, ManaBox, Dragon Shield…). Every top-10 list is ranked by how much of it you own, with the missing cards and what they cost. The collection is kept only in that browser's local storage.
- **Sample hands**: on every deck page, draw seven from the list, take London mulligans (tap the cards to put on the bottom) and draw for the turn. cEDH commanders sit in the command zone.
- **Where it's played**: every card's page lists the archetypes whose top-8 lists run it, per format, with how many lists and copies. It reads `data/card-index.json`, which the daily update builds from the last 60 days of stored lists (`node scripts/build-card-index.mjs` rebuilds it from the data folder without fetching anything).
- **Search everything**: the magnifier in the top bar (or press `/`, or Ctrl/Cmd+K) finds decks, players, tournaments, cards and pages from one box.
- **Player pages** (`#/player/<name>`): click any player's name for every finish across formats and the decks they play most. Names are matched exactly as the sites print them.
- **Format staples** (`#/staples/<format>`): the most-played cards in each format's top 8 lists from the last 60 days, as a share of lists with average copies, filterable by card type. Built from `data/card-index.json`.
- **Spicy picks**: each deck page lists the cards that fewer than a quarter of the archetype's other recent lists play (it needs at least four other lists), and tags them in the list view.
- **Metagame breakdown**: under the home page top 10, each archetype's share of top 8 slots for the chosen week or month, linked to its archetype page.
- **New since your last visit**: the home page remembers your previous visit in that browser and marks new winners, decks that entered the weekly top 10, and how each top-10 deck moved since then.
- **Looks**: Fantasia (ink, parchment and gold, a crimson ribbon) is the default. **Phantom** (black and red, jagged shards and ransom-note titles), **Tide** (deep blue, rising bubbles and a moon calendar) and **Classic** (the original) are special themes under **Settings**. Page links sit in the top bar and as chapters on the home page. The header shows the date, the moon phase and which phase of the turn the day is in. Top-bar page changes and opening a deck play a short title transition, and every sound is synthesized live in the browser, with sound, volume, effects and page size in Settings. Reduced-motion settings are respected. Official art is shown unaltered and credited.
- **Hover any card name** to see the full card, which follows the cursor smoothly. On phones, tap a card name.
- Art is official Magic art from Scryfall (`art_crop`), credited to the artist, per [Scryfall's image guidelines](https://scryfall.com/docs/api/images) and the WotC Fan Content Policy. No AI art.

## How the daily update works

`.github/workflows/update-meta.yml` runs every day at 10:23 UTC (also on demand):

1. `scripts/update.mjs` reads the MTGTop8 format pages for all 5 formats and picks up new events from the last 35 days. MTGO leagues are skipped because they have no winner. For cEDH it also reads [EDHTop16](https://edhtop16.com/) (events of 24+ players, budget and casual events skipped, events already on MTGTop8 not doubled) and saves full 100-card lists for the top 8. For Modern, Standard, Legacy and Pauper it also reads [metagame.info](https://metagame.info/en-us/mtg/tournaments/top-8/modern) (top 8s with full lists and player counts), [MTGGoldfish](https://www.mtggoldfish.com/tournaments/modern#paper) (standings, with lists from each deck page) and [mtgresults.com](https://mtgresults.com/tournaments/modern) (local events, standings and the winning list). MTGO leagues are skipped, and an event already seen on another site is not added twice (same day, similar name, matching size and winner). Archetype spellings are unified ("UB Faeries" and "Dimir Faeries", "Mono Blue" and "Mono-Blue").
2. For each new event it saves the top 8 standings and decklists, waiting about 1 s between requests.
3. New card names are looked up in Scryfall's `/cards/collection` to get each card's color identity and image.
4. Archetypes are ranked for the last 7 and 30 days. Points come from placement (1st 10, 2nd 7, top 4 5, top 8 3, top 16 1), weighted by event size and stars. Bonuses go to showing up across many events and to top 8s at majors or qualifiers (RCQ, PTQ, Regional, Open, Championship…). A trend arrow compares each archetype with the previous window.
5. For the cEDH hub it reads EDHTop16's commander stats, [LearnCEDH](https://learncedh.com/decks?sort=performance-desc)'s published `deck-performance.json`, the [cEDH Decklist Database](https://cedh-decklist-database.com/) and [r/CompetitiveEDH](https://www.reddit.com/r/CompetitiveEDH/) into `data/hubs/cedh.json`. A source that fails keeps its last good data. Reddit often refuses cloud servers like GitHub's, so its section may stay empty. Each format's MTGDecks and TopDecked numbers go to `data/hubs/{format}.json`; TopDecked draws its page in the browser, so the workflow installs `playwright-core` and reads it with the runner's Chrome.
6. The job commits `data/` only when something changed. Netlify redeploys on that push.

History is kept for 120 days and decklists for 60 days. Decklists are split into 16 files per format so opening a deck downloads only a small part.

## Setup (about 5 minutes)

1. Create a GitHub repo (private is fine) and push this folder to `main`.
2. Repo **Settings → Actions → General → Workflow permissions →** select **Read and write**.
3. The first push starts the workflow by itself. You can also go to **Actions → Daily meta update → Run workflow**. The first run backfills about a month of events and takes around 20–40 minutes.
4. On Netlify, choose **Add new site → Import from Git**, pick the repo, and leave the build command empty with publish directory `.`.

One-file version (opens with a double-click, data inlined): `node scripts/build-standalone.mjs` writes `dist/meta-grimoire.html` from the current `data/`.

Run it locally: `python3 -m http.server` and open http://localhost:8000.
Test the parsers: `node scripts/test-parse.mjs`.
Do a quick small update: `MAX_NEW_EVENTS=5 LOOKBACK_DAYS=7 node scripts/update.mjs`.

## Notes

- If a format page parses to zero events, the Action log prints a piece of the page so the cause is visible.
- Tournament data is scraped from MTGTop8, which has no public API, so a layout change on their side could break the parser. The workflow runs `test-parse.mjs` first, so a failure shows up red in Actions.
- Prices come from Scryfall's daily snapshot: TCGplayer market for USD, Cardmarket for EUR, Cardhoarder for TIX.
- Fan Content notice: Meta Grimoire is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
