"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  dayLabel,
  eventsInRange,
  EVENT_CATEGORIES,
  groupByDay,
  rangeLabel,
  type DayRange,
  type EventCategory,
  type EventItem,
} from "@/lib/events-format";
import { offeredScopes, type EventScope } from "@/lib/event-scopes";
import { readEventPageFilter } from "@/lib/event-query";
import DateRangeSheet from "./DateRangeSheet";
import EventCard from "./EventCard";
import EventDetailSheet from "./EventDetailSheet";
import EventFilterSheet from "./EventFilterSheet";
import ScrollStrip from "./ScrollStrip";
import { Calendar } from "./icons";
import { BTN_SECONDARY_SM } from "@/lib/ui";

/** Das Wann: alles, eine der festen Pillen, oder ein selbst gewählter Zeitraum aus dem Kalender. */
type When = { kind: "all" } | { kind: "scope"; scope: EventScope } | { kind: "custom"; range: DayRange };

// Pillen-Optik des Hauses (wortgleich mit CategoryFilterStrip.tsx): Auswahl springt hart, keine Farb-Überblendung.
const PILL =
  "cursor-pointer sg-native-tap inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-1.5 text-[13px] font-semibold";
const PILL_ON = "bg-ink text-white";
const PILL_OFF = "bg-black/[0.06] text-ink/70 active:bg-black/[0.1]";

function FilterIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M4 7h16M7 12h10M10 17h4" />
    </svg>
  );
}

