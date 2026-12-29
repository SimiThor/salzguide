// Hat das Planen in dieser Tageshälfte geklappt? Rein, ohne Supabase (im Prüfskript getestet).
//
// Der allgemeine Totmannschalter schaut nur einmal nachts und merkt nicht, wenn nur der Vormittag ausfiel. Darum
// fragt der Versand selbst nach, zehn Minuten vor der Sendezeit (8:20 und 18:20), nach dem letzten Planungslauf.
import { viennaDay, viennaHour, viennaWallClock } from "@/lib/vienna-day";
import { SEND_TIME } from "./timing";

export type PlanBeat = { last_run_at: string; detail: Record<string, unknown> | null };

/** Erste Planung der Hälfte (Migration 0093: 07:10 und 17:10), mit etwas Luft davor. */
const HALF_START_HOUR = { morning: 7, evening: 17 } as const;
const CHECK_BEFORE_MS = 10 * 60_000;

/**
 * "missed" = kein Planungslauf in dieser Hälfte, "no_weather" = gelaufen, aber jedes Mal ohne Vorhersage,
 * null = alles gut oder gerade nicht der Zeitpunkt zum Fragen (nur ein Versandlauf je Hälfte fragt).
 */
export function planProblem(now: Date, beat: PlanBeat | null): "missed" | "no_weather" | null {
  const half = viennaHour(now) < 12 ? "morning" : "evening";
  const day = viennaDay(now);
  const send = viennaWallClock(day, SEND_TIME[half].hour, SEND_TIME[half].minute).getTime();
  if (now.getTime() < send - CHECK_BEFORE_MS || now.getTime() >= send) return null;
  const start = viennaWallClock(day, HALF_START_HOUR[half]).getTime();
  const since = (v: unknown) => typeof v === "string" && Date.parse(v) >= start;
  if (!since(beat?.last_run_at)) return "missed";
  return since(beat?.detail?.wetterUm) ? null : "no_weather";
}
