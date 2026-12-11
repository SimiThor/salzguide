import facts from "./facts-i18n.json" with { type: "json" };

// Vorschläge für „Neuer Spot" Schritt für Schritt (Anton 11.12.2026). Reine Funktionen ohne
// Datenbank, damit das Prüfskript (scripts/spot-create-check.ts) sie am Bestand messen kann.
// Gemessen an 107 Spots (memory: spot-anlegen-analyse.md):
//   Karussells nach Regeln 80/107 exakt (ohne die kuratierten favs/sights), Preis 90 %,
//   Zugang 67 %, Emoji 76 %, Mitteilungs-Merkmale 74 %, Route oder Punkt je Unterkategorie.

export type Season = "summer" | "winter";

/** Was das Prüfen am Bestand braucht: eine Zeile je Spot. */
export type StockRow = {
  type: "activity" | "food";
  subtype: string;
  emoji: string;
  seasons: string[];
  priceLevel: string;
  access: string;
  pushTraits: string[];
  duration: string;
  isRoute: boolean;
};

const GROUPS = facts.SUBTYPE_GROUPS as Record<string, string[]>;
const CITY_AREAS = new Set((facts.AREA_GROUPS as Record<string, string[]>)["Stadt Salzburg"]);

/** Ab so vielen Vorbildern derselben Unterkategorie gilt ein Vorschlag. */
const MIN_BASIS = 2;

function same(stock: StockRow[], type: StockRow["type"], subtype: string) {
  return stock.filter((s) => s.type === type && s.subtype === subtype);
}

/** Häufigster Wert, wenn es genug Vorbilder gibt und er mindestens die Hälfte stellt. */
function majority(values: string[], minShare = 0.5): string {
  const vals = values.filter((v) => v !== "");
  if (vals.length < MIN_BASIS) return "";
  const n = new Map<string, number>();
  for (const v of vals) n.set(v, (n.get(v) ?? 0) + 1);
  let best = "";
  let bestN = 0;
  for (const [v, c] of n) if (c > bestN) [best, bestN] = [v, c];
  return bestN / vals.length >= minShare ? best : "";
}

// ── Route: Rückweg ─────────────────────────────────────────────────────────────────────────

export type RouteShape = "loop" | "back" | "oneway";

/**
 * Die Punkte, die gesnappt und gespeichert werden. Gezeichnet wird nur der Hinweg; „gleicher Weg
 * zurück" hängt ihn umgekehrt an (wie „Hin & zurück" im Formular), „Runde" schließt zum Start.
 * Endet die Zeichnung schon am Start, ist es eine Runde, egal was gewählt war.
 */
export function routePointsFor(out: [number, number][], shape: RouteShape | null, closed: boolean): [number, number][] {
  if (out.length < 2 || closed) return out;
  if (shape === "back") return [...out, ...out.slice(0, -1).reverse()];
  if (shape === "loop") return [...out, out[0]];
  return out;
}

// ── Route oder Punkt ───────────────────────────────────────────────────────────────────────

/**
 * Route oder Punkt hängt nicht an der Art: Aussichtspunkte und Klammen gibt es als beides,
 * eine Winterwanderung als Punkt (Kaiser-Wilhelm-Promenade). Darum ein Vorschlag aus dem
 * Bestand derselben Unterkategorie, sonst Wandern = Route, alles andere = Punkt.
 */
export function suggestMode(stock: StockRow[], kind: string, subtype: string): "route" | "point" {
  if (kind === "food") return "point";
  const rows = subtype ? same(stock, "activity", subtype) : [];
  if (rows.length >= MIN_BASIS) return rows.filter((r) => r.isRoute).length / rows.length >= 0.5 ? "route" : "point";
  return kind === "hike" ? "route" : "point";
}

// ── Saison ─────────────────────────────────────────────────────────────────────────────────

const WINTER_SUBTYPES = new Set(GROUPS["Winter"] ?? []);

export function suggestSeasons(stock: StockRow[], type: StockRow["type"], subtype: string): Season[] {
  const m = majority(same(stock, type, subtype).map((r) => [...r.seasons].sort().join("+")));
  if (m) {
    const s = m.split("+").filter((x): x is Season => x === "summer" || x === "winter");
    if (s.length) return s;
  }
  return WINTER_SUBTYPES.has(subtype) ? ["winter"] : ["summer"];
}

