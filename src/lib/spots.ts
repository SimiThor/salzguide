import { streueGesperrtePins } from "./locked-pins";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { createClient } from "./supabase/server";
import { createServiceClient } from "./supabase/service";
import { currentUserId } from "./viewer";
import type { ElevationProfile } from "./elevation";
import { rankShelves, shelfKey } from "./explore-ranking";
import { haversineMeters, parsePois, type MapPoi } from "./geo";
import { parseAiOrigin, type AiOrigin } from "./ai-origin";
import { ticketPartnerName } from "./ticket-partners";

// Darf der aktuelle Betrachter Pro-Inhalte sehen? (eingeloggter Pro-User ODER Admin)
// Wird server-seitig ermittelt und ist die AUTORITATIVE Gate-Entscheidung für das
// Blanking unten. Die öffentlichen Teaser-Leser laufen über den Service-Client
// (bypassen RLS), damit die gesperrten Pins/Karten weiterhin erscheinen — die
// RLS (Migration 0017) bleibt die harte Sperre gegen direkten PostgREST-Zugriff.
export const viewerCanSeePro = cache(async function viewerCanSeePro(): Promise<boolean> {
  // currentUserId() statt auth.getUser(): prüft das Token lokal statt über das Netz. Diese
  // Funktion hängt an der Karte, an jeder Spot-Seite und an jeder Tour — sie war damit die
  // teuerste einzelne Auth-Frage der App. Warum das sicher ist und wo weiterhin der
  // Auth-Server gefragt wird, steht in lib/viewer.ts.
  const userId = await currentUserId();
  if (!userId) return false;
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("is_pro, role")
    .eq("id", userId)
    .maybeSingle();
  return Boolean(data?.is_pro) || data?.role === "admin";
});


// Bild-Zeilen eines Spots ordnen (Hero zuerst, dann sort_order). EINE Sortierung für
// Bild-URLs und Blur-Vorschau – sonst zeigt der Teaser irgendwann ein anderes Motiv
// als die entsperrte Karte.
type MediaRow = {
  url: string;
  role: string | null;
  sort_order: number | null;
  blur_url?: string | null;
  ai_origin?: string | null;
};
function sortedMedia(media: unknown): MediaRow[] {
  const arr = (Array.isArray(media) ? media : []) as MediaRow[];
  return arr
    .filter((m) => m && typeof m.url === "string")
    .sort((a, b) => {
      const ra = a.role === "hero" ? 0 : 1;
      const rb = b.role === "hero" ? 0 : 1;
      if (ra !== rb) return ra - rb;
      return (a.sort_order ?? 0) - (b.sort_order ?? 0);
    });
}

export function imagesFromMedia(media: unknown): string[] {
  return sortedMedia(media).map((m) => m.url);
}

// KI-Herkunft je Foto, INDEX-GLEICH zu imagesFromMedia (beide laufen über sortedMedia).
// Getrennt statt als Objekt-Array, damit die string[]-Ketten (Galerie, Lightbox, og-Bild)
// unangetastet bleiben; zusammengeführt wird nur an der Anzeige (Galerie-Kontext).
// Voraussetzung: die Abfrage lädt media(ai_origin) mit, sonst ist alles null.
export function aiOriginsFromMedia(media: unknown): (AiOrigin | null)[] {
  return sortedMedia(media).map((m) => parseAiOrigin(m.ai_origin));
}

// KI-Herkunft NUR des Hero-Fotos: für alle Karten/Sheets, die genau ein Bild zeigen.
// Wo das Hero-Foto erscheint, muss sein Label mit (Art. 50(4)+(5) KI-VO: Offenlegung
// spätestens bei der ERSTEN Exposition, und die ist meist eine Karte, nicht die
// Detailseite). Voraussetzung wie oben: die Abfrage lädt media(ai_origin) mit.
export function heroAiOriginFromMedia(media: unknown): AiOrigin | null {
  return aiOriginsFromMedia(media)[0] ?? null;
}

// URL der Vorschau des Hero-Bilds (~160px, siehe lib/blur-preview.ts). Das EINZIGE
// Bild, das gesperrte Pro-Spots ausliefern dürfen. null, wenn der Spot kein Foto hat
// oder die Vorschau noch nicht erzeugt wurde (-> Emoji-Fallback).
export function heroPreviewFromMedia(media: unknown): string | null {
  return sortedMedia(media)[0]?.blur_url ?? null;
}

export type SpotCardData = {
  slug: string;
  emoji: string | null;
  imageUrl: string | null; // Hero-Foto – bei gesperrten Spots IMMER null
  // KI-Herkunft des Hero-Fotos (Art. 50 KI-VO, docs/39 §5a). Wie imageUrl bei
  // gesperrten Spots null: ohne Bild kein Label.
  imageAiOrigin: AiOrigin | null;
  // Ist der Spot für DIESEN Betrachter gesperrt? Autoritativ vom Server (is_pro und
  // kein Pro-Zugang). Nicht aus isPro ableiten: Ein zahlender Pro-User sieht Pro-Spots
  // ganz normal, für ihn ist isPro true, locked aber false.
  locked: boolean;
  // URL der Blur-Vorschau – nur bei locked gesetzt, als Teaser fürs Foto.
  previewUrl: string | null;
  isPro: boolean;
  type: "activity" | "food";
  title: string;
  shortDesc: string | null;
};

// Wählt die Übersetzung in der gewünschten Sprache, sonst Deutsch (immer vorhanden),
// sonst die erste. So verschwinden Spots NICHT, wenn eine Sprache noch keine Übersetzung
// hat (robuster Fallback für N Sprachen). Voraussetzung: Query lädt locale + "de".
export function pickTranslation<T extends { lang: string }>(
  tr: T | T[] | null | undefined,
  locale: string,
): T | undefined {
  const arr = Array.isArray(tr) ? tr : tr ? [tr] : [];
  return arr.find((x) => x.lang === locale) ?? arr.find((x) => x.lang === "de") ?? arr[0];
}

// Übersetzungs-Zeilen für den Fallback: gewünschte Sprache + Deutsch.
export function localeWithFallback(locale: string): string[] {
  return locale === "de" ? ["de"] : [locale, "de"];
}

