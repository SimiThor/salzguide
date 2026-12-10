// Eingaben der App für /api/app/v1/push/device streng prüfen. Reine Funktion (scripts/push-check.ts).
//
// Was nicht passt, wird abgelehnt (400), nie geraten. Ausnahme Reisetage: Liegt die Reise schon
// hinter uns, werden sie still verworfen (die App kann einen alten Stand schicken), damit das Gerät
// nicht wegen einer abgelaufenen Reise gar nicht gemeldet wird.

import { shiftDay } from "@/lib/vienna-day";

export type DeviceInput = {
  installationId: string;
  token: string;
  env: "sandbox" | "production";
  isLocal: boolean;
  tripFrom: string | null;
  tripUntil: string | null;
  wantsConditions: boolean;
  wantsTrip: boolean;
  /** Neuigkeiten (App 1.4+, Standard aus, docs/43). Fehlt bei älteren Apps = aus. */
  wantsNews: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TOKEN = /^[0-9a-f]{64,200}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Gültiger Kalendertag „YYYY-MM-DD" (kein 31.02.). */
export function validDay(v: unknown): v is string {
  if (typeof v !== "string" || !DAY.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function parseDeviceInput(body: Record<string, unknown>, today: string): DeviceInput | null {
  const installationId = typeof body.installationId === "string" ? body.installationId.toLowerCase() : "";
  const token = typeof body.token === "string" ? body.token.toLowerCase() : "";
  if (!UUID.test(installationId) || !TOKEN.test(token)) return null;
  if (body.env !== "sandbox" && body.env !== "production") return null;
  for (const k of ["isLocal", "wantsConditions", "wantsTrip", "wantsNews"] as const) {
    if (body[k] !== undefined && typeof body[k] !== "boolean") return null;
  }

  let tripFrom: string | null = null;
  let tripUntil: string | null = null;
  const hasFrom = body.tripFrom !== undefined && body.tripFrom !== null;
  const hasUntil = body.tripUntil !== undefined && body.tripUntil !== null;
  if (hasFrom !== hasUntil) return null;
  if (hasFrom) {
    if (!validDay(body.tripFrom) || !validDay(body.tripUntil)) return null;
    if (body.tripUntil < body.tripFrom) return null;
    // Höchstens 60 Tage Reise, höchstens ein gutes Jahr im Voraus (Tippfehler im Jahr).
    if (body.tripUntil > shiftDay(body.tripFrom, 60) || body.tripFrom > shiftDay(today, 400)) return null;
    if (body.tripUntil >= today) {
      tripFrom = body.tripFrom;
      tripUntil = body.tripUntil;
    }
  }

  return {
    installationId,
    token,
    env: body.env,
    isLocal: body.isLocal === true,
    tripFrom,
    tripUntil,
    // Nur ausdrücklich „an" zählt: Ein fehlendes Feld (alte oder fehlerhafte App) ist nie eine Zustimmung.
    wantsConditions: body.wantsConditions === true,
    wantsTrip: body.wantsTrip === true,
    wantsNews: body.wantsNews === true,
  };
}

/** installationId aus einem Body (Abmelden). */
export function parseInstallationId(body: Record<string, unknown>): string | null {
  const v = typeof body.installationId === "string" ? body.installationId.toLowerCase() : "";
  return UUID.test(v) ? v : null;
}

/** Nachrichten-ID für „geöffnet". */
export function parseMessageId(body: Record<string, unknown>): string | null {
  return parseInstallationId({ installationId: body.id });
}
