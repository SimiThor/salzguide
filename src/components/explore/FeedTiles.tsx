// Kacheln des Entdecken-Feeds, die nur verlinken (kein Zustand): Region und Idee. Server-tauglich.
// [data-pins] sagt der Karte (ab md), welche Spots zu dieser Kachel gehören, solange sie im Bild steht.

import { Link } from "@/i18n/navigation";
import SmoothImage from "@/components/SmoothImage";
import type { SpotCardData } from "@/lib/spots";

const IDEA_FALLBACK_EMOJI = { spots: "✨", tours: "🥾", events: "🎟️" } as const;

export function RegionTile({
  href,
  name,
  sub,
  cover,
  pins,
  eager,
  wide,
}: {
  href: string;
  name: string;
  /** Fahrzeit oder „Hier startest du". */
  /** Fahrzeit ab Salzburg, sonst die Zeile der Region; null = nichts. */
  sub: string | null;
  cover: SpotCardData | null;
  pins: string[];
  eager?: boolean;
  /** Steht ab md doppelt breit (erste Kachel bei ungerader Zahl, globals.css): grösseres Bild laden. */
  wide?: boolean;
}) {
  return (
    <Link
      href={href}
      data-pins={pins.join(" ")}
      className="sg-tap-card block w-[40vw] max-w-[180px] text-left md:w-auto md:max-w-none"
    >
      <div className="relative aspect-[4/5] overflow-hidden rounded-[16px] bg-ink/10 md:aspect-square lg:aspect-[4/3]">
        {cover?.imageUrl && (
          <SmoothImage
            src={cover.imageUrl}
            alt=""
            sizes={wide ? "(min-width: 1280px) 620px, (min-width: 768px) 40vw, 40vw" : "(min-width: 1280px) 300px, (min-width: 768px) 18vw, 40vw"}
            className="h-full w-full"
            eager={eager}
            aiOrigin={cover.imageAiOrigin}
          />
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-3 text-white">
          {/* Nie abschneiden, auch am schmalsten Handy (320 px, Kachel 128 px): Lange Wörter wie „Salzkammergut" trennt
              der Browser nach den Regeln der Seitensprache (lang am <html>), sonst brechen sie im Wort um. */}
          <p className="hyphens-auto text-[16px] font-semibold leading-tight tracking-tight [overflow-wrap:break-word]">{name}</p>
          {sub && <p className="mt-0.5 text-[12.5px] font-medium leading-snug text-white/85 [overflow-wrap:break-word]">{sub}</p>}
        </div>
      </div>
    </Link>
  );
}

export function IdeaBanner({
  href,
  title,
  line,
  kind,
  cover,
  pins,
}: {
  href: string;
  title: string;
  line: string | null;
  kind: "spots" | "tours" | "events";
  cover: SpotCardData | null;
  pins: string[];
}) {
  return (
    <Link
      href={href}
      data-pins={pins.length ? pins.join(" ") : undefined}
      className="sg-tap-card block w-[80vw] max-w-[340px] text-left md:w-auto md:max-w-none"
    >
      <div className="relative aspect-[16/10] overflow-hidden rounded-[16px] bg-gradient-to-br from-[#2b3a2f] to-[#111]">
        {cover?.imageUrl ? (
          <SmoothImage
            src={cover.imageUrl}
            alt=""
            sizes="(min-width: 1280px) 440px, (min-width: 768px) 27vw, 80vw"
            className="h-full w-full"
            aiOrigin={cover.imageAiOrigin}
          />
        ) : (
          <span className="absolute right-4 top-3 text-[44px] opacity-90" aria-hidden>
            {IDEA_FALLBACK_EMOJI[kind]}
          </span>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-4 text-white">
          <p className="hyphens-auto text-[18px] font-bold leading-tight tracking-tight [overflow-wrap:break-word]">{title}</p>
          {line && <p className="mt-1 text-[13px] leading-snug text-white/85 [overflow-wrap:break-word]">{line}</p>}
        </div>
      </div>
    </Link>
  );
}

/** Überschrift einer Reihe, gleich eingerückt wie die Reihe selbst. */
export function FeedHeading({
  children,
  id,
  more,
  action,
  sub,
}: {
  children: React.ReactNode;
  id?: string;
  /** Eine kleine Zeile unter der Überschrift, die für alle Kacheln der Reihe gilt (z. B. „Fahrzeit ab Stadt Salzburg"). */
  sub?: string;
  /** Link „Alle", nur am Handy: Dort zeigt eine Reihe höchstens 8 Karten, ab md steht ohnehin alles da. */
  more?: { href: string; label: string };
  /** Statt eines Links ein eigener Knopf (z. B. ShowAllButton). */
  action?: React.ReactNode;
}) {
  return (
    <div className={`mb-3 flex justify-between gap-3 px-4 md:px-6 ${sub ? "items-end" : "items-baseline"}`}>
      <div className="min-w-0">
        <h2 id={id} className="text-[21px] font-bold tracking-tight text-ink">
          {children}
        </h2>
        {sub && <p className="mt-0.5 text-[13px] font-medium text-muted">{sub}</p>}
      </div>
      {more && (
        <Link href={more.href} className="sg-hit shrink-0 text-[15px] font-medium text-accent md:hidden">
          {more.label}
        </Link>
      )}
      {!more && action}
    </div>
  );
}
