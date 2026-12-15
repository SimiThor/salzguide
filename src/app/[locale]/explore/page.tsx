import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getExploreData, viewerCanSeePro } from "@/lib/spots";
import { getSavedSlugs } from "@/lib/saved";
import { isLoggedIn } from "@/lib/viewer";
import { alternatesFor, ogFor } from "@/lib/metadata";
import { getUtilitySummary } from "@/lib/utility-summary";
import { loadExploreHome } from "@/lib/explore-home";
import { initialSeason } from "@/components/explore/list-page-data";
import ExploreShell from "@/components/explore/ExploreShell";
import ExploreHead from "@/components/explore/ExploreSearch";
import ExploreFeed from "@/components/explore/ExploreFeed";
import { exploreSearchLinks } from "@/components/explore/search-links";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Meta" });
  return {
    title: t("exploreTitle"),
    description: t("exploreDescription"),
    alternates: alternatesFor(locale, "/explore"),
    ...ogFor({
      locale,
      path: "/explore",
      title: t("exploreTitle"),
      description: t("exploreDescription"),
    }),
  };
}

// Entdecken: Liste zuerst (Regionen, erster Besuch, Ideen, Geheimtipps), Karte auf Tipp (Handy) bzw. daneben (ab md).
// Wer Pro sehen darf, entscheidet viewerCanSeePro AUSSERHALB der Caches; Gäste bekommen von Geheimtipps nur Zahlen.
export default async function ExplorePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const canSeePro = await viewerCanSeePro();
  const [{ spots, categories }, home, saved, loggedIn, t, hasEvents, season] = await Promise.all([
    getExploreData(locale),
    loadExploreHome(locale, canSeePro).catch(() => null),
    getSavedSlugs(),
    isLoggedIn(),
    getTranslations("Explore"),
    // Events-Idee nur, wenn es sicher kommende Events gibt. Höchstens 600 ms warten, die Seite geht vor; im Zweifel
    // ohne Events-Idee (sie führte sonst auf eine leere Seite).
    Promise.race([
      getUtilitySummary().then((u) => u.hasEvents),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 600)),
    ]).catch(() => false),
    initialSeason(),
  ]);
  const links = home ? exploreSearchLinks(home, hasEvents) : null;

  return (
    <>
      <h1 className="sr-only">{t("pageHeading")}</h1>
      <ExploreShell spots={spots} categories={categories} savedSlugs={[...saved]} loggedIn={loggedIn} initialSeason={season} viewKey="explore">
        <ExploreHead
          spots={spots}
          categories={categories}
          regions={links?.regions ?? { summer: [], winter: [] }}
          ideas={links?.ideas ?? { summer: [], winter: [] }}
          firstVisit={home ? { summer: home.summer.firstVisit?.slugs ?? [], winter: home.winter.firstVisit?.slugs ?? [] } : undefined}
        />
        {home ? (
          <ExploreFeed home={home} spots={spots} hasEvents={hasEvents} />
        ) : (
          <p className="px-4 text-sm text-muted md:px-6">{t("empty")}</p>
        )}
      </ExploreShell>
    </>
  );
}
