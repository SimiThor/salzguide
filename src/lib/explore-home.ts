// Entdecken neu: Regionen, Ideen und Suche lesen. NUR am Server: die Tabellen aus 0081/0082 sind für
// anon und authenticated gesperrt, gelesen wird mit dem Service-Schlüssel.
//
// Wie bei loadExploreData (spots.ts): Wer Pro sehen darf, entscheidet der Aufrufer AUSSERHALB des Caches
// (viewerCanSeePro / appCanSeePro) und gibt es als Wert herein. Der Wert gehört in jeden Cache-Schlüssel,
// sonst bekäme ein Gast die Fassung eines Pro-Kunden.
//
// Noch ruft niemand diese Funktionen auf (Etappe 2: nur Daten). Die Schnittstelle mit Rate-Limit kommt in
// Etappe 3, dann für Web und App aus derselben Quelle.
import "server-only";
import { unstable_cache } from "next/cache";
import { createServiceClient } from "./supabase/service";
import { EXPLORE_REVALIDATE, SPOTS_TAG } from "./spots";
import { LOCALE_CODES } from "@/i18n/locales";
import {
  EMPTY_SEARCH,
  normalizeQuery,
  parseSearchResult,
  searchCacheKey,
  pickText,
  type ExploreSearchResult,
  type Season,
} from "./explore-home-shape";

export interface ExploreRegion {
  key: string;
  name: string;
  line: string | null;
  driveMinutes: number | null;
  minSpots: number;
  coverSummer: string | null;
  coverWinter: string | null;
}

export interface ExploreIdea {
  key: string;
  placement: "ideas" | "first_visit";
  kind: "spots" | "tours" | "events";
  seasons: Season[];
  title: string;
  line: string | null;
  coverSpot: string | null;
  matchCategories: string[];
  /** IDs freier, veröffentlichter Spots in Reihenfolge. Pro-Spots fallen schon beim Lesen weg. */
  spotIds: string[];
}

export interface ExploreHomeConfig {
  regions: ExploreRegion[];
  /** Ort (spots.area) -> Region. Orte ohne Eintrag gehören zu keiner Region. */
  areaRegion: Record<string, string>;
  ideas: ExploreIdea[];
}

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
  // Achtung: Ohne Rate-Limit davor nicht an eine Route hängen (kommt in Etappe 3).
  return unstable_cache(() => querySearch(locale, key, season, canSeePro),
    ["explore-search", locale, season ?? "all", canSeePro ? "pro" : "public", key],
    { tags: [SPOTS_TAG], revalidate: EXPLORE_REVALIDATE },
  )();
}
