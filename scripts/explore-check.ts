// Prüft Entdecken neu, Datenteil (Etappe 2). Aufruf:
//   npm run explore:check
//
// Ohne Datenbank. Geprüft wird:
//   1. Jeder Ort aus facts-i18n.json (AREA_GROUPS) hat in 0081 eine Region, und 0081 kennt keinen fremden Ort.
//   2. Jede Region in der Zuordnung existiert in 0081.
//   3. pickText: Sprache, dann Englisch, dann Deutsch; leere Texte zählen nicht.
//   4. parseSearchResult lässt nichts durch, was nicht vorgesehen ist (gesperrte Slugs, fremde Felder,
//      überlange Ausschnitte, negative Zahlen).
//   5. normalizeQuery kürzt wie die Datenbank und lehnt zu Kurzes ab.
// Die Leck- und Rechteprüfung der SQL-Funktion selbst läuft gegen eine lokale Postgres (siehe PR-Text).
import { readFileSync } from "node:fs";
import facts from "@/lib/facts-i18n.json" with { type: "json" };
import { normalizeQuery, parseSearchResult, pickText, searchCacheKey } from "@/lib/explore-home-shape";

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

console.log(fehler ? `\n${fehler} Fehler` : "\nalles grün");
process.exit(fehler ? 1 : 0);
