// Prüft die Logik von „Neuer Spot" (src/lib/spot-create.ts) an echten Fällen aus der
// Analyse vom 10.12.2026 (alle 107 Spots). Aufruf: npm run spot-create:check
//
// WARUM: Der Ablauf soll Orte finden, die bei Google und Mapbox verschieden heißen, keine
// Namensvettern aus Wien vorschlagen, Grenzorte in Bayern oder Tirol trotzdem finden und
// doppelte Spots verhindern. Jede dieser Regeln steht hier mit dem Fall, an dem sie
// gelernt wurde.
import {
  SEARCH_BOX,
  SALZBURG_BOX,
  inSearchArea,
  inSalzburg,
  kmFromSalzburg,
  nameSimilarity,
  cleanPlaceName,
  mergeHits,
  existingByName,
  findExisting,
  weekHasRealHours,
  hoursMakeSense,
  SPOT_KINDS,
  subtypesForKind,
  kindForSubtype,
  toPlaceChoice,
  type RawHit,
  type ExistingSpot,
} from "@/lib/spot-create";
import facts from "@/lib/facts-i18n.json" with { type: "json" };
import fs from "node:fs";
import {
  bestSeasonFor,
  carouselKeys,
  localityFromOsm,
  normalizeArea,
  routePointsFor,
  stockHints,
  suggestArea,
  suggestMode,
  suggestSeasons,
  type StockRow,
} from "@/lib/spot-create-rules";
import { hasHouseNumber } from "@/lib/osm-nominatim";
import { districtAt, lakeNear, poisAlongRoute, type OsmData } from "@/lib/osm-geo";
import { slugify } from "@/lib/slug";
import { blank, firstOpen, nextStep, prevStep, sequence, type W } from "@/lib/spot-create-flow";

let failed = 0;
const ok = (name: string) => console.log(`  ok    ${name}`);
const bad = (name: string, detail: string) => {
  console.log(`  FEHLT ${name}\n        ${detail}`);
  failed++;
};
const expect = (name: string, cond: boolean, detail = "") => (cond ? ok(name) : bad(name, detail));

console.log("1. Suchgebiet: Land Salzburg und Grenzgebiet ja, weit weg nein");
{
  const drin: [string, number, number][] = [
    ["Bad Gastein", 47.115, 13.134],
    ["Krimml", 47.218, 12.174],
    ["Tamsweg", 47.128, 13.81],
    ["Berchtesgaden (Bayern)", 47.631, 13.002],
    ["Königssee (Bayern)", 47.555, 12.976],
    ["Reit im Winkl (Bayern)", 47.677, 12.47],
    ["Kitzbühel (Tirol)", 47.446, 12.392],
    ["Mayrhofen (Tirol)", 47.167, 11.865],
    ["Lienz (Osttirol)", 46.829, 12.769],
    ["Bad Ischl (OÖ)", 47.711, 13.62],
    ["Hallstatt (OÖ)", 47.562, 13.649],
    ["Mattighofen (OÖ)", 48.106, 13.149],
    ["Schladming (Steiermark)", 47.394, 13.687],
    ["Ramsau am Dachstein", 47.421, 13.655],
    ["Heiligenblut (Kärnten)", 47.04, 12.842],
    ["Braunau (OÖ)", 48.258, 13.034],
    ["Gmunden (OÖ)", 47.918, 13.799],
    ["Murau (Steiermark)", 47.111, 14.171],
  ];
  for (const [n, lat, lng] of drin) expect(`gefunden: ${n}`, inSearchArea(lat, lng));
  const draussen: [string, number, number][] = [
    ["Wien", 48.208, 16.373],
    ["Lockenhaus (Burgenland)", 47.402, 16.42],
    ["München", 48.137, 11.575],
    ["Innsbruck", 47.269, 11.404],
    ["Linz", 48.306, 14.286],
    ["Graz", 47.07, 15.439],
    ["Rosenheim", 47.857, 12.122],
  ];
  for (const [n, lat, lng] of draussen) expect(`nicht im Gebiet: ${n}`, !inSearchArea(lat, lng));
  expect("Salzburg Stadt liegt im Land", inSalzburg(47.8, 13.045));
  expect("Mariapfarr (Lungau) liegt im Land", inSalzburg(47.15, 13.74));
  expect("Berchtesgaden liegt nicht im Land", !inSalzburg(47.631, 13.002));
  expect("Freilassing liegt nicht im Land (direkt an der Grenze)", !inSalzburg(47.84, 12.98));
  expect("Rosenheim ist weit genug weg", kmFromSalzburg(47.857, 12.122) > 30, String(kmFromSalzburg(47.857, 12.122)));
  expect("Land Salzburg liegt ganz im Suchgebiet",
    SALZBURG_BOX.south > SEARCH_BOX.south && SALZBURG_BOX.north < SEARCH_BOX.north &&
    SALZBURG_BOX.west > SEARCH_BOX.west && SALZBURG_BOX.east < SEARCH_BOX.east);
}

