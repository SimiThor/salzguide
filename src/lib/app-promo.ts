import { isOperatorClient } from "@/lib/analytics-operator";

// Die iOS-App auf der Website bewerben: EINE Quelle für App-Link, Kampagnen und Stellen.
// Plan und Begründungen: Artifact „App auf der Webseite" (12/2026), kurz:
//   · Werbung nur, wo man die App auch laden kann: iPhone/iPad (Badge) und Computer
//     (QR-Code). Android sieht nichts. Welches Gerät es ist, entscheidet das Startskript
//     im <head> (lib/app-promo-boot.ts), bevor gezeichnet wird; der Server weiss es nie.
//   · Jede Stelle hat einen festen Namen. Er geht als Apple-Kampagne (`ct`) in den Link und
//     als `target` in unsere eigene Zählung. Nie eine Nutzer-, Sitzungs- oder Spot-Kennung.
//
// Bewusst ohne Server-Importe: Die Bausteine sind Client-Komponenten, und /api/track prüft
// gegen dieselbe Liste (wie lib/pro-gate-track.ts).

export const APP_STORE_ID = "6826320997";

/**
 * Die Stellen. Eine neue Stelle braucht nur hier eine Zeile; Link, Zählung und Auswertung
 * im Admin lesen alle von hier.
 *
 * - `launch-bar`: Leiste ganz oben (components/app/LaunchBar.tsx)
 * - `home`: Ende der Startseite (components/landing/AppSection.tsx)
 * - `footer`: Zeile in der Fusszeile
 * - `qr`: QR-Code am Computer (führt über /iphone?c=qr)
 * - `link`: der Kurzlink salzguide.com/iphone ohne Quelle
 * - `smart-banner`: Apples eigenes Banner in Safari (meta apple-itunes-app)
 * - dazu die Hinweise an einzelnen Stellen, APP_MOMENT_PLACEMENTS unten
 */
export const APP_PROMO_PLACEMENTS = [
  "launch-bar",
  "home",
  "footer",
  "qr",
  "link",
  "smart-banner",
  "hike",
  "spot",
  "tour",
  "saved",
  "pro-done",
  "toni",
] as const;
export type AppPromoPlacement = (typeof APP_PROMO_PLACEMENTS)[number];

/**
 * Die Hinweise an einzelnen Stellen (components/app/AppMoment.tsx), Texte unter
 * AppPromo.moment.<stelle>. Nur, was die App im Store (1.2) wirklich kann, geprüft im
 * iOS-Repo am 10.12.2026:
 * - `hike`: Spot mit Route, unter der Karte. App: Spot offline speichern, Wanderung starten
 *   (Führung auf der Linie mit „vom Weg ab", GPS und Karte ohne Netz).
 * - `spot`: jeder andere freie Spot. App: Text, Fotos und Karte offline.
 * - `tour`: Audio-Tour. App: Tour samt Audio und Karte laden, Navigation ohne Netz. Nicht,
 *   solange auf der Seite der Kauf-Block steht (kein App-Hinweis im Kauf).
 * - `saved`: Merkliste. App: dieselbe Liste mit demselben Konto, „Alle offline speichern".
 * - `pro-done`: nach dem Pro-Kauf. App: liest Pro aus dem Konto (GET /me, canSeePro), dann
 *   lassen sich auch die Geheimtipps offline speichern. Nicht „Pro gilt auch in der App":
 *   Davon geht jeder aus (Anton 10.12.2026), der Hinweis sagt, was die App dazu bringt.
 * - `toni`: unter einer Toni-Antwort im Web, Text je Thema (AppPromo.moment.toni-<thema>,
 *   ai-types.ts AI_APP_TOPICS). Wann Toni sie setzt: lib/ai-assistant.ts › AppPromoMode.
 * Bewusst noch nicht: Event-Erinnerung am Vortag und Badewetter/Nebel-Mitteilungen (erst ab
 * App 1.3 und wenn der Server sendet, PUSH_MODE=live) und der Fahrbildschirm (dort führt
 * nichts weg, siehe touren/[slug]/navigation).
 */
export const APP_MOMENT_PLACEMENTS = ["hike", "spot", "tour", "saved", "pro-done", "toni"] as const;
export type AppMomentPlacement = (typeof APP_MOMENT_PLACEMENTS)[number];

export function isAppPromoPlacement(v: unknown): v is AppPromoPlacement {
  return typeof v === "string" && (APP_PROMO_PLACEMENTS as readonly string[]).includes(v);
}

