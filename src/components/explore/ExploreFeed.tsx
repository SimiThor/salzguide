// Der Feed der Entdecken-Startseite (Server). Vier Reihen, nie mehr (Antons Regel gegen Überauswahl):
//   1. Wohin geht's?  Regionen mit Fahrzeit
//   2. Für deinen ersten Besuch  freie Highlights
//   3. Ideen für heute  höchstens 4
//   4. Geheimtipps  Gäste: eine stille Kachel mit Zahl; Pro: die echten Karten
// Beide Saisonen stehen im HTML, CSS zeigt die gewählte (data-only, globals.css „ENTDECKEN").
// Gäste bekommen von Geheimtipps nur Zahlen und die getarnten Pins (locked-N), nie Slug, Titel oder Foto.

import { getTranslations } from "next-intl/server";
import type { CoverPhoto, ExploreHome, HomeSeason } from "@/lib/explore-feed";
import type { ExploreSpot } from "@/lib/spots";
import type { Season } from "@/lib/season";
import FeedRow from "./FeedRow";
import FeedSpotCard from "./FeedSpotCard";
import SecretsTile from "./SecretsTile";
import ShowAllButton from "./ShowAllButton";
import { FeedHeading, IdeaBanner, RegionTile } from "./FeedTiles";
import { FIRST_VISIT_KEY, ideaHref } from "./search-links";

const SEASONS: Season[] = ["summer", "winter"];

export default async function ExploreFeed({
  home,
  spots,
  hasEvents,
}: {
  home: ExploreHome;
  spots: ExploreSpot[];
  /** Ohne kommende Events keine Events-Idee (sie führte auf eine leere Seite). */
  hasEvents: boolean;
}) {
  const t = await getTranslations("Explore");
  const bySlug = new Map(spots.map((s) => [s.slug, s]));
  return (
    <>
      {SEASONS.map((season) => (
        <SeasonFeed key={season} season={season} home={home[season]} bySlug={bySlug} spots={spots} hasEvents={hasEvents} t={t} />
      ))}
    </>
  );
}

