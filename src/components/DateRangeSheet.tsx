"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { bcp47 } from "@/i18n/locales";
import { monthGrid, monthsBetween } from "@/lib/calendar";
import {
  eventsInRange,
  type DayRange,
  type EventItem,
} from "@/lib/events-format";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/lib/ui";
import BottomSheet from "./BottomSheet";

// ═══════════════════════════════════════════════════════════════════════════════════════
//  Die Datumsauswahl über der Event-Liste. Ein Tag oder eine ganze Urlaubswoche.
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// WOFÜR: Die Liste zeigt rund drei Wochen. Wer wissen will, ob am Donnerstag etwas los ist
// — oder was in seiner Urlaubswoche läuft —, musste bisher alles durchscrollen. Genau das
// erledigt ein Kalender in zwei Fingertipps.
//
// WIE AUSGEWÄHLT WIRD (die Regel von Airbnb, weil sie jeder schon kennt):
//   1. Tipp  -> ein einzelner Tag.
//   2. Tipp auf einen späteren Tag -> daraus wird die Spanne.
//   2. Tipp auf einen früheren Tag -> der wird der neue Anfang (statt einer leeren Spanne).
//   Ist die Spanne komplett, fängt der nächste Tipp wieder von vorn an.
// Ein einzelner Tag ist damit kein eigener Modus, den man erst suchen müsste: Er ist der
// halbe Weg zur Spanne. Deshalb gibt es auch keinen Umschalter „Tag / Zeitraum".
//
// DER KALENDER ZEIGT NUR, WORÜBER WIR ETWAS WISSEN: von heute bis zum letzten recherchierten
// Tag. Alles davor und danach ist ausgegraut. Ein auswählbarer 15. September, der garantiert
// leer zurückkommt, würde die App wie eine Fehlanzeige aussehen lassen, obwohl dort nur
// noch niemand recherchiert hat.
//
// SONST NICHTS. Unter den Zahlen stand einmal ein Punkt für „da ist was los". Er ist wieder
// weg: An fast jedem Tag läuft etwas, also markierte er beinahe alles — und die paar Tage
// OHNE Punkt sahen dadurch nach Lücke aus statt nach Ruhetag. Ein Zeichen, das fast immer
// erscheint, sagt nichts; es macht das Raster nur unruhig. Was an einem Tag los ist, steht
// eine Sekunde später in der Liste, und wie viel es ist, sagt schon der Knopf unten.
//
// Der Knopf zählt dabei mit dem aktiven Kategorie-Filter: Wer auf „Party" gestellt hat,
// bekommt die Party-Zahl. Deshalb kommen die Events hier schon gefiltert an.

/** Auswahl im Aufbau: `to === null` heisst „bisher nur ein Tag". */
type Draft = { from: string; to: string | null } | null;

