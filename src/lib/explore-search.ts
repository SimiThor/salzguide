// Suche in Entdecken, gemeinsam für App (/api/app/v1/explore/search) und Web (/api/explore/search).
// NUR am Server und nur hinter einer eigenen Such-Grenze aufrufen (appSearchRateLimit / webSearchRateLimit):
// Jede neue Suche fragt die Datenbank.
//
// Wer Pro sehen darf, entscheidet der Aufrufer AUSSERHALB jedes Caches (appCanSeePro / viewerCanSeePro).
import "server-only";
import { logOps } from "./ops";
import { createServiceClient } from "./supabase/service";
import { loadExploreHome, searchExplore } from "./explore-home";
import { EVENT_CATEGORIES, startOfViennaDayIso, type EventCategory } from "./events-format";
import {
  EMPTY_SEARCH,
  eventsPageFor,
  isEmptySearch,
  searchEvents,
  toHits,
  type ExploreSearchResult,
  type SearchableEvent,
  type Season,
} from "./explore-home-shape";

/**
 * Suchen und das Ergebnis auf das beschränken, was die Startseite DIESES Betrachters auch zeigt: Regionen und
 * Ideen ohne Kachel (z. B. eine Region, die für Gäste nur aus Geheimtipps besteht) fallen weg, sonst führte ein
 * Treffer ins Leere. Gezählt wird hier nichts: Ein Suchwort zählt erst, wenn es fertig ist (der Client meldet es,
 * lib/explore-interest-track.ts), sonst zählte jede Anfrage beim Tippen ("wan", "wand", ...).
 */
export async function runExploreSearch(
  lang: string,
  q: string,
  season: Season | null,
  canSeePro: boolean,
): Promise<ExploreSearchResult> {
  const events = await loadSearchEvents(lang);
  // Zeit- und Event-Wörter („heute“, „am Wochenende“, „gratis“) filtern die Events. Für Spots, Regionen und Ideen
  // bleibt nur der Rest übrig: „heute“ allein sucht dort nichts, statt Spots mit „heute“ im Text zu zeigen.
  const found = searchEvents(events, q, lang);
  const spotQ = found.query.spotQuery.trim();
  const [result, home] = await Promise.all([
    spotQ.length >= 2 ? searchExplore(lang, spotQ, season, canSeePro) : Promise.resolve(EMPTY_SEARCH),
    loadExploreHome(lang, canSeePro),
  ]);
  const shown = (r: ExploreSearchResult, s: Season | null): ExploreSearchResult => {
    const seasons = s ? [home[s]] : [home.summer, home.winter];
    const regions = new Set(seasons.flatMap((x) => x.regions.map((r) => r.key)));
    const ideas = new Set(seasons.flatMap((x) => x.ideas.map((i) => i.key)));
    return {
      ...r,
      regions: r.regions.filter((k) => regions.has(k)),
      ideas: r.ideas.filter((k) => ideas.has(k)),
    };
  };
  const filtered: ExploreSearchResult = {
    ...shown(result, season),
    events: toHits(found.list),
    eventsPage: eventsPageFor(found),
  };
  // Leer in dieser Saison: Hat die andere etwas zu genau diesem Wort, bietet die Suche den Wechsel an. Kostet eine
  // zweite Abfrage, aber nur bei leerem Ergebnis. Events gehören zu keiner Saison und zählen hier nicht mit.
  if (season && spotQ.length >= 2 && isEmptySearch(filtered)) {
    const other: Season = season === "summer" ? "winter" : "summer";
    const there = shown(await searchExplore(lang, spotQ, other, canSeePro), other);
    if (there.spots.length > 0 || there.lockedCount > 0) filtered.otherSeason = other;
  }
  return filtered;
}

// ── Events für die Suche ───────────────────────────────────────────────────────────────────────────────────────
// Kommende, veröffentlichte Events, je Sprache 5 Minuten im Speicher dieser Server-Instanz gemerkt: So fragt nicht
// jede Suche die Datenbank. Events sind öffentlich (kein Pro), darum ist die Liste für alle Betrachter gleich. Ein
// neu veröffentlichtes Event ist nach höchstens 5 Minuten auffindbar. Geht das Laden schief, sucht die Suche ohne
// Events weiter, statt ganz auszufallen.

type EventRow = {
  id: string;
  title: string;
  title_en: string | null;
  description: string | null;
  description_en: string | null;
  emoji: string | null;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  location_name: string | null;
  is_highlight: boolean;
  category: string | null;
  is_free: boolean | null;
  translations: Record<string, { title?: string; description?: string } | undefined> | null;
};

const EVENTS_TTL_MS = 5 * 60_000;
const eventsCache = new Map<string, { at: number; events: Promise<SearchableEvent[]> }>();

function loadSearchEvents(lang: string): Promise<SearchableEvent[]> {
  const hit = eventsCache.get(lang);
  if (hit && Date.now() - hit.at < EVENTS_TTL_MS) return hit.events;
  const events = fetchSearchEvents(lang).catch(async (error: unknown) => {
    eventsCache.delete(lang); // beim nächsten Mal neu versuchen
    await logOps("server_error", { error, path: "/api/explore/search", group: "explore-search-events" });
    return [];
  });
  eventsCache.set(lang, { at: Date.now(), events });
  return events;
}

async function fetchSearchEvents(lang: string): Promise<SearchableEvent[]> {
  const now = new Date();
  const { data, error } = await createServiceClient()
    .from("events")
    .select(
      "id, title, title_en, description, description_en, emoji, starts_at, ends_at, all_day, location_name, is_highlight, category, is_free, translations",
    )
    .eq("status", "published")
    .or(`ends_at.gte.${now.toISOString()},and(ends_at.is.null,starts_at.gte.${startOfViennaDayIso(now)})`)
    .order("starts_at", { ascending: true })
    .limit(500);
  if (error) throw new Error(error.message);
  return ((data ?? []) as EventRow[]).map((r) => {
    const t = r.translations?.[lang];
    return {
      id: r.id,
      title: t?.title?.trim() || (lang === "en" ? r.title_en?.trim() : "") || r.title,
      titleDe: r.title,
      description:
        t?.description?.trim() || (lang === "en" ? r.description_en?.trim() : "") || r.description,
      emoji: r.emoji,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      allDay: r.all_day,
      locationName: r.location_name,
      category: (EVENT_CATEGORIES as string[]).includes(r.category ?? "") ? (r.category as EventCategory) : "kultur",
      isFree: r.is_free === true,
      isHighlight: r.is_highlight,
    };
  });
}
