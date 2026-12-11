// Neuer Spot in drei Schritten (Admin): „Was ist es?", Ort finden, Prüfen. Hier steht nur die
// reine Logik ohne Netz und ohne Datenbank, damit sie sich mit echten Fällen prüfen lässt
// (scripts/spot-create-check.ts). Die Abrufe bei Google und Mapbox stehen in place-search.ts,
// die Server-Aktionen in spot-create-actions.ts.
//
// Gelernt an allen 107 Spots (10.12.2026, Gedächtnis spot-anlegen-analyse):
//   · Google findet Orte besser als Mapbox, oft unter anderem Namen („Garstenauer Kugel" für
//     die Panoramakugel). Zusammengeführt wird darum nach LAGE und Namensähnlichkeit.
//   · Namensvettern weit weg (Ichi go Ichi e in Wien): gesucht wird im Land Salzburg samt
//     Grenzgebiet, ein eigener Knopf sucht weiter weg.
//   · Die Unterkategorie ist Absicht (Gaisberg: Aussichtspunkt oder Bergwanderung), darum
//     fragt der Ablauf zuerst „Was ist es?" und die KI schlägt nur innerhalb davon vor.
//   · Öffnungszeiten nur bei Typen, bei denen wir sie zeigen; „rund um die Uhr" zählt nicht.

import facts from "./facts-i18n.json" with { type: "json" };
import { AREA_KNOWN } from "./spot-create-rules";
import type { OpeningWeek } from "./opening-hours";
// Landesgrenze Salzburg, vereinfacht (267 Punkte, 3 Nachkommastellen ≈ 100 m), aus
// OpenStreetMap (Relation 86539, © OpenStreetMap-Mitwirkende, ODbL), geholt am 11.12.2026.
import border from "./salzburg-border.json" with { type: "json" };

// ── Suchgebiet ─────────────────────────────────────────────────────────────────────────────

/** Land Salzburg (Rechteck um die Landesgrenze). Treffer darin stehen immer oben. */
export const SALZBURG_BOX = { south: 46.94, west: 12.07, north: 48.05, east: 14.0 } as const;

/**
 * Suchgebiet: Land Salzburg plus rund 30 km Grenzgebiet in jede Richtung. Damit kommen
 * Berchtesgadener Land, Chiemgau-Rand, Kitzbühel und Zillertal-Rand, Salzkammergut (OÖ),
 * Dachstein und Ennstal (Steiermark), Osttirol und Oberkärnten mit, Wien oder das Burgenland
 * nicht. Ein Rechteck, weil Google bei der Textsuche nur Rechtecke als feste Grenze annimmt.
 */
export const SEARCH_BOX = { south: 46.67, west: 11.68, north: 48.31, east: 14.4 } as const;

/** Mittelpunkt für die Rangfolge (Mapbox „proximity"): Mitte des Landes, nicht die Stadt. */
export const SEARCH_CENTER = { lat: 47.45, lng: 13.05 } as const;

/** Länder, die das Suchgebiet berührt (ISO, klein, für Mapbox). */
export const SEARCH_COUNTRIES = ["at", "de", "it"] as const;

export type Box = { south: number; west: number; north: number; east: number };

export function inBox(lat: number, lng: number, b: Box): boolean {
  return lat >= b.south && lat <= b.north && lng >= b.west && lng <= b.east;
}

/** Grenzgebiet: so weit darf ein Treffer vom Land Salzburg weg sein. */
export const BORDER_KM = 30;

const RING = border as [number, number][]; // [lng, lat]

