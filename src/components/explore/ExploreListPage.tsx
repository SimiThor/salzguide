// Gemeinsamer Inhalt der Regions- und Ideen-Seiten (/region/<key>, /ideen/<key>), Server.
// Je Saison ein Block (data-only), sichtbar ist die gewählte. Oben das Titelbild (nur ein freier Spot) mit Name und
// EINER kleinen Zeile darauf, wie ein Apple-Karten-Guide (Anton 15.12.2026: vorher Bild, Name, Beschreibung und
// Fahrzeit untereinander, zu viele Zeilen). Dann alle Spots als Raster in zwei Spalten. Gesperrte Geheimtipps nur als Zahl am Ende (eine Kachel, ProGate).

import { getTranslations } from "next-intl/server";
import type { ExploreSpot } from "@/lib/spots";
import type { CoverPhoto } from "@/lib/explore-feed";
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
  /** Anderes Foto des Titel-Spots, wie auf der Kachel der Startseite (HomeRegion.coverPhoto). */
  coverPhoto?: CoverPhoto | null;
  slugs: string[];
  lockedCount: number;
  /** Ohne Pro: die Geheimtipps als getarnte Einträge (locked-N), unscharf zwischen den offenen Spots. */
  teaserSlugs: string[];
  /** Vorschau der Kachel am Ende, nicht im Raster (HomeRegion.tileSlug). */
  tileSlug: string | null;
} | null;

/**
 * Offene Spots und Geheimtipps in einem Raster (Anton 15.12.2026: „sonst wirkt die Seite leer"): die ersten zwei
 * offen, dann nach je zwei offenen ein Geheimtipp, übrige am Ende. Der Server gibt höchstens MAX_TEASERS mit, der
 * Rest steht als Zahl in der Kachel am Ende. So zeigt die Seite, wie viel es hier gibt, ohne Wand aus Schlössern.
 */
export function mixTeasers<T>(open: T[], teasers: T[]): T[] {
  const out: T[] = [];
  let t = 0;
  open.forEach((s, i) => {
    out.push(s);
    if (i % 2 === 1 && t < teasers.length) out.push(teasers[t++]);
  });
  while (t < teasers.length) out.push(teasers[t++]);
  return out;
}

const SEASONS: Season[] = ["summer", "winter"];

export default async function ExploreListPage({
  data,
  spots,
  from,
  von,
  secretsLabel,
}: {
  data: Record<Season, ListSeason>;
  spots: ExploreSpot[];
  from: ProGateSurface;
  /** Herkunft für /pro: "region:<key>" bzw. "idee:<key>". */
  von: string;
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
        const pick = (slugs: string[]) => slugs.map((s) => bySlug.get(s)).filter((s): s is ExploreSpot => s != null);
        const coverOf = (x: NonNullable<ListSeason>) => {
          const c = (x.coverSlug && bySlug.get(x.coverSlug)) || pick(x.slugs).find((s) => s.imageUrl) || null;
          if (!c || c.locked) return null;
          return x.coverPhoto && c.slug === x.coverSlug ? { ...c, imageUrl: x.coverPhoto.url, imageAiOrigin: x.coverPhoto.aiOrigin } : c;
        };
        if (!d) {
          // Falsche Saison (Winter-Idee im Sommer, geteilter Link, Google): Titel und Bild trotzdem zeigen, sonst weiß
          // niemand, wo er gelandet ist (Prüfung 15.12.2026). Darunter der eine Knopf in die andere Saison.
          const o = data[other];
          return (
            <div key={season} data-only={season}>
              {o && <ListHero title={o.title} meta={o.sub ?? ""} cover={coverOf(o)} />}
              <div className={`px-4 md:px-6 ${o ? "mt-6" : ""}`}>
                <SeasonEmpty text={t("seasonEmpty")} other={other} label={other === "summer" ? t("seasonShowSummer") : t("seasonShowWinter")} show={o != null} />
              </div>
            </div>
          );
        }
        const openList = pick(d.slugs);
        const list = mixTeasers(openList, pick(d.teaserSlugs));
        const cover = coverOf(d);
        // Oben die ganze Zahl, Geheimtipps eingerechnet: Die Seite soll zeigen, wie viel es hier gibt.
        const gate = { label: `🤫 ${d.title}`, subtitle: t("gateHere", { count: d.lockedCount }), von };
        const meta = [d.sub, t("spotCount", { count: openList.length + d.lockedCount })].filter(Boolean).join(" · ");
        return (
          <article key={season} data-only={season}>
            <ListHero title={d.title} meta={meta} cover={cover} />
            <div
              className="mt-6 grid grid-cols-2 gap-x-3 gap-y-6 px-4 md:gap-x-4 md:px-6"
              data-pins={list.map((s) => s.slug).join(" ")}
            >
              {list.map((s, i) => (
                <FeedSpotCard key={s.slug} spot={s} grid eager={i < 2} from={from} gate={gate} />
              ))}
            </div>
            {d.lockedCount - d.teaserSlugs.length > 0 && (
              <div className="mt-8">
                <SecretsTile
                  title={secretsLabel[season]}
                  line={t("secretsLine")}
                  lockedLabel={t("lockedLabel")}
                  // Vorschau nur aus DIESER Liste (nie Motive einer anderen Region) und nie eine, die schon im Raster steht.
                  previews={[(d.tileSlug && bySlug.get(d.tileSlug)?.previewUrl) || null]}
                  pins={[]}
                  from={from}
                  gate={gate}
                />
              </div>
            )}
          </article>
        );
      })}
    </>
  );
}

/** Titel auf dem Bild und eine Zeile darunter (Apple-artig), ohne Bild nur als Text. */
function ListHero({ title, meta, cover }: { title: string; meta: string; cover: ExploreSpot | null }) {
  return (
    <>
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
              <h1 className="hyphens-auto text-[30px] font-bold leading-[1.1] tracking-tight [overflow-wrap:break-word] md:text-[34px]">{title}</h1>
              {meta && <p className="mt-1 text-[14px] font-medium text-white/85">{meta}</p>}
            </div>
          </div>
        </header>
      ) : (
        <header className="px-4 md:px-6">
          <h1 className="hyphens-auto text-[30px] font-bold leading-[1.1] tracking-tight text-ink [overflow-wrap:break-word] md:text-[34px]">{title}</h1>
          {meta && <p className="mt-1 text-[14px] font-medium text-muted">{meta}</p>}
        </header>
      )}
    </>
  );
}
