"use client";

import { bcp47 } from "@/i18n/locales";
import { useLocale, useTranslations } from "next-intl";
import { eventTimeLabel, type EventItem } from "@/lib/events-format";
import { Bookmark, BookmarkFilled } from "./icons";
import { useEventSave } from "./useEventSave";
import { STATUS_ACCENT } from "@/lib/ui";

export function StarBadge({ label }: { label: string }) {
  return (
    <span className={`shrink-0 gap-1 ${STATUS_ACCENT}`}>
      <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14l-5-4.87 7.1-1.01L12 2z" />
      </svg>
      {label}
    </span>
  );
}

// Event-Zeile (iOS-Look) mit Merken-Bookmark, auf /events, /gespeichert und im KI-Chat. Seit 15.12.2026 ruhig wie
// in der App und bei Apple: Emoji, Titel, Wann und Wo, Kategorie. Text und offizielle Seite stehen im Detail-Sheet
// (EventDetailSheet), das ein Tipp auf die Zeile öffnet (Anton: „zu eng, wirkt wie ein Overload").
export default function EventCard({
  event: e,
  saved: initialSaved,
  loggedIn,
  onSavedChange,
  onOpen,
  showDate = false,
}: {
  event: EventItem;
  saved: boolean;
  loggedIn: boolean;
  onSavedChange?: (saved: boolean) => void;
  // Ganze Zeile klickbar: auf /events und /gespeichert öffnet sie das Detail-Sheet, im KI-Chat führt sie zur
  // Events-Seite. Der Merken-Knopf fängt den Klick ab (stopPropagation).
  onOpen?: () => void;
  // Optional (KI-Chat): Datum in der Meta-Zeile zeigen. Auf /events & /gespeichert
  // sind die Events nach Tag gruppiert (Datum steht im Abschnitts-Header) -> dort aus.
  showDate?: boolean;
}) {
  const t = useTranslations("Events");
  const locale = useLocale();
  const { saved, toggle: onSave } = useEventSave(e.id, initialSaved, loggedIn, onSavedChange);

  const time = eventTimeLabel(e, locale) ?? t("allDay");

  // Datums-Label (nur im Chat): Wochentag + Datum, bei mehrtägigen Events als Spanne.
  let dateLabel: string | null = null;
  if (showDate) {
    const dl = bcp47(locale);
    const vd = (iso: string) =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Vienna",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(iso));
    const wd = (iso: string) =>
      new Intl.DateTimeFormat(dl, { timeZone: "Europe/Vienna", weekday: "short" }).format(
        new Date(iso),
      );
    const dm = (iso: string) =>
      new Intl.DateTimeFormat(dl, {
        timeZone: "Europe/Vienna",
        day: "numeric",
        month: "numeric",
      }).format(new Date(iso));
    const multiDay = e.endsAt && vd(e.endsAt) !== vd(e.startsAt);
    dateLabel = multiDay
      ? `${wd(e.startsAt)} ${dm(e.startsAt)}–${dm(e.endsAt as string)}`
      : `${wd(e.startsAt)} ${dm(e.startsAt)}`;
  }

  return (
    <article
      onClick={onOpen}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onKeyDown={
        onOpen
          ? (ev) => {
              if (ev.key === "Enter" || ev.key === " ") {
                ev.preventDefault();
                onOpen();
              }
            }
          : undefined
      }
      className={`flex gap-3.5 rounded-[16px] bg-white p-4 shadow-sm ring-1 ring-black/[0.04]${
        onOpen ? " cursor-pointer transition active:scale-[0.99]" : ""
      }`}
    >
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-gradient-to-br from-accent/10 to-muted/10 text-[22px] ring-1 ring-inset ring-black/[0.03]">
        <span aria-hidden>{e.emoji ?? "📅"}</span>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <h3 className="min-w-0 flex-1 text-[16px] font-semibold leading-snug text-ink">
            {e.title}
          </h3>
          {e.isHighlight && <StarBadge label={t("highlight")} />}
          <button
            type="button"
            onClick={(ev) => {
              ev.stopPropagation();
              onSave();
            }}
            aria-label={saved ? t("saved") : t("save")}
            aria-pressed={saved}
            className="sg-hit cursor-pointer -mr-1.5 -my-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink/50 transition active:scale-90 active:bg-black/5"
          >
            {saved ? (
              <BookmarkFilled className="h-[18px] w-[18px] text-accent" />
            ) : (
              <Bookmark className="h-[18px] w-[18px]" />
            )}
          </button>
        </div>

        {/* Wann und Wo als EIN fließender Satz: Früher waren es lose Flex-Stücke, und in einer schmalen Karte
            rutschte „· Ort" in die nächste Zeile und begann dort mit dem Punkt (Anton 15.12.2026). Das geschützte
            Leerzeichen hält den Punkt an der Zeit. Kategorie und Gratis als ruhige zweite Zeile ohne Kapseln. */}
        <p className="mt-1 text-[14px] leading-snug text-muted">
          <span className="font-medium text-ink/80">
            {dateLabel ? `${dateLabel}\u00a0· ${time}` : time}
          </span>
          {e.locationName && <>{"\u00a0· "}{e.locationName}</>}
        </p>
        <p className="mt-1 text-[13px] leading-snug text-muted">
          {t(`cat.${e.category}`)}
          {e.isFree && (
            <>
              {"\u00a0· "}
              <span className="font-medium text-emerald-700">{t("free")}</span>
            </>
          )}
        </p>
      </div>
    </article>
  );
}