export default function DateRangeSheet({
  open,
  onClose,
  events,
  todayKey,
  maxDay,
  value,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  /** Bereits nach Kategorie gefiltert -> Punkte und Zähler zeigen, was der Nutzer sehen wird. */
  events: EventItem[];
  todayKey: string;
  /** Letzter Tag mit Inhalt; danach ist der Kalender nicht mehr auswählbar. */
  maxDay: string;
  value: DayRange | null;
  onApply: (range: DayRange | null) => void;
}) {
  const t = useTranslations("Events");
  const locale = useLocale();
  const dl = bcp47(locale);

  // Erst bauen, wenn das Sheet zum ersten Mal aufgeht, danach stehen lassen (sonst wäre der
  // Inhalt beim Zuklappen weg, bevor die Animation durch ist). Spart nicht nur DOM: Der
  // Kalender formatiert Monats- und Wochentagsnamen über Intl, und was nie vorgerendert
  // wird, kann auch nicht zwischen Server und Browser auseinanderlaufen.
  const [everOpen, setEverOpen] = useState(open);
  if (open && !everOpen) setEverOpen(true);

  // Der Entwurf gilt nur im Sheet: Die Liste dahinter ändert sich erst beim Anwenden.
  // Beim Öffnen wird der aktive Filter übernommen (React-Muster „State an geänderte Prop
  // anpassen", wie in BottomSheet.tsx) -> man sieht, was gerade gilt, statt eines leeren
  // Kalenders.
  const [draft, setDraft] = useState<Draft>(value);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft(value);
  }

  const range: DayRange | null = draft
    ? { from: draft.from, to: draft.to ?? draft.from }
    : null;

  const months = useMemo(
    () => monthsBetween(todayKey, maxDay),
    [todayKey, maxDay],
  );

  // Wochentagsköpfe aus einer bekannten Woche: Der 1.1.2024 war ein Montag.
  //
  // Zwei Nachbesserungen an dem, was ICU liefert. Der Punkt am Ende („pon.", „lun.") ist in
  // einer Kopfzeile nur Rauschen. Und „short" ist NICHT überall kurz: Portugiesisch gibt das
  // ganze Wort zurück („segunda", „terça"), sieben davon passen in keine sieben Spalten.
  // Was dann immer noch zu lang ist, wird auf drei Zeichen gestutzt — genau die übliche
  // portugiesische Abkürzung (seg, ter, qua …).
  const weekdays = useMemo(() => {
    const f = new Intl.DateTimeFormat(dl, { weekday: "short", timeZone: "UTC" });
    const names = Array.from({ length: 7 }, (_, i) =>
      f.format(new Date(Date.UTC(2024, 0, 1 + i))).replace(/\.$/, ""),
    );
    return names.some((n) => [...n].length > 5)
      ? names.map((n) => [...n].slice(0, 3).join(""))
      : names;
  }, [dl]);

  const monthFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(dl, {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
    [dl],
  );
  // Vorlesbares Datum für den Knopf („Donnerstag, 13. August 2026"). Die Zahl allein sagt
  // ohne den Monatskopf daneben nichts, und den sieht ein Screenreader hier nicht.
  const fullDateFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(dl, {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
    [dl],
  );

  const count = eventsInRange(events, range).length;

  function pick(day: string) {
    setDraft((cur) => {
      if (!cur || cur.to != null || day <= cur.from) return { from: day, to: null };
      return { from: cur.from, to: day };
    });
  }

  // Die festen Zeiträume (Heute, Wochenende, 7 Tage) stehen seit 15.12.2026 als Pillen über der Liste
  // (lib/event-scopes.ts). Hier bleibt nur der Kalender für einen eigenen Zeitraum.

  // Wie hoch das Sheet aufgeht. Ein fester Wert liesse einen einzelnen Monat zur Hälfte
  // leer stehen, zwei Monate dagegen abgeschnitten. Gezählt, nicht gemessen: Die Stufe
  // steht fest, bevor das Sheet aufgeht, und kann deshalb nicht nachträglich springen
  // (siehe „Ruheposition nie aus dem Layout rechnen"). Grob ist gut genug — wird es zu
  // knapp, scrollt der Körper, und das ist bei mehreren Monaten ohnehin der Normalfall.
  const weeks = months.reduce((n, m) => n + Math.ceil(monthGrid(m).length / 7), 0);
  const detent = Math.min(0.92, 0.3 + weeks * 0.06);

  const footer = (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => setDraft(null)}
        disabled={!draft}
        className={BTN_SECONDARY}
      >
        {t("dateFilter.reset")}
      </button>
      <button
        type="button"
        onClick={() => {
          onApply(range);
          onClose();
        }}
        disabled={count === 0}
        className={`${BTN_PRIMARY} flex-1`}
      >
        {t("dateFilter.apply", { count })}
      </button>
    </div>
  );

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t("dateFilter.title")}
      // Eine einzige Stufe: Ein Kalender, den man erst hochziehen muss, ist ein Kalender,
      // dessen letzte Woche man nicht sieht.
      detents={[detent]}
      footer={footer}
    >
      {everOpen && (
        <div data-sg="date-picker">
          {/* Gedeckelt und zentriert: Am Handy ändert das nichts (dort ist weniger Platz),
              am Desktop zieht ein Monat sonst über die volle Modal-Breite und die Zahlen
              stehen weit auseinander wie in einer Tabelle. */}
          <div className="mx-auto max-w-[360px] space-y-6">
            {months.map((month) => (
              <section key={month}>
                <h3 className="mb-2 text-center text-[15px] font-semibold text-ink">
                  {monthFmt.format(new Date(`${month}-01T00:00:00Z`))}
                </h3>
                <div className="grid grid-cols-7 pb-1 text-center text-[11px] font-semibold uppercase tracking-wide text-muted">
                  {weekdays.map((w, i) => (
                    <span key={i}>{w}</span>
                  ))}
                </div>
                {/* Kein Spaltenabstand: Der Balken der Spanne läuft von Zelle zu Zelle
                    durch, eine Lücke dazwischen sähe aus wie mehrere Zeiträume. */}
                <div className="grid grid-cols-7">
                  {monthGrid(month).map((day, i, cells) => {
                    if (!day) return <span key={`x${i}`} />;
                    const disabled = day < todayKey || day > maxDay;
                    const isFrom = range?.from === day;
                    const isTo = range?.to === day;
                    const spans = range != null && range.from !== range.to;
                    const inside =
                      range != null && day > range.from && day < range.to;
                    // Der Balken wie im Kalender von Apple: EINE ruhige Fläche je Wochenzeile, die an
                    // Wochen- und Monatsgrenzen rund ausläuft und an den Endtagen genau im Kreis endet
                    // (Anton 15.12.2026: „der Verlauf über die 16 läuft nicht sauber bis 17“).
                    // - Deckende Farbe statt Rot mit Transparenz: Zellen sind 51,4 px breit, an den
                    //   Bruchkanten schimmerten sonst feine Nähte durch. Darum auch 1 px Überlappung.
                    // - Endtag am Zeilenrand (Start am Sonntag, Ende am Montag): kein Stummel neben dem
                    //   Kreis, dort beginnt bzw. endet die Fläche in der nächsten bzw. vorigen Zeile.
                    // - Höhe = Kreis (48er Zelle minus 2 × 4 = 40 = h-10): Der Kreis sitzt bündig darin.
                    const col = i % 7;
                    const rowStart = col === 0 || cells[i - 1] == null;
                    const rowEnd = col === 6 || i === cells.length - 1;
                    const band = inside
                      ? `${rowStart ? "left-1 rounded-l-full" : "-left-px"} ${rowEnd ? "right-1 rounded-r-full" : "-right-px"}`
                      : spans && isFrom && !rowEnd
                        ? "left-1/2 -right-px"
                        : spans && isTo && !rowStart
                          ? "-left-px right-1/2"
                          : null;
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => pick(day)}
                        disabled={disabled}
                        aria-label={fullDateFmt.format(
                          new Date(`${day}T00:00:00Z`),
                        )}
                        aria-pressed={isFrom || isTo || inside}
                        aria-current={day === todayKey ? "date" : undefined}
                        className="relative flex h-12 w-full cursor-pointer items-center justify-center disabled:cursor-default"
                      >
                        {band && (
                          <span
                            className={`absolute inset-y-1 bg-[color-mix(in_srgb,var(--color-accent)_13%,var(--color-cream))] ${band}`}
                            aria-hidden
                          />
                        )}
                        <span
                          className={`relative flex h-10 w-10 items-center justify-center rounded-full text-[15px] transition ${
                            isFrom || isTo
                              ? "bg-accent font-semibold text-white"
                              : disabled
                                ? "text-ink/25"
                                : day === todayKey
                                  ? "font-bold text-accent"
                                  : "font-medium text-ink"
                          }`}
                        >
                          {Number(day.slice(8))}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