console.log("2. Namen: verschiedene Schreibweisen desselben Ortes");
{
  const gleich: [string, string][] = [
    ["Landgasthof Lammerklause", "LANDGASTHOF LAMMERKLAUSE"],
    ["Karaffu", "karaffu | coffee culture | pop up"],
    ["Skirestaurant Weitblick Sportgastein", "Weitblick"],
    ["Großglockner Hochalpenstraße", "Großglockner Hochalpenstrasse"],
    ["Kaiser-Wilhelm-Promenade", "Kaiser Wilhelm-Promenade"],
    ["St. Sebastian Friedhof", "Friedhof St. Sebastian"],
    ["Seisenbergklamm", "Seisenbergklamm Weißbach"],
  ];
  for (const [a, b] of gleich) expect(`ähnlich: ${a} / ${b}`, nameSimilarity(a, b) >= 0.5, String(nameSimilarity(a, b)));
  const anders: [string, string][] = [
    ["Salzburg Museum", "Salzburger Dom"],
    ["Krimmler Wasserfälle", "Gasthof Krimml"],
    ["Landgasthof Lammerklause", "Landgasthof Torrenerhof"],
    ["Aussichtsplattform Schlossalmblick", "Bergstation Schlossalmbahn"],
    ["Postalm", "Postbriefkasten"],
  ];
  for (const [a, b] of anders) expect(`verschieden: ${a} / ${b}`, nameSimilarity(a, b) < 0.5, String(nameSimilarity(a, b)));

  const sauber: [string, string][] = [
    ["LANDGASTHOF LAMMERKLAUSE", "Landgasthof Lammerklause"],
    ["karaffu | coffee culture | pop up", "Karaffu"],
    ["Karkogel | Abtenauer Bergbahnen", "Karkogel"],
    ["Stiegl-Brauwelt GmbH", "Stiegl-Brauwelt"],
    ["east Salzburg", "East Salzburg"],
    ["Maier's", "Maier's"],
    ["ICHI GO ICHI E", "Ichi Go Ichi E"],
  ];
  for (const [raw, want] of sauber) expect(`aufgeräumt: ${raw} -> ${want}`, cleanPlaceName(raw) === want, cleanPlaceName(raw));
}

