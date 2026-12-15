import { isoWeekdayIndex } from "./calendar";
import type { DayRange } from "./events-format";
import { shiftDay } from "./vienna-day";

// Die festen Zeiträume über der Event-Liste (Heute, Wochenende, Nächste 7 Tage). Eine Quelle für die Pillen der
// Events-Seite und für die App (EventsPlanner.swift rechnet dieselben Regeln). Alles in Wiener Kalendertagen.

export const EVENT_SCOPES = ["today", "weekend", "next7"] as const;
export type EventScope = (typeof EVENT_SCOPES)[number];

/**
 * Das kommende Wochenende. Am Samstag ist es dieses (Sa + So). Am Sonntag wäre es nur noch heute: Dafür steht „Heute"
 * schon daneben, und zwei Knöpfe für denselben Tag sind einer zu viel.
 */
export function weekendRange(todayKey: string): DayRange | null {
  const idx = isoWeekdayIndex(todayKey); // 0 = Montag
  if (idx === 6) return null;
  const sat = shiftDay(todayKey, 5 - idx);
  return { from: sat, to: shiftDay(sat, 1) };
}

/** Der rohe Zeitraum einer Pille, ohne Rücksicht darauf, was es an Events gibt. */
export function scopeRange(scope: EventScope, todayKey: string): DayRange | null {
  if (scope === "today") return { from: todayKey, to: todayKey };
  if (scope === "weekend") return weekendRange(todayKey);
  return { from: todayKey, to: shiftDay(todayKey, 6) };
}

/**
 * Die Pillen, die es heute gibt, mit ihrem Zeitraum. Begrenzt auf das, worüber wir etwas wissen (bis maxDay). Eine
 * Pille, die den ganzen Zeitraum abdeckt, filtert nichts und fällt weg: Ein Knopf, der nichts tut, gehört nicht hin.
 */
export function offeredScopes(todayKey: string, maxDay: string): { scope: EventScope; range: DayRange }[] {
  return EVENT_SCOPES.flatMap((scope) => {
    const r = scopeRange(scope, todayKey);
    if (!r || r.from > maxDay) return [];
    const from = r.from < todayKey ? todayKey : r.from;
    const to = r.to > maxDay ? maxDay : r.to;
    if (from > to || (from === todayKey && to === maxDay && scope !== "today")) return [];
    return [{ scope, range: { from, to } }];
  });
}
