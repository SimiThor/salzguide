import "server-only";
import { unstable_cache } from "next/cache";
import { createServiceClient } from "./supabase/service";

// Die drei Schalter der App-Werbung (Admin › Einstellungen › App), gelesen aus app_settings.
//
// WARUM DAS LAYOUT DAS LESEN DARF, obwohl dort sonst nichts aus Supabase geholt wird
// (siehe Kommentar in app/[locale]/layout.tsx): Verboten ist dort alles, was Cookies liest,
// weil das jede Seite dynamisch macht. Das hier liest mit dem Service-Client OHNE Cookies
// und liegt in unstable_cache. Die Seiten bleiben vorberechnet; das Speichern im Admin ruft
// updateTag(APP_PROMO_TAG), dann baut Next die Seiten mit dem neuen Stand neu.
//
// Das Enddatum der Leiste prüft das Startskript im Browser (lib/app-promo-boot.ts), nicht der
// Server: Eine vorberechnete Seite wüsste sonst nicht, dass der Tag vorbei ist.

export const APP_PROMO_TAG = "app-promo";
export const APP_LAUNCH_UNTIL_KEY = "app_launch_until";
export const APP_SMART_BANNER_KEY = "app_smart_banner";
export const APP_MOMENTS_KEY = "app_moments";

export type AppPromoConfig = {
  /** Letzter Tag der Launch-Leiste (YYYY-MM-DD, Wiener Datum) oder null = aus. */
  launchUntil: string | null;
  /** Apples Smart App Banner in Safari. */
  smartBanner: boolean;
  /** Die Hinweise an einzelnen Stellen (Wanderkarte, Seen, Events …, components/app/AppMoment.tsx). */
  moments: boolean;
};

export const APP_PROMO_OFF: AppPromoConfig = { launchUntil: null, smartBanner: false, moments: false };

export function isIsoDay(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
}

const read = unstable_cache(
  async (): Promise<AppPromoConfig> => {
    const { data, error } = await createServiceClient()
      .from("app_settings")
      .select("key, value")
      .in("key", [APP_LAUNCH_UNTIL_KEY, APP_SMART_BANNER_KEY, APP_MOMENTS_KEY]);
    // Werfen statt „aus" zurückgeben: Einen Fehler legt unstable_cache nicht im Cache ab, der
    // nächste Aufruf fragt also neu. Die SEITE, die in dem Moment gebaut wurde, trägt das „aus"
    // aber bis zum nächsten Speichern im Admin oder Deploy. Bewusst ohne `revalidate`: Das
    // machte jede Seite zu ISR mit diesem Takt, für einen Fall, der „keine Werbung" heisst.
    if (error) throw new Error("app_settings");
    const map = new Map((data ?? []).map((r) => [r.key as string, r.value as string | null]));
    const until = map.get(APP_LAUNCH_UNTIL_KEY);
    return {
      launchUntil: isIsoDay(until) ? until : null,
      smartBanner: map.get(APP_SMART_BANNER_KEY) === "on",
      moments: map.get(APP_MOMENTS_KEY) === "on",
    };
  },
  ["app-promo-config"],
  { tags: [APP_PROMO_TAG] },
);

/** Fail-closed: im Zweifel keine Werbung. */
export async function getAppPromoConfig(): Promise<AppPromoConfig> {
  try {
    return await read();
  } catch {
    return APP_PROMO_OFF;
  }
}