console.log("3. Zusammenführen: ein Eintrag je Ort, Salzburg zuerst, Fremde weg");
{
  const g = (name: string, lat: number, lng: number, extra: Partial<RawHit> = {}): RawHit => ({
    source: "google", name, lat, lng, address: "", region: "Salzburg", locality: "", googlePlaceId: `G_${name.replace(/\W/g, "")}_123456`, ...extra,
  });
  const m = (name: string, lat: number, lng: number, extra: Partial<RawHit> = {}): RawHit => ({
    source: "mapbox", name, lat, lng, address: "", region: "Salzburg", locality: "", ...extra,
  });
  // Panoramakugel: Google kennt sie als „Garstenauer Kugel", Mapbox nur den Parkplatz 3 km weg.
  const r1 = mergeHits(
    [g("Garstenauer Kugel", 47.0546, 13.0201)],
    [m("Parkplatz Sportgastein", 47.0811, 13.0389), m("Sportgastein # Russenweg", 47.06, 13.05)],
    [],
  );
  expect("Google-Treffer steht vorn", r1[0]?.name === "Garstenauer Kugel");
  expect("Parkplatz 3 km weg ist ein eigener Eintrag", r1.length === 3);

  // Gleicher Ort, verschiedene Namen, wenige Meter auseinander -> ein Eintrag mit beiden Namen.
  const r2 = mergeHits([g("LANDGASTHOF LAMMERKLAUSE", 47.585, 13.29)], [m("Lammerklause", 47.5852, 13.2903)], []);
  expect("zusammengeführt", r2.length === 1 && r2[0].sources.length === 2, JSON.stringify(r2.map((c) => c.names)));
  expect("beide Schreibweisen bleiben", r2[0]?.names.length === 2);

  // Ichi go Ichi e: Mapbox lieferte Wien; im Gebiet fällt das weg, „weiter weg" zeigt es.
  const wien = m("Ichi go Ichi e", 48.2, 16.37, { region: "Wien" });
  expect("Wien fällt im Gebiet weg", mergeHits([], [wien], []).length === 0);
  expect("„Weiter weg suchen“ zeigt Wien", mergeHits([], [wien], [], { wide: true }).length === 1);

  // Grenzgebiet: Königssee (Bayern) bleibt, steht aber hinter Salzburger Treffern.
  const r3 = mergeHits(
    [g("Königssee", 47.555, 12.976, { region: "Bayern" }), g("Hintersee", 47.6, 13.37)],
    [],
    [],
  );
  expect("Bayern wird gefunden", r3.some((c) => c.name === "Königssee" && !c.inSalzburg));
  expect("Salzburg steht vor Bayern", r3[0]?.name === "Hintersee");
  // Ohne Regionsangabe entscheidet die Lage.
  const r4 = mergeHits([], [m("Irgendwas", 47.5, 13.1, { region: "" }), m("Grenzort", 47.63, 12.9, { region: "" })], []);
  // Review 11.12.2026: Nachbarn in der Altstadt bleiben zwei Einträge.
  const r6 = mergeHits([g("Café Tomaselli", 47.79985, 13.04435), g("Café Fürst", 47.79995, 13.0447)], [], []);
  expect("zwei Google-Cafés 30 m auseinander bleiben getrennt", r6.length === 2);
  const r7 = mergeHits([g("Café Tomaselli", 47.79985, 13.04435)], [m("Juwelier Koppenwallner", 47.79988, 13.0446)], []);
  expect("Nachbar ohne Namensbezug (Mapbox, 20 m+) bleibt getrennt", r7.length === 2, String(r7.length));
  const r5 = mergeHits([], [m("Lammeröfen", 47.573, 13.318, { region: "Hallein District" })], []);
  expect("Bezirk statt Land (Mapbox): trotzdem Salzburg", r5[0]?.inSalzburg === true);
  expect("ohne Region: Lage im Land zählt", r4.find((c) => c.name === "Irgendwas")?.inSalzburg === true);
}

