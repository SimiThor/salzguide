// Gemeinsamer Inhalt der Regions- und Ideen-Seiten (/region/<key>, /ideen/<key>), Server.
// Je Saison ein Block (data-only), sichtbar ist die gewählte. Oben das Titelbild (nur ein freier Spot) mit Name und
// EINER kleinen Zeile darauf, wie ein Apple-Karten-Guide (Anton 15.12.2026: vorher Bild, Name, Beschreibung und
// Fahrzeit untereinander, zu viele Zeilen). Dann alle Spots als Raster in zwei Spalten. Gesperrte Geheimtipps nur als Zahl am Ende (eine Kachel, ProGate).

import { getTranslations } from "next-intl/server";
import type { ExploreSpot } from "@/lib/spots";
import type { Season } from "@/lib/season";
import type { ProGateSurface } from "@/lib/pro-gate-track";
import SmoothImage from "@/components/SmoothImage";
import FeedSpotCard from "./FeedSpotCard";
import SecretsTile from "./SecretsTile";
import { ListPageHead, SeasonEmpty } from "./ListPageHead";

export type ListSeason = {
  title: string;
  /** z. B. Fahrzeit der Region; steht mit der Spot-Zahl in einer Zeile. */
  sub: string | null;
  coverSlug: string | null;
  slugs: string[];
  lockedCount: number;
} | null;

const SEASONS: Season[] = ["summer", "winter"];

export default async function ExploreListPage({
  data,
  spots,
  from,
  secretsLabel,
}: {
  data: Record<Season, ListSeason>;
  spots: ExploreSpot[];
  from: ProGateSurface;
  /** „+N Geheimtipps hier" bzw. „+N Geheimtipps dazu", fertig mit Zahl je Saison. */
  secretsLabel: Record<Season, string>;
}) {
  const t = await getTranslations("Explore");
  const bySlug = new Map(spots.map((s) => [s.slug, s]));
  return (
    <>
      <ListPageHead />
      {SEASONS.map((season) => {
        const d = data[season];
        const other: Season = season === "summer" ? "winter" : "summer";
        if (!d) {
          return (
            <div key={season} data-only={season} className="px-4 md:px-6">
              <SeasonEmpty text={t("seasonEmpty")} other={other} label={other === "summer" ? t("seasonShowSummer") : t("seasonShowWinter")} show={data[other] != null} />
            </div>
          );
        }
        const list = d.slugs.map((s) => bySlug.get(s)).filter((s): s is ExploreSpot => s != null);
        const coverSpot = (d.coverSlug && bySlug.get(d.coverSlug)) || list.find((s) => !s.locked && s.imageUrl) || null;
        const cover = coverSpot && !coverSpot.locked ? coverSpot : null;
        // Vorschaubilder nur aus den getarnten Einträgen DIESER Liste, nie aus anderen Regionen (sonst zeigt der
        // Lungau verschwommene Motive vom Salzkammergut). Gibt es keine, steht die Kachel ohne Bilder da.
        const locked = list.filter((s) => s.locked);
        const meta = [d.sub, t("spotCount", { count: list.length })].filter(Boolean).join(" · ");
        return (
          <article key={season} data-only={season}>
            {cover?.imageUrl ? (
              <header className="px-4 md:px-6">
                <div className="relative overflow-hidden rounded-[22px]">
                  <SmoothImage
                    src={cover.imageUrl}
                    alt=""
                    sizes="(min-width: 1280px) 900px, (min-width: 768px) 54vw, 100vw"
                    className="aspect-[4/3] w-full md:aspect-[21/9]"
                    eager
                    aiOrigin={cover.imageAiOrigin}
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 via-black/25 to-transparent px-4 pb-4 pt-16 text-white md:px-6 md:pb-5">
                    <h1 className="hyphens-auto text-[30px] font-bold leading-[1.1] tracking-tight [overflow-wrap:break-word] md:text-[34px]">{d.title}</h1>
                    <p className="mt-1 text-[14px] font-medium text-white/85">{meta}</p>
                  </div>
                </div>
              </header>
            ) : (
              <header className="px-4 md:px-6">
                <h1 className="hyphens-auto text-[30px] font-bold leading-[1.1] tracking-tight text-ink [overflow-wrap:break-word] md:text-[34px]">{d.title}</h1>
                <p className="mt-1 text-[14px] font-medium text-muted">{meta}</p>
              </header>
            )}
            <div
              className="mt-6 grid grid-cols-2 gap-x-3 gap-y-6 px-4 md:gap-x-4 md:px-6"
              data-pins={list.map((s) => s.slug).join(" ")}
            >
              {list.map((s, i) => (
                <FeedSpotCard key={s.slug} spot={s} grid eager={i < 2} from={from} />
              ))}
            </div>
            {d.lockedCount > 0 && (
              <div className="mt-8">
                <SecretsTile
                  title={secretsLabel[season]}
                  line={t("secretsLine")}
                  lockedLabel={t("lockedLabel")}
                  previews={locked.slice(0, 3).map((s) => s.previewUrl)}
                  pins={[]}
                  from={from}
                />
              </div>
            )}
          </article>
        );
      })}
    </>
  );
}
