// Interesse in Entdecken zählen, Server-Seite (Migration 0088). Regeln und Arten: lib/explore-interest-track.ts.
import "server-only";
import { createServiceClient } from "./supabase/service";
import { exploreInterestKey, type ExploreInterestDim } from "./explore-interest-track";

export type InterestPlatform = "web" | "app";

/** Antwort der Datenbank: gezählt, ungültig verworfen, Tagesgrenze erreicht, oder keine Antwort (Zeit, Fehler). */
export type InterestResult = "ok" | "skip" | "capped" | "none";

/**
 * Eine Tageszahl um eins erhöhen. Best effort: wirft nie und wartet höchstens 800 ms, ein fehlendes Protokoll ist
 * kein Fehler. Gespeichert werden nur Tag, Plattform, Sprache, Saison, Art, Schlüssel und die Anzahl, nie eine Person.
 */
export async function logExploreInterest(input: {
  platform: InterestPlatform;
  lang: string;
  season: unknown;
  dim: ExploreInterestDim;
  key: unknown;
}): Promise<InterestResult> {
  const key = exploreInterestKey(input.dim, input.key);
  if (!key || !/^[a-z]{2}$/.test(input.lang)) return "skip";
  const season = input.season === "summer" || input.season === "winter" ? input.season : "all";
  try {
    const res = await Promise.race([
      createServiceClient().rpc("log_explore_interest", {
        p_platform: input.platform,
        p_lang: input.lang,
        p_season: season,
        p_dim: input.dim,
        p_key: key,
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 800)),
    ]);
    const answer = res?.data;
    return answer === "ok" || answer === "skip" || answer === "capped" ? answer : "none";
  } catch {
    return "none"; // bewusst still
  }
}