// Anzeigename für gesperrte Pro-Spots (Teaser-Pin/-Karte) je Sprache. Klein & self-contained
// (kein i18n-Key nötig), damit alle Sprachen einen sauberen Begriff haben statt Deutsch.
const LOCKED_NAME: Record<string, string> = {
  de: "Geheimtipp",
  en: "Secret spot",
  it: "Chicca segreta",
  nl: "Geheime plek",
  ko: "비밀 명소",
  fr: "Spot secret",
  zh: "秘密景点",
  es: "Lugar secreto",
  pt: "Lugar secreto",
  cs: "Tajný tip",
  hu: "Titkos hely",
  pl: "Sekretny spot",
  sk: "Tajný tip",
};
// Exportiert: auch die See-Spot-Teaser auf /wasser (lib/water-temp.ts) tragen diesen Namen.
export function lockedName(locale: string): string {
  return LOCKED_NAME[locale] ?? LOCKED_NAME.de;
}

// Anzahl veröffentlichter Spots für die Startseite. Zählt in Postgres (head: true
// überträgt KEINE Zeilen), pro Request nur einmal (cache).
//
// Zwei Darstellungen, EINE Quelle — die Zahl ist immer sichtbar und immer wahr:
//   >= 10 Spots -> auf Zehner ABGERUNDET, mit Plus:  67 -> „60+ Spots"
//   <  10 Spots -> exakt, ohne Plus:                  8 -> „8 Spots"
//
// Warum abrunden statt runden: „60+" muss bei 67 wahr sein. Aufrunden wäre eine Zahl, die
// wir nicht haben — und die Zielgruppe ist laut BRAND_VOICE allergisch auf aufgeblasenes
// Tourismus-Marketing. Lieber untertreiben als sich erwischen lassen.
//
// Warum unter 10 exakt: Abrunden ergäbe „0+ Spots". Die exakte Zahl ist ehrlich und liest
// sich bei einem kuratierten Katalog sogar bewusst — anders als eine kaputte Null.
//
// Der Übergang passiert von selbst: sobald der 10. Spot online geht, steht dort „10+",
// bei den 76 aus der alten Seite „70+". Niemand muss je eine Zahl eintippen.
export type SpotCount = { value: number; rounded: boolean };

export const getSpotCount = cache(async function getSpotCount(): Promise<SpotCount | null> {
  // Service-Client, NICHT der anon-Key: die RLS aus Migration 0017 lässt anonyme Leser nur
  // Nicht-Pro-Spots sehen. Über den anon-Key zählte die Startseite also für Ausgeloggte
  // eine kleinere Zahl als für Pro-Kunden — die Aussage hinge am Betrachter statt am
  // Katalog. Gemeint ist der GESAMTE Katalog; die Pro-Spots sind ja das, was Pro verkauft.
  // Unbedenklich: eine Zahl verrät keine Titel, Slugs oder Koordinaten.
  const supabase = createServiceClient();
  const { count, error } = await supabase
    .from("spots")
    .select("id", { count: "exact", head: true })
    .eq("status", "published");

  if (error || count == null || count === 0) {
    // Zahl unbekannt oder null -> Aussage weglassen, statt zu raten oder „0 Spots" zu
    // behaupten. Die Startseite blendet die Kachel dann aus.
    if (error) console.error("getSpotCount:", error.message);
    return null;
  }
  return count >= 10
    ? { value: Math.floor(count / 10) * 10, rounded: true }
    : { value: count, rounded: false };
});

// Die im Admin für die Startseite ausgewählten Spots (spots.home_rank), in ihrer
// Reihenfolge. Eine Seite über schöne Orte muss ein paar davon zeigen.
//
// 🔒 `.eq("is_pro", false)` ist hier PFLICHT und nicht bloss Vorsicht: Bei Pro-Spots
// verlässt das Foto den Server nie (nur die Blur-Vorschau) und der Titel wird geschwärzt
// — ein gefeaturedter Pro-Spot wäre also entweder ein Leak oder eine leere Karte. Die
// Admin-Oberfläche bietet ohnehin nur freie Spots an und ein DB-Trigger räumt home_rank
// weg, sobald ein Spot auf Pro gestellt wird; dieser Filter ist die Linie, die auch dann
// hält, wenn jemand die anderen beiden umgeht. Nicht entfernen.
//
// Service-Client wie getExploreData: konsistente Sicht, unabhängig davon, wer schaut —
// die Startseite zeigt allen dasselbe.
export const getFeaturedSpots = cache(async function getFeaturedSpots(
  locale: string,
): Promise<SpotCardData[]> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("spots")
    .select(
      "slug, emoji, is_pro, type, spot_translations!inner(title, short_desc, lang), media(url, role, sort_order, ai_origin)",
    )
    .eq("status", "published")
    .eq("is_pro", false)
    .not("home_rank", "is", null)
    .in("spot_translations.lang", localeWithFallback(locale))
    .order("home_rank", { ascending: true });

  if (error) {
    // Kein Grund, die ganze Startseite zu killen: ohne Spots blendet die Section sich aus.
    console.error("getFeaturedSpots:", error.message);
    return [];
  }

  return (data ?? []).map((s) => {
    const t = pickTranslation(
      s.spot_translations as { title: string; short_desc: string | null; lang: string }[],
      locale,
    );
    return {
      slug: s.slug,
      emoji: s.emoji,
      imageUrl: imagesFromMedia(s.media)[0] ?? null,
      imageAiOrigin: heroAiOriginFromMedia(s.media),
      locked: false, // nur freie Spots kommen hier an (siehe Filter oben)
      previewUrl: null,
      isPro: false,
      type: s.type,
      title: t?.title ?? s.slug,
      shortDesc: t?.short_desc ?? null,
    };
  });
});

// ---- Explore (Karte + Karussells + Saison) ----------------------------------
export type ExploreSpot = SpotCardData & {
  lat: number | null;
  lng: number | null;
  seasons: string[];
  categoryKeys: { key: string; season: string }[];
  // Bounding-Box der Wanderroute [minLng, minLat, maxLng, maxLat] – nur für
  // (nicht-Pro) Aktivitäten mit Route. Klein (4 Zahlen) -> kommt direkt mit, damit
  // die Karte beim Antippen SOFORT auf den End-Ausschnitt zoomt (kein Nachladen ->
  // kein Sprung). Die Routen-Linie selbst lädt weiter lazy (getSpotRoute).
  routeBounds?: [number, number, number, number] | null;
};