console.log("4. Doppelte Spots werden erkannt");
{
  const spots: ExistingSpot[] = [
    { id: "1", slug: "landgasthof-lammerklause", title: "Landgasthof Lammerklause", lat: 47.585, lng: 13.29, googlePlaceId: "ChIJabcdefghij" },
    { id: "2", slug: "gipfelbahn-fulseck", title: "Gipfelbahn Fulseck", lat: 47.2, lng: 13.25, googlePlaceId: null },
  ];
  expect("gleiche Google-ID", findExisting({ name: "Ganz anders", lat: 0, lng: 0, googlePlaceId: "ChIJabcdefghij" }, spots)?.id === "1");
  expect("gleicher Ort, ähnlicher Name", findExisting({ name: "LANDGASTHOF LAMMERKLAUSE", lat: 47.5855, lng: 13.2905, googlePlaceId: null }, spots)?.id === "1");
  expect("Talstation 3 km weg ist kein Doppel", findExisting({ name: "Gipfelbahn Fulseck", lat: 47.225, lng: 13.25, googlePlaceId: null }, spots) === null);
  const dom: ExistingSpot[] = [{ id: "3", slug: "salzburger-dom", title: "Salzburger Dom", lat: 47.7979, lng: 13.0474, googlePlaceId: null }];
  expect("Salzburg Museum ist nicht der Salzburger Dom (120 m)", findExisting({ name: "Salzburg Museum", lat: 47.7986, lng: 13.0461, googlePlaceId: null }, dom) === null);
  expect("Lokal 30 m neben einem Spot ohne Namensbezug ist kein Doppel", findExisting({ name: "Café Fürst", lat: 47.79815, lng: 13.0476, googlePlaceId: null }, dom) === null);
  expect("Suche nach Namen findet den Spot", existingByName("lammerklause", spots)[0]?.id === "1");
  expect("kurze Suche findet nichts", existingByName("la", spots).length === 0);
}

console.log("5. Öffnungszeiten");
{
  const day = (open: string, close: string) => ({ closed: false, ranges: [{ open, close }] });
  const allDay = Array.from({ length: 7 }, () => day("00:00", "24:00"));
  const normal = Array.from({ length: 7 }, () => day("09:00", "17:00"));
  const closed = Array.from({ length: 7 }, () => ({ closed: true, ranges: [] }));
  expect("rund um die Uhr zählt nicht als Zeiten", !weekHasRealHours(allDay));
  expect("normale Zeiten zählen", weekHasRealHours(normal));
  expect("ganze Woche zu zählt nicht", !weekHasRealHours(closed));
  expect("ohne Zeiten", !weekHasRealHours(null));
  expect("Lokal: Zeiten sinnvoll", hoursMakeSense("food", "Café"));
  expect("Bergbahn: Zeiten sinnvoll", hoursMakeSense("activity", "Bergbahn"));
  expect("Wasserfall: keine Zeiten, auch wenn Google welche hat", !hoursMakeSense("activity", "Wasserfall"));
  expect("Aussichtspunkt: keine Zeiten", !hoursMakeSense("activity", "Aussichtspunkt"));
}

console.log("6. „Was ist es?“ deckt jede Unterkategorie ab");
{
  const all = Object.values(facts.SUBTYPE_GROUPS as Record<string, string[]>).flat();
  const covered = new Set(SPOT_KINDS.flatMap((k) => subtypesForKind(k.key)));
  const missing = all.filter((s) => !covered.has(s));
  expect("keine Unterkategorie ohne Kachel", missing.length === 0, missing.join(", "));
  expect("Essen hat nur Food-Unterkategorien", subtypesForKind("food").every((s) =>
    Object.entries(facts.SUBTYPE_GROUPS as Record<string, string[]>).some(([g, l]) => g.startsWith("Food:") && l.includes(s))));
  expect("Bergbahn gehört zu Aktiv", kindForSubtype("Bergbahn", "activity") === "active");
  expect("Klamm gehört zu Wasser", kindForSubtype("Klamm", "activity") === "water");
}