/**
 * Quellen des Kurzlinks /iphone?c=… für Videos, Bio, Flyer und Mails. Unbekanntes fällt auf
 * `link`, damit niemand über die Adresse beliebige Kampagnennamen erzeugen kann.
 */
export const IPHONE_LINK_SOURCES = ["qr", "bio", "video", "mail", "flyer"] as const;

/**
 * Anbieter-Nummer (`pt`) für Apples Kampagnen-Auswertung. Steht in jedem öffentlichen
 * App-Store-Link, ist also kein Geheimnis; sie kommt aus App Store Connect (einmal einen
 * Kampagnenlink anlegen). Fehlt sie, gehen die Links ohne Kampagne in den Store: Sie
 * funktionieren, nur zählt Apple sie nicht je Stelle.
 */
const PROVIDER_TOKEN = /^\d{3,12}$/.test(process.env.NEXT_PUBLIC_APP_STORE_PT ?? "")
  ? process.env.NEXT_PUBLIC_APP_STORE_PT
  : null;

/** Kampagnenname bei Apple: `web-<stelle>`, für den Kurzlink `web-link-<quelle>`. */
export function appCampaign(placement: AppPromoPlacement, source?: string | null): string {
  if (placement === "link" && source && (IPHONE_LINK_SOURCES as readonly string[]).includes(source)) {
    return source === "qr" ? "web-qr" : `web-link-${source}`;
  }
  return `web-${placement}`;
}

/** Der App-Store-Link einer Stelle. */
export function appStoreUrl(placement: AppPromoPlacement, source?: string | null): string {
  if (!PROVIDER_TOKEN) return `https://apps.apple.com/app/id${APP_STORE_ID}`;
  const ct = encodeURIComponent(appCampaign(placement, source));
  return `https://apps.apple.com/app/apple-store/id${APP_STORE_ID}?pt=${PROVIDER_TOKEN}&ct=${ct}&mt=8`;
}

/** Für das Smart App Banner (meta apple-itunes-app). */
export function smartBannerContent(): string {
  const base = `app-id=${APP_STORE_ID}`;
  return PROVIDER_TOKEN
    ? `${base}, affiliate-data=pt=${PROVIDER_TOKEN}&ct=${appCampaign("smart-banner")}`
    : base;
}

/**
 * Badge-Datei je Sprache: Apples offizielle, lokalisierte Grafiken (schwarz), unverändert aus
 * Apples Marketing-Werkzeug (toolbox.marketingtools.apple.com, 12/2026), in public/app/. Eine
 * neue Sprache braucht ihre Datei von dort; Apple verbietet, ein Badge selbst zu übersetzen.
 */
const BADGE_LOCALES = new Set(["de", "en", "fr", "it", "es", "nl", "pl", "pt", "cs", "sk", "hu", "zh", "ko"]);
export function appStoreBadgeSrc(locale: string): string {
  return `/app/badge-${BADGE_LOCALES.has(locale) ? locale : "en"}.svg`;
}

/** localStorage-Schlüssel fürs Wegtippen der Leiste. Wert: Zeitpunkt in ms, sonst nichts. */
export const APP_BAR_DISMISS_KEY = "sg-app-bar";
export const APP_BAR_DISMISS_MS = 30 * 24 * 60 * 60 * 1000;

const seen = new Set<string>();

/**
 * Zählt „gezeigt" und „angetippt" je Stelle: eine Anzahl mit Gerät, Land und Sprache, ohne
 * Besucher-Hash und ohne Cookie (Datenschutzerklärung, Reichweitenmessung). „Gezeigt" höchstens
 * einmal je Seitenaufruf und Stelle. Dieselben Riegel wie der Seitenaufruf: nur in Produktion,
 * nie für den eingeloggten Betreiber. Feuert und vergisst.
 */
export function trackAppPromo(
  action: "view" | "click",
  placement: AppPromoPlacement,
  locale: string,
): void {
  if (process.env.NODE_ENV !== "production") return;
  if (action === "view") {
    const key = `${placement}:${typeof location === "undefined" ? "" : location.pathname}`;
    if (seen.has(key)) return;
    seen.add(key);
  }
  void isOperatorClient().then((operator) => {
    if (operator) return;
    void fetch("/api/track", {
      method: "POST",
      credentials: "omit",
      keepalive: true, // überlebt den Sprung in den App Store
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "app_promo", kind: action, target: placement, locale }),
    }).catch(() => {});
  });
}