// spots.route_bbox kommt fertig aus der DB (generierte Spalte, Migration 0042) – hier
// wird nur noch die Form geprüft, nicht mehr gerechnet. Die frühere JS-Fassung hat
// nebenbei einen Bug verloren: Number(null) ist 0, ein null in den Koordinaten wurde
// also zu Punkt (0,0) und hätte die Box bis Null Island aufgespannt. Die SQL prüft den
// JSON-Typ und liefert in dem Fall NULL.
export function asBBox(v: unknown): [number, number, number, number] | null {
  return Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number")
    ? (v as [number, number, number, number])
    : null;
}

export type ExploreCategory = {
  key: string;
  season: string;
  title: string;
  /** Symbol der Filter-Pille (Migration 0066). Sprachunabhängig, deshalb eine eigene
   *  Spalte und kein Zeichen im Titel: sonst stünde dasselbe Emoji dreizehnmal da,
   *  einmal je Übersetzung. null = Pille ohne Symbol. */
  emoji: string | null;
  sortOrder: number;
  /** Spot-Slugs in Anzeige-Reihenfolge — fertig gerechnet (explore-ranking.ts, docs/38).
   *  Der Client zeigt sie nur noch an; sortierte er selbst nach einer globalen Zahl,
   *  stünde derselbe Spot in jedem seiner Regale ganz vorne. */
  slugs: string[];
};

export type ExploreData = {
  spots: ExploreSpot[];
  categories: ExploreCategory[];
};

/**
 * Der Cache-Anhänger des Katalogs. Wer Spots oder Kategorien ändert, ruft
 * `updateTag(SPOTS_TAG)` — dann sehen ALLE Besucher sofort den neuen Stand.
 *
 * `updateTag` und nicht `revalidateTag`: Next 16 trennt die beiden. `updateTag` ist die
 * Fassung für Server-Actions und garantiert, dass der Admin seine eigene Änderung SOFORT
 * sieht (read your own writes) — ohne das speichert er einen Spot, landet auf der Karte und
 * sieht dort noch den alten Stand, was wie ein verlorener Klick aussieht.
 *
 * Steht hier und nicht in der Admin-Datei, damit Schreiber und Leser dieselbe Zeile
 * benutzen und kein zweiter Tag-Name entsteht, der fast gleich heisst.
 */
export const SPOTS_TAG = "spots";

/**
 * Sicherheitsnetz hinter dem Tag: Auch wenn irgendwo ein `revalidateTag` fehlt, ist der
 * Katalog nach fünf Minuten von selbst wieder aktuell.
 *
 * Ein reiner Tag ohne Zeit wäre die sauberere Theorie und die gefährlichere Praxis: Wird
 * später eine Schreibstelle ergänzt und der Tag vergessen, stünde die Karte auf ewig auf
 * altem Stand — und niemand merkt es, weil nichts kaputt aussieht.
 *
 * Exportiert, weil auch die See-Spot-Liste (lib/water-temp.ts) am Katalog liest und
 * dieselbe Frist benutzen soll — ein zweiter, fast gleicher Wert wäre nur Drift.
 */
export const EXPLORE_REVALIDATE = 300;

// canSeePro: Pro-Inhalte werden serverseitig entfernt, damit echte Titel/Slugs/Texte
// NICHT im Client-HTML landen (docs/33). Nur Teaser-Marker bleiben.
//
// ═══════════════════════════════════════════════════════════════════════════════════════
//  WARUM DER KATALOG GECACHT IST, OBWOHL ER VOM BETRACHTER ABHÄNGT
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// Das hier ist die Abfrage hinter der Entdecken-Karte, dem Herz der App: alle Spots, alle
// Übersetzungen, alle Bilder, alle Kategorien. Bis 07/2026 lief sie bei JEDEM Aufruf neu.
// Bei zehn Besuchern ist das egal. Bei tausend gleichzeitig sind es tausend identische
// Joins über den ganzen Katalog — und weil dieselbe Funktion auch an der Spot-Seite hing,
// zählte jeder Google-Besucher doppelt. Das ist der Punkt, an dem eine Datenbank nicht
// langsam wird, sondern die Verbindungen ausgehen.
//
// „Hängt vom Betrachter ab, also nicht cachebar" stimmt hier nur auf den ersten Blick: Es
// gibt genau ZWEI mögliche Antworten je Sprache — die für Leute mit Pro-Zugang und die für
// alle anderen. Nicht tausend, zwei. Der Betrachter entscheidet nur, WELCHE er bekommt,
// und diese Entscheidung (viewerCanSeePro) fällt weiterhin bei jedem Aufruf frisch.
//
// WICHTIG für die Sicherheit: `unstable_cache` darf nichts anfassen, was zum Request
// gehört — keine Cookies, keine Header. Deshalb steht viewerCanSeePro AUSSERHALB und geht
// nur als Wert hinein. Käme die Prüfung mit hinein, könnte der erste Pro-Kunde, der die
// Karte lädt, seine entsperrte Fassung für alle anderen einfrieren. Diese Reihenfolge
// bitte nicht vertauschen.
export async function getExploreData(locale: string): Promise<ExploreData> {
  const canSeePro = await viewerCanSeePro();
  return loadExploreData(locale, canSeePro);
}

// Exportiert für die App-API (/api/app/v1): Sie entscheidet den Betrachter selbst (Bearer statt
// Cookie) und ruft diese Funktion mit dem fertigen Wert. Die Betrachter-Prüfung muss weiterhin
// AUSSERHALB von unstable_cache bleiben (siehe oben).
export const loadExploreData = async (locale: string, canSeePro: boolean): Promise<ExploreData> =>
  (await loadExploreCatalog(locale, canSeePro)).data;

/**
 * Nur für den Server (Entdecken-Startseite): der Katalog plus, für jeden getarnten Eintrag, die echte Spot-ID
 * (`locked-N` -> id). Aus DERSELBEN Momentaufnahme wie der Katalog, darum stimmen die Nummern immer. Die Zuordnung
 * geht nie hinaus: loadExploreData gibt nur `data` weiter, die App-API bekommt nur das.
 */
export const loadExploreCatalog = (
  locale: string,
  canSeePro: boolean,
): Promise<{ data: ExploreData; lockedIds: Record<string, string> }> =>
  unstable_cache(
    () => queryExploreData(locale, canSeePro),
    // Beide Werte gehören in den Schlüssel: Sonst bekäme ein Ausgeloggter die Fassung
    // eines Pro-Kunden — also echte Titel und exakte Koordinaten der Geheimtipps.
    ["explore-catalog", locale, canSeePro ? "pro" : "public"],
    { tags: [SPOTS_TAG], revalidate: EXPLORE_REVALIDATE },
  )();

