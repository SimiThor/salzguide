// Daten der Regions- und Ideen-Seiten (Server). Pro entscheidet viewerCanSeePro AUSSERHALB der Caches.
import "server-only";
import { cache } from "react";
import { getExploreData, viewerCanSeePro } from "@/lib/spots";
import { loadExploreHome } from "@/lib/explore-home";
import { getSavedSlugs } from "@/lib/saved";
import { isLoggedIn } from "@/lib/viewer";

// cache(): generateMetadata und die Seite fragen dasselbe, gerechnet wird einmal je Anfrage.
export const loadListPageData = cache(async (locale: string) => {
  const canSeePro = await viewerCanSeePro();
  const [{ spots, categories }, home] = await Promise.all([
    getExploreData(locale),
    loadExploreHome(locale, canSeePro).catch(() => null),
  ]);
  return { canSeePro, spots, categories, home };
});

export async function loadViewerExtras(): Promise<{ saved: string[]; loggedIn: boolean }> {
  const [saved, loggedIn] = await Promise.all([getSavedSlugs(), isLoggedIn()]);
  return { saved: [...saved], loggedIn };
}
