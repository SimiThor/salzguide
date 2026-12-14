// Daten der Regions- und Ideen-Seiten (Server). Pro entscheidet viewerCanSeePro AUSSERHALB der Caches.
import "server-only";
import { cache } from "react";
import { getExploreData, viewerCanSeePro } from "@/lib/spots";
import { loadExploreHome } from "@/lib/explore-home";
import { getSavedSlugs } from "@/lib/saved";
import { isLoggedIn } from "@/lib/viewer";
import { cookies } from "next/headers";
import { SEASON_COOKIE, seasonFromCookie, type Season } from "@/lib/season";

// cache(): generateMetadata und die Seite fragen dasselbe, gerechnet wird einmal je Anfrage.
export const loadListPageData = cache(async (locale: string) => {
  const canSeePro = await viewerCanSeePro();
  const [{ spots, categories }, home] = await Promise.all([
    getExploreData(locale),
    loadExploreHome(locale, canSeePro).catch(() => null),
  ]);
  return { canSeePro, spots, categories, home };
});

export async function loadViewerExtras(): Promise<{ saved: string[]; loggedIn: boolean; season: Season }> {
  const [saved, loggedIn, season] = await Promise.all([getSavedSlugs(), isLoggedIn(), initialSeason()]);
  return { saved: [...saved], loggedIn, season };
}

/** Die Saison fürs erste Bild: die gemerkte Wahl (Cookie), sonst die zum Datum. Damit nichts umspringt (lib/season.ts). */
export async function initialSeason(): Promise<Season> {
  return seasonFromCookie((await cookies()).get(SEASON_COOKIE)?.value);
}
