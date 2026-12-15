// Suche in Entdecken, gemeinsam für App (/api/app/v1/explore/search) und Web (/api/explore/search).
// NUR am Server und nur hinter einer eigenen Such-Grenze aufrufen (appSearchRateLimit / webSearchRateLimit):
// Jede neue Suche fragt die Datenbank.
//
// Wer Pro sehen darf, entscheidet der Aufrufer AUSSERHALB jedes Caches (appCanSeePro / viewerCanSeePro).
import { after } from "next/server";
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
  searchMissKey,
  toHits,
  type ExploreSearchResult,
  type SearchableEvent,
  type Season,
} from "./explore-home-shape";

/**
 * Suchen und das Ergebnis auf das beschränken, was die Startseite DIESES Betrachters auch zeigt: Regionen und
 * Ideen ohne Kachel (z. B. eine Region, die für Gäste nur aus Geheimtipps besteht) fallen weg, sonst führte ein
 * Treffer ins Leere. Findet die Suche gar nichts, wird der Suchtext gefiltert protokolliert (searchMissKey).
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
  const seasons = season ? [home[season]] : [home.summer, home.winter];
  const regions = new Set(seasons.flatMap((x) => x.regions.map((r) => r.key)));
  const ideas = new Set(seasons.flatMap((x) => x.ideas.map((i) => i.key)));
  const filtered: ExploreSearchResult = {
    ...result,
    events: toHits(found.list),
    eventsPage: eventsPageFor(found),
    regions: result.regions.filter((k) => regions.has(k)),
    ideas: result.ideas.filter((k) => ideas.has(k)),
  };
  if (isEmptySearch(filtered)) {
    // Nach der Antwort zählen, damit eine leere Suche nicht auf die Datenbank wartet. Außerhalb einer Anfrage
    // (Prüf-Skripte rufen die Route direkt) gibt es kein after(): dann einfach nebenher.
    try {
      after(() => logExploreSearchMiss(lang, q, season));
    } catch {
      void logExploreSearchMiss(lang, q, season);
    }
  }
  return filtered;
}

/**
 * Suche ohne Treffer zählen (Migration 0084). Best effort: Ein Fehler hier darf die Suche nie stören, darum wird
 * nichts geworfen und nicht lange gewartet. Gespeichert werden nur Tag, Sprache, Saison, die gefilterte Normalform
 * des Suchtexts und eine Anzahl, nie eine Person oder IP. Gelöscht nach 90 Tagen (data-retention.ts).
 */
async function logExploreSearchMiss(lang: string, q: string, season: Season | null): Promise<void> {
  const key = searchMissKey(q);
  if (!key) return;
  try {
    await Promise.race([
      createServiceClient().rpc("log_explore_search_miss", {
        p_lang: lang,
        p_q: key,
        p_season: season ?? "all",
      }),
      new Promise((resolve) => setTimeout(resolve, 800)),
    ]);
  } catch {
    // bewusst still: ein fehlendes Protokoll ist kein Fehler der Suche
  }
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
