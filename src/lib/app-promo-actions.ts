"use server";

import { updateTag } from "next/cache";
import { requireAdmin } from "./admin-guard";
import { logAdminAction } from "./ops";
import { createServiceClient } from "./supabase/service";
import {
  APP_LAUNCH_UNTIL_KEY,
  APP_PROMO_TAG,
  APP_SMART_BANNER_KEY,
  isIsoDay,
} from "./app-promo-config";

export type AppPromoResult = { ok: true } | { ok: false; error: string };

/**
 * Die Schalter der App-Werbung speichern (Admin › Einstellungen › App).
 * `launchUntil`: letzter Tag der Launch-Leiste oder null für aus.
 *
 * updateTag statt revalidateTag: Der Admin soll beim nächsten Seitenaufruf schon den neuen
 * Stand sehen (Begründung bei SPOTS_TAG in lib/spots.ts). Das Layout liest den Eintrag, also
 * baut Next danach jede Seite neu; bei zwei Schaltern, die ein paar Mal im Jahr umgelegt
 * werden, ist das gewollt.
 */
export async function setAppPromo(input: {
  launchUntil: string | null;
  smartBanner: boolean;
}): Promise<AppPromoResult> {
  const gate = await requireAdmin();
  if (!gate.ok) return { ok: false, error: gate.error };

  const until = input.launchUntil === null ? null : String(input.launchUntil);
  if (until !== null && !isIsoDay(until)) return { ok: false, error: "Datum ungültig" };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Vienna" }).format(new Date());
  if (until !== null && until < today) return { ok: false, error: "Datum liegt in der Vergangenheit" };
  const now = new Date().toISOString();

  const { error } = await createServiceClient()
    .from("app_settings")
    .upsert(
      [
        { key: APP_LAUNCH_UNTIL_KEY, value: until ?? "", updated_at: now },
        { key: APP_SMART_BANNER_KEY, value: input.smartBanner ? "on" : "off", updated_at: now },
      ],
      { onConflict: "key" },
    );
  if (error) return { ok: false, error: "Speichern fehlgeschlagen" };

  updateTag(APP_PROMO_TAG);
  await logAdminAction(gate.userId, "App-Werbung geändert", {
    leiste_bis: until ?? "aus",
    apple_banner: input.smartBanner ? "an" : "aus",
  });
  return { ok: true };
}
