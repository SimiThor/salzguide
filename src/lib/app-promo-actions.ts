"use server";

import { updateTag } from "next/cache";
import { requireAdmin } from "./admin-guard";
import { logAdminAction } from "./ops";
import { createServiceClient } from "./supabase/service";
import {
  APP_LAUNCH_UNTIL_KEY,
  APP_MOMENTS_KEY,
  APP_PROMO_TAG,
  APP_SMART_BANNER_KEY,
  isIsoDay,
} from "./app-promo-config";

export type AppPromoResult = { ok: true } | { ok: false; error: string };

/**
 * EINEN Schalter der App-Werbung speichern (Admin › Einstellungen › App). Nur der geänderte
 * Schlüssel wird geschrieben: Ein zweiter, älterer Admin-Tab setzt so nie still einen anderen
 * Schalter zurück, und ein abgelaufenes Enddatum der Leiste blockiert nicht das Umlegen der
 * anderen beiden.
 * `launchUntil`: letzter Tag der Launch-Leiste oder null für aus.
 *
 * updateTag statt revalidateTag: Der Admin soll beim nächsten Seitenaufruf schon den neuen
 * Stand sehen (Begründung bei SPOTS_TAG in lib/spots.ts). Das Layout liest den Eintrag, also
 * baut Next danach jede Seite neu; bei drei Schaltern, die ein paar Mal im Jahr umgelegt
 * werden, ist das gewollt.
 */
export async function setAppPromo(
  input:
    | { launchUntil: string | null }
    | { smartBanner: boolean }
    | { moments: boolean },
): Promise<AppPromoResult> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: gate.error };
  if (!input || typeof input !== "object") return { ok: false, error: "Ungültig" };

  let key: string;
  let value: string;
  let log: Record<string, string>;
  if ("launchUntil" in input) {
    const until = input.launchUntil === null ? null : String(input.launchUntil);
    if (until !== null && !isIsoDay(until)) return { ok: false, error: "Datum ungültig" };
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Vienna" }).format(new Date());
    if (until !== null && until < today) return { ok: false, error: "Datum liegt in der Vergangenheit" };
    [key, value, log] = [APP_LAUNCH_UNTIL_KEY, until ?? "", { leiste_bis: until ?? "aus" }];
  } else if ("smartBanner" in input && typeof input.smartBanner === "boolean") {
    const on = input.smartBanner === true;
    [key, value, log] = [APP_SMART_BANNER_KEY, on ? "on" : "off", { apple_banner: on ? "an" : "aus" }];
  } else if ("moments" in input && typeof input.moments === "boolean") {
    const on = input.moments === true;
    [key, value, log] = [APP_MOMENTS_KEY, on ? "on" : "off", { hinweise: on ? "an" : "aus" }];
  } else {
    return { ok: false, error: "Ungültig" };
  }

  const { error } = await createServiceClient()
    .from("app_settings")
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) return { ok: false, error: "Speichern fehlgeschlagen" };

  updateTag(APP_PROMO_TAG);
  await logAdminAction(gate.userId, "App-Werbung geändert", log);
  return { ok: true };
}
