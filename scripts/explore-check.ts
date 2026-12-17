// Prüft Entdecken neu, Daten und Startseite. Aufruf:
//   npm run explore:check
//
// Ohne Datenbank. Geprüft wird:
//   1. Jeder Ort aus facts-i18n.json (AREA_GROUPS) hat in 0081 eine Region, und 0081 kennt keinen fremden Ort.
//   2. Jede Region in der Zuordnung existiert in 0081.
//   3. pickText: Sprache, dann Englisch, dann Deutsch; leere Texte zählen nicht.
//   4. parseSearchResult lässt nichts durch, was nicht vorgesehen ist (gesperrte Slugs, fremde Felder,
//      überlange Ausschnitte, negative Zahlen).
//   5. normalizeQuery kürzt wie die Datenbank und lehnt zu Kurzes ab.
//   6. searchCacheKey: eine Normalform je Suche.
//   7. buildExploreHome: Gäste sehen keinen Geheimtipp-Slug, nur Zahlen; Regeln für Regionen, Ideen, Erster Besuch.
//   8. Interesse zählen (0088): exploreInterestKey lässt nur Suchwörter ohne Ziffern/@ und feste Kürzel durch;
//      parseInterestBatch prüft die Bündel der App. Die SQL-Seite prüft scripts/sql/explore-interest-check.sql.
// Die Leck- und Rechteprüfung der SQL-Funktion selbst läuft gegen eine lokale Postgres (siehe PR-Text), die
// Routen prüft scripts/explore-api-check.ts gegen einen laufenden Server.
import { readFileSync } from "node:fs";
import facts from "@/lib/facts-i18n.json" with { type: "json" };
import { parseEventQuery, readEventPageFilter } from "@/lib/event-query";
import { EMPTY_SEARCH, eventsPageFor, isEmptySearch, matchSearchEvents, searchEvents, type SearchableEvent, normalizeQuery, parseSearchResult, pickText, searchCacheKey, searchWordKey } from "@/lib/explore-home-shape";
import { buildExploreHome, MAX_IDEAS, MAX_TEASERS } from "@/lib/explore-feed";
import {
  EXPLORE_INTEREST_DIMS,
  exploreInterestKey,
  isExploreInterestDim,
  MAX_INTEREST_BATCH,
  parseInterestBatch,
  WEB_INTEREST_DIMS,
} from "@/lib/explore-interest-track";

let fehler = 0;
const pruefe = (ok: boolean, was: string) => {
  console.log(`${ok ? "✓" : "✗"} ${was}`);
  if (!ok) fehler++;
};

