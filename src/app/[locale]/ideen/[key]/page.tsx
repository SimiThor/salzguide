import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { alternatesFor, ogFor } from "@/lib/metadata";
import { breadcrumbLd, spotListLd } from "@/lib/jsonld";
import type { HomeSeason } from "@/lib/explore-feed";
import type { Season } from "@/lib/season";
import JsonLd from "@/components/JsonLd";
import ExploreShell from "@/components/explore/ExploreShell";
import ExploreListPage, { type ListSeason } from "@/components/explore/ExploreListPage";
import { loadListPageData, loadViewerExtras } from "@/components/explore/list-page-data";
import { FIRST_VISIT_KEY } from "@/components/explore/search-links";

type Params = Promise<{ locale: string; key: string }>;

const KEY = /^[a-z][a-z0-9-]{0,39}$/;

type Found = {
  summer: ListSeason;
  winter: ListSeason;
  kind: "spots" | "tours" | "events";
  title: string;
  line: string | null;
  coverSlug: string | null;
};

// Eine Idee aus der Startliste. Touren und Events haben ihre eigenen Seiten, dorthin geht es weiter.
async function findIdea(locale: string, key: string, firstVisitTitle: string): Promise<(Found & { data: Awaited<ReturnType<typeof loadListPageData>> }) | null> {
  if (!KEY.test(key)) return null;
  const data = await loadListPageData(locale);
  const home = data.home;
  if (!home) return null;
  if (key === FIRST_VISIT_KEY) {
    const fv = (h: HomeSeason): ListSeason =>
      h.firstVisit && {
        title: h.firstVisit.title || firstVisitTitle,
        sub: null,
        coverSlug: h.firstVisit.slugs[0] ?? null,
        slugs: h.firstVisit.slugs,
        lockedCount: 0,
        teaserSlugs: [],
        tileSlug: null,
      };
    const summer = fv(home.summer);
    const winter = fv(home.winter);
    if (!summer && !winter) return null;
    const main = (summer ?? winter)!;
    return { summer, winter, kind: "spots", title: main.title, line: null, coverSlug: main.coverSlug, data };
  }
  const s = home.summer.ideas.find((i) => i.key === key) ?? null;
  const w = home.winter.ideas.find((i) => i.key === key) ?? null;
  const main = s ?? w;
  if (!main) return null;
  const toList = (i: typeof s): ListSeason =>
    i && { title: i.title, sub: null, coverSlug: i.coverSlug, coverPhoto: i.coverPhoto ?? null, slugs: i.slugs, lockedCount: i.lockedCount, teaserSlugs: i.teaserSlugs ?? [], tileSlug: i.tileSlug ?? null };
  return { summer: toList(s), winter: toList(w), kind: main.kind, title: main.title, line: main.line, coverSlug: main.coverSlug, data };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, key } = await params;
  const tE = await getTranslations({ locale, namespace: "Explore" });
  const found = await findIdea(locale, key, tE("feedFirstVisit"));
  if (!found || found.kind !== "spots") return {};
  const t = await getTranslations({ locale, namespace: "Meta" });
  const title = t("ideaTitle", { title: found.title });
  const description = found.line
    ? t("ideaDescription", { title: found.title, line: found.line.replace(/[.!?]\s*$/, "") })
    : t("ideaDescriptionPlain", { title: found.title });
  const cover = found.data.spots.find((s) => s.slug === found.coverSlug && !s.locked);
  const path = `/ideen/${key}`;
  return {
    title,
    description,
    alternates: alternatesFor(locale, path),
    ...ogFor({ locale, path, title, description, image: cover?.imageUrl ?? undefined }),
  };
}

export default async function IdeaPage({ params }: { params: Params }) {
  const { locale, key } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Explore");
  const found = await findIdea(locale, key, t("feedFirstVisit"));
  if (!found) notFound();
  if (found.kind === "tours") redirect(`/${locale}/touren`);
  if (found.kind === "events") redirect(`/${locale}/events`);
  const [extras, tNav] = await Promise.all([loadViewerExtras(), getTranslations("Nav")]);
  const { spots, categories } = found.data;
  const data: Record<Season, ListSeason> = { summer: found.summer, winter: found.winter };
  const scope = [...new Set([...(found.summer?.slugs ?? []), ...(found.winter?.slugs ?? [])])];
  const free = scope
    .map((s) => spots.find((x) => x.slug === s))
    .filter((s): s is NonNullable<typeof s> => s != null && !s.locked && !s.isPro);

  return (
    <>
      <JsonLd
        data={breadcrumbLd(locale, [
          { name: "SalzGuide", path: "" },
          { name: tNav("explore"), path: "/explore" },
          { name: found.title },
        ])}
      />
      <JsonLd data={spotListLd(locale, found.title, free)} />
      <ExploreShell
        spots={spots}
        categories={categories}
        savedSlugs={extras.saved}
        loggedIn={extras.loggedIn}
        scopeSlugs={scope}
        initialSeason={extras.season}
        viewKey={`idea:${key}`}
      >
        <ExploreListPage
          data={data}
          spots={spots}
          from="explore_idea"
          von={`idee:${key}`}
          secretsLabel={{
            summer: t("ideaSecrets", { count: (found.summer?.lockedCount ?? 0) - (found.summer?.teaserSlugs?.length ?? 0) }),
            winter: t("ideaSecrets", { count: (found.winter?.lockedCount ?? 0) - (found.winter?.teaserSlugs?.length ?? 0) }),
          }}
        />
      </ExploreShell>
    </>
  );
}