function SeasonFeed({
  season,
  home,
  bySlug,
  spots,
  hasEvents,
  t,
}: {
  season: Season;
  home: HomeSeason;
  bySlug: Map<string, ExploreSpot>;
  spots: ExploreSpot[];
  hasEvents: boolean;
  t: Awaited<ReturnType<typeof getTranslations<"Explore">>>;
}) {
  const pick = (slugs: string[]) => slugs.map((s) => bySlug.get(s)).filter((s): s is ExploreSpot => s != null && !s.locked);
  // photo: ein anderes Foto desselben Spots, wenn sein Titelbild schon weiter oben steht (explore-feed.ts coverOf).
  const cover = (slug: string | null, fallback: string[], photo?: CoverPhoto | null) => {
    const s = (slug && bySlug.get(slug)) || pick(fallback)[0] || null;
    if (!s || s.locked) return null;
    return photo && s.slug === slug ? { ...s, imageUrl: photo.url, imageAiOrigin: photo.aiOrigin } : s;
  };
  const first = home.firstVisit ? pick(home.firstVisit.slugs) : [];
  const ideas = home.ideas.filter((i) => i.kind !== "events" || hasEvents);
  // Pro: die echten Geheimtipps. Gast: nur die Zahl, Bilder und Pins aus den getarnten Einträgen des Katalogs.
  const proSecrets = pick(home.secrets.slugs);
  const lockedInSeason = spots.filter((s) => s.locked && s.seasons.includes(season));

  if (!home.regions.length && !first.length && !ideas.length && !home.secrets.count && !proSecrets.length) {
    return (
      <div data-only={season}>
        <p className="px-4 text-sm text-muted md:px-6">{t("empty")}</p>
      </div>
    );
  }

  return (
    <div data-only={season} className="space-y-10 md:space-y-12">
      {home.regions.length > 0 && (
        <section aria-labelledby={`feed-where-${season}`}>
          <FeedHeading id={`feed-where-${season}`} sub={t("driveFrom")}>{t("feedWhere")}</FeedHeading>
          <FeedRow cols={3}>
            {home.regions.map((r, i) => (
              <RegionTile
                key={r.key}
                href={`/region/${r.key}`}
                name={r.name}
                // Auf der Kachel nur „40 min": Wovon aus, sagt einmal die Zeile unter der Überschrift (Anton 15.12.2026,
                // kurze Untertitel auf jedem Gerät). Die Stadt ist der Ausgangspunkt, keine Fahrzeit: ein ebenso kurzes
                // Wort, damit alle Kacheln gleich gebaut sind.
                // Die Stadt hat keine Fahrzeit: dort ihre Zeile aus der Datenbank („Stadt & Berge", 0086), dieselbe wie auf
                // der Stadt-Seite (Anton 15.12.2026). cityShort nur als Rückfall, gleich lautend.
                sub={r.driveMinutes == null ? r.line || t("cityShort") : t("driveShort", { minutes: r.driveMinutes })}
                cover={cover(r.coverSlug, r.slugs, r.coverPhoto)}
                pins={r.slugs}
                eager={i < 3}
                wide={i === 0 && home.regions.length === 5}
              />
            ))}
          </FeedRow>
        </section>
      )}

      {first.length > 0 && (
        <section aria-labelledby={`feed-first-${season}`} data-pins={first.map((s) => s.slug).join(" ")}>
          <FeedHeading
            id={`feed-first-${season}`}
            more={first.length > 8 ? { href: `/ideen/${FIRST_VISIT_KEY}`, label: t("all") } : undefined}
          >
            {home.firstVisit?.title || t("feedFirstVisit")}
          </FeedHeading>
          <FeedRow>
            {first.map((s) => (
              <FeedSpotCard key={s.slug} spot={s} from="explore_idea" />
            ))}
          </FeedRow>
        </section>
      )}

      {/* Die Geheimtipps nach dem ersten Besuch und vor den Ideen, nicht ganz unten: Dort sah sie am Handy kaum
          jemand (2,5 Bildschirme tief, Prüfung 15.12.2026). Auf diesem Bildschirm steht sonst kein Pro-Hinweis. */}
      {proSecrets.length > 0 ? (
        <section aria-labelledby={`feed-secrets-${season}`} data-pins={proSecrets.map((s) => s.slug).join(" ")}>
          <FeedHeading
            id={`feed-secrets-${season}`}
            action={
              proSecrets.length > 8 ? (
                <ShowAllButton title={t("feedSecretsPro")} slugs={proSecrets.map((s) => s.slug)} label={t("all")} />
              ) : undefined
            }
          >
            {t("feedSecretsPro")}
          </FeedHeading>
          <FeedRow>
            {proSecrets.map((s) => (
              <FeedSpotCard key={s.slug} spot={s} from="explore_secrets" />
            ))}
          </FeedRow>
        </section>
      ) : (
        home.secrets.count > 0 && (
          <section aria-label={t("feedSecrets")}>
            <SecretsTile
              title={t("secretsCount", { count: home.secrets.count })}
              line={t("secretsLine")}
              lockedLabel={t("lockedLabel")}
              previews={lockedInSeason.slice(0, 3).map((s) => s.previewUrl)}
              pins={lockedInSeason.map((s) => s.slug)}
              from="explore_secrets"
            />
          </section>
        )
      )}
      {ideas.length > 0 && (
        <section aria-labelledby={`feed-ideas-${season}`}>
          <FeedHeading id={`feed-ideas-${season}`}>{t("feedIdeas")}</FeedHeading>
          <FeedRow>
            {ideas.map((idea) => (
              <IdeaBanner
                key={idea.key}
                href={ideaHref(idea)}
                title={idea.title}
                line={idea.line}
                kind={idea.kind}
                cover={cover(idea.coverSlug, idea.slugs, idea.coverPhoto)}
                pins={idea.slugs}
              />
            ))}
          </FeedRow>
        </section>
      )}

    </div>
  );
}