console.log("7. Vorschläge aus dem Bestand");
{
  const row = (subtype: string, p: Partial<StockRow> = {}): StockRow => ({
    type: "activity", subtype, emoji: "", seasons: ["summer"], priceLevel: "", access: "", pushTraits: [],
    duration: "", isRoute: false, ...p,
  });
  const stock: StockRow[] = [
    row("Klamm", { emoji: "🏞️", priceLevel: "€", access: "auto", isRoute: true }),
    row("Klamm", { emoji: "🏞️", priceLevel: "€", access: "beides", isRoute: true }),
    row("Klamm", { emoji: "💧", priceLevel: "€", access: "beides", duration: "2 Std" }),
    row("Aussichtspunkt", { isRoute: true }),
    row("Aussichtspunkt", {}),
    row("Aussichtspunkt", {}),
    row("Therme", { duration: "3 Std", pushTraits: ["drinnen"] }),
    row("Therme", { duration: "3 Std", pushTraits: ["drinnen"] }),
    row("Skigebiet", { seasons: ["winter"] }),
  ];
  const k = stockHints(stock, "activity", "Klamm");
  expect("häufigstes Emoji", k.emoji === "🏞️");
  expect("Preis nach Mehrheit", k.priceLevel === "€");
  expect("Zugang nach Mehrheit (2 von 3)", k.access === "beides");
  const t = stockHints(stock, "activity", "Therme");
  expect("Therme: Dauer und Merkmal aus dem Bestand", t.duration === "3 Std" && t.pushTraits.join() === "drinnen");
  expect("Unterkategorie ohne Vorbild: nichts raten", stockHints(stock, "activity", "Höhle").priceLevel === "");
  expect("Klamm meist als Route -> Route vorschlagen", suggestMode(stock, "water", "Klamm") === "route");
  expect("Aussichtspunkt meist Punkt -> Punkt, auch am Stadtberg", suggestMode(stock, "view", "Aussichtspunkt") === "point");
  expect("Wandern ohne Vorbild -> Route", suggestMode(stock, "hike", "Themenweg") === "route");
  expect("Lokal ist immer ein Punkt", suggestMode(stock, "food", "Café") === "point");
  expect("Rodelbahn ohne Vorbild -> Winter", suggestSeasons(stock, "activity", "Rodelbahn").join() === "winter");
  expect("Skigebiet mit einem Vorbild reicht nicht, aber Winter-Gruppe", suggestSeasons(stock, "activity", "Skigebiet").join() === "winter");
  expect("Beste Zeit Sommer = Frühling bis Herbst", bestSeasonFor("activity", "Klamm", ["summer"]) === "Frühling bis Herbst");
  expect("Beste Zeit Baden = Sommer", bestSeasonFor("activity", "Badeplatz", ["summer"]) === "Sommer");
  expect("Beste Zeit beides = Ganzjährig", bestSeasonFor("activity", "Therme", ["summer", "winter"]) === "Ganzjährig");
  expect("Lokal ohne Beste Zeit", bestSeasonFor("food", "Café", ["summer"]) === "");
}

console.log("8. Karussells nach den Regeln des Bestands");
{
  const keys = (c: Parameters<typeof carouselKeys>[0]) => carouselKeys(c).map((k) => k.key + (k.season === "winter" ? "/w" : "")).sort().join("+");
  const base = { type: "activity" as const, seasons: ["summer" as const], area: "Kaprun", isRoute: false, difficulty: "leicht" };
  expect("Klamm -> Klammen", keys({ ...base, subtype: "Klamm" }) === "gorges");
  expect("Klamm als Route -> Klammen + leichte Wanderung", keys({ ...base, subtype: "Klamm", isRoute: true }) === "gorges+hike-ez");
  expect("Bergtour mittel -> anspruchsvoll", keys({ ...base, subtype: "Bergtour", isRoute: true, difficulty: "mittel" }) === "hike-hard");
  expect("Wanderung mittel -> leicht", keys({ ...base, subtype: "Wanderung", isRoute: true, difficulty: "mittel" }) === "hike-ez");
  expect("Stadtberg -> Stadt & Hausberge statt Wanderung", keys({ ...base, subtype: "Wanderung", isRoute: true, area: "Gaisberg" }) === "hills");
  expect("Bergsee-Route ist keine Wanderung", keys({ ...base, subtype: "Bergsee", isRoute: true }) === "lakes");
  expect("Aussichtspunkt am Land: kein Karussell erfunden", keys({ ...base, subtype: "Aussichtspunkt" }) === "");
  expect("Skigebiet -> Action & Bahnen", keys({ ...base, subtype: "Skigebiet", seasons: ["winter"] }) === "action/w");
  expect("Winterwanderung -> Aussicht & Erholung", keys({ ...base, subtype: "Winterwanderung", seasons: ["winter"] }) === "view/w");
  const food = { ...base, type: "food" as const, seasons: ["summer" as const, "winter" as const] };
  expect("Café ganzjährig -> nur Food Sommer", keys({ ...food, subtype: "Café" }) === "food");
  expect("Almhütte ganzjährig -> Food Sommer + Skihütten", keys({ ...food, subtype: "Almhütte" }) === "food+food/w");
  expect("reines Winterlokal -> Skihütten", keys({ ...food, subtype: "Café", seasons: ["winter"] }) === "food/w");
}

