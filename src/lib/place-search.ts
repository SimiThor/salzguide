import "server-only";
import { cachedJson } from "./api-cache";
import {
  SEARCH_BOX,
  SEARCH_CENTER,
  SEARCH_COUNTRIES,
  distanceM,
  ownNameWords,
  type RawHit,
} from "./spot-create";

// Ortssuche für „Neuer Spot" (Admin): Google Places und Mapbox, beide nur vom Server.
// Gesucht wird im Land Salzburg samt Grenzgebiet (SEARCH_BOX), mit `wide` ohne Grenze.
//
// Rechtliches (Google Maps Platform, Mapbox): Von Google speichern wir nur die Place-ID.
// Die Lage eines Treffers bewegt nur die Karte dorthin; den Spot-Punkt setzt der Admin selbst
// mit einem Tipp auf unsere Karte (kein Pin aus Google-Koordinaten). Der Name ist ein Vorschlag,
// den der Admin festschreibt. Die Treffer liegen nur kurz im Cache (eine Stunde), damit dieselbe
// Suche nicht zweimal das Tageslimit (50) belastet.
//
// Kosten: Die Feldmaske bleibt in der Stufe „Text Search Pro". Öffnungszeiten und Preisniveau
// wären „Enterprise" (Review 11.12.2026); die Zeiten holt prepareSpotDraft nur für den
// GEWÄHLTEN Ort über getOpeningWeek (Place Details, 24 h gecacht, derselbe Cache wie die Spot-Seite).

const CACHE_TTL = 3600;

export type SearchOutcome = { hits: RawHit[]; error: string | null };

type GText = { text?: string };
type GAddr = { longText?: string; shortText?: string; types?: string[] };
type GPlace = {
  id?: string;
  displayName?: GText;
  formattedAddress?: string;
  addressComponents?: GAddr[];
  location?: { latitude?: number; longitude?: number };
  primaryType?: string;
};

function addrPart(parts: GAddr[] | undefined, type: string): string {
  return parts?.find((p) => p.types?.includes(type))?.longText ?? "";
}

function rect() {
  return {
    rectangle: {
      low: { latitude: SEARCH_BOX.south, longitude: SEARCH_BOX.west },
      high: { latitude: SEARCH_BOX.north, longitude: SEARCH_BOX.east },
    },
  };
}

export async function searchGoogle(query: string, wide: boolean): Promise<SearchOutcome> {
  const key = process.env.GOOGLE_PLACES_KEY;
  if (!key) return { hits: [], error: "google_key" };
  let error: string | null = null;
  const hits = await cachedJson<RawHit[]>(
    `spotsearch:v2:google:${wide ? "wide" : "area"}:${query.toLowerCase()}`,
    CACHE_TTL,
    async () => {
      const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": [
            "places.id",
            "places.displayName",
            "places.formattedAddress",
            "places.addressComponents",
            "places.location",
            "places.primaryType",
          ].join(","),
        },
        body: JSON.stringify({
          textQuery: query,
          languageCode: "de",
          regionCode: "AT",
          pageSize: 6,
          // Fest im Gebiet; „weiter weg" nur bevorzugt (dann auch Wien, München …).
          ...(wide ? { locationBias: rect() } : { locationRestriction: rect() }),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        error = res.status === 429 ? "google_quota" : "google_down";
        throw new Error(`places ${res.status}`);
      }
      const j = (await res.json()) as { places?: GPlace[] };
      return (j.places ?? [])
        .filter((p) => p.id && p.location?.latitude != null && p.location?.longitude != null)
        .map((p) => ({
          source: "google" as const,
          name: p.displayName?.text ?? "",
          lat: p.location!.latitude!,
          lng: p.location!.longitude!,
          address: p.formattedAddress ?? "",
          region: addrPart(p.addressComponents, "administrative_area_level_1"),
          locality:
            addrPart(p.addressComponents, "locality") ||
            addrPart(p.addressComponents, "administrative_area_level_3") ||
            addrPart(p.addressComponents, "postal_town"),
          googlePlaceId: p.id!,
          kind: p.primaryType,
        }));
    },
  ).catch(() => null);
  if (hits === null) return { hits: [], error: error ?? "google_down" };
  return { hits, error: null };
}

type MbFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    full_address?: string;
    place_formatted?: string;
    feature_type?: string;
    poi_category?: string[];
    context?: {
      region?: { name?: string };
      place?: { name?: string };
      locality?: { name?: string };
      country?: { name?: string; country_code?: string };
    };
  };
};

