// Entdecken neu: Regionen, Ideen und Suche lesen. NUR am Server: die Tabellen aus 0081/0082 sind für
// anon und authenticated gesperrt, gelesen wird mit dem Service-Schlüssel.
//
// Wie bei loadExploreData (spots.ts): Wer Pro sehen darf, entscheidet der Aufrufer AUSSERHALB des Caches
// (viewerCanSeePro / appCanSeePro) und gibt es als Wert herein. Der Wert gehört in jeden Cache-Schlüssel,
// sonst bekäme ein Gast die Fassung eines Pro-Kunden.
//
// App: /api/app/v1/explore/home und /api/app/v1/explore/search. Das Web ruft dieselben Funktionen.
import "server-only";
import { unstable_cache } from "next/cache";
import { createServiceClient } from "./supabase/service";
import { EXPLORE_REVALIDATE, SPOTS_TAG, aiOriginsFromMedia, imagesFromMedia, loadExploreCatalog } from "./spots";
import { buildExploreHome, type ExploreHome, type FeedSpotFact } from "./explore-feed";
import { LOCALE_CODES } from "@/i18n/locales";
import {
  EMPTY_SEARCH,
  normalizeQuery,
  parseSearchResult,
  searchCacheKey,
  pickText,
  type ExploreHomeConfig,
  type ExploreSearchResult,
  type Season,
} from "./explore-home-shape";

export type { ExploreHomeConfig, ExploreIdea, ExploreRegion } from "./explore-home-shape";

// Die Config liegt ohne Pro-Stufe im Cache und darf darum nur freie Spots nennen: Auch die ID eines
// Geheimtipps ist geheim (aus ihr liesse sich ohne LOCKED_PIN_SALT der Versatz seines Pins ableiten, locked-pins.ts).
// Verknüpft jemand später einen Pro-Spot mit einer Idee oder als Titelbild, fällt er hier weg.
async function queryHomeConfig(locale: string): Promise<ExploreHomeConfig> {
  const db = createServiceClient();
  const [regions, areas, ideas, ideaSpots] = await Promise.all([
    db.from("explore_regions").select("key, sort_order, drive_minutes, cover_summer, cover_winter, min_spots, texts")
      .eq("is_active", true).order("sort_order"),
    db.from("explore_area_regions").select("area, region_key"),
    db.from("explore_ideas").select("key, placement, kind, seasons, sort_order, cover_spot, match_categories, texts")
      .eq("is_active", true).order("sort_order"),
    db.from("explore_idea_spots").select("idea_key, spot_id, sort_order, spots!inner(is_pro, status)")
      .eq("spots.is_pro", false).eq("spots.status", "published").order("sort_order"),
  ]);
  const err = regions.error ?? areas.error ?? ideas.error ?? ideaSpots.error;
  if (err) throw new Error(`explore home config: ${err.message}`);

  const coverIds = [
    ...(regions.data ?? []).flatMap((r) => [r.cover_summer, r.cover_winter]),
    ...(ideas.data ?? []).map((i) => i.cover_spot),
  ].filter((id): id is string => typeof id === "string");
  const free = new Set<string>();
  if (coverIds.length) {
    const { data, error } = await db.from("spots").select("id")
      .in("id", [...new Set(coverIds)]).eq("is_pro", false).eq("status", "published");
    if (error) throw new Error(`explore home covers: ${error.message}`);
    for (const r of data ?? []) free.add(r.id);
  }
  const freeOrNull = (id: string | null) => (id && free.has(id) ? id : null);

  const spotsByIdea = new Map<string, string[]>();
  for (const r of ideaSpots.data ?? []) {
    const list = spotsByIdea.get(r.idea_key) ?? [];
    list.push(r.spot_id);
    spotsByIdea.set(r.idea_key, list);
  }

  return {
    regions: (regions.data ?? []).map((r) => ({
      key: r.key,
      name: pickText(r.texts, locale, "name") ?? r.key,
      line: pickText(r.texts, locale, "line"),
      driveMinutes: r.drive_minutes,
      minSpots: r.min_spots,
      coverSummer: freeOrNull(r.cover_summer),
      coverWinter: freeOrNull(r.cover_winter),
    })),
    areaRegion: Object.fromEntries((areas.data ?? []).map((a) => [a.area, a.region_key])),
    ideas: (ideas.data ?? []).map((i) => ({
      key: i.key,
      placement: i.placement,
      kind: i.kind,
      seasons: i.seasons,
      title: pickText(i.texts, locale, "title") ?? i.key,
      line: pickText(i.texts, locale, "line"),
      coverSpot: freeOrNull(i.cover_spot),
      matchCategories: i.match_categories ?? [],
      spotIds: spotsByIdea.get(i.key) ?? [],
    })),
  };
}