// ── 1 + 2: Ort-Zuordnung ───────────────────────────────────────────────────────────────
const sql = readFileSync(new URL("../supabase/migrations/0081_explore_regions_ideas.sql", import.meta.url), "utf8");
const block = sql.split("insert into public.explore_area_regions (area, region_key) values")[1]?.split("on conflict")[0] ?? "";
const mapped = new Map<string, string>();
for (const m of block.matchAll(/\('((?:[^']|'')+)', '([a-z-]+)'\)/g)) mapped.set(m[1].replace(/''/g, "'"), m[2]);
const regions = new Set([...sql.matchAll(/^\s+\('([a-z-]+)',\s+\d+,\s+(?:null|\d+),/gm)].map((m) => m[1]));

const groups = (facts as { AREA_GROUPS: Record<string, string[]> }).AREA_GROUPS;
const alle = new Set(Object.values(groups).flat());
const ohne = [...alle].filter((a) => !mapped.has(a));
const fremd = [...mapped.keys()].filter((a) => !alle.has(a));
pruefe(mapped.size > 100, `0081 enthält die Ort-Zuordnung (${mapped.size} Orte)`);
pruefe(ohne.length === 0, `jeder Ort hat eine Region${ohne.length ? `, fehlt: ${ohne.join(", ")}` : ""}`);
pruefe(fremd.length === 0, `keine fremden Orte in 0081${fremd.length ? `: ${fremd.join(", ")}` : ""}`);
pruefe(regions.size === 6, `6 Regionen angelegt (${[...regions].join(", ")})`);
const unbekannt = [...new Set(mapped.values())].filter((r) => !regions.has(r));
pruefe(unbekannt.length === 0, `Zuordnung zeigt nur auf vorhandene Regionen${unbekannt.length ? `: ${unbekannt}` : ""}`);
pruefe(mapped.get("Stadt Salzburg") === "stadt" && mapped.get("Bad Gastein") === "pongau"
  && mapped.get("St. Gilgen") === "salzkammergut" && mapped.get("Werfen") === "tennengau"
  && mapped.get("Kaprun") === "pinzgau", "Stichprobe: Stadt, Gastein, St. Gilgen, Werfen, Kaprun richtig");

// ── 3: Texte ───────────────────────────────────────────────────────────────────────────
const texts = { de: { name: "Stadt Salzburg", line: "Altstadt" }, en: { name: "Salzburg City", line: "  " } };
pruefe(pickText(texts, "en", "name") === "Salzburg City", "pickText: eigene Sprache");
pruefe(pickText(texts, "fr", "name") === "Salzburg City", "pickText: fehlt Französisch, dann Englisch");
pruefe(pickText(texts, "en", "line") === "Altstadt", "pickText: leerer englischer Text fällt auf Deutsch");
pruefe(pickText(null, "de", "name") === null && pickText("x", "de", "name") === null, "pickText: Unsinn ergibt null");

// ── 4: Antwort der Suche ───────────────────────────────────────────────────────────────
const r = parseSearchResult({
  spots: [
    { slug: "fuschlsee-steg", match: "title", snippet: "nicht bei title" },
    { slug: "locked-3", match: "title" },
    { slug: "Böse<script>", match: "title" },
    { slug: "almkanal", match: "text", snippet: "x".repeat(500), title: "Geheimer Titel", lat: 47.1 },
    { slug: "bondlsee", match: "unbekannt" },
    null,
  ],
  locked_count: -4,
  regions: ["pongau", "<b>", 3],
  ideas: ["regen"],
  categories: ["lakes"],
  secret: "nie",
});
pruefe(r.spots.map((s) => s.slug).join(",") === "fuschlsee-steg,almkanal,bondlsee", "nur gültige, nie gesperrte Slugs");
pruefe(r.spots[0].snippet === null, "Ausschnitt nur bei Textfund");
pruefe(r.spots[1].snippet?.length === 160, "Ausschnitt auf 160 Zeichen gekürzt");
pruefe(JSON.stringify(r).indexOf("Geheimer") === -1 && JSON.stringify(r).indexOf("47.1") === -1
  && JSON.stringify(r).indexOf("secret") === -1, "fremde Felder fallen weg");
pruefe(r.lockedCount === 0 && parseSearchResult({ locked_count: 7 }).lockedCount === 7, "Anzahl nie negativ");
pruefe(r.regions.join() === "pongau", "nur gültige Schlüssel");
pruefe(parseSearchResult("kaputt").spots.length === 0 && parseSearchResult(null).lockedCount === 0, "Unsinn ergibt leer");

// ── 5: Suchtext ────────────────────────────────────────────────────────────────────────
pruefe(normalizeQuery("a") === null && normalizeQuery(" ") === null && normalizeQuery(42) === null, "zu kurz oder kein Text: null");
pruefe(normalizeQuery("  Bad   Gastein ") === "Bad Gastein", "Leerraum zusammengefasst");
pruefe(normalizeQuery("x".repeat(200))?.length === 60, "auf 60 Zeichen gekürzt");

// ── 6: Cache-Schlüssel ─────────────────────────────────────────────────────────────────
pruefe(searchCacheKey("Bad-Gastein!") === "bad gastein" && searchCacheKey("  bad   GASTEIN ") === "bad gastein",
  "Schreibweisen teilen sich einen Cache-Eintrag");
pruefe(searchCacheKey("Großglockner Straße") === "grossglockner strasse", "ß wird ss, Akzente fallen weg");
pruefe(searchCacheKey("%%% __ !") === null && searchCacheKey("a b c") === null, "ohne Suchwort kein Schlüssel");
pruefe(searchCacheKey("a1 b2 c3 d4 e5 f6 g7 h8") === "a1 b2 c3 d4 e5 f6", "höchstens 6 Wörter");
pruefe(searchCacheKey("北京 公园") === "北京 公园", "andere Schriften bleiben");
pruefe(searchCacheKey("호수 공원") === "호수 공원" && searchCacheKey("잘츠부르크")?.length === 5, "koreanische Silben bleiben ganz");
// Suchwörter: nur ohne Ziffern und ohne @ in die Zählung (Migration 0088, 90 Tage).
pruefe(searchWordKey("Bad-Gastein!") === "bad gastein", "Fehlsuche: Normalform wie der Cache");
pruefe(searchWordKey("0664 1234567") === null && searchWordKey("Haus 12") === null && searchWordKey("a1 b2") === null,
  "Fehlsuche: keine Ziffern (Telefon, Hausnummer)");
pruefe(searchWordKey("max@example.at") === null && searchWordKey("max＠example") === null, "Fehlsuche: kein @");
pruefe(searchWordKey("٣٤٥ test") === null && searchWordKey("５ test") === null, "Fehlsuche: auch keine anderen Ziffern");
pruefe(searchWordKey("x".repeat(41)) === null, "Fehlsuche: höchstens 40 Zeichen");
pruefe(isEmptySearch(EMPTY_SEARCH) && !isEmptySearch({ ...EMPTY_SEARCH, lockedCount: 1 }), "Fehlsuche: gesperrte Treffer zählen als Treffer");

// ── 7: Startseite (Feed) ───────────────────────────────────────────────────────────────
{
  const fact = (id: string, slug: string, area: string | null, isPro = false, seasons = ["summer"], cats: string[] = []) => ({
    id, slug, isPro, area, seasons, categories: cats.map((key) => ({ key, season: "summer" })),
  });
  const facts = [
    fact("a", "see-a", "St. Gilgen", false, ["summer"], ["lakes"]),
    fact("b", "berg-b", "St. Gilgen", false, ["summer", "winter"]),
    fact("c", "pro-c", "St. Gilgen", true, ["summer"], ["lakes"]),
    fact("d", "pro-d", "Tamsweg", true, ["summer"], ["lakes"]),
    fact("e", "nur-pro-region", "Lungau", true, ["summer"]),
    fact("f", "einzeln", "Golling an der Salzach", false, ["summer"]),
  ];
  const config = {
    regions: [
      { key: "salzkammergut", name: "Salzkammergut", line: null, driveMinutes: 30, minSpots: 2, coverSummer: "c", coverWinter: null },
      { key: "lungau", name: "Lungau", line: null, driveMinutes: 90, minSpots: 1, coverSummer: null, coverWinter: null },
      { key: "tennengau", name: "Tennengau", line: null, driveMinutes: 40, minSpots: 2, coverSummer: null, coverWinter: null },
    ],
    areaRegion: { "St. Gilgen": "salzkammergut", Tamsweg: "lungau", Lungau: "lungau", "Golling an der Salzach": "tennengau" },
    ideas: [
      { key: "first-visit", placement: "first_visit" as const, kind: "spots" as const, seasons: ["summer" as const], title: "Erster Besuch", line: null, coverSpot: null, matchCategories: [], spotIds: ["a", "b", "f", "c"] },
      { key: "wasser", placement: "ideas" as const, kind: "spots" as const, seasons: ["summer" as const], title: "Wasser", line: null, coverSpot: "c", matchCategories: ["lakes"], spotIds: ["a", "c"] },
      { key: "leer", placement: "ideas" as const, kind: "spots" as const, seasons: ["summer" as const], title: "Leer", line: null, coverSpot: null, matchCategories: [], spotIds: ["c"] },
      { key: "touren", placement: "ideas" as const, kind: "tours" as const, seasons: ["summer" as const, "winter" as const], title: "Touren", line: null, coverSpot: null, matchCategories: [], spotIds: [] },
    ],
  };
  const shelves = [
    { key: "lakes", season: "summer", sortOrder: 2, slugs: ["see-a", "locked-0"] },
    { key: "favs", season: "summer", sortOrder: 5, slugs: ["berg-b"] },
  ];
  const cards = new Set(facts.map((f) => f.slug));
  const gast = buildExploreHome({ config, facts, shelves, cards, canSeePro: false });
  const pro = buildExploreHome({ config, facts, shelves, cards, canSeePro: true });
  const gastJson = JSON.stringify(gast);
  pruefe(!/pro-c|pro-d|nur-pro-region|"c"|"d"|"e"/.test(gastJson), "Gast: kein Slug und keine ID eines Geheimtipps");
  pruefe(/pro-c/.test(JSON.stringify(pro)) && pro.summer.secrets.slugs.join() === "nur-pro-region,pro-c,pro-d", "Pro: Geheimtipps sichtbar");
  const sk = gast.summer.regions.find((r) => r.key === "salzkammergut");
  pruefe(sk?.slugs.join() === "berg-b,see-a" && sk?.lockedCount === 1, "Region: Favoriten zuerst, Geheimtipp nur gezählt");
  pruefe(sk?.coverSlug === "berg-b", "Pro-Titelbild fällt weg, erstes offenes Bild statt dessen");
  pruefe(!gast.summer.regions.some((r) => r.key === "lungau"), "Region nur aus Geheimtipps erscheint für Gäste nicht");
  pruefe(pro.summer.regions.some((r) => r.key === "lungau") && pro.summer.regions.find((r) => r.key === "lungau")?.lockedCount === 0,
    "für Pro schon, ohne Schlösser");
  pruefe(!gast.summer.regions.some((r) => r.key === "tennengau"), "Region unter min_spots fehlt");
  pruefe(gast.summer.firstVisit?.slugs.join() === "see-a,berg-b,einzeln", "Erster Besuch nur offene Spots, Reihenfolge von Hand");
  pruefe(gast.winter.firstVisit === null, "Erster Besuch erst ab 3 Spots der Saison");
  const wasser = gast.summer.ideas.find((i) => i.key === "wasser");
  pruefe(wasser?.slugs.join() === "see-a" && wasser?.lockedCount === 2 && wasser?.coverSlug === "see-a", "Idee: offene Spots, Geheimtipps über Kategorie gezählt");
  pruefe(!gast.summer.ideas.some((i) => i.key === "leer"), "Idee ohne offenen Spot fehlt");
  pruefe(gast.summer.ideas.find((i) => i.key === "touren")?.slugs.length === 0 && gast.winter.ideas.some((i) => i.key === "touren"),
    "Touren-Idee ohne Spots, in beiden Saisonen");
  pruefe(gast.summer.secrets.count === 3 && gast.summer.secrets.slugs.length === 0 && gast.winter.secrets.count === 0, "Geheimtipp-Reihe: nur Anzahl");
  const proWasser = pro.summer.ideas.find((i) => i.key === "wasser");
  pruefe(proWasser?.slugs.join() === "see-a,pro-c,pro-d" && proWasser?.lockedCount === 0, "Pro: Idee zeigt die Geheimtipps, die Gäste als Zahl sehen");
  const ohneKarte = buildExploreHome({ config, facts, shelves, cards: new Set(["berg-b", "einzeln", "pro-c"]), canSeePro: false });
  pruefe(ohneKarte.summer.regions.find((r) => r.key === "salzkammergut")?.slugs.join() === "berg-b"
    && ohneKarte.summer.firstVisit === null, "Spot ohne Karte im Katalog fehlt im Feed");
  const rang = buildExploreHome({ config, facts, cards, canSeePro: false, shelves: [
    { key: "lakes", season: "summer", sortOrder: 1, slugs: ["berg-b", "see-a"] },
    { key: "sights", season: "summer", sortOrder: 2, slugs: ["see-a"] },
  ] });
  pruefe(rang.summer.regions.find((r) => r.key === "salzkammergut")?.slugs.join() === "berg-b,see-a",
    "Rang: beste Position über alle Regale, gleichauf nach Slug");
  // Kein Titelbild doppelt: Der Erste Besuch zeigt berg-b als Karte, die Region nimmt darum ihren anderen Spot,
  // auch wenn berg-b als Titelbild eingetragen ist.
  const ohneErst = { ...config, ideas: config.ideas.filter((i) => i.key !== "first-visit"),
    regions: config.regions.map((r) => (r.key === "salzkammergut" ? { ...r, coverSummer: "b" } : r)) };
  pruefe(buildExploreHome({ config: ohneErst, facts, shelves, cards, canSeePro: false }).summer.regions[0]?.coverSlug === "berg-b",
    "Titelbild: eingetragenes Bild, solange es nirgends sonst steht");
  const fv = buildExploreHome({ config: { ...ohneErst, ideas: [{ ...config.ideas[0], spotIds: ["b", "f", "x"] }, ...ohneErst.ideas] }, facts: [...facts, fact("x", "drei", "Golling an der Salzach")], shelves, cards: new Set([...cards, "drei"]), canSeePro: false });
  pruefe(fv.summer.firstVisit?.slugs.join() === "berg-b,einzeln,drei" && fv.summer.regions.find((r) => r.key === "salzkammergut")?.coverSlug === "see-a"
    && fv.summer.ideas.find((i) => i.key === "wasser")?.coverSlug === "see-a",
    "Titelbild: nie der Spot einer Karte im Ersten Besuch; nur wenn kein anderer bleibt, doppelt");
  // Nur noch vergebene Spots (Flachgau im Winter): dann ein ANDERES Foto desselben Spots, jedes nur einmal.
  const foto = (url: string) => ({ url, aiOrigin: null });
  const mitFotos = facts.map((f) => (f.slug === "see-a" ? { ...f, morePhotos: [foto("see-2"), foto("see-3")] } : f.isPro ? { ...f, morePhotos: [foto("pro-geheim")] } : f));
  const alle = buildExploreHome({ config: { ...config, ideas: [{ ...config.ideas[0], spotIds: ["a", "b", "f"] }, ...config.ideas.slice(1)] }, facts: mitFotos, shelves, cards, canSeePro: false });
  const regAlle = alle.summer.regions.find((r) => r.key === "salzkammergut");
  const ideeAlle = alle.summer.ideas.find((i) => i.key === "wasser");
  pruefe(regAlle?.coverSlug === "see-a" && regAlle.coverPhoto?.url === "see-2" && ideeAlle?.coverSlug === "see-a" && ideeAlle.coverPhoto?.url === "see-3",
    "Titelbild doppelt: anderes Foto desselben Spots, jedes nur einmal");
  pruefe(fv.summer.regions.find((r) => r.key === "salzkammergut")?.coverPhoto === null, "Titelbild frei: kein Ersatzfoto (Titelbild des Spots)");
  pruefe(!JSON.stringify(alle).includes("pro-geheim"), "Ersatzfoto nie von einem Geheimtipp");
  // Geheimtipps als getarnte Einträge: nur ohne Pro, nur mit Tarnung aus dem Katalog, nie der echte Slug.
  const tarn = buildExploreHome({ config, facts, shelves, cards, canSeePro: false, lockedTokens: new Map([["c", "locked-7"], ["d", "locked-9"]]) });
  pruefe(tarn.summer.regions.find((r) => r.key === "salzkammergut")?.teaserSlugs.join() === "locked-7"
    && tarn.summer.ideas.find((i) => i.key === "wasser")?.teaserSlugs[0] === "locked-7"
    && !/pro-c|pro-d/.test(JSON.stringify(tarn)), "Gast: Geheimtipps nur als Tarnung (locked-N) in Region und Idee");
  const wasserTarn = tarn.summer.ideas.find((i) => i.key === "wasser");
  pruefe(wasserTarn != null && wasserTarn.teaserSlugs.length <= Math.min(MAX_TEASERS, wasserTarn.slugs.length) && wasserTarn.lockedCount === 2,
    "Gast: nie mehr Geheimtipps im Raster als offene Spots daneben (höchstens 3), die Zahl zählt alle");
  pruefe(tarn.summer.ideas.every((i) => i.tileSlug == null || !i.teaserSlugs.includes(i.tileSlug))
    && tarn.summer.regions.every((r) => r.tileSlug == null || !r.teaserSlugs.includes(r.tileSlug)),
    "Gast: das Bild der Kachel am Ende steht nicht schon im Raster");
  pruefe(buildExploreHome({ config, facts, shelves, cards, canSeePro: true, lockedTokens: new Map([["c", "locked-7"]]) })
    .summer.regions.every((r) => r.teaserSlugs.length === 0), "Pro: keine Tarnung, die Spots stehen offen in slugs");
  const viele = { ...config, ideas: Array.from({ length: 7 }, (_, n) => ({ ...config.ideas[3], key: `t${n}` })) };
  pruefe(buildExploreHome({ config: viele, facts, shelves, cards, canSeePro: false }).summer.ideas.length === MAX_IDEAS, "höchstens 4 Ideen");
}

// ── Events in der Suche ──
{
  const now = new Date("2026-12-14T10:00:00Z");
  const ev = (id: string, title: string, o: Partial<Parameters<typeof matchSearchEvents>[0][number]> = {}) => ({
    id, title, titleDe: title, description: null, emoji: null, startsAt: "2026-12-20T17:00:00Z", endsAt: null,
    allDay: false, locationName: null, isHighlight: false, category: "kultur" as const, isFree: false, ...o,
  });
  const list = [
    ev("a", "Christkindlmarkt am Residenzplatz", { locationName: "Salzburg", startsAt: "2026-11-20T09:00:00Z", endsAt: "2026-12-24T15:00:00Z" }),
    ev("b", "Krampuslauf Gastein", { startsAt: "2026-12-13T17:00:00Z" }),
    ev("c", "Adventsingen", { description: "Stille Nacht im Großen Festspielhaus", startsAt: "2026-12-19T15:00:00Z" }),
    ev("d", "Silvester am Dom", { isHighlight: true, startsAt: "2026-12-31T20:00:00Z" }),
    ev("e", "Weihnachtsmarkt Hellbrunn", { titleDe: "Hellbrunner Adventzauber" }),
  ];
  const ids = (q: string) => matchSearchEvents(list, q, 5, now).map((e) => e.id).join();
  pruefe(ids("christkindl") === "a", "Event: Titel-Anfang");
  pruefe(ids("chirstkindlmarkt") === "a", "Event: ein Tippfehler ab 5 Zeichen");
  pruefe(ids("krampus") === "", "Event: vorbei ist vorbei");
  pruefe(ids("festspielhaus") === "c" && ids("grossen") === "c", "Event: Text und ß gefaltet");
  pruefe(ids("salzburg markt") === "a", "Event: alle Wörter, auch über den Ort");
  pruefe(ids("adventzauber") === "e", "Event: deutscher Titel trifft auch in anderer Sprache");
  pruefe(ids("dom") === "d" && ids("am") === "d,a", "Event: kurze Wörter nur als Wortanfang, Highlight vorn");
  pruefe(ids("xyz") === "" && ids("") === "", "Event: nichts bei Unsinn");
  // 0090-Etappe (Anton 17.12.2026): andere Namen für den Christkindlmarkt, nicht das Adventsingen.
  pruefe(ids("weihnachtsmarkt") === "a,e" && ids("Weihnachtsmärkte") === "a,e", "Event: Weihnachtsmarkt findet Christkindlmarkt und Adventzauber");
  pruefe(ids("christmas market") === "a,e" && ids("adventmarkt") === "a,e", "Event: Christmas market, Adventmarkt");
  pruefe(ids("weihnachtsmarkt hellbrunn") === "e", "Event: Weihnachtsmarkt + Ort");
  pruefe(parseEventQuery("weihnachtsmarkt heute", "de", "2026-12-14").pageFilter === null, "Seiten-Filter: Weihnachtsmarkt kann /events nicht filtern");
  const taeglich = [ev("m2", "Adventmarkt", { startsAt: "2026-12-16T09:00:00Z" }), ev("m1", "Adventmarkt", { startsAt: "2026-12-15T09:00:00Z" })];
  pruefe(matchSearchEvents(taeglich, "adventmarkt", 5, now).map((e) => e.id).join() === "m1", "Event: gleicher Titel nur einmal, der nächste Termin");
  pruefe(isEmptySearch({ ...EMPTY_SEARCH, events: [matchSearchEvents(list, "dom", 5, now)[0]] }) === false, "Event-Treffer zählt nicht als leer");
}

// ── 8: Interesse zählen (0088) ─────────────────────────────────────────────────────────
{
  const sql88 = readFileSync(new URL("../supabase/migrations/0088_explore_interest.sql", import.meta.url), "utf8");
  const dimCheck = sql88.match(/dim\s+text\s+not null check \(dim in \(([^)]*)\)\)/)?.[1] ?? "";
  const sqlDims = [...dimCheck.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort().join();
  pruefe(sqlDims === [...EXPLORE_INTEREST_DIMS].sort().join(), "Interesse: Arten in Code und Migration gleich");
  pruefe(WEB_INTEREST_DIMS.every((d) => isExploreInterestDim(d)) && !isExploreInterestDim("pageview"), "Interesse: nur bekannte Arten");
  pruefe(exploreInterestKey("search", "Bad-Gastein!") === "bad gastein", "Interesse: Suchwort in Normalform");
  pruefe(exploreInterestKey("search", "0664 1234567") === null && exploreInterestKey("search_empty", "a@b.at") === null,
    "Interesse: keine Telefonnummer, keine Mail");
  pruefe(exploreInterestKey("category", "lakes") === "lakes" && exploreInterestKey("category", "Seen und mehr") === null,
    "Interesse: Kategorie nur als Kürzel");
  pruefe(exploreInterestKey("region", "<script>") === null && exploreInterestKey("idea", "x".repeat(60)) === null,
    "Interesse: kein beliebiger Text als Region oder Idee");
  pruefe(exploreInterestKey("season", "winter") === "winter" && exploreInterestKey("season", "herbst") === null,
    "Interesse: Saison nur Sommer oder Winter");
  pruefe(exploreInterestKey("spot", "bad/../x") === null && exploreInterestKey("spot", 5) === null, "Interesse: Spot-Slug ohne Pfad");
  pruefe(exploreInterestKey("search", "wan\u202edern") === "wan dern" && exploreInterestKey("search", "\u200b\u2066") === null,
    "Interesse: unsichtbare Zeichen und Richtungszeichen fallen weg");

  // Bündel der App: Form, Obergrenze, je Art und Schlüssel nur einmal, Ungültiges still weg.
  const ev = (dim: string, key: unknown, season?: string) => ({ dim, key, season });
  pruefe(parseInterestBatch(null) === null && parseInterestBatch({ events: [] }) === null && parseInterestBatch({ events: "x" }) === null,
    "Bündel: leer oder falsche Form = 400");
  pruefe(parseInterestBatch({ events: Array(MAX_INTEREST_BATCH + 1).fill(ev("category", "lakes")) }) === null, "Bündel: höchstens 20");
  const batch = parseInterestBatch({
    events: [
      ev("search", "Wandern", "winter"), ev("search", "wandern!", "summer"), ev("search_empty", "wandern"),
      ev("category", "lakes", "herbst"), ev("pageview", "x"), ev("spot", "a/b"), null, 7,
    ],
  });
  pruefe(JSON.stringify(batch) === JSON.stringify([
    { dim: "search", key: "wandern", season: "winter" },
    { dim: "search_empty", key: "wandern", season: null },
    { dim: "category", key: "lakes", season: null },
  ]), "Bündel: doppelte Wörter einmal, falsche Saison = keine, Ungültiges weg");
  const viele = parseInterestBatch({ events: ["eins", "zwei", "drei", "vier", "fuenf"].map((w) => ev("search", w)).concat(ev("search_empty", "eins"), ev("region", "pongau")) });
  pruefe(viele?.filter((e) => e.dim === "search").length === 3 && viele.some((e) => e.dim === "search_empty") && viele.some((e) => e.dim === "region"),
    "Bündel: höchstens 3 Suchwörter, Rest zählt weiter");
}

// ── Zeitwörter in der Suche (Anton 15.12.2026: „heute sollte Events heute anzeigen“) ──
{
  // Montag, 14.12.2026, 11 Uhr in Wien
  const now = new Date("2026-12-14T10:00:00Z");
  const ev = (id: string, title: string, o: Partial<SearchableEvent> = {}): SearchableEvent => ({
    id, title, titleDe: title, description: null, emoji: null, startsAt: "2026-12-20T17:00:00Z", endsAt: null,
    allDay: false, locationName: null, isHighlight: false, category: "kultur", isFree: false, ...o,
  });
  const list = [
    ev("a", "Christkindlmarkt", { startsAt: "2026-11-20T09:00:00Z", endsAt: "2026-12-24T15:00:00Z", category: "tradition" }),
    ev("c", "Adventsingen", { startsAt: "2026-12-19T15:00:00Z" }),
    ev("d", "Silvester am Dom", { startsAt: "2026-12-31T20:00:00Z", category: "party" }),
    ev("e", "Weihnachtsmarkt Hellbrunn", { category: "tradition" }),
    ev("t1", "Konzert im Mozarteum", { startsAt: "2026-12-14T18:00:00Z" }),
    ev("t2", "Kindertheater", { startsAt: "2026-12-14T14:00:00Z", endsAt: "2026-12-14T15:00:00Z", category: "kids", isFree: true }),
    ev("t3", "Party im Rockhouse", { startsAt: "2026-12-19T21:00:00Z", category: "party" }),
    ev("t4", "Wintermarkt", { startsAt: "2026-12-14T23:00:00Z", endsAt: "2026-12-15T22:59:00Z", allDay: true, isFree: true, category: "tradition" }),
    ev("t5", "Kinderkonzert", { startsAt: "2026-12-16T09:00:00Z" }),
  ];
  const ids = (q: string, lang = "de") => matchSearchEvents(list, q, 20, now, lang).map((e) => e.id).join();
  pruefe(ids("heute") === "a,t2,t1", "Zeit: heute = alles, was heute läuft, nach Beginn");
  pruefe(ids("Heute Abend") === "a,t1" && ids("tonight") === "a,t1", "Zeit: heute Abend ohne das Nachmittags-Event");
  pruefe(ids("morgen") === "a,t4", "Zeit: morgen, ganztägig zählt");
  pruefe(ids("wochenende") === "a,c,t3,e" && ids("am Wochenende") === "a,c,t3,e" && ids("this weekend") === "a,c,t3,e", "Zeit: Wochenende in Wendungen");
  pruefe(ids("samstag") === "a,c,t3", "Zeit: Wochentag = der nächste");
  pruefe(ids("gratis") === "t2,t4" && ids("kostenlos") === "t2,t4", "Gratis filtert");
  pruefe(ids("kinder") === "t2,t5", "Kategorie weich: Kinder-Events und das Kinderkonzert unter Kultur");
  pruefe(ids("konzert heute") === "t1", "Zeit + freier Text");
  pruefe(ids("silvester") === "d", "Feiertag: Silvester");
  pruefe(ids("party samstag") === "t3", "Kategorie + Wochentag");
  pruefe(ids("dezember").split(",").length === 9, "Monat: alles Kommende im Dezember");
  pruefe(ids("ce soir", "fr") === "a,t1" && ids("stasera", "it") === "a,t1", "Zeit: Französisch, Italienisch");
  pruefe(ids("今天活动", "zh") === "a,t2,t1" && ids("오늘", "ko") === "a,t2,t1", "Zeit: Chinesisch ohne Leerzeichen, Koreanisch");
  pruefe(ids("was ist los").split(",").length === 9 && ids("events").split(",").length === 9, "Event-Wörter allein: alles Kommende");
  pruefe(ids("dom") === "d" && ids("am") === "d", "ohne Zeitwort sucht alles wie bisher");
  const pq = (q: string) => parseEventQuery(q, "de", "2026-12-14");
  const gw = pq("gratis am wochenende").pageFilter;
  pruefe(gw?.from === "2026-12-19" && gw.to === "2026-12-20" && gw.free && gw.category === null, "Seiten-Filter: gratis am Wochenende");
  pruefe(pq("konzert heute").pageFilter === null && pq("silvester").pageFilter === null, "Seiten-Filter nur ohne freien Text");
  pruefe(pq("heute").spotQuery === "" && pq("kinder heute").spotQuery === "kinder" && pq("dom").spotQuery === "dom", "Spot-Suche ohne Zeitwörter");
  pruefe(parseEventQuery("wochenende", "de", "2026-12-20").range?.from === "2026-12-20", "Sonntag: Wochenende ist heute");
  pruefe(parseEventQuery("nächste Woche", "de", "2026-12-16").range?.from === "2026-12-21", "nächste Woche ab Montag");
  pruefe(parseEventQuery("silvester", "de", "2027-01-02").soft[0]?.range?.from === "2027-12-31", "Feiertag vorbei: nächstes Jahr");
  const found = searchEvents(list, "heute", "de", now);
  pruefe(eventsPageFor(found)?.count === 3 && eventsPageFor(found)?.from === "2026-12-14", "Anzahl und Zeitraum für /events");
  const r = readEventPageFilter(new URLSearchParams("from=2026-12-19&to=2026-12-20&cat=party&free=1"));
  pruefe(r?.range?.to === "2026-12-20" && r.category === "party" && r.free, "URL-Filter lesen");
  pruefe(readEventPageFilter(new URLSearchParams("from=x&cat=evil")) === null, "URL-Filter: Unsinn fällt weg");
}

console.log(fehler ? `\n${fehler} Fehler` : "\nalles grün");
process.exit(fehler ? 1 : 0);