export async function searchMapbox(query: string, wide: boolean): Promise<SearchOutcome> {
  // Server-Schlüssel ohne URL-Beschränkung (Gedächtnis mapbox-server-token-url-beschraenkung).
  const token = process.env.MAPBOX_SERVER_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  if (!token) return { hits: [], error: "mapbox_key" };
  const p = new URLSearchParams({
    q: query,
    access_token: token,
    language: "de",
    limit: "6",
    proximity: `${SEARCH_CENTER.lng},${SEARCH_CENTER.lat}`,
  });
  if (!wide) {
    p.set("country", SEARCH_COUNTRIES.join(","));
    p.set("bbox", [SEARCH_BOX.west, SEARCH_BOX.south, SEARCH_BOX.east, SEARCH_BOX.north].join(","));
  }
  const hits = await cachedJson<RawHit[]>(
    `spotsearch:v1:mapbox:${wide ? "wide" : "area"}:${query.toLowerCase()}`,
    CACHE_TTL,
    async () => {
      const res = await fetch(`https://api.mapbox.com/search/searchbox/v1/forward?${p}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`mapbox ${res.status}`);
      const j = (await res.json()) as { features?: MbFeature[] };
      return (j.features ?? [])
        .filter((f) => f.geometry?.coordinates && f.properties?.name)
        .map((f) => {
          const ctx = f.properties!.context ?? {};
          const country = ctx.country?.country_code?.toLowerCase();
          return {
            source: "mapbox" as const,
            name: f.properties!.name!,
            lat: f.geometry!.coordinates![1],
            lng: f.geometry!.coordinates![0],
            address: f.properties!.full_address ?? f.properties!.place_formatted ?? "",
            // Ausserhalb Österreichs heißt die Region wie das Bundesland („Bayern").
            region: ctx.region?.name ?? (country && country !== "at" ? (ctx.country?.name ?? "") : ""),
            locality: ctx.place?.name ?? ctx.locality?.name ?? "",
            kind: f.properties!.poi_category?.[0] ?? f.properties!.feature_type,
          };
        });
    },
  ).catch(() => null);
  if (hits === null) return { hits: [], error: "mapbox_down" };
  return { hits, error: null };
}

/**
 * Gemeinde an einem Punkt (Mapbox Geocoding v6, umgekehrt), für die Gegend eines Spots, den
 * der Admin ohne Suchtreffer setzt oder als Route zeichnet. Nur die Gemeinde, nie die Adresse.
 */
export async function reverseLocality(lat: number, lng: number): Promise<string> {
  const token = process.env.MAPBOX_SERVER_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  if (!token || !Number.isFinite(lat) || !Number.isFinite(lng)) return "";
  const p = new URLSearchParams({
    longitude: lng.toFixed(5),
    latitude: lat.toFixed(5),
    language: "de",
    types: "address,street,locality,place",
    access_token: token,
  });
  const name = await cachedJson<string>(`spotsearch:v1:reverse:${lat.toFixed(4)},${lng.toFixed(4)}`, CACHE_TTL, async () => {
    const res = await fetch(`https://api.mapbox.com/search/geocode/v6/reverse?${p}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`mapbox ${res.status}`);
    const j = (await res.json()) as {
      features?: { properties?: { feature_type?: string; name?: string; context?: { place?: { name?: string } } } }[];
    };
    const f = j.features?.[0]?.properties;
    return f?.context?.place?.name ?? (f?.feature_type === "place" ? (f.name ?? "") : "");
  }).catch(() => null);
  return name ?? "";
}

/**
 * Genaue Lage eines gesuchten Ortes aus OpenStreetMap (Nominatim), für den Pin.
 *
 * WARUM: Koordinaten aus Googles und Mapbox' Ortssuche dürfen wir nicht speichern (siehe oben),
 * darum setzte die Suche früher nur die Karte in die Nähe und der Admin tippte den Punkt von
 * Hand (Anton 11.12.2026: „hat nur hingezoomt, aber nicht die Stelle markiert"). OpenStreetMap-
 * Daten dürfen mit Namensnennung gespeichert werden (ODbL), die Karte nennt sie schon.
 *
 * Gesucht wird nur rund 1 km um den Treffer der Ortssuche, mit dem vollen Namen und, wenn das
 * nichts bringt, ohne Gattungswörter („Hotel Restaurant Zistelalm" → „Zistelalm"). Ein Lokal,
 * Gebäude oder Gipfel schlägt einen Weiler gleichen Namens. Nichts gefunden: null, dann setzt der
 * Admin den Punkt wie bisher selbst. Nominatim erlaubt eine Anfrage je Sekunde, daher der Cache
 * (30 Tage) und die Pause vor dem zweiten Versuch.
 */
export async function osmPoint(name: string, lat: number, lng: number): Promise<{ lat: number; lng: number } | null> {
  const full = name.trim().slice(0, 120);
  if (full.length < 2 || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const short = ownNameWords(full);
  const queries = [full, ...(short && short !== full.toLowerCase() ? [short] : [])];
  const key = `spotsearch:v1:osmpoint:${lat.toFixed(3)},${lng.toFixed(3)}:${full.toLowerCase()}`;
  const hit = await cachedJson<{ lat: number; lng: number } | null>(key, 30 * 86400, async () => {
    for (let i = 0; i < queries.length; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, 1100));
      const p = new URLSearchParams({
        q: queries[i],
        format: "jsonv2",
        limit: "5",
        bounded: "1",
        "accept-language": "de",
        viewbox: [lng - 0.012, lat + 0.008, lng + 0.012, lat - 0.008].map((x) => x.toFixed(5)).join(","),
      });
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${p}`, {
        headers: { "User-Agent": "salzguide-admin" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`nominatim ${res.status}`);
      const rows = (await res.json()) as { lat?: string; lon?: string; category?: string }[];
      const pts = rows
        .map((r) => ({ lat: Number(r.lat), lng: Number(r.lon), area: AREA_CATEGORIES.has(r.category ?? "") }))
        .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng))
        .sort((a, b) => Number(a.area) - Number(b.area) || distanceM(lat, lng, a.lat, a.lng) - distanceM(lat, lng, b.lat, b.lng));
      if (pts[0]) return { lat: pts[0].lat, lng: pts[0].lng };
    }
    return null;
  }).catch(() => null);
  return hit ?? null;
}

/** Nominatim-Kategorien, die eine Fläche oder einen Ort meinen, keinen Punkt zum Hinfahren. */
const AREA_CATEGORIES = new Set(["place", "boundary", "landuse", "highway"]);
