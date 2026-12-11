import "server-only";
import { SEARCH_BOX, SEARCH_CENTER, SEARCH_COUNTRIES, type RawHit } from "./spot-create";

// Ortssuche für „Neuer Spot" (Admin): Google Places und Mapbox, beide nur vom Server.
// Gesucht wird im Land Salzburg samt Grenzgebiet (SEARCH_BOX), mit `wide` ohne Grenze.
//
// Rechtliches (Google Maps Platform, Mapbox), Stand 11.12.2026: Die Treffer werden NICHT
// gespeichert, auch nicht kurz im Cache. Google erlaubt nur die Place-ID dauerhaft, Mapbox' Search
// Box liefert nur „temporäre" Ergebnisse. Die Koordinaten bleiben auf dem Server (Zusammenführen,
// Grenzgebiet, schon angelegte Spots) und gehen nicht an den Browser: Googles Lagen dürfen nicht
// auf eine fremde Karte. Pin, Kartenmitte und Gemeinde holt lib/osm-nominatim.ts aus OSM.
//
// Budget: Gesucht wird nur auf Knopfdruck im Admin. Das Tageslimit in der Google Cloud
// (SearchText 50) deckelt die Kosten hart, ein Cache würde hier fast nichts sparen.
//
// Kosten: Die Feldmaske bleibt in der Stufe „Text Search Pro". Öffnungszeiten und Preisniveau
// wären „Enterprise" (Review 11.12.2026); die Zeiten holt prepareSpotDraft nur für den
// GEWÄHLTEN Ort über getOpeningWeek (Place Details, 24 h gecacht, derselbe Cache wie die Spot-Seite).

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
  try {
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
    if (!res.ok) return { hits: [], error: res.status === 429 ? "google_quota" : "google_down" };
    const j = (await res.json()) as { places?: GPlace[] };
    const hits: RawHit[] = (j.places ?? [])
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
    return { hits, error: null };
  } catch {
    return { hits: [], error: "google_down" };
  }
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
  try {
    const res = await fetch(`https://api.mapbox.com/search/searchbox/v1/forward?${p}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { hits: [], error: "mapbox_down" };
    const j = (await res.json()) as { features?: MbFeature[] };
    const hits: RawHit[] = (j.features ?? [])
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
    return { hits, error: null };
  } catch {
    return { hits: [], error: "mapbox_down" };
  }
}
