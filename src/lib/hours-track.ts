import { isOperatorClient } from "@/lib/analytics-operator";

// Messpunkt „Google-Öffnungszeiten angezeigt" (Typ `hours_view`), seit 12/2026.
//
// WARUM ES DAS GIBT: Google erlaubt laut Places-Richtlinien kein Speichern von Öffnungszeiten,
// nur der Place-ID. Regelkonform wäre, die Zeiten LIVE zu holen, wenn ein Mensch sie sieht.
// Ob das in die Gratismenge (1.000 Abrufe im Monat) passt, sagt diese Zahl: Sie zählt jede
// Anzeige von Google-Öffnungszeiten an einen Menschen, ohne Google dafür zu fragen.
// Heute holt opening-hours-server.ts die Zeiten weiter mit 24-h-Speicher.
//
// Gezählt wird wie beim Pro-Hinweis: eine ANZAHL mit Gerät, Land und Sprache, ohne
// Besucher-Hash. `kind` ist der Kanal (web, app, toni), `target` der Spot-Slug.
//
// Bewusst ohne Server-Importe: Die Web-Aufrufstelle ist eine Client-Komponente, und
// /api/track prüft gegen dieselben Regeln (siehe isHoursSlug).

/** Spot-Slug, wie er in `target` stehen darf. Alles andere verwirft /api/track. */
export function isHoursSlug(v: unknown): v is string {
  return typeof v === "string" && /^[a-z0-9-]{1,128}$/.test(v);
}

/**
 * Meldet eine Anzeige von Google-Öffnungszeiten im Web. Feuert und vergisst: Die Seite wartet
 * auf nichts. Dieselben Riegel wie der Seitenaufruf: nur in Produktion, nie der Betreiber.
 */
export function trackHoursView(slug: string, locale: string): void {
  if (process.env.NODE_ENV !== "production" || !isHoursSlug(slug)) return;
  void isOperatorClient().then((operator) => {
    if (operator) return;
    void fetch("/api/track", {
      method: "POST",
      credentials: "omit",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "hours_view", target: slug, locale }),
    }).catch(() => {});
  });
}
