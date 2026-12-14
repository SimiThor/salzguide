// Suche in Entdecken, gemeinsam für App (/api/app/v1/explore/search) und Web (/api/explore/search).
// NUR am Server und nur hinter einer eigenen Such-Grenze aufrufen (appSearchRateLimit / webSearchRateLimit):
// Jede neue Suche fragt die Datenbank.
//
// Wer Pro sehen darf, entscheidet der Aufrufer AUSSERHALB jedes Caches (appCanSeePro / viewerCanSeePro).
import { after } from "next/server";
import "server-only";
import { createServiceClient } from "./supabase/service";
import { loadExploreHome, searchExplore } from "./explore-home";
import { isEmptySearch, searchMissKey, type ExploreSearchResult, type Season } from "./explore-home-shape";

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
  const [result, home] = await Promise.all([
    searchExplore(lang, q, season, canSeePro),
    loadExploreHome(lang, canSeePro),
  ]);
  const seasons = season ? [home[season]] : [home.summer, home.winter];
  const regions = new Set(seasons.flatMap((x) => x.regions.map((r) => r.key)));
  const ideas = new Set(seasons.flatMap((x) => x.ideas.map((i) => i.key)));
  const filtered: ExploreSearchResult = {
    ...result,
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
