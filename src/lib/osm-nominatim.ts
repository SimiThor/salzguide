import "server-only";
import { createHash } from "node:crypto";
import { cachedJson } from "./api-cache";
import { SEARCH_BOX, distanceM, ownNameWords } from "./spot-create";
import { localityFromOsm, type OsmReverse } from "./spot-create-rules";

// OpenStreetMap (Nominatim) für „Neuer Spot" und die Kartensuche im Admin: die EINE Stelle,
// an der wir Lagen und Gemeinden nachschlagen, die wir speichern.
//
// WARUM OSM: Treffer aus Googles und Mapbox' Ortssuche dürfen wir nicht speichern, auch nicht
// kurz im Cache (Google: nur die Place-ID; Mapbox: Search Box ist „temporär"), und Googles
// Koordinaten dürfen nicht auf eine fremde Karte. OSM-Daten dürfen wir mit Namensnennung
// speichern (ODbL); die Karte nennt OpenStreetMap schon. Darum gilt (Anton 11.12.2026):
//   - Pin, Kartenmitte und Gemeinde (→ Gegend) kommen nur aus OSM oder vom Tipp des Admins.
//   - Von Google/Mapbox fließen nur Text (Name, Adresse) in die Suche hier, nie Koordinaten
//     von Google. Mapbox-Koordinaten nur aus der Kartensuche, als Suchmitte (Mapbox-Karte).
//   - Cache-Schlüssel, die aus Text der Dienste entstehen, sind gehasht: In `api_cache`
//     steht dann kein fremder Inhalt, nur unser OSM-Ergebnis.
//
// Nutzungsregeln Nominatim (operations.osmfoundation.org/policies/nominatim): höchstens eine
// Anfrage je Sekunde, eindeutiger User-Agent, Ergebnisse cachen. Die Drossel unten gilt je
// Server-Instanz; mehr braucht es nicht, gesucht wird nur im Admin.

const UA = "SalzGuide-Admin/1.0 (+https://salzguide.com)";
const GAP_MS = 1100;
const TTL = 30 * 86400;

let queue: Promise<unknown> = Promise.resolve();
let lastAt = 0;

/** Ein Aufruf nach dem anderen, mit mindestens GAP_MS Abstand (auch über gleichzeitige Anfragen). */
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastAt + GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastAt = Date.now();
    return fn();
  });
  queue = run.catch(() => undefined);
  return run;
}

type Row = { lat?: string; lon?: string; category?: string; type?: string; addresstype?: string };
type Pt = { lat: number; lng: number };

async function nominatim(path: "search" | "reverse", params: Record<string, string>): Promise<unknown> {
  const p = new URLSearchParams({ format: "jsonv2", "accept-language": "de", ...params });
  return throttled(async () => {
    const res = await fetch(`https://nominatim.openstreetmap.org/${path}?${p}`, {
      headers: { "User-Agent": UA },
      signal: AbortSignal.timeout(8000),
    });
    // Fehler werfen: cachedJson merkt sich dann nur kurz „nichts" (10 min), nicht 30 Tage.
    if (!res.ok) throw new Error(`nominatim ${res.status}`);
    return res.json();
  });
}

/** Kategorien, die eine Fläche oder einen Ort meinen, keinen Punkt zum Hinfahren. */
const AREA_CATEGORIES = new Set(["place", "boundary", "landuse", "highway"]);
/** Adress-Treffer, die ein Haus meinen (ein brauchbarer Pin), nicht Straße oder Ort. */
const HOUSE_TYPES = new Set(["house", "building", "yes"]);
/** Was an einer Adresse steht: Haus, Lokal, Geschäft, Unterkunft. Nie Gipfel, See oder Park. */
const HOUSE_CATEGORIES = new Set(["building", "amenity", "shop", "tourism", "craft", "office"]);

