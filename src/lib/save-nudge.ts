// Merken-Anstoß (Entdecken, Conversion): Wer als Nicht-Pro den 2. Spot DERSELBEN Region merkt, sieht einmal eine
// kleine Karte „<Region>: noch N Geheimtipps" (components/SaveNudge.tsx). Hier steht nur die Rechnung dafür, am Server:
// Region des gemerkten Spots und die Zahl der Geheimtipps dieser Region in der aktuellen Saison.
//
// Es geht NUR eine Zahl und der Regionsname hinaus, nie ein Pro-Slug, -Titel oder -Ort (gleiche Regel wie der Feed für Gäste).
import "server-only";
import { cookies } from "next/headers";
import { LOCALE_CODES } from "@/i18n/locales";
import { SEASON_COOKIE, seasonFromCookie } from "@/lib/season";
import { regionMembers } from "@/lib/explore-feed";
import { loadExploreHomeConfig, loadSpotFacts } from "@/lib/explore-home";
import { viewerCanSeePro } from "@/lib/spots";

export type SaveNudgeInfo = {
  /** Schlüssel der Region, wie in `/pro?von=region:<key>`. */
  region: string;
  /** Name in der Sprache des Besuchers. */
  name: string;
  /** Geheimtipps der Region in der aktuellen Saison (immer mindestens 1). */
  locked: number;
};

/**
 * Region und Geheimtipp-Zahl zu einem gerade gemerkten Spot, oder null: Pro sieht nichts davon, Spots ohne Region
 * und Regionen ohne Geheimtipp in dieser Saison ebenso. Jeder Fehler ergibt null, der Anstoß darf das Merken nie stören.
 */
export async function saveNudgeFor(slug: string, locale: string | undefined): Promise<SaveNudgeInfo | null> {
  try {
    if (!locale || !LOCALE_CODES.includes(locale)) return null;
    if (await viewerCanSeePro()) return null;
    const [config, facts, jar] = await Promise.all([loadExploreHomeConfig(locale), loadSpotFacts(), cookies()]);
    const spot = facts.find((f) => f.slug === slug);
    const key = spot?.area ? config.areaRegion[spot.area] : undefined;
    const region = key ? config.regions.find((r) => r.key === key) : undefined;
    if (!region) return null;
    const season = seasonFromCookie(jar.get(SEASON_COOKIE)?.value);
    const inSeason = facts.filter((f) => f.seasons.includes(season));
    const locked = regionMembers(config, inSeason, region.key).filter((f) => f.isPro).length;
    return locked > 0 ? { region: region.key, name: region.name, locked } : null;
  } catch {
    return null;
  }
}
