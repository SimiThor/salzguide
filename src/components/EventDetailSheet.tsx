"use client";

import { useLocale, useTranslations } from "next-intl";
import { bcp47 } from "@/i18n/locales";
import { isOperatorClient } from "@/lib/analytics-operator";
import { eventDaySpan, eventTimeLabel, type EventItem } from "@/lib/events-format";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/lib/ui";
import { safeHttpUrl } from "@/lib/url";
import BottomSheet from "./BottomSheet";
import { StarBadge } from "./EventCard";
import { Bookmark, BookmarkFilled, Calendar, MapPin } from "./icons";
import { useEventSave } from "./useEventSave";

// Ein Event im Detail (Spiegel von EventDetailSheet in der App): Emoji, Titel, Kategorie, Wann, Wo, der ganze Text,
// Merken und die offizielle Seite. Die Liste davor bleibt dadurch ruhig (Anton 15.12.2026). Ein Sheet für die ganze
// Liste, nicht eins je Karte.

/** „Dienstag, 15. Dezember · 19:00 – 23:00", mehrtägig „15. Dez. – 6. Jän. · Ganztägig". Nur im Client (Sheet). */
function dateLine(e: EventItem, locale: string, time: string): string {
  const tz = "Europe/Vienna";
  const { first, last } = eventDaySpan(e);
  const at = (day: string) => new Date(`${day}T12:00:00Z`);
  if (first === last) {
    const day = new Intl.DateTimeFormat(bcp47(locale), { timeZone: tz, weekday: "long", day: "numeric", month: "long" });
    return `${day.format(at(first))} · ${time}`;
  }
  const span = new Intl.DateTimeFormat(bcp47(locale), { timeZone: tz, day: "numeric", month: "short" });
  return `${span.formatRange(at(first), at(last))} · ${time}`;
}

export default function EventDetailSheet({
  event,
  open,
  onClose,
  saved,
  loggedIn,
  onSavedChange,
}: {
  event: EventItem | null;
  open: boolean;
  onClose: () => void;
  saved: boolean;
  loggedIn: boolean;
  onSavedChange: (id: string, saved: boolean) => void;
}) {
  return (
    <BottomSheet open={open && event != null} onClose={onClose} detents={[0.6, 0.92]}>
      {event && (
        <Detail key={event.id} event={event} saved={saved} loggedIn={loggedIn} onSavedChange={onSavedChange} />
      )}
    </BottomSheet>
  );
}

function Detail({
  event: e,
  saved: initialSaved,
  loggedIn,
  onSavedChange,
}: {
  event: EventItem;
  saved: boolean;
  loggedIn: boolean;
  onSavedChange: (id: string, saved: boolean) => void;
}) {
  const t = useTranslations("Events");
  const locale = useLocale();
  const { saved, toggle } = useEventSave(e.id, initialSaved, loggedIn, (s) => onSavedChange(e.id, s));
  const time = eventTimeLabel(e, locale) ?? t("allDay");
  const url = safeHttpUrl(e.sourceUrl);

  // Klick auf die offizielle Seite cookieless zählen (nur Produktion, nie der Betreiber): welche Events wirklich
  // interessieren. Best effort, blockiert nie.
  function trackLinkClick() {
    if (process.env.NODE_ENV !== "production") return;
    void isOperatorClient().then((operator) => {
      if (operator) return;
      void fetch("/api/track", {
        method: "POST",
        credentials: "omit",
        keepalive: true,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "event_link", target: e.id, category: e.category, locale }),
      }).catch(() => {});
    });
  }

  return (
    <div className="space-y-4 pb-6 pt-1">
      <div className="flex h-14 w-14 items-center justify-center rounded-[16px] bg-gradient-to-br from-accent/10 to-muted/10 text-[30px] ring-1 ring-inset ring-black/[0.03]">
        <span aria-hidden>{e.emoji ?? "📅"}</span>
      </div>
      <div>
        <h2 className="text-[22px] font-bold leading-tight tracking-tight text-ink">{e.title}</h2>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted">
          <span>
            {t(`cat.${e.category}`)}
            {e.isFree && (
              <>
                {"\u00a0· "}
                <span className="font-medium text-emerald-700">{t("free")}</span>
              </>
            )}
          </span>
          {e.isHighlight && <StarBadge label={t("highlight")} />}
        </p>
      </div>
      <ul className="space-y-2 text-[15px] text-ink">
        <li className="flex gap-2.5">
          <Calendar className="mt-0.5 h-[18px] w-[18px] shrink-0 text-accent" />
          <span>{dateLine(e, locale, time)}</span>
        </li>
        {e.locationName && (
          <li className="flex gap-2.5">
            <MapPin className="mt-0.5 h-[18px] w-[18px] shrink-0 text-accent" />
            <span>{e.locationName}</span>
          </li>
        )}
      </ul>
      {e.description && <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink/80">{e.description}</p>}
      <div className="space-y-2 pt-1">
        <button type="button" onClick={toggle} aria-pressed={saved} className={`${BTN_PRIMARY} flex w-full items-center justify-center gap-2`}>
          {saved ? <BookmarkFilled className="h-[18px] w-[18px]" /> : <Bookmark className="h-[18px] w-[18px]" />}
          {saved ? t("saved") : t("save")}
        </button>
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer" onClick={trackLinkClick} className={`${BTN_SECONDARY} flex w-full items-center justify-center gap-1.5`}>
            {t("website")}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M7 17L17 7M17 7H8M17 7v9" />
            </svg>
          </a>
        )}
      </div>
    </div>
  );
}