async function queryExploreData(
  locale: string,
  canSeePro: boolean,
): Promise<{ data: ExploreData; lockedIds: Record<string, string> }> {
  // Service-Client: sieht auch Pro-Spots (für die gesperrten Teaser-Pins). Pro-Inhalte
  // werden unten für Nicht-Pro-Betrachter geschwärzt, bevor irgendetwas zum Client geht.
  const supabase = createServiceClient();
  const lockedSpotName = lockedName(locale);

  const [spotsRes, catsRes] = await Promise.all([
    supabase
      .from("spots")
      .select(
        // route_bbox statt route_geojson: Wir brauchen hier nur vier Zahlen. Die ganze
        // Geometrie zu holen, um daraus eine Box zu rechnen, kostete bei 8 Spots schon
        // 20 KB und würde bei 100-200 Spots rund 1 MB PRO Seitenaufruf bedeuten.
        // Postgres rechnet die Box beim Schreiben (Migration 0042).
        // sort_weight + created_at: Zutaten der Regal-Reihenfolge (explore-ranking.ts).
        "id, slug, emoji, is_pro, type, lat, lng, seasons, route_bbox, sort_weight, created_at, spot_translations!inner(title, short_desc, lang), spot_categories(categories(key, season)), media(url, role, sort_order, blur_url, ai_origin)",
      )
      .eq("status", "published")
      .in("spot_translations.lang", localeWithFallback(locale))
      .order("sort_weight", { ascending: false }),
    supabase
      .from("categories")
      .select("key, season, title_translations, sort_order, emoji")
      .order("sort_order", { ascending: true }),
  ]);

  if (spotsRes.error) console.error("getExploreData spots:", spotsRes.error.message);
  if (catsRes.error) console.error("getExploreData categories:", catsRes.error.message);

  const spots: ExploreSpot[] = (spotsRes.data ?? []).map((s, i) => {
    const t = pickTranslation(
      s.spot_translations as { title: string; short_desc: string | null; lang: string }[],
      locale,
    );

    const links = (s.spot_categories ?? []) as {
      categories: { key: string; season: string } | { key: string; season: string }[] | null;
    }[];
    const categoryKeys = links
      .flatMap((l) => (Array.isArray(l.categories) ? l.categories : l.categories ? [l.categories] : []))
      .map((c) => ({ key: c.key, season: c.season }));

    const locked = s.is_pro && !canSeePro;
    // bbox nur für Aktivitäten, die dieser Betrachter sehen darf. An `locked` hängen,
    // nicht an `is_pro`: sonst sähe ein zahlender Pro-Kunde bei Pro-Wanderungen nie die
    // Route, obwohl die Detailseite ihm die volle Geometrie zeigt.
    const routeBounds =
      !locked && s.type === "activity" ? asBBox(s.route_bbox) : null;

    return {
      // Bei gesperrten Pro-Spots NICHTS Echtes ausliefern (kein Slug/Titel/Text)
      slug: locked ? `locked-${i}` : s.slug,
      emoji: locked ? null : s.emoji,
      imageUrl: locked ? null : (imagesFromMedia(s.media)[0] ?? null),
      imageAiOrigin: locked ? null : heroAiOriginFromMedia(s.media),
      // Statt des Fotos nur die Vorschau (~160px): Motiv erkennbar, Ort nicht.
      previewUrl: locked ? heroPreviewFromMedia(s.media) : null,
      locked,
      isPro: s.is_pro,
      type: s.type,
      title: locked ? lockedSpotName : (t?.title ?? s.slug),
      shortDesc: locked ? null : (t?.short_desc ?? null),
      // Gesperrte Pro-Spots: hier noch null, die Lage setzt streueGesperrtePins() unten für alle
      // gemeinsam (~1-km-Zelle, fester Versatz je Spot). Die echte Koordinate geht nie hinaus.
      lat: locked ? null : s.lat,
      lng: locked ? null : s.lng,
      seasons: s.seasons ?? [],
      categoryKeys,
      routeBounds,
    };
  });

  // Teaser-Pins der gesperrten Spots: zufällig wirkend in ihrer ~1-km-Zelle verteilt, statt alle auf
  // dem Zellmittelpunkt (Stapel im Web, Kreis in der App). Siehe locked-pins.ts.
  const roh = spotsRes.data ?? [];
  const gesperrt = spots.map((x, i) => (x.locked ? i : -1)).filter((i) => i >= 0);
  const lagen = streueGesperrtePins(
    gesperrt.map((i) => ({ id: String(roh[i].id), lat: roh[i].lat as number | null, lng: roh[i].lng as number | null })),
  );
  gesperrt.forEach((i, k) => {
    spots[i].lat = lagen[k].lat;
    spots[i].lng = lagen[k].lng;
  });

  // Fertige Regal-Reihenfolge (Stufen + Abwechslungs-Regel, docs/38) — EINMAL hier im
  // gecachten Katalog gerechnet, nicht bei jedem Betrachter. Bewusst NACH dem Mapping:
  // Gesperrte Pro-Spots ranken unter ihrem Tarn-Slug (locked-N), denn nur den kennt der
  // Client. Beide Cache-Fassungen (pro/public) sortieren trotzdem identisch, weil die
  // Zutaten (Stufe, Kategorien, Datum) nicht vom Betrachter abhängen.
  const ranked = rankShelves(
    (catsRes.data ?? []).map((c) => ({ key: c.key, season: c.season, sortOrder: c.sort_order })),
    (spotsRes.data ?? []).map((s, i) => ({
      slug: spots[i].slug,
      weight: typeof s.sort_weight === "number" ? s.sort_weight : 0,
      createdAt: (s.created_at as string | null) ?? "",
      seasons: spots[i].seasons,
      categoryKeys: spots[i].categoryKeys,
    })),
  );

  const categories: ExploreCategory[] = (catsRes.data ?? []).map((c) => {
    const titles = (c.title_translations ?? {}) as Record<string, string>;
    return {
      key: c.key,
      season: c.season,
      title: titles[locale] ?? titles.de ?? c.key,
      emoji: (c.emoji as string | null) ?? null,
      sortOrder: c.sort_order,
      slugs: ranked.get(shelfKey(c.key, c.season)) ?? [],
    };
  });

  const lockedIds: Record<string, string> = {};
  spots.forEach((x, i) => {
    if (x.locked) lockedIds[x.slug] = String(roh[i].id);
  });
  return { data: { spots, categories }, lockedIds };
}