function pointsOf(rows: unknown): (Pt & { area: boolean; house: boolean })[] {
  return (Array.isArray(rows) ? (rows as Row[]) : [])
    .map((r) => ({
      lat: Number(r.lat),
      lng: Number(r.lon),
      area: AREA_CATEGORIES.has(r.category ?? "") && !HOUSE_TYPES.has(r.type ?? ""),
      house:
        HOUSE_TYPES.has(r.type ?? "") ||
        r.addresstype === "house" ||
        (HOUSE_CATEGORIES.has(r.category ?? "") && r.type !== "attraction" && r.type !== "viewpoint"),
    }))
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
}

function box(wide: boolean): Record<string, string> {
  if (wide) return { countrycodes: "at,de,it,ch" };
  return {
    viewbox: [SEARCH_BOX.west, SEARCH_BOX.north, SEARCH_BOX.east, SEARCH_BOX.south].join(","),
    bounded: "1",
  };
}

/** Rund `km` um die Mitte (auf 47,5° Breite: 0,0133° Länge bzw. 0,009° Breite je km). */
function near(c: Pt, km: number): Record<string, string> {
  const dx = 0.0133 * km;
  const dy = 0.009 * km;
  return {
    viewbox: [c.lng - dx, c.lat + dy, c.lng + dx, c.lat - dy].map((x) => x.toFixed(5)).join(","),
    bounded: "1",
  };
}

function hashKey(prefix: string, parts: unknown): string {
  return `${prefix}:${createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 40)}`;
}

/** „Schwarzstraße 3, …", „Gaisberg 16a, …": Hausnummer im ersten Teil der Adresse. */
export function hasHouseNumber(address: string): boolean {
  return /\s\d+\s?[a-z]?(\/\d+)?$/i.test(address.split(",")[0].trim());
}

export type LocateInput = {
  name: string;
  /** Adresse laut Suchtreffer („Schwarzstraße 3, 5020 Salzburg"), nur als Suchtext. */
  address?: string;
  locality?: string;
  /** Suchmitte aus der Kartensuche (Mapbox, nie Google). Wird nicht gespeichert. */
  center?: Pt | null;
  /** „Weiter weg suchen": ohne die Grenze des Suchgebiets. */
  wide?: boolean;
};

export type LocateResult = {
  /** Genaue Stelle (Lokal, Gipfel, Haus), taugt als Spot-Punkt. */
  pin: Pt | null;
  /** Wohin die Karte schaut, auch wenn es keinen Pin gibt (Gemeinde, Straße). */
  focus: Pt | null;
};

/**
 * Wo ist dieser Ort? Erst die Gegend (Suchmitte, sonst die Adresse, sonst die Gemeinde), dann
 * der Name darum herum (1 km, um eine Gemeinde 8 km), voll und ohne Gattungswörter („Hotel Zistelalm" → „Zistelalm").
 * Ein Lokal, Gebäude oder Gipfel schlägt einen Weiler gleichen Namens. Findet sich der Name nicht,
 * ist eine Hausadresse der Pin; sonst gibt es nur die Kartenmitte und der Admin tippt.
 */
