import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { alternatesFor, ogFor } from "@/lib/metadata";
import { breadcrumbLd, spotListLd } from "@/lib/jsonld";
import type { HomeRegion } from "@/lib/explore-feed";
import type { Season } from "@/lib/season";
import JsonLd from "@/components/JsonLd";
import ExploreShell from "@/components/explore/ExploreShell";
import ExploreListPage, { type ListSeason } from "@/components/explore/ExploreListPage";
import { loadListPageData, loadViewerExtras } from "@/components/explore/list-page-data";

type Params = Promise<{ locale: string; key: string }>;

const KEY = /^[a-z][a-z0-9-]{0,39}$/;

// Eine Region aus der Startliste (Wohin geht's?). Es gibt nur Regionen, die dieser Betrachter auch als Kachel sieht:
// Eine Region, die für Gäste nur aus Geheimtipps bestünde, ist für Gäste nicht da (404), so verrät auch die Adresse nichts.
async function findRegion(locale: string, key: string) {
  if (!KEY.test(key)) return null;
  const { home, spots, categories } = await loadListPageData(locale);
  if (!home) return null;
  const summer = home.summer.regions.find((r) => r.key === key) ?? null;
  const winter = home.winter.regions.find((r) => r.key === key) ?? null;
  if (!summer && !winter) return null;
  return { summer, winter, spots, categories };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, key } = await params;
  const found = await findRegion(locale, key);
  if (!found) return {};
  const r = (found.summer ?? found.winter) as HomeRegion;
  const t = await getTranslations({ locale, namespace: "Meta" });
  const title = t("regionTitle", { name: r.name });
  const description = r.line
    ? t("regionDescription", { name: r.name, line: r.line.replace(/[.!?]\s*$/, "") })
    : t("regionDescriptionPlain", { name: r.name });
  const cover = found.spots.find((s) => s.slug === r.coverSlug && !s.locked);
  const path = `/region/${key}`;
  return {
    title,
    description,
    alternates: alternatesFor(locale, path),
    ...ogFor({ locale, path, title, description, image: cover?.imageUrl ?? undefined }),
  };
}

export default async function RegionPage({ params }: { params: Params }) {
  const { locale, key } = await params;
  setRequestLocale(locale);
  const found = await findRegion(locale, key);
  if (!found) notFound();
  const [extras, t, tNav] = await Promise.all([
    loadViewerExtras(),
    getTranslations("Explore"),
    getTranslations("Nav"),
  ]);
  const toList = (r: HomeRegion | null): ListSeason =>
    r && {
      title: r.name,
      // Ohne Fahrzeit (Stadt) nichts: Die Zeile der Region steht schon darüber.
      sub: r.driveMinutes == null ? null : t("driveTime", { minutes: r.driveMinutes }),
      coverSlug: r.coverSlug,
      coverPhoto: r.coverPhoto ?? null,
      slugs: r.slugs,
      lockedCount: r.lockedCount,
      teaserSlugs: r.teaserSlugs ?? [],
      tileSlug: r.tileSlug ?? null,
    };
  const data: Record<Season, ListSeason> = { summer: toList(found.summer), winter: toList(found.winter) };
  const main = (found.summer ?? found.winter) as HomeRegion;
  const scope = [...new Set([...(found.summer?.slugs ?? []), ...(found.winter?.slugs ?? [])])];
  const free = scope
    .map((s) => found.spots.find((x) => x.slug === s))
    .filter((s): s is NonNullable<typeof s> => s != null && !s.locked && !s.isPro);

  return (
    <>
      <JsonLd
        data={breadcrumbLd(locale, [
          { name: "SalzGuide", path: "" },
          { name: tNav("explore"), path: "/explore" },
          { name: main.name },
        ])}
      />
      <JsonLd data={spotListLd(locale, main.name, free)} />
      <ExploreShell
        spots={found.spots}
        categories={found.categories}
        savedSlugs={extras.saved}
        loggedIn={extras.loggedIn}
        scopeSlugs={scope}
        initialSeason={extras.season}
        viewKey={`region:${key}`}
      >
        <ExploreListPage
          data={data}
          spots={found.spots}
          from="explore_region"
          von={`region:${key}`}
          secretsLabel={{
            summer: t("regionSecrets", { count: (found.summer?.lockedCount ?? 0) - (found.summer?.teaserSlugs?.length ?? 0) }),
            winter: t("regionSecrets", { count: (found.winter?.lockedCount ?? 0) - (found.winter?.teaserSlugs?.length ?? 0) }),
          }}
        />
      </ExploreShell>
    </>
  );
}