/** Regionen, Ort-Zuordnung und Ideen je Sprache. Nur freie Spots, darum ohne Pro im Schlüssel. */
export const loadExploreHomeConfig = (locale: string): Promise<ExploreHomeConfig> =>
  unstable_cache(() => queryHomeConfig(locale), ["explore-home", locale], {
    tags: [SPOTS_TAG],
    revalidate: EXPLORE_REVALIDATE,
  })();

// Ort, Saisonen und Kategorien JEDES veröffentlichten Spots, auch der Geheimtipps. Bleibt am Server: Daraus
// rechnet buildExploreHome Zahlen und Listen, ausgeliefert wird nur sein Ergebnis.
async function querySpotFacts(): Promise<FeedSpotFact[]> {
  const { data, error } = await createServiceClient()
    .from("spots")
    .select("id, slug, is_pro, area, seasons, spot_categories(categories(key, season)), media(url, role, sort_order, ai_origin)")
    .eq("status", "published");
  if (error) throw new Error(`explore spot facts: ${error.message}`);
  return (data ?? []).map((s) => {
    const links = (s.spot_categories ?? []) as {
      categories: { key: string; season: string } | { key: string; season: string }[] | null;
    }[];
    return {
      id: s.id,
      slug: s.slug,
      isPro: s.is_pro === true,
      area: s.area ?? null,
      seasons: s.seasons ?? [],
      categories: links.flatMap((l) => (Array.isArray(l.categories) ? l.categories : l.categories ? [l.categories] : [])),
      // Ersatzfotos für Kacheln (explore-feed.ts coverOf). Von Pro-Spots nie: Ihre Fotos verlassen den Server nicht.
      morePhotos:
        s.is_pro === true
          ? []
          : imagesFromMedia(s.media)
              .map((url, i) => ({ url, aiOrigin: aiOriginsFromMedia(s.media)[i] ?? null }))
              .slice(1),
    };
  });
}

export const loadSpotFacts = unstable_cache(querySpotFacts, ["explore-spot-facts-v2"], {
  tags: [SPOTS_TAG],
  revalidate: EXPLORE_REVALIDATE,
});

/**
 * Die Startseite für Sommer und Winter. canSeePro kommt vom Aufrufer (außerhalb des Caches) und wählt die
 * Katalog-Fassung. Gerechnet wird je Anfrage aus drei gecachten Teilen; die Rechnung selbst ist klein. Ein
 * äußerer unstable_cache würde die inneren Caches nicht lesen (Next liest verschachtelt nicht) und bei jedem
 * Ablauf alles frisch abfragen.
 */
export async function loadExploreHome(locale: string, canSeePro: boolean): Promise<ExploreHome> {
  const [config, facts, catalogAndIds] = await Promise.all([
    loadExploreHomeConfig(locale),
    loadSpotFacts(),
    loadExploreCatalog(locale, canSeePro),
  ]);
  const { data: catalog, lockedIds } = catalogAndIds;
  // loadExploreData liefert bei einem Datenbankfehler still eine leere Liste. Ohne Karten wäre der Feed leer.
  if (catalog.spots.length === 0) throw new Error("explore home: Katalog leer");
  const cards = new Set(catalog.spots.filter((s) => !s.locked).map((s) => s.slug));
  const lockedTokens = new Map(Object.entries(lockedIds).map(([token, id]) => [id, token]));
  return buildExploreHome({ config, facts, shelves: catalog.categories, cards, canSeePro, lockedTokens });
}

async function querySearch(locale: string, q: string, season: Season | null, canSeePro: boolean) {
  const { data, error } = await createServiceClient().rpc("search_explore", {
    p_lang: locale,
    p_query: q,
    p_season: season,
    p_can_see_pro: canSeePro,
    p_limit: 8,
  });
  if (error) throw new Error(`search_explore: ${error.message}`);
  return parseSearchResult(data);
}

/**
 * Suche für Entdecken. canSeePro kommt vom Aufrufer (außerhalb des Caches). Gleiche Suchen innerhalb von
 * fünf Minuten kommen aus dem Cache und kosten die Datenbank nichts.
 */
export async function searchExplore(
  locale: string,
  query: unknown,
  season: Season | null,
  canSeePro: boolean,
): Promise<ExploreSearchResult> {
  const q = normalizeQuery(query);
  // Nur echte Sprachen: jede andere Zeichenfolge wäre ein eigener Cache-Eintrag.
  if (!q || !LOCALE_CODES.includes(locale)) return EMPTY_SEARCH;
  const key = searchCacheKey(q);
  if (!key) return EMPTY_SEARCH;
  // Achtung: Nur hinter einer eigenen Such-Grenze aufrufen (appSearchRateLimit), die Suche fragt die Datenbank.
  return unstable_cache(() => querySearch(locale, key, season, canSeePro),
    ["explore-search", locale, season ?? "all", canSeePro ? "pro" : "public", key],
    { tags: [SPOTS_TAG], revalidate: EXPLORE_REVALIDATE },
  )();
}
