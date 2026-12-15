// Universal Links (Anton 15.12.2026): salzguide.com/<sprache>/touren/<slug> öffnet die Tour direkt in der iOS-App,
// wenn sie installiert ist; sonst bleibt es die Web-Seite, deren Knopf in den App Store führt (TourView.tsx).
// Nur Tour-Seiten, nichts anderes: Spots, Pro, Kauf und Konto bleiben im Browser. Die App braucht dazu die
// Fähigkeit „Associated Domains" (applinks:salzguide.com) an der App-ID com.salzguide.app, Team 35899MTBL4.
// Apple holt die Datei über sein CDN ohne Umleitung und erwartet JSON; der Proxy lässt Pfade mit Punkt aus.

export const dynamic = "force-static";

const APP_ID = "35899MTBL4.com.salzguide.app";

export function GET() {
  return Response.json(
    {
      applinks: {
        details: [
          {
            appIDs: [APP_ID],
            components: [
              // Der alte Navigations-Pfad leitet auf die Tour-Seite um; in der App öffnet er dieselbe Tour.
              // Reihenfolge zählt: der erste Treffer gilt. Liste, Baukasten und eigene Übersicht bleiben im Web.
              { "/": "/*/touren/bauen", exclude: true },
              { "/": "/*/touren/bauen/*", exclude: true },
              { "/": "/*/touren/meine", exclude: true },
              { "/": "/*/touren/meine/*", comment: "eigene Runde" },
              { "/": "/*/touren/*", comment: "Tour-Seite und alter Navigations-Pfad" },
            ],
          },
        ],
      },
    },
    { headers: { "Cache-Control": "public, max-age=3600" } },
  );
}
