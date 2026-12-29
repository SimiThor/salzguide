// Zeiten der Mitteilungen: Sendezeiten, Ruhezeit, Ablauf bei Apple. Rein, ohne Supabase (im Prüfskript getestet).
import { viennaHour, viennaWallClock } from "@/lib/vienna-day";
import type { PlanMode } from "./planner";

export const SEND_TIME: Record<PlanMode, { hour: number; minute: number }> = {
  morning: { hour: 8, minute: 30 },
  evening: { hour: 18, minute: 30 },
};

/** Wie lange eine geplante Mitteilung nach ihrer Sendezeit noch hinaus darf. Danach ist sie veraltet. */
export const STALE_AFTER_MS = 2 * 3_600_000;

/** Kommt ein Planungslauf erst jetzt, ginge nichts mehr rechtzeitig hinaus. */
export function planTooLate(now: Date, sendAfter: Date): boolean {
  return now.getTime() >= sendAfter.getTime() + STALE_AFTER_MS;
}

/** Ruhezeit 21:00 bis 8:00 Wiener Zeit: Dann geht nichts hinaus, auch kein Nachzügler. */
export function inQuietHours(now: Date): boolean {
  const h = viennaHour(now);
  return h >= 21 || h < 8;
}

/** Apple darf eine Mitteilung nur bis 2 Stunden nach der ursprünglichen Sendezeit nachliefern (Gerät war
 *  aus), und nie in der Ruhezeit ab 21 Uhr desselben Tages. `createdAtMs` nur für Neuigkeiten: wann die Zeile
 *  angelegt (verteilt) wurde. Nie `send_after`, das jede Wiederholung um zehn Minuten weiterschiebt. */
export function apnsExpiry(kind: string, localDate: string, createdAtMs?: number): number {
  // Neuigkeit: keine feste Uhrzeit, also 2 h ab dem Verteilen, nie nach 21 Uhr.
  if (kind === "news" && createdAtMs !== undefined) {
    return Math.min(createdAtMs + STALE_AFTER_MS, viennaWallClock(localDate, 21).getTime());
  }
  const t = SEND_TIME[kind === "trip" ? "morning" : "evening"];
  return Math.min(
    viennaWallClock(localDate, t.hour, t.minute).getTime() + STALE_AFTER_MS,
    viennaWallClock(localDate, 21).getTime(),
  );
}

/** Gescheitert, aber vielleicht zugestellt (Lauf abgebrochen, Antwort verloren): zählt für die Regeln wie gesendet. */
export function maybeDelivered(error: string | null): boolean {
  return error === "stuck_sending" || (error ?? "").startsWith("unclear:");
}