console.log("9. Gegend");
{
  expect("Sankt Gilgen -> St. Gilgen", normalizeArea("Sankt Gilgen") === "St. Gilgen", normalizeArea("Sankt Gilgen"));
  expect("Goldegg -> Goldegg im Pongau", normalizeArea("Goldegg") === "Goldegg im Pongau", normalizeArea("Goldegg"));
  expect("bekannte Gemeinde bleibt", normalizeArea("Bad Gastein") === "Bad Gastein");
  expect("Grenzort bleibt stehen", normalizeArea("Berchtesgaden") === "Berchtesgaden");
  const a = { type: "activity" as const, neighbourArea: "", isCity: true, district: "Nonntal", locality: "Salzburg" };
  expect("Stadt: Stadtteil für Aktivitäten", suggestArea(a) === "Nonntal");
  expect("Stadt: Lokale bleiben Stadt Salzburg", suggestArea({ ...a, type: "food" }) === "Stadt Salzburg");
  expect("OSM: Gemeindegrenze heißt city_block, ihr Name zählt",
    localityFromOsm({ addresstype: "city_block", name: "Bad Gastein", address: { city_block: "Bad Gastein", state: "Salzburg" } }) === "Bad Gastein");
  expect("OSM: Stadt", localityFromOsm({ addresstype: "city", name: "Salzburg", address: { city: "Salzburg" } }) === "Salzburg");
  expect("OSM: Bundesland ist keine Gemeinde", localityFromOsm({ addresstype: "state", name: "Salzburg", address: { state: "Salzburg" } }) === "");
  expect("Nachbar-Spot gewinnt", suggestArea({ ...a, neighbourArea: "Mönchsberg" }) === "Mönchsberg");
}

console.log("10. Route: Rückweg");
{
  const out: [number, number][] = [[13, 47], [13.01, 47.01], [13.02, 47.02]];
  expect("gleicher Weg zurück hängt den Hinweg umgekehrt an",
    JSON.stringify(routePointsFor(out, "back", false)) === JSON.stringify([...out, [13.01, 47.01], [13, 47]]));
  expect("Runde schließt zum Start", JSON.stringify(routePointsFor(out, "loop", false).at(-1)) === JSON.stringify([13, 47]));
  expect("endet woanders bleibt", routePointsFor(out, "oneway", false).length === 3);
  expect("schon geschlossen: nichts anhängen", routePointsFor(out, "back", true).length === 3);
}