/** Zum Baden: Hier heißt Sommer wirklich Sommer, nicht „Frühling bis Herbst". */
const BATHING = new Set(["Badeplatz", "See & Baden", "Freibad"]);

/** „Beste Zeit" folgt der Saison (36 von 40 Sommer-Spots: „Frühling bis Herbst"). */
export function bestSeasonFor(type: StockRow["type"], subtype: string, seasons: Season[]): string {
  if (type === "food" || !seasons.length) return "";
  if (seasons.includes("summer") && seasons.includes("winter")) return "Ganzjährig";
  if (seasons.includes("winter")) return "Winter";
  return BATHING.has(subtype) ? "Sommer" : "Frühling bis Herbst";
}

// ── Mehrheit aus dem Bestand ───────────────────────────────────────────────────────────────

export type StockHints = {
  emoji: string;
  priceLevel: string;
  access: string;
  pushTraits: string[];
  /** Verweildauer bei Punkt-Aktivitäten (Therme 3 Std, Museum 2 Std). Routen rechnen selbst. */
  duration: string;
  /** Wie viele Spots dieser Unterkategorie es schon gibt. */
  basis: number;
};

export function stockHints(stock: StockRow[], type: StockRow["type"], subtype: string): StockHints {
  const rows = subtype ? same(stock, type, subtype) : [];
  const push = majority(rows.map((r) => [...r.pushTraits].sort().join("+") || "-"));
  return {
    emoji: majority(rows.map((r) => r.emoji), 0),
    priceLevel: majority(rows.map((r) => r.priceLevel)),
    access: type === "food" ? "" : majority(rows.map((r) => r.access)),
    pushTraits: push && push !== "-" ? push.split("+") : [],
    duration: type === "food" ? "" : majority(rows.filter((r) => !r.isRoute).map((r) => r.duration), 0),
    basis: rows.length,
  };
}

/** Verweildauer für Punkte: wie im Bestand geschrieben („1 Std 30 min"). */
export const POINT_DURATIONS: { value: string; label: string }[] = [
  { value: "30 min", label: "Eine halbe Stunde" },
  { value: "1 Std", label: "Eine Stunde" },
  { value: "2 Std", label: "Zwei Stunden" },
  { value: "3 Std", label: "Drei Stunden" },
  { value: "4 Std", label: "Halber Tag" },
  { value: "6 Std", label: "Ganzer Tag" },
];

// ── Karussells ─────────────────────────────────────────────────────────────────────────────

export type CarouselInput = {
  type: StockRow["type"];
  subtype: string;
  seasons: Season[];
  area: string;
  isRoute: boolean;
  difficulty: string;
};

const MOUNTAIN_FOOD = new Set(["Almhütte", "Berghütte", "Gipfelrestaurant"]);
const NOT_A_HIKE = new Set(["Panoramastraße", "Bergsee", "See & Baden", "Badeplatz"]);
const WINTER_ACTION = new Set(["Skigebiet", "Bergbahn", "Action & Fun"]);

/**
 * Karussells (Schlüssel + Saison) nach den Regeln, nach denen der Bestand gepflegt ist.
 * „Community-Favoriten" und „Aussicht & Kultur" sind kuratiert und kommen nie automatisch.
 */