/** Liegt der Punkt im Land Salzburg (echte Grenze, nicht das Rechteck)? */
export function inSalzburg(lat: number, lng: number): boolean {
  if (!inBox(lat, lng, SALZBURG_BOX)) return false;
  let inside = false;
  for (let i = 0, j = RING.length - 1; i < RING.length; j = i++) {
    const [xi, yi] = RING[i];
    const [xj, yj] = RING[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Abstand in km zur Landesgrenze (0 = im Land). */
export function kmFromSalzburg(lat: number, lng: number): number {
  if (inSalzburg(lat, lng)) return 0;
  // Ebene Näherung um den Punkt (Meter): auf 30 km genau genug.
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  const ky = 110.57;
  let best = Infinity;
  for (let i = 0, j = RING.length - 1; i < RING.length; j = i++) {
    const ax = (RING[j][0] - lng) * kx, ay = (RING[j][1] - lat) * ky;
    const bx = (RING[i][0] - lng) * kx, by = (RING[i][1] - lat) * ky;
    const dx = bx - ax, dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/**
 * Im Suchgebiet: im Land oder höchstens BORDER_KM davon weg. Das Rechteck SEARCH_BOX ist nur
 * die grobe Grenze für die Dienste; Rosenheim liegt darin, ist aber 45 km vom Land weg.
 */
export function inSearchArea(lat: number, lng: number): boolean {
  return inBox(lat, lng, SEARCH_BOX) && kmFromSalzburg(lat, lng) <= BORDER_KM;
}

// ── Abstand und Namen ──────────────────────────────────────────────────────────────────────

export function distanceM(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371e3;
  const r = Math.PI / 180;
  const x = (bLng - aLng) * r * Math.cos(((aLat + bLat) / 2) * r);
  const y = (bLat - aLat) * r;
  return Math.hypot(x, y) * R;
}

// Wörter, die nichts über den Ort sagen (Rechtsform, Füllwörter). Ortsnamen wie „Salzburg"
// bleiben drin: „East Salzburg" heißt so.
const STOP = new Set([
  "gmbh", "kg", "og", "eu", "e", "u", "co", "ag", "mbh", "und", "the", "der", "die", "das",
  "am", "im", "an", "bei", "zum", "zur", "von", "beim", "in", "auf", "a", "s",
]);

const GENERIC = new Set([
  "gasthof", "landgasthof", "gasthaus", "wirtshaus", "restaurant", "ristorante", "cafe", "kaffee",
  "konditorei", "bakerei", "backerei", "hotel", "alm", "almhutte", "hutte", "berghutte", "bar",
  "pizzeria", "bistro", "imbiss", "see", "parkplatz", "bergbahn", "bahn", "talstation",
  "bergstation", "gipfel", "aussichtsplattform", "aussichtspunkt", "wasserfall", "klamm",
  "schloss", "burg", "kirche", "museum", "park", "badeplatz", "strandbad", "therme",
  "wasserfalle", "seen", "hutten", "stube", "keller", "brau", "wirt", "post",
]);

// Ortsnamen sagen, WO etwas liegt, nicht WAS es ist: „Salzburg Museum" und „Salzburger Dom"
// sind zwei Orte. Sie zählen darum wie Gattungswörter (Review 11.12.2026).
let placeTokens: Set<string> | null = null;
function isPlaceToken(t: string): boolean {
  placeTokens ??= new Set(AREA_KNOWN.flatMap((a) => nameTokens(a)).filter((x) => x.length >= 3));
  return placeTokens.has(t);
}

export function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 0 && !STOP.has(t));
}

/** Die eigenen Wörter eines Namens, ohne Gattung: „Hotel Restaurant Zistelalm" → „zistelalm". */
export function ownNameWords(name: string): string {
  return nameTokens(name)
    .filter((t) => !GENERIC.has(t))
    .join(" ");
}

/**
 * Wie sehr zwei Namen denselben Ort meinen, 0 bis 1. Gezählt wird, wie viele Wörter des
 * kürzeren Namens im längeren stecken („Weitblick" in „Skirestaurant Weitblick Sportgastein"
 * = 1). Ein Wort zählt auch, wenn eines mit dem anderen beginnt (ab 4 Buchstaben):
 * „Hochalpenstrasse" und „Hochalpenstraße", „Seisenbergklamm" und „Seisenberg".
 */
export function nameSimilarity(a: string, b: string): number {
  const ta = [...new Set(nameTokens(a))];
  const tb = [...new Set(nameTokens(b))];
  if (!ta.length || !tb.length) return 0;
  // Gattungswörter („Landgasthof", „Wasserfall") sagen nicht, WELCHER Ort: Haben beide Namen
  // noch etwas Eigenes, zählt nur das. Sonst teilten sich „Landgasthof Lammerklause" und
  // „Landgasthof Torrenerhof" die Hälfte.
  // Stufen: erst nur das Eigene, dann ohne Ortsnamen, zuletzt alles („Gaisberg" = „Gaisberg").
  const own = (t: string[]) => t.filter((x) => !GENERIC.has(x) && !isPlaceToken(x));
  const noPlace = (t: string[]) => t.filter((x) => !isPlaceToken(x));
  const both = (f: (t: string[]) => string[]) => {
    const [x, y] = [f(ta), f(tb)];
    return x.length && y.length ? [x, y] : null;
  };
  const [xa, xb] = both(own) ?? both(noPlace) ?? [ta, tb];
  const [short, long] = xa.length <= xb.length ? [xa, xb] : [xb, xa];
  // Ein Wort zählt auch, wenn es mit dem anderen beginnt, aber nur bei fast gleicher Länge
  // („Hochalpenstrasse"/„Hochalpenstrassen"), nicht „Salzburg" in „Salzburger".
  const prefix = (t: string, u: string) =>
    Math.min(t.length, u.length) >= 4 &&
    Math.min(t.length, u.length) / Math.max(t.length, u.length) >= 0.7 &&
    (u.startsWith(t) || t.startsWith(u));
  const hit = (t: string) => long.some((u) => u === t || prefix(t, u));
  return short.filter(hit).length / short.length;
}

/**
 * Name ohne KI aufräumen (Rückfall, wenn die KI nicht antwortet): nur der erste Teil vor
 * „|", ohne Rechtsform, GROSSBUCHSTABEN als normale Schreibweise. Nie raten, was gemeint ist.
 */
export function cleanPlaceName(raw: string): string {
  let n = raw.split(/\s[|·]\s|\s\|\s?|\s–\s|\s—\s/)[0] ?? raw;
  n = n.replace(/\b(GmbH|Ges\.?m\.?b\.?H\.?|KG|OG|e\.U\.|AG)\b\.?/gi, "").replace(/\s{2,}/g, " ").trim();
  const letters = n.replace(/[^A-Za-zÄÖÜäöüß]/g, "");
  if (letters.length >= 4 && letters === letters.toUpperCase()) {
    n = n.toLowerCase().replace(/(^|[\s\-'’(])([a-zäöüß])/g, (_, p: string, c: string) => p + c.toUpperCase());
  }
  // Ganz klein geschrieben („karaffu"): ersten Buchstaben groß.
  if (n && n[0] === n[0].toLowerCase() && n[0] !== n[0].toUpperCase()) n = n[0].toUpperCase() + n.slice(1);
  return n.replace(/[—–]/g, "-").trim();
}

// ── Treffer zusammenführen ─────────────────────────────────────────────────────────────────

export type Source = "google" | "mapbox";

/** Ein Treffer eines Dienstes, schon in unsere Form gebracht (place-search.ts). */
export type RawHit = {
  source: Source;
  name: string;
  lat: number;
  lng: number;
  address: string;
  /** Bundesland, Land oder Region laut Dienst („Salzburg", „Bayern", „Tirol" …). */
  region: string;
  /** Gemeinde laut Dienst, für die Gegend („Bad Gastein", „Berchtesgaden"). */
  locality: string;
  googlePlaceId?: string;
  /** Googles Hauptart („coffee_shop") oder Mapbox-Kategorie, nur als Hinweis für die KI. */
  kind?: string;
};

export type ExistingSpot = {
  id: string;
  slug: string;
  title: string;
  lat: number | null;
  lng: number | null;
  googlePlaceId: string | null;
};

export type Candidate = {
  key: string;
  /** Bester Name (Google vor Mapbox), noch nicht aufgeräumt. */
  name: string;
  /** Alle Schreibweisen der Dienste, ohne Doppelte. */
  names: string[];
  lat: number;
  lng: number;
  address: string;
  region: string;
  locality: string;
  inSalzburg: boolean;
  sources: Source[];
  googlePlaceId: string | null;
  kind: string | null;
  /** Den Ort gibt es bei uns schon. */
  existing: { id: string; slug: string; title: string } | null;
};

/**
 * Ein Treffer, wie ihn der Browser sieht: ohne Koordinaten. Die Lagen der Dienste bleiben auf dem
 * Server (Google erlaubt sie nicht auf einer fremden Karte); Pin und Kartenmitte kommen aus OSM.
 */
export type PlaceChoice = Omit<Candidate, "lat" | "lng">;

/** Feld für Feld übernommen, damit ein neues Koordinatenfeld nie aus Versehen mitreist. */
export function toPlaceChoice(c: Candidate): PlaceChoice {
  return {
    key: c.key,
    name: c.name,
    names: c.names,
    address: c.address,
    region: c.region,
    locality: c.locality,
    inSalzburg: c.inSalzburg,
    sources: c.sources,
    googlePlaceId: c.googlePlaceId,
    kind: c.kind,
    existing: c.existing,
  };
}

/**
 * Gleicher Ort? Zwei Google-Treffer nie (jeder hat seine eigene Place-ID: Café Tomaselli und
 * Café Fürst liegen 30 m auseinander). Sonst: praktisch dieselbe Stelle, oder nah mit
 * Namensbezug, oder etwas weiter mit ähnlichem Namen.
 */
function samePlace(a: RawHit, b: RawHit) {
  if (a.source === "google" && b.source === "google") return false;
  const d = distanceM(a.lat, a.lng, b.lat, b.lng);
  const sim = nameSimilarity(a.name, b.name);
  if (a.source !== b.source && d <= 10) return true;
  return (d <= 60 && sim > 0) || (d <= 300 && sim >= 0.5);
}

function isSalzburgRegion(region: string, lat: number, lng: number): boolean {
  // Sagt ein Dienst ausdrücklich „Salzburg", gilt das (die vereinfachte Grenze ist auf etwa
  // 100 m genau). Sonst entscheidet die Grenze: Mapbox nennt oft nur den Bezirk
  // („Hallein District" für die Lammeröfen), das ist kein Grenzgebiet.
  if (/^(land )?salzburg$/i.test(region.trim())) return true;
  return inSalzburg(lat, lng);
}

/** Findet zu einem Ort einen schon angelegten Spot (gleiche Google-ID oder gleicher Ort). */
export function findExisting(
  c: { name: string; lat: number; lng: number; googlePlaceId: string | null },
  spots: ExistingSpot[],
): ExistingSpot | null {
  if (c.googlePlaceId) {
    const byId = spots.find((s) => s.googlePlaceId === c.googlePlaceId);
    if (byId) return byId;
  }
  let best: { s: ExistingSpot; d: number } | null = null;
  for (const s of spots) {
    if (s.lat == null || s.lng == null) continue;
    const d = distanceM(c.lat, c.lng, s.lat, s.lng);
    // Nur ein Hinweis („Gibt es schon"), der Admin kann trotzdem anlegen. Darum lieber einmal
    // zu oft als einmal zu wenig, aber nie bloß, weil zwei Lokale Nachbarn sind.
    const sim = nameSimilarity(c.name, s.title);
    const close = d <= 15 || (d <= 40 && sim > 0) || (d <= 250 && sim >= 0.6);
    if (close && (!best || d < best.d)) best = { s, d };
  }
  return best?.s ?? null;
}

/**
 * Treffer beider Dienste zu einer Liste: ein Eintrag je echtem Ort, Land Salzburg zuerst,
 * sonst in Googles Reihenfolge, dann was nur Mapbox kennt. Treffer ausserhalb des
 * Suchgebiets fallen weg, ausser `wide` (Knopf „Weiter weg suchen").
 */
export function mergeHits(
  google: RawHit[],
  mapbox: RawHit[],
  existing: ExistingSpot[],
  opts: { wide?: boolean; limit?: number } = {},
): Candidate[] {
  const keep = (h: RawHit) =>
    Number.isFinite(h.lat) && Number.isFinite(h.lng) && h.name.trim() !== "" &&
    (opts.wide || inSearchArea(h.lat, h.lng));

  type Group = { hits: RawHit[]; order: number };
  const groups: Group[] = [];
  let order = 0;
  for (const h of [...google.filter(keep), ...mapbox.filter(keep)]) {
    const g = groups.find((x) => x.hits.some((y) => samePlace(y, h)));
    if (g) g.hits.push(h);
    else groups.push({ hits: [h], order: order++ });
  }

  const out = groups.map(({ hits, order: o }, i) => {
    const g = hits.find((h) => h.source === "google");
    const best = g ?? hits[0];
    const names = [...new Set(hits.map((h) => h.name.trim()))];
    const region = hits.find((h) => h.region)?.region ?? "";
    const c: Candidate = {
      // Ohne Place-ID nur die Reihenfolge: Der Schlüssel reist in den Browser, Lagen nicht.
      key: g?.googlePlaceId ?? `${best.source}:${i}`,
      name: best.name.trim(),
      names,
      lat: best.lat,
      lng: best.lng,
      address: best.address || hits.find((h) => h.address)?.address || "",
      region,
      locality: best.locality || hits.find((h) => h.locality)?.locality || "",
      inSalzburg: isSalzburgRegion(region, best.lat, best.lng),
      sources: [...new Set(hits.map((h) => h.source))],
      googlePlaceId: g?.googlePlaceId ?? null,
      kind: best.kind ?? hits.find((h) => h.kind)?.kind ?? null,
      existing: null,
    };
    const ex = findExisting(c, existing);
    c.existing = ex ? { id: ex.id, slug: ex.slug, title: ex.title } : null;
    return { c, o };
  });

  out.sort((a, b) => Number(b.c.inSalzburg) - Number(a.c.inSalzburg) || a.o - b.o);
  return out.slice(0, opts.limit ?? 8).map((x) => x.c);
}

/** Spots, die schon so heißen wie die Suche (auch ohne Treffer der Dienste). */
export function existingByName(query: string, spots: ExistingSpot[], limit = 3): ExistingSpot[] {
  const q = query.trim();
  if (q.length < 3) return [];
  return spots
    .map((s) => ({ s, sim: nameSimilarity(q, s.title) }))
    .filter((x) => x.sim >= 0.75)
    .sort((a, b) => b.sim - a.sim)
    .slice(0, limit)
    .map((x) => x.s);
}

// ── „Was ist es?" ──────────────────────────────────────────────────────────────────────────

const GROUPS = facts.SUBTYPE_GROUPS as Record<string, string[]>;

export const SPOT_KINDS = [
  { key: "hike", label: "Wandern & Berg", emoji: "🥾", groups: ["Wandern & Berg"], extra: ["Winterwanderung", "Schneeschuhwanderung"] },
  { key: "view", label: "Aussicht & Foto", emoji: "🏔️", groups: ["Aussicht & Foto"], extra: [] },
  { key: "water", label: "See & Wasser", emoji: "🏞️", groups: ["Wasser"], extra: [] },
  { key: "sight", label: "Sehenswert", emoji: "🏰", groups: ["Kultur & Sehenswürdigkeit", "Familie"], extra: [] },
  { key: "active", label: "Aktiv & Winter", emoji: "🚡", groups: ["Sport & Aktiv", "Winter"], extra: [] },
  { key: "food", label: "Essen & Trinken", emoji: "☕", groups: ["Food: Kaffee & Süßes", "Food: Essen", "Food: Trinken", "Food: Berg & Alm"], extra: [] },
] as const;

export type SpotKind = (typeof SPOT_KINDS)[number]["key"];

export function isSpotKind(v: unknown): v is SpotKind {
  return typeof v === "string" && SPOT_KINDS.some((k) => k.key === v);
}

export function kindType(kind: SpotKind): "activity" | "food" {
  return kind === "food" ? "food" : "activity";
}

/** Unterkategorien einer Art, in der Reihenfolge der Liste (ohne Doppelte). */
export function subtypesForKind(kind: SpotKind): string[] {
  const k = SPOT_KINDS.find((x) => x.key === kind)!;
  return [...new Set([...k.groups.flatMap((g) => GROUPS[g] ?? []), ...k.extra])];
}

/** Zu welcher Art gehört eine Unterkategorie (für den Wechsel aus dem Formular)? */
export function kindForSubtype(subtype: string, type: "activity" | "food"): SpotKind {
  if (type === "food") return "food";
  return SPOT_KINDS.find((k) => k.key !== "food" && (subtypesForKind(k.key) as string[]).includes(subtype))?.key ?? "sight";
}

// ── Öffnungszeiten ─────────────────────────────────────────────────────────────────────────

/**
 * Typen ohne Essen, bei denen Öffnungszeiten etwas sagen (Betrieb, Eintritt, Kasse). So
 * pflegen wir es heute schon: Bergbahn, Therme, Klamm, Schloss, Kirche haben Zeiten,
 * Wasserfall, Aussichtspunkt und Wanderungen nicht, auch wenn Google welche kennt.
 */
export const HOURS_SUBTYPES = new Set([
  "Bergbahn", "Therme", "Freibad", "Museum", "Burg & Schloss", "Kirche & Dom", "Höhle",
  "Schaubetrieb", "Klamm", "Tierpark & Zoo", "Schifffahrt", "Rodelbahn", "Skigebiet",
  "Eislaufplatz", "Golfplatz", "Aussichtsturm",
]);

export function hoursMakeSense(type: "activity" | "food", subtype: string): boolean {
  return type === "food" || HOURS_SUBTYPES.has(subtype);
}

/**
 * Taugen Googles Zeiten etwas? „Rund um die Uhr" (jeder Tag 0 bis 24 Uhr) heißt bei Bergen,
 * Seen und Plätzen nur „kein Tor" und wird nicht gezeigt. Saisonbetriebe liefern oft nur die
 * aktuellen Zeiten (Lammerklamm); getOpeningWeek nimmt die schon mit.
 */
export function weekHasRealHours(week: OpeningWeek | null | undefined): boolean {
  if (!week || !week.some((d) => !d.closed && d.ranges.length)) return false;
  const allDay = week.every(
    (d) => !d.closed && d.ranges.length === 1 && d.ranges[0].open === "00:00" && d.ranges[0].close === "24:00",
  );
  return !allDay;
}