export async function locateOsm(input: LocateInput): Promise<LocateResult> {
  const name = input.name.trim().slice(0, 120);
  const address = (input.address ?? "").trim().slice(0, 200);
  const locality = (input.locality ?? "").trim().slice(0, 80);
  const wide = !!input.wide;
  const c = input.center && Number.isFinite(input.center.lat) && Number.isFinite(input.center.lng) ? input.center : null;
  if (name.length < 2 && !address) return { pin: null, focus: null };

  const key = hashKey("osm:v3:locate", [name.toLowerCase(), address.toLowerCase(), locality.toLowerCase(), wide, c ? [c.lat.toFixed(3), c.lng.toFixed(3)] : null]);
  const r = await cachedJson<LocateResult>(key, TTL, async () => {
    let mid: Pt | null = c;
    // Wie genau die Mitte ist: Kartentreffer oder Hausadresse 1 km, Straße oder Gemeinde 8 km
    // (eine Hütte liegt selten neben dem Ortskern).
    let radius = 1;
    let housePin: Pt | null = null;
    if (!mid && address && address.toLowerCase() !== locality.toLowerCase()) {
      const a = pointsOf(await nominatim("search", { q: address, limit: "1", ...box(wide) }))[0];
      if (a) {
        mid = { lat: a.lat, lng: a.lng };
        // Pin nur bei Hausnummer („Schwarzstraße 3"), nie für „5026 Salzburg".
        if (a.house && hasHouseNumber(address)) housePin = mid;
        else radius = 8;
      }
    }
    if (!mid && locality) {
      const l = pointsOf(await nominatim("search", { q: locality, limit: "1", ...box(wide) }))[0];
      if (l) {
        mid = { lat: l.lat, lng: l.lng };
        radius = 8;
      }
    }
    const short = ownNameWords(name);
    const queries = name.length >= 2 ? [name, ...(short && short !== name.toLowerCase() ? [short] : [])] : [];
    const byDistance = (ref: Pt | null) => (a: Pt, b: Pt) =>
      ref ? distanceM(ref.lat, ref.lng, a.lat, a.lng) - distanceM(ref.lat, ref.lng, b.lat, b.lng) : 0;
    // Ein Ort, Weiler oder eine Fläche dieses Namens: kein Pin, aber eine bessere Kartenmitte.
    let named: Pt | null = null;
    for (const q of queries) {
      const pts = pointsOf(await nominatim("search", { q, limit: "5", ...(mid ? near(mid, radius) : box(wide)) }));
      const best = pts.filter((p) => !p.area).sort(byDistance(mid))[0];
      // Ohne jede Mitte kann es einer von vielen gleichen Namens sein („Gasthof Post"): nur hinschauen.
      if (best && !mid) {
        named = { lat: best.lat, lng: best.lng };
        break;
      }
      if (best) return { pin: { lat: best.lat, lng: best.lng }, focus: { lat: best.lat, lng: best.lng } };
      const area = pts.sort(byDistance(mid))[0];
      if (area && !named) named = { lat: area.lat, lng: area.lng };
    }
    // Grobe Mitte und nichts unter dem ganzen Namen („Gaisberg Zistelalm"): die einzelnen
    // Namensteile, der letzte zuerst (meist der eigentliche Name). Nur für die Kartenmitte,
    // nie als Pin: „Gaisberg" allein wäre der Gipfel.
    if (!housePin && !named && !c) {
      const parts = short.split(" ").filter((t) => t.length >= 4).reverse().slice(0, 2);
      for (const q of parts.length > 1 ? parts : []) {
        const pt = pointsOf(await nominatim("search", { q, limit: "5", ...(mid ? near(mid, radius) : box(wide)) })).sort(byDistance(mid))[0];
        if (pt) {
          named = { lat: pt.lat, lng: pt.lng };
          break;
        }
      }
    }
    // Die Suchmitte der Kartensuche (Mapbox) kommt nie zurück und nie in den Cache.
    return { pin: housePin, focus: housePin ?? named ?? (c ? null : mid) };
  }).catch(() => null);
  return r ?? { pin: null, focus: null };
}

/**
 * Gemeinde an einem Punkt (für die Gegend). Der Punkt ist Pin oder Routenstart, also schon unser
 * eigener Wert (OSM oder Tipp des Admins); gespeichert wird nur der Gemeindename aus OSM.
 */
export async function osmLocality(lat: number, lng: number): Promise<string> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "";
  const name = await cachedJson<string>(`osm:v1:locality:${lat.toFixed(4)},${lng.toFixed(4)}`, TTL, async () => {
    return localityFromOsm((await nominatim("reverse", { lat: lat.toFixed(5), lon: lng.toFixed(5), zoom: "10" })) as OsmReverse);
  }).catch(() => null);
  return name ?? "";
}