// ---- Ähnliche Spots ---------------------------------------------------------
//
// ═══════════════════════════════════════════════════════════════════════════════════════
//  WARUM DAS NICHT MEHR ÜBER getExploreData LÄUFT
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// Die Spot-Detailseite hat sich für ihre acht Vorschläge bis 07/2026 den GANZEN Katalog
// über getExploreData geholt: jede Übersetzung, jedes Bild jedes Spots, alle Kategorien —
// um daraus acht Karten zu zeigen und den Rest wegzuwerfen. Bei 76 Spots ist das schon
// unnötig, bei 300 ist es die teuerste Abfrage der App auf der Seite, auf der Leute aus
// Google landen. Und sie lief bei JEDEM Aufruf neu.
//
// Jetzt in zwei Schritten, und beide sind klein:
//   1. Was zum RECHNEN nötig ist (Art, Kategorien, Saison, Koordinaten) — ohne Bilder,
//      ohne Texte. Das sind ein paar Zahlen pro Spot.
//   2. Die vollen Karten-Daten für die ACHT Gewinner.
//
// Zwei Abfragen statt einer, aber zusammen ein Bruchteil der Daten — und der Anteil, der
// mit dem Katalog wächst, ist jetzt der billige.

const RELATED_COUNT = 8;

/** Ähnlichkeit: gleiche Art + geteilte Kategorien + Nähe + Saison-Überlappung. Höher = passender. */
type ScoreRow = {
  slug: string;
  type: string;
  is_pro: boolean;
  lat: number | null;
  lng: number | null;
  seasons: string[] | null;
  categoryKeys: string[];
};

function similarity(self: ScoreRow, c: ScoreRow): number {
  let s = 0;
  if (c.type === self.type) s += 4;
  const selfCats = new Set(self.categoryKeys);
  s += c.categoryKeys.filter((k) => selfCats.has(k)).length * 3;
  const selfSeasons = new Set(self.seasons ?? []);
  if ((c.seasons ?? []).some((x) => selfSeasons.has(x))) s += 1;
  if (self.lat != null && self.lng != null && c.lat != null && c.lng != null) {
    const dx = self.lng - c.lng;
    const dy = self.lat - c.lat;
    const dist = Math.sqrt(dx * dx + dy * dy); // grobe Grad-Distanz
    s += Math.max(0, 4 - dist * 20); // Nähe (~<20 km) gibt Bonus
  }
  return s;
}

/**
 * Die acht passendsten anderen Spots als fertige Karten-Daten.
 *
 * Gating wie überall: Service-Client zum Lesen, am BETRACHTER entscheiden. Gesperrte
 * Pro-Spots kommen als Teaser zurück (Blur-Vorschau, kein echter Slug, kein Titel) —
 * dieselbe Regel wie in getExploreData, damit der Tipp darauf den Pro-Hinweis öffnet.
 */
export const getRelatedSpots = cache(async function getRelatedSpots(
  slug: string,
  locale: string,
): Promise<SpotCardData[]> {
  // Gleiche Regel wie bei getExploreData: Die Betrachter-Prüfung passiert HIER, draussen,
  // und geht nur als Wert in den Cache-Schlüssel. Ein Ergebnis pro (Spot, Sprache, Zugang).
  const canSeePro = await viewerCanSeePro();
  return loadRelatedSpots(slug, locale, canSeePro);
});

// Exportiert für die App-API (/api/app/v1), gleiche Regel wie loadSpotDetail: Betrachter-Prüfung draußen.
export const loadRelatedSpots = (
  slug: string,
  locale: string,
  canSeePro: boolean,
): Promise<SpotCardData[]> =>
  unstable_cache(
    () => queryRelatedSpots(slug, locale, canSeePro),
    ["related", slug, locale, canSeePro ? "pro" : "public"],
    { tags: [SPOTS_TAG], revalidate: EXPLORE_REVALIDATE },
  )();