export default function EventsWeek({
  events,
  todayKey,
  maxDay,
  savedIds,
  loggedIn,
}: {
  events: EventItem[];
  todayKey: string; // Wiener Kalendertag von "heute" (server-seitig -> mismatch-frei)
  maxDay: string; // letzter Tag mit Inhalt = Ende der Datumsauswahl
  savedIds: string[];
  loggedIn: boolean;
}) {
  const t = useTranslations("Events");
  const locale = useLocale();
  // Kopf nach Antons Entscheidung 15.12.2026: eine Pillen-Reihe nur für das Wann, Kategorie und Gratis hinter dem
  // Filter-Knopf. Web und App gleich (EventsSheet in salzguide-ios).
  const [when, setWhen] = useState<When>({ kind: "all" });
  const [category, setCategory] = useState<EventCategory | null>(null);
  const [freeOnly, setFreeOnly] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  // Gemerkt-Stand für Liste und Detail-Sheet gemeinsam: Merkt man im Sheet, zeigt die Zeile dahinter es sofort.
  const [savedSet, setSavedSet] = useState(() => new Set(savedIds));
  const setSaved = useCallback((id: string, on: boolean) => {
    setSavedSet((cur) => {
      if (cur.has(id) === on) return cur;
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  // Das Event im Detail-Sheet (Tipp auf eine Zeile, oder /events?e=<id> aus dem KI-Chat).
  const [openId, setOpenId] = useState<string | null>(null);
  const openEvent = useMemo(() => events.find((e) => e.id === openId) ?? null, [events, openId]);
  // Das Event, zu dem ein Link wie /events?e=<id> führt (Toni-Karte im Chat). Kurz markiert,
  // damit man sieht, welches gemeint war, dann wieder normal.
  const [focusId, setFocusId] = useState<string | null>(null);
  // Ziel des Sprungs: dorthin scrollen und es im Detail-Sheet öffnen.
  const [targetId, setTargetId] = useState<string | null>(null);

  // Ein Link auf ein Event setzt Filter und Zeitraum zurück: Ist Toni auf dieser Seite offen und
  // „Party“ gewählt, wäre ein Tradition-Event sonst ausgeblendet und der Sprung liefe ins Leere.
  // Gescrollt wird erst im Effekt darunter, also nach dem Rendern mit „alles“.
  const jumpTo = useCallback((id: string) => {
    setWhen({ kind: "all" });
    setCategory(null);
    setFreeOnly(false);
    setTargetId(id);
  }, []);

  // Filter aus der Suche übernehmen. Ein Zeitraum, der genau einer Pille entspricht, wird diese Pille (dann ist sie
  // markiert), sonst ein eigener Zeitraum wie aus dem Kalender.
  const applyUrlFilter = useCallback(
    (f: NonNullable<ReturnType<typeof readEventPageFilter>>) => {
      setCategory(f.category);
      setFreeOnly(f.free);
      if (!f.range) return setWhen({ kind: "all" });
      const r = f.range;
      const pill = offeredScopes(todayKey, maxDay).find((s) => s.range.from === r.from && s.range.to === r.to);
      setWhen(pill ? { kind: "scope", scope: pill.scope } : { kind: "custom", range: r });
    },
    [todayKey, maxDay],
  );

  useEffect(() => {
    if (!targetId) return;
    const el = document.getElementById(`ev-${targetId}`);
    if (!el) return; // vorbei oder unbekannt: Die Seite bleibt, wie sie ist.
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Einen Frame warten: Erst steht die Liste mit „alles“ da, dann wird hingescrollt. block
    // "center": liegt nie unter der festen Kopfleiste, egal wie hoch sie gerade ist.
    const raf = requestAnimationFrame(() => {
      el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
      setFocusId(targetId);
      setOpenId(targetId);
    });
    const t = window.setTimeout(() => setFocusId(null), 2400);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [targetId]);


  // Nur anbieten, was es gibt: Kategorien und „Gratis" im Filter, die festen Zeiträume als Pillen.
  const hasFree = useMemo(() => events.some((e) => e.isFree), [events]);
  const presentCats = useMemo(
    () => EVENT_CATEGORIES.filter((c) => events.some((e) => e.category === c)),
    [events],
  );
  const scopes = useMemo(() => offeredScopes(todayKey, maxDay), [todayKey, maxDay]);
  const range: DayRange | null =
    when.kind === "custom"
      ? when.range
      : when.kind === "scope"
        ? (scopes.find((s) => s.scope === when.scope)?.range ?? null)
        : null;

  // Erst die Kategorie, dann der Zeitraum — in dieser Reihenfolge, weil die Datumsauswahl
  // die kategoriegefilterte Menge braucht: Ihre Punkte und ihr Zähler sollen zeigen, was
  // der Nutzer nach dem Anwenden wirklich sieht.
  const byCategory = useMemo(
    () => events.filter((e) => (!category || e.category === category) && (!freeOnly || e.isFree)),
    [events, category, freeOnly],
  );

  const filtered = useMemo(
    () => eventsInRange(byCategory, range),
    [byCategory, range],
  );

  // Mehrtägige Events hängen sich an den ersten gezeigten Tag: ohne Zeitraum an heute, mit
  // Zeitraum an dessen Anfang. Sonst stünde über der Auswahl eine Überschrift, die gar
  // nicht darin liegt.
  const days = useMemo(() => {
    const clamp = range && range.from > todayKey ? range.from : todayKey;
    return groupByDay(filtered, clamp);
  }, [filtered, todayKey, range]);

  const filterCount = (category ? 1 : 0) + (freeOnly ? 1 : 0);
  const scopeLabel: Record<EventScope, string> = {
    today: t("today"),
    weekend: t("dateFilter.weekend"),
    next7: t("dateFilter.next7"),
  };

  const PAD = "pt-[var(--sg-page-top)] md:pt-6";

  return (
    <div className={`mx-auto w-full max-w-[640px] px-4 ${PAD}`}>
      {/* Suspense: useSearchParams darf die vorgerenderte Seite nicht auf den Client zwingen. */}
      <Suspense fallback={null}>
        <EventJump onJump={jumpTo} />
        <EventFilterFromUrl onFilter={applyUrlFilter} />
      </Suspense>
      {/* Kopf wie ein iOS-Großtitel: Titel, darunter die Unterzeile, rechts der Filter-Knopf (Kategorie, Gratis).
          Früher stand rechts die ganze Spanne als Datums-Pille; in langen Sprachen rutschte sie unter den Titel und
          die Unterzeile hing lose darunter (Anton 15.12.2026). Das Wann steht jetzt in der Pillen-Reihe. */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-ink">{t("title")}</h1>
          <p className="mt-0.5 text-[15px] leading-snug text-muted">{t("subtitle")}</p>
        </div>
        {events.length > 0 && (presentCats.length > 1 || hasFree) && (
          <button
            type="button"
            onClick={() => setFilterOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={filterOpen}
            aria-label={filterCount ? `${t("filter")} (${filterCount})` : t("filter")}
            className={`sg-hit cursor-pointer relative mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
              filterCount ? "bg-ink text-white" : "bg-black/[0.06] text-ink"
            }`}
          >
            <FilterIcon />
          </button>
        )}
      </div>

      {events.length === 0 ? (
        <div className="mt-8 rounded-[18px] bg-white p-8 text-center shadow-sm">
          <p className="text-4xl" aria-hidden>
            📅
          </p>
          <p className="mt-2 text-[15px] leading-relaxed text-muted">
            {t("empty")}
          </p>
        </div>
      ) : (
        <>
          {/* Das Wann im gemeinsamen Scroll-Streifen (ScrollStrip.tsx): Alle, die festen Zeiträume, und am Ende der
              Kalender für einen eigenen Zeitraum. Ist einer gewählt, trägt die Kalender-Pille ihn als Text. */}
          <ScrollStrip className="mt-4">
            <div className="flex w-max gap-2">
              <button
                type="button"
                onClick={() => setWhen({ kind: "all" })}
                aria-pressed={when.kind === "all"}
                className={`${PILL} ${when.kind === "all" ? PILL_ON : PILL_OFF}`}
              >
                {t("all")}
              </button>
              {scopes.map(({ scope }) => {
                const on = when.kind === "scope" && when.scope === scope;
                return (
                  <button
                    key={scope}
                    type="button"
                    onClick={() => setWhen({ kind: "scope", scope })}
                    aria-pressed={on}
                    className={`${PILL} ${on ? PILL_ON : PILL_OFF}`}
                  >
                    {scopeLabel[scope]}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={pickerOpen}
                aria-label={when.kind === "custom" ? undefined : t("dateFilter.title")}
                className={`${PILL} ${when.kind === "custom" ? PILL_ON : PILL_OFF} ${when.kind === "custom" ? "" : "px-3"}`}
              >
                <Calendar className="h-[15px] w-[15px]" />
                {when.kind === "custom" && rangeLabel(when.range, locale)}
              </button>
            </div>
          </ScrollStrip>

          {/* Tage */}
          {days.length === 0 ? (
            range ? (
              // Sackgasse mit Ausgang: Wer einen leeren Zeitraum erwischt, kommt mit einem
              // Tipp zurück zu allem — ohne den Kalender noch einmal aufzumachen.
              <div className="mt-8 rounded-[18px] bg-white p-8 text-center shadow-sm">
                <p className="text-4xl" aria-hidden>
                  📅
                </p>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">
                  {t("dateFilter.empty")}
                </p>
                <button
                  type="button"
                  onClick={() => setWhen({ kind: "all" })}
                  className={`${BTN_SECONDARY_SM} mt-4`}
                >
                  {t("dateFilter.allDates")}
                </button>
              </div>
            ) : (
              <p className="mt-8 text-center text-[15px] text-muted">
                {t("noneFiltered")}
              </p>
            )
          ) : (
            <div className="mt-6 space-y-9 md:space-y-11">
              {days.map((d) => {
                const { weekday, date } = dayLabel(d.key, locale);
                const today = d.key === todayKey;
                return (
                  <section key={d.key}>
                    {/* Tageskopf wie in der App (EventDayHeader): Wochentag groß, Datum leise, „Heute" in Rot. */}
                    <h2 className="mb-3 flex items-baseline gap-2 px-0.5">
                      <span className="text-[20px] font-bold tracking-tight text-ink">{weekday}</span>
                      <span className="text-[15px] text-muted">{date}</span>
                      {today && <span className="text-[13px] font-semibold text-accent">{t("today")}</span>}
                    </h2>
                    <div className="space-y-3">
                      {d.events.map((e) => (
                        // Hülle für den Sprung von /events?e=<id>: id als Ziel, der Ring zeigt
                        // kurz, welches Event gemeint war. Ein mehrtägiges Event steht nur
                        // einmal in der Liste (groupByDay), die id ist also eindeutig.
                        <div
                          key={e.id}
                          id={`ev-${e.id}`}
                          className={`rounded-[16px] transition-shadow duration-500 ease-[cubic-bezier(.22,.61,.36,1)] ${
                            focusId === e.id ? "shadow-[0_0_0_2px_var(--color-accent)]" : ""
                          }`}
                        >
                          <EventCard
                            event={e}
                            saved={savedSet.has(e.id)}
                            loggedIn={loggedIn}
                            onSavedChange={(on) => setSaved(e.id, on)}
                            onOpen={() => setOpenId(e.id)}
                          />
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      {events.length > 0 && (
        <DateRangeSheet
          open={pickerOpen}
          onClose={() => setPickerOpen(false)}
          events={byCategory}
          todayKey={todayKey}
          maxDay={maxDay}
          value={when.kind === "custom" ? when.range : null}
          onApply={(r) => setWhen(r ? { kind: "custom", range: r } : { kind: "all" })}
        />
      )}
      <EventDetailSheet
        event={openEvent}
        open={openId != null}
        onClose={() => setOpenId(null)}
        saved={openEvent ? savedSet.has(openEvent.id) : false}
        loggedIn={loggedIn}
        onSavedChange={setSaved}
      />
      {events.length > 0 && (
        <EventFilterSheet
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          categories={presentCats}
          category={category}
          onCategory={setCategory}
          hasFree={hasFree}
          freeOnly={freeOnly}
          onFreeOnly={setFreeOnly}
        />
      )}
    </div>
  );
}

/**
 * Liest /events?e=<id> (Toni-Karte im Chat) und meldet das Event nach oben, das dann hinspringt.
 *
 * Eigene kleine Komponente in Suspense statt searchParams der Seite: Die Seite wird vorgerendert,
 * ein Server-Parameter würde sie für alle dynamisch machen. useSearchParams statt einmal
 * window.location beim Laden, weil Toni auch AUF der Event-Seite offen sein kann: Dann bleibt
 * die Seite stehen, nur der Parameter ändert sich, und der Sprung muss trotzdem kommen.
 */
function EventJump({ onJump }: { onJump: (id: string) => void }) {
  const id = useSearchParams().get("e");
  useEffect(() => {
    if (id) onJump(id);
  }, [id, onJump]);
  return null;
}

/**
 * Liest /events?from=…&to=…&cat=…&free=1 (aus der Suche: „heute“, „gratis am Wochenende“ …) und stellt die Seite
 * darauf ein. Aus demselben Grund wie EventJump in Suspense und über useSearchParams.
 */
function EventFilterFromUrl({ onFilter }: { onFilter: (f: NonNullable<ReturnType<typeof readEventPageFilter>>) => void }) {
  const params = useSearchParams();
  const key = params.toString();
  useEffect(() => {
    const f = readEventPageFilter(new URLSearchParams(key));
    if (f) onFilter(f);
  }, [key, onFilter]);
  return null;
}