console.log("11. OpenStreetMap: Hütten, Wasser, See, Stadtteil");
{
  // Route von West nach Ost auf 47,5°, 1 km lang.
  const line: [number, number][] = [[13.0, 47.5], [13.0133, 47.5]];
  const data = {
    huts: [
      [47.5003, 13.005, "staffed", "Nahe Alm"], // gut 30 m neben dem Weg
      [47.503, 13.005, "staffed", "Ferne Alm"], // über 300 m daneben
    ] as [number, number, string, string][],
    water: [[47.5, 13.0128, "fountain", ""]] as [number, number, string, string][],
  };
  const p = poisAlongRoute(data, line);
  expect("Hütte neben dem Weg ja, weit daneben nein", p.filter((x) => x.kind === "hut").map((x) => x.name).join() === "Nahe Alm");
  expect("Reihenfolge entlang der Route", p.map((x) => x.kind).join() === "hut,water");
  const back: [number, number][] = [...line, [13.0, 47.5]];
  expect("Hin und retour: Hütte nur einmal", poisAlongRoute(data, back).filter((x) => x.kind === "hut").length === 1);
  const square: [number, number][][] = [[[47.5, 13.0], [47.5, 13.01], [47.51, 13.01], [47.51, 13.0], [47.5, 13.0]]];
  expect("Punkt im See", lakeNear([["Testsee", square]], [{ lat: 47.505, lng: 13.005 }]) === "Testsee");
  expect("Punkt am Ufer (50 m)", lakeNear([["Testsee", square]], [{ lat: 47.5105, lng: 13.005 }]) === "Testsee");
  expect("Punkt weit weg", lakeNear([["Testsee", square]], [{ lat: 47.52, lng: 13.005 }]) === "");
  expect("Stadtteil per Fläche", districtAt([["Altstadt", square]], 47.505, 13.005) === "Altstadt");

  const osm = JSON.parse(fs.readFileSync("src/data/osm-pois.json", "utf8")) as OsmData;
  // Der Namensfilter für Lokale („…alm", „Hütte") nahm früher auch „Bella Palma" und „Palmera".
  expect("Auszug: Pizzeria ist keine Hütte", !osm.huts.some((h) => /bella palma|palmera/i.test(h[3])));
  expect("Auszug: Hütten, Wasser, Seen und Stadtteile da",
    osm.huts.length > 1000 && osm.water.length > 1000 && osm.lakes.length > 500 && osm.districts.length >= 20);
  expect("Auszug: Festung liegt in der Altstadt", districtAt(osm.districts, 47.7949, 13.0475) === "Altstadt",
    districtAt(osm.districts, 47.7949, 13.0475));
  // Spot „Fuschlsee Steg" (Hof bei Salzburg)
  expect("Auszug: Steg am Fuschlsee", lakeNear(osm.lakes, [{ lat: 47.8138, lng: 13.2446 }]) === "Fuschlsee",
    lakeNear(osm.lakes, [{ lat: 47.8138, lng: 13.2446 }]));
}