export function carouselKeys(c: CarouselInput): { key: string; season: Season }[] {
  const out: { key: string; season: Season }[] = [];
  const S = c.seasons.includes("summer");
  const W = c.seasons.includes("winter");
  if (c.type === "food") {
    if (S) out.push({ key: "food", season: "summer" });
    // Im Winter-Karussell nur, was im Winter wirklich zählt: Lokale am Berg, oder reine Winterbetriebe.
    if (W && (!S || MOUNTAIN_FOOD.has(c.subtype))) out.push({ key: "food", season: "winter" });
    return out;
  }
  if (S) {
    if (c.subtype === "Klamm" || c.subtype === "Wasserfall") out.push({ key: "gorges", season: "summer" });
    if (c.subtype === "Panoramastraße") out.push({ key: "roads", season: "summer" });
    if (["Bergsee", "See & Baden", "Badeplatz", "Schifffahrt"].includes(c.subtype))
      out.push({ key: "lakes", season: "summer" });
    if (CITY_AREAS.has(c.area)) out.push({ key: "hills", season: "summer" });
    else if (c.isRoute && !NOT_A_HIKE.has(c.subtype)) {
      const hard =
        c.difficulty === "schwer" ||
        (c.difficulty === "mittel" && (c.subtype === "Bergwanderung" || c.subtype === "Bergtour"));
      out.push({ key: hard ? "hike-hard" : "hike-ez", season: "summer" });
    }
  }
  if (W) out.push({ key: WINTER_ACTION.has(c.subtype) ? "action" : "view", season: "winter" });
  return out;
}

export function carouselIds(
  c: CarouselInput,
  categories: { id: string; key: string; season: string }[],
): string[] {
  return carouselKeys(c)
    .map((k) => categories.find((x) => x.key === k.key && x.season === k.season)?.id)
    .filter((x): x is string => !!x);
}

// ── Gegend ─────────────────────────────────────────────────────────────────────────────────

/** Alle Gegenden und Gemeinden, die SalzGuide kennt (Gegend-Liste und Übersetzungen). */
export const AREA_KNOWN = [
  ...new Set([
    ...Object.keys(facts.AREA),
    ...Object.keys(facts.AREA_NAMES),
    ...Object.values(facts.AREA_GROUPS as Record<string, string[]>).flat(),
  ]),
];

export type OsmReverse = { addresstype?: string; name?: string; address?: Record<string, string> } | null | undefined;

/**
 * Gemeinde aus Nominatims umgekehrter Suche (Stufe 10). Die Antwort IST dort meist die Gemeinde:
 * ihr `name`, mit addresstype city, town, village oder city_block (so heißen die Salzburger
 * Gemeindegrenzen). Sonst aus der Adresse. Gemessen an 102 Spots mit Gegend: 85 richtig, so viele
 * wie vorher mit Mapbox; nur aus der Adresse gelesen waren es 79 (Bad Gastein fehlte).
 */
export function localityFromOsm(j: OsmReverse): string {
  if (!j) return "";
  if (["city_block", "municipality", "city", "town", "village"].includes(j.addresstype ?? "") && j.name) return j.name.trim();
  const a = j.address ?? {};
  return (a.city || a.town || a.village || a.municipality || "").trim();
}

/**
 * Gegend aus der Gemeinde (OpenStreetMap): „Sankt" wie bei uns als „St.", und ein Name aus
 * unserer Liste, der mit der Gemeinde beginnt, gewinnt („Goldegg" → „Goldegg im Pongau").
 * Unbekannt bleibt die Gemeinde stehen (Grenzgebiet: „Berchtesgaden").
 */
export function normalizeArea(locality: string): string {
  const l = locality.trim().replace(/^Sankt\s+/i, "St. ");
  if (!l) return "";
  const lower = l.toLowerCase();
  const exact = AREA_KNOWN.find((a) => a.toLowerCase() === lower);
  if (exact) return exact;
  const prefix = AREA_KNOWN.filter((a) => a.toLowerCase().startsWith(`${lower} `));
  return prefix.length === 1 ? prefix[0] : l;
}

/**
 * Vorschlag für die Gegend. Reihenfolge, gemessen an 102 Spots mit Gegend (85 richtig, vorher 69):
 *   1. ein Spot derselben Art bis 1,5 km daneben: dessen Gegend (so bleibt der Bestand einheitlich),
 *   2. in der Stadt Salzburg: der Stadtteil (Aktivitäten) bzw. „Stadt Salzburg" (Lokale),
 *   3. sonst die Gemeinde aus OpenStreetMap.
 */
export function suggestArea(a: {
  type: StockRow["type"];
  neighbourArea: string;
  isCity: boolean;
  district: string;
  locality: string;
}): string {
  if (a.neighbourArea) return a.neighbourArea;
  if (a.isCity) return a.type === "activity" && a.district ? a.district : "Stadt Salzburg";
  return normalizeArea(a.locality);
}