async function queryRelatedSpots(
  slug: string,
  locale: string,
  canSeePro: boolean,
): Promise<SpotCardData[]> {
  const supabase = createServiceClient();

  // Schritt 1: nur die Felder zum Rechnen. Keine Bilder, keine Übersetzungen.
  const { data: light, error: lightErr } = await supabase
    .from("spots")
    .select("slug, type, is_pro, lat, lng, seasons, spot_categories(categories(key))")
    .eq("status", "published");

  if (lightErr) {
    console.error("getRelatedSpots (Auswahl):", lightErr.message);
    return [];
  }

  const rows: ScoreRow[] = (light ?? []).map((s) => {
    const links = (s.spot_categories ?? []) as {
      categories: { key: string } | { key: string }[] | null;
    }[];
    return {
      slug: s.slug,
      type: s.type,
      is_pro: s.is_pro,
      lat: s.lat,
      lng: s.lng,
      seasons: s.seasons,
      categoryKeys: links
        .flatMap((l) => (Array.isArray(l.categories) ? l.categories : l.categories ? [l.categories] : []))
        .map((c) => c.key),
    };
  });

  const self = rows.find((r) => r.slug === slug);
  if (!self) return [];

  const ranked = rows
    .filter((r) => r.slug !== slug)
    .map((r) => ({ r, score: similarity(self, r) }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.r);
  // Gäste: zuerst offene Spots, höchstens EIN Geheimtipp, an dritter Stelle (Prüfung 15.12.2026). Eine Reihe nur aus
  // Schlössern hatte für Gratis-Nutzer keinen nächsten Schritt; der Pro-Hinweis steht oben schon bei „Geheimtipps in
  // der Nähe". Gleiche Regel wie das Raster der Regionen (nach zwei offenen ein Geheimtipp). App-API nutzt dieselbe.
  const free = ranked.filter((r) => !r.is_pro).slice(0, RELATED_COUNT - 1);
  const bestPro = ranked.find((r) => r.is_pro);
  const winners = canSeePro
    ? ranked.slice(0, RELATED_COUNT)
    : bestPro ? [...free.slice(0, 2), bestPro, ...free.slice(2)] : free;
  if (winners.length === 0) return [];

  // Schritt 2: die vollen Daten NUR für die Gewinner.
  const { data: full, error: fullErr } = await supabase
    .from("spots")
    .select(
      "slug, emoji, is_pro, type, spot_translations!inner(title, short_desc, lang), media(url, role, sort_order, blur_url, ai_origin)",
    )
    .in(
      "slug",
      winners.map((w) => w.slug),
    )
    .eq("status", "published")
    .in("spot_translations.lang", localeWithFallback(locale));

  if (fullErr) {
    console.error("getRelatedSpots (Karten):", fullErr.message);
    return [];
  }

  const lockedSpotName = lockedName(locale);
  const byslug = new Map((full ?? []).map((s) => [s.slug as string, s]));

  // In der Reihenfolge der Gewinner ausgeben — `.in()` liefert sie sonst in DB-Reihenfolge
  // und die beste Empfehlung stünde irgendwo in der Mitte.
  return winners.flatMap((w, i) => {
    const s = byslug.get(w.slug);
    if (!s) return [];
    const t = pickTranslation(
      s.spot_translations as { title: string; short_desc: string | null; lang: string }[],
      locale,
    );
    const locked = s.is_pro && !canSeePro;
    return [
      {
        // Gesperrt: nichts Echtes ausliefern (kein Slug, kein Titel, kein Text) — genau
        // wie in getExploreData. Der Index hält den React-key eindeutig.
        slug: locked ? `locked-${i}` : s.slug,
        emoji: locked ? null : s.emoji,
        imageUrl: locked ? null : (imagesFromMedia(s.media)[0] ?? null),
        imageAiOrigin: locked ? null : heroAiOriginFromMedia(s.media),
        previewUrl: locked ? heroPreviewFromMedia(s.media) : null,
        locked,
        isPro: s.is_pro,
        type: s.type,
        title: locked ? lockedSpotName : (t?.title ?? s.slug),
        shortDesc: locked ? null : (t?.short_desc ?? null),
      },
    ];
  });
}

// ---- Geheimtipps in der Nähe ------------------------------------------------

/** Ein gesperrter Pro-Spot als reiner Teaser: nur die Blur-Vorschau, sonst nichts. */
export type LockedTeaser = { key: string; previewUrl: string | null };

// Drei Kacheln passen am iPhone nebeneinander. Bei 20 km haben 32 der 35 freien Spots
// mindestens drei gesperrte Nachbarn (gezählt am 11.09.2026); weiter draussen wäre
// „in der Nähe" schon ein eigener Ausflug. Unter zwei Treffern kein Streifen: Eine
// einzelne Kachel sieht nach Versehen aus.
const NEARBY_LOCKED_COUNT = 3;
const NEARBY_LOCKED_MIN = 2;
const NEARBY_RADIUS_M = 20_000;

/**
 * Bis zu drei gesperrte Pro-Spots rund um diesen Spot, für den Streifen „Geheimtipps in der
 * Nähe" auf freien Spot-Seiten.
 *
 * WARUM ES DAS GIBT: 85 % der Google-Besucher lesen einen freien Spot und gehen wieder. Die
 * gesperrten Karten standen bis 09/2026 nur ganz unten unter „Ähnliche Spots", und so weit
 * kam kaum jemand. Direkt nach dem Insider-Tipp sieht man sie, und „was gibt es da noch?"
 * ist genau die Frage von jemandem, der diesen Ausflug gerade plant.
 *
 * Die Überschrift verspricht Nähe, deshalb zählt hier NUR die Entfernung (bei gleicher Art
 * zuerst: wer bei einem Café ist, sieht Cafés), nicht die Ähnlichkeit aus getRelatedSpots.
 * Die reiht auch einen Spot 60 km weiter vorne ein, wenn Art und Regal passen.
 *
 * Ausgeliefert wird nur die Blur-Vorschau. Kein Slug, kein Titel, keine Koordinate: Die
 * Entfernung wird hier gerechnet und bleibt hier, sonst verriete der Streifen, wo die
 * Geheimtipps liegen.
 */
export const getNearbyLockedSpots = cache(async function getNearbyLockedSpots(
  slug: string,
): Promise<LockedTeaser[]> {
  // Für Pro-Kunden ist nichts gesperrt, also gibt es keinen Streifen. Die Prüfung steht wie
  // bei getExploreData AUSSERHALB des Caches, der Cache kennt nur die öffentliche Fassung.
  if (await viewerCanSeePro()) return [];
  return loadNearbyLocked(slug);
});

// Exportiert für die App-API. Nur die öffentliche Fassung; für Pro ist der Streifen leer
// (die Route entscheidet das mit canSeePro, wie getNearbyLockedSpots oben).
export const loadNearbyLocked = (slug: string): Promise<LockedTeaser[]> =>
  unstable_cache(() => queryNearbyLocked(slug), ["nearby-locked", slug], {
    tags: [SPOTS_TAG],
    revalidate: EXPLORE_REVALIDATE,
  })();

/**
 * Was oben als Geheimtipp in der Nähe steht, kommt unten nicht ein zweites Mal (Verglichen wird
 * über die Vorschau-Adresse, denn gesperrte Karten tragen keinen echten Slug). Eine Quelle für
 * die Spot-Seite und die App-API.
 */
export function dropRelatedShownAsNearby(
  related: SpotCardData[],
  nearby: LockedTeaser[],
): SpotCardData[] {
  const nearbyPreviews = new Set(nearby.map((n) => n.previewUrl).filter(Boolean));
  return related.filter((s) => !(s.locked && s.previewUrl && nearbyPreviews.has(s.previewUrl)));
}

async function queryNearbyLocked(slug: string): Promise<LockedTeaser[]> {
  const supabase = createServiceClient();

  // Schritt 1 wie bei getRelatedSpots: nur die Felder zum Rechnen, keine Bilder.
  const { data: light, error: lightErr } = await supabase
    .from("spots")
    .select("slug, type, is_pro, lat, lng, seasons")
    .eq("status", "published");
  if (lightErr) {
    console.error("getNearbyLockedSpots (Auswahl):", lightErr.message);
    return [];
  }

  const rows = light ?? [];
  const self = rows.find((r) => r.slug === slug);
  if (!self || self.lat == null || self.lng == null) return [];
  const here: [number, number] = [self.lng, self.lat];
  const selfSeasons = new Set(self.seasons ?? []);

  const picks = rows
    .filter((r) => r.is_pro && r.slug !== slug && r.lat != null && r.lng != null)
    // Die Saison muss passen: Neben einer Winterwanderung einen Badesee anzuteasern, wäre ein
    // Versprechen, das jetzt niemand einlösen kann.
    .filter((r) => (r.seasons ?? []).some((s: string) => selfSeasons.has(s)))
    .map((r) => ({
      slug: r.slug,
      sameType: r.type === self.type,
      meters: haversineMeters(here, [r.lng as number, r.lat as number]),
    }))
    .filter((x) => x.meters <= NEARBY_RADIUS_M)
    .sort((a, b) => Number(b.sameType) - Number(a.sameType) || a.meters - b.meters)
    .slice(0, NEARBY_LOCKED_COUNT);
  if (picks.length < NEARBY_LOCKED_MIN) return [];

  // Schritt 2: die Vorschau NUR für die Gewinner.
  const { data: full, error: fullErr } = await supabase
    .from("spots")
    .select("slug, media(url, role, sort_order, blur_url)")
    .in(
      "slug",
      picks.map((p) => p.slug),
    );
  if (fullErr) {
    console.error("getNearbyLockedSpots (Vorschau):", fullErr.message);
    return [];
  }
  const mediaBySlug = new Map((full ?? []).map((s) => [s.slug as string, s.media]));

  // Der Schlüssel ist ein Zähler, nicht der Slug: Er landet als React-key im HTML.
  return picks.map((p, i) => ({
    key: `nearby-${i}`,
    previewUrl: heroPreviewFromMedia(mediaBySlug.get(p.slug)),
  }));
}

// ---- Spot-Detail (Auftrag E) ------------------------------------------------
export type SpotDetail = {
  slug: string;
  type: "activity" | "food";
  subtype: string | null;
  emoji: string | null;
  isPro: boolean;
  locked: boolean; // Pro + (noch) kein Zugriff -> Paywall statt Inhalt
  images: string[]; // Fotos (Hero zuerst), leer wenn gesperrt
  // KI-Herkunft je Foto, index-gleich zu images (Art. 50 KI-VO, docs/39). null = ohne KI.
  imageAiOrigins: (AiOrigin | null)[];
  // URL der Blur-Vorschau – nur bei locked gesetzt, als Teaser auf der Paywall.
  // Einziges Bild, das ein gesperrter Spot ausliefert.
  previewUrl: string | null;
  duration: string | null;
  route: [number, number][] | null; // Wanderroute (LineString-Koordinaten)
  elevation: ElevationProfile | null; // Höhenprofil (nur Wanderungen)
  lat: number | null;
  lng: number | null;
  parkingLat: number | null;
  parkingLng: number | null;
  transitLat: number | null;
  transitLng: number | null;
  // Zusätzliche Karten-Punkte (Wasserstellen, Hütten) mit optionalem Namen.
  waterStops: MapPoi[];
  huts: MapPoi[];
  difficulty: string | null;
  bestSeason: string | null;
  access: "oeffis" | "auto" | "beides" | null;
  priceLevel: string | null;
  area: string | null;
  fame: string | null;
  hasOpeningHours: boolean;
  phone: string | null;
  websiteUrl: string | null;
  ticketUrl: string | null;
  // Anzeigename des Ticket-Shops (lib/ticket-partners.ts) — nie der rohe DB-Code.
  ticketPartner: string | null;
  lakeName: string | null;
  googlePlaceId: string | null;
  // Übersetzung
  title: string;
  shortDesc: string | null;
  general: string | null;
  insiderTip: string | null;
  sectionA: string | null;
  sectionB: string | null;
  locationText: string | null;
  insiderAuthor: string | null;
  // Empfehlender Local (Insider-Tipp)
  localName: string | null;
  localRole: string | null;
  localAvatar: string | null;
  videoUrl: string | null; // 9:16-Video (leer/gesperrt = null)
  videoPosterUrl: string | null; // Auto-Standbild zum Video
  // Aus der Route erzeugtes 3D-Intro (scripts/render-intro.ts). Sprachneutral, eigenes
  // Asset, unabhängig vom hand-hochgeladenen videoUrl. Leer/gesperrt = null.
  introVideoUrl: string | null;
  /**
   * Kleine 720p-Fassung fürs Hintergrund-Autoplay der Story-Section (1,9 statt 5,1 MB je
   * Ansicht, Supabase-Egress-Diät 10.08.2026). KEINE eigene DB-Spalte: Der Dateiname ist
   * deterministisch (<slug>-<hash>-preview.mp4, gleicher Hash wie das Video), also wird
   * die URL hier abgeleitet. Fehlt die Datei doch einmal, fällt StoryMaker per onError
   * auf die grosse Fassung zurück.
   */
  introVideoPreviewUrl: string | null;
  introVideoPosterUrl: string | null;
};

export const getSpotDetail = cache(async function getSpotDetail(
  slug: string,
  locale: string,
): Promise<SpotDetail | null> {
  // Betrachter-Prüfung AUSSERHALB des Caches: viewerCanSeePro() liest Cookies, und
  // `unstable_cache` darf nichts anfassen, was zum Request gehört — dieselbe Ordnung
  // wie bei getExploreData (Begründung oben, "WARUM DER KATALOG GECACHT IST").
  const canSeePro = await viewerCanSeePro();
  return loadSpotDetail(slug, locale, canSeePro);
});

// Wie loadExploreData: Die Stufe (pro|public) gehört in den Schlüssel. Ohne sie würde
// der erste Pro-Kunde seine entsperrte Fassung für alle Gäste einfrieren — oder ein
// Gast die Paywall für zahlende Kunden. Admin-Änderungen kommen über updateTag(SPOTS_TAG)
// sofort an; die fünf Minuten sind nur das Sicherheitsnetz (EXPLORE_REVALIDATE).
// Vorher lief die Abfrage (2-3 Supabase-Queries) bei JEDEM Aufruf jeder Spot-Seite —
// also bei jedem Google-Besucher — komplett neu.
// Exportiert für die App-API (/api/app/v1), gleiche Regel wie bei loadExploreData: Die
// Betrachter-Prüfung bleibt draußen, hier geht nur der fertige Wert hinein.
export const loadSpotDetail = (
  slug: string,
  locale: string,
  canSeePro: boolean,
): Promise<SpotDetail | null> =>
  unstable_cache(
    () => querySpotDetail(slug, locale, canSeePro),
    ["spot-detail", slug, locale, canSeePro ? "pro" : "public"],
    { tags: [SPOTS_TAG], revalidate: EXPLORE_REVALIDATE },
  )();

async function querySpotDetail(
  slug: string,
  locale: string,
  canSeePro: boolean,
): Promise<SpotDetail | null> {
  // Service-Client, damit die Paywall-Seite eines Pro-Spots erscheinen kann; die
  // sensiblen Felder werden unten bei `locked` autoritativ genullt (kein Leak).
  const supabase = createServiceClient();
  const select =
    "slug, type, subtype, emoji, is_pro, duration, lat, lng, parking_lat, parking_lng, transit_lat, transit_lng, water_stops, huts, route_geojson, elevation_profile, difficulty, best_season, access, price_level, area, fame, has_opening_hours, phone, website_url, ticket_url, ticket_partner, lake_name, google_place_id, video_url, video_poster_url, intro_video_url, intro_video_poster_url, media(url, role, sort_order, blur_url, ai_origin), local:locals(id, name, role, avatar_url), spot_translations!inner(title, short_desc, general, insider_tip, section_a, section_b, location_text, insider_author, lang)";

  const run = (lang: string) =>
    supabase
      .from("spots")
      .select(select)
      .eq("slug", slug)
      .eq("status", "published")
      .eq("spot_translations.lang", lang)
      .maybeSingle();

  let { data, error } = await run(locale);
  // Fallback auf DE, wenn für die Sprache keine Übersetzung existiert
  if (!error && !data && locale !== "de") ({ data, error } = await run("de"));

  if (error) {
    console.error("getSpotDetail:", error.message);
    return null;
  }
  if (!data) return null;

  const tr = data.spot_translations as
    | Record<string, string | null>[]
    | Record<string, string | null>;
  const t = (Array.isArray(tr) ? tr[0] : tr) ?? {};

  const lc = data.local as
    | { id: string; name: string; role: string | null; avatar_url: string | null }
    | { id: string; name: string; role: string | null; avatar_url: string | null }[]
    | null;
  const local = Array.isArray(lc) ? lc[0] : lc;

  // Rolle des Locals in der Sprache des Nutzers (Migration 0033: locals.role_i18n).
  // Best-effort per Extra-Query -> fehlt die Spalte, bleibt die deutsche Rolle (kein Bruch der
  // Detailseite). Name & Foto sind sprachneutral.
  let localRole = local?.role ?? null;
  if (local?.id && locale !== "de") {
    const { data: ri } = await supabase
      .from("locals")
      .select("role_i18n")
      .eq("id", local.id)
      .maybeSingle();
    const roleI18n = (ri?.role_i18n ?? null) as Record<string, string> | null;
    if (roleI18n && roleI18n[locale]?.trim()) localRole = roleI18n[locale];
  }

  const rg = data.route_geojson as
    | { type?: string; coordinates?: [number, number][] }
    | null;
  const route =
    rg && rg.type === "LineString" && Array.isArray(rg.coordinates)
      ? rg.coordinates
      : null;

  const locked = data.is_pro && !canSeePro;

  // Gesperrter Pro-Spot für Nicht-Pro: NUR die für die Paywall nötigen Strukturfelder,
  // alle Inhalte/Standorte autoritativ genullt (die Seite rendert ohnehin nur die
  // Paywall). So verlässt kein Premium-Inhalt den Server – zusätzlich zur RLS (0017).
  if (locked) {
    return {
      slug: data.slug,
      type: data.type,
      subtype: null,
      emoji: null,
      isPro: true,
      locked: true,
      images: [],
      imageAiOrigins: [],
      previewUrl: heroPreviewFromMedia(data.media),
      duration: null,
      route: null,
      elevation: null,
      lat: null,
      lng: null,
      parkingLat: null,
      parkingLng: null,
      transitLat: null,
      transitLng: null,
      // Standorte eines gesperrten Pro-Spots bleiben geheim -> keine Punkte ausliefern.
      waterStops: [],
      huts: [],
      difficulty: null,
      bestSeason: null,
      access: null,
      priceLevel: null,
      area: null,
      fame: null,
      hasOpeningHours: false,
      phone: null,
      websiteUrl: null,
      ticketUrl: null,
      ticketPartner: null,
      lakeName: null,
      googlePlaceId: null,
      title: lockedName(locale),
      shortDesc: null,
      general: null,
      insiderTip: null,
      sectionA: null,
      sectionB: null,
      locationText: null,
      insiderAuthor: null,
      localName: null,
      localRole: null,
      localAvatar: null,
      videoUrl: null,
      videoPosterUrl: null,
      introVideoUrl: null,
      introVideoPreviewUrl: null,
      introVideoPosterUrl: null,
    };
  }

  return {
    slug: data.slug,
    type: data.type,
    subtype: data.subtype,
    emoji: data.emoji,
    isPro: data.is_pro,
    locked: false,
    images: imagesFromMedia(data.media),
    imageAiOrigins: aiOriginsFromMedia(data.media),
    previewUrl: null, // nicht gesperrt -> das echte Foto wird gezeigt
    duration: data.duration,
    route,
    elevation: (data.elevation_profile as ElevationProfile | null) ?? null,
    lat: data.lat,
    lng: data.lng,
    parkingLat: data.parking_lat,
    parkingLng: data.parking_lng,
    transitLat: data.transit_lat,
    transitLng: data.transit_lng,
    waterStops: parsePois(data.water_stops),
    huts: parsePois(data.huts),
    difficulty: data.difficulty,
    bestSeason: data.best_season,
    access: data.access,
    priceLevel: data.price_level,
    area: data.area,
    fame: data.fame,
    hasOpeningHours: data.has_opening_hours,
    phone: data.phone,
    websiteUrl: data.website_url,
    ticketUrl: data.ticket_url,
    // Roher Code aus dem WP-Import ("gyg") -> Anzeigename; unbekannt -> null.
    ticketPartner: ticketPartnerName(data.ticket_partner),
    lakeName: data.lake_name,
    googlePlaceId: data.google_place_id,
    title: (t.title as string) ?? data.slug,
    shortDesc: (t.short_desc as string) ?? null,
    general: (t.general as string) ?? null,
    insiderTip: (t.insider_tip as string) ?? null,
    sectionA: (t.section_a as string) ?? null,
    sectionB: (t.section_b as string) ?? null,
    locationText: (t.location_text as string) ?? null,
    insiderAuthor: (t.insider_author as string) ?? null,
    localName: local?.name ?? null,
    localRole,
    localAvatar: local?.avatar_url ?? null,
    videoUrl: (data.video_url as string | null) ?? null,
    videoPosterUrl: (data.video_poster_url as string | null) ?? null,
    introVideoUrl: (data.intro_video_url as string | null) ?? null,
    introVideoPreviewUrl:
      (data.intro_video_url as string | null)?.replace(/\.mp4$/, "-preview.mp4") ?? null,
    introVideoPosterUrl: (data.intro_video_poster_url as string | null) ?? null,
  };
}