console.log("12. Schritt-Ablauf");
{
  const base = (p: Partial<W>): W => ({ ...blank(), ...p });
  const out: [number, number][] = [[13, 47], [13.01, 47.01]];
  const draft = { type: "activity" as const, title: "X", titleOptions: [], subtype: "", googleHours: false, googlePlaceId: "", locality: "", address: "", aiNotes: "" };
  const seq = (p: Partial<W>) => sequence(base(p)).join(",");
  expect("Lokal: keine Frage nach Punkt/Route, Anreise, Dauer",
    !/mode|access|time|shape|pois/.test(seq({ kind: "food" })), seq({ kind: "food" }));
  expect("Punkt-Aktivität fragt die Verweildauer", seq({ kind: "view", mode: "point" }).includes("time"));
  expect("Route fragt Rückweg und Hütten, keine Verweildauer",
    /shape,pois/.test(seq({ kind: "hike", mode: "route", outPoints: out })) && !seq({ kind: "hike", mode: "route" }).includes("time"));
  const loop: [number, number][] = [[13, 47], [13.02, 47.01], [13.0001, 47.0001]];
  expect("gezeichnete Runde: keine Rückweg-Frage", !seq({ kind: "hike", mode: "route", outPoints: loop }).includes("shape"));
  expect("eigener Parkplatz fragt die Karte", seq({ kind: "view", mode: "point", parking: "own" }).includes("parkmap"));
  expect("Öffnungszeiten nur mit Google-Zeiten und passendem Typ",
    seq({ kind: "food", subtype: "Café", draft: { ...draft, googleHours: true, googlePlaceId: "abc" } }).includes("hours") &&
    !seq({ kind: "view", mode: "point", subtype: "Aussichtspunkt", draft: { ...draft, googleHours: true, googlePlaceId: "abc" } }).includes("hours"));

  const full = base({
    kind: "view", draft, title: "Gaisberg", mode: "point", pin: { lat: 47.8, lng: 13.1 }, subtype: "Aussichtspunkt",
    seasons: ["summer"], stay: "1 Std", fame: "Bekannt", access: "auto", price: "", parking: "spot", images: ["a"], isPro: false,
  });
  expect("alles beantwortet: nichts offen", firstOpen(full) === null, String(firstOpen(full)));
  expect("Weiter geht der Reihe nach", nextStep({ ...full, step: "mode" }).step === "place");
  // Vom Prüfen aus auf Route umstellen: Es fehlen Zeichnung, Rückweg usw. Weiter führt dorthin, nicht zurück zum Prüfen.
  const edited = nextStep({ ...full, step: "mode", editing: true, mode: "route" });
  expect("Bearbeiten mit neuer offener Frage führt zu ihr", edited.step === "place" && edited.editing, edited.step);
  const back = nextStep({ ...full, step: "fame", editing: true });
  expect("Bearbeiten ohne Offenes führt zurück zum Prüfen", back.step === "check" && !back.editing);
  expect("Zurück beim Bearbeiten = zum Prüfen", prevStep({ ...full, step: "price", editing: true }).step === "check");
  expect("Zurück vom Namen = Art", prevStep({ ...full, step: "name" }).step === "kind");
}

console.log("13. Slug");
expect("Akzente werden zum Grundbuchstaben", slugify("Café Bazar") === "cafe-bazar", slugify("Café Bazar"));
expect("Umlaute bleiben ae/oe/ue/ss", slugify("Hallstätter Straße") === "hallstaetter-strasse");
expect("zerlegtes ä wird ae", slugify("Hallsta\u0308tt") === "hallstaett", slugify("Hallsta\u0308tt"));
expect("gültiger Slug bleibt gleich", slugify("cafe-bazar") === "cafe-bazar");

console.log("14. Keine fremden Koordinaten im Browser");
{
  const google: RawHit[] = [{ source: "google", name: "Café Bazar", lat: 47.8019, lng: 13.0438, address: "Schwarzstraße 3, 5020 Salzburg", region: "Salzburg", locality: "Salzburg", googlePlaceId: "ChIJabcdefghijk" }];
  const choice = mergeHits(google, [], []).map(toPlaceChoice)[0];
  expect("Treffer ohne lat/lng", !!choice && !("lat" in choice) && !("lng" in choice), JSON.stringify(choice));
  const mb: RawHit[] = [{ source: "mapbox", name: "Gaisberg Zistelalm", lat: 47.7945, lng: 13.1150, address: "5026 Salzburg, Österreich", region: "Salzburg", locality: "Salzburg" }];
  const only = mergeHits([], mb, []).map(toPlaceChoice)[0];
  expect("Mapbox-Treffer: Schlüssel ohne Lage", !!only && !/\d+\.\d{3}/.test(only.key) && !("lat" in only), only?.key);
  expect("Hausnummer erkannt", hasHouseNumber("Schwarzstraße 3, 5020 Salzburg") && hasHouseNumber("Gaisberg 16a, 5026 Salzburg"));
  expect("Ohne Hausnummer kein Pin aus der Adresse", !hasHouseNumber("5026 Salzburg, Österreich") && !hasHouseNumber("Gaisbergstraße, Salzburg"));
  expect("Text und Place-ID bleiben", choice?.address === "Schwarzstraße 3, 5020 Salzburg" && choice?.googlePlaceId === "ChIJabcdefghijk");
}

console.log(failed ? `\n${failed} Prüfung(en) fehlgeschlagen.` : "\nAlles grün.");
process.exit(failed ? 1 : 0);
