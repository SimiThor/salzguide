// Marketing-Routen: öffentliche Seiten, die das Produkt für Leute erklären, die es noch
// nicht kennen. Sie tragen KEINE App-Navigation (keine Tab-Leiste, kein App-Header, keine
// schwebende Toni-Blase) — solche Chrome würde neue Besucher wahllos in die App streuen,
// statt sie durch die Story zur Karte zu führen. Sie bringen ihre eigene, reduzierte
// Navigation mit.
//
// EINE Quelle für alle Stellen, die das wissen müssen (AppChrome, ToniLauncher). Stünde
// die Prüfung überall einzeln, driften die Stellen garantiert auseinander.
//
// Pfade OHNE Sprach-Präfix — `usePathname()` aus @/i18n/navigation liefert genau das.
const MARKETING_ROUTES: readonly string[] = ["/"];

export function isMarketingRoute(pathname: string): boolean {
  return MARKETING_ROUTES.includes(pathname);
}

// Vollflächige Karten-Ansichten: Die Karte liegt als `fixed inset-0 z-0` über dem
// Dokumentfluss. Alles, was normal im Fluss steht, malt der Browser DARUNTER (positioniert
// schlägt statisch) — es ist unsichtbar, aber weiterhin mit Tab erreichbar, wird von der
// Sprachausgabe vorgelesen und macht das Dokument um seine Höhe scrollbar: Am iPhone zieht
// man dann die fixe Karte am Gummiband, ohne zu wissen, woran. Solche Inhalte (heute: die
// Rechts-Fußzeile) gehören dort deshalb gar nicht gerendert.
//
// Die Prüfung stand vorher IN der Fußzeile und ist genau daran schon einmal gedriftet: Bis
// 07/2026 war dort nur „/" gelistet (damals die Karte), /wasser hatte dieselbe Vollbild-Karte
// und fehlte — die Fußzeile lag dort von Anfang an hinter der Karte. Hier steht sie neben
// isMarketingRoute, wo Routen-Wissen hingehört, und mit dabei steht, WER sie erfüllt:
//   /explore                     -> components/Explore.tsx
//   /wasser                      -> components/WaterExplore.tsx
//   /touren/<slug>               -> components/tours/TourView.tsx
//   /touren/meine/<id>           -> components/tours/TourView.tsx
//   /touren/<slug>/navigation    -> components/tours/nav/BikeNavScreen.tsx
//   /touren/meine/<id>/navigation -> components/tours/nav/BikeNavScreen.tsx
// NICHT dabei: /touren (normale Liste) und /touren/bauen (TourBuilder läuft im Fluss, dort
// gehört die Fußzeile sichtbar hin).
//
// Wer eine neue Vollbild-Karte baut, ändert diese Funktion — sonst hängt die nächste
// unsichtbare Fußzeile hinter ihr.
// /explore war bis 12/2026 eine Vollbild-Karte; seit „Entdecken neu" ist sie eine Liste im Seitenfluss (Karte auf Tipp
// bzw. daneben) und hat wieder eine Fusszeile.
const FULLSCREEN_MAP_ROUTES: readonly string[] = ["/wasser"];

export function isFullscreenMapRoute(pathname: string): boolean {
  if (FULLSCREEN_MAP_ROUTES.includes(pathname)) return true;
  return pathname.startsWith("/touren/") && pathname !== "/touren/bauen";
}

// Vollständig eigene Bildschirme OHNE jede App-Navigation drumherum: zusätzlich zu dem,
// was isFullscreenMapRoute schon abdeckt (die Fussleiste), fällt hier auch noch Header,
// Tab-Leiste und die schwebende Toni-Blase weg. Heute die Turn-by-Turn-Navigation der
// Runden (docs/40), am Rad wie zu Fuss, fuer kuratierte Runden (/touren/<slug>) und
// gespeicherte eigene (/touren/meine/<id>): Auf dem Fahrrad ist jede Fläche, die einen
// wegnavigieren kann, ein Sicherheitsrisiko, und Tab-Leiste/Toni-Blase fressen dort genau
// den Platz, den die Abbiege-Anzeige braucht; zu Fuss gilt dasselbe fuer den Platz, und
// derselbe Bildschirm soll sich nicht je Fortbewegung anders anfuehlen. Eine normale
// Tour-Detailseite (/touren/<slug>) behält Header UND Tab-Leiste, nur die Fussleiste ist
// dort schon weg (isFullscreenMapRoute) – diese Funktion prüft ZUSÄTZLICH, nicht ANSTELLE
// davon.
//
// Wer einen weiteren so immersiven Screen baut, ergänzt ihn HIER statt an AppChrome/
// ToniLauncher einzeln vorbeizuprüfen – siehe die Begründung bei isFullscreenMapRoute.
export function isImmersiveRoute(pathname: string): boolean {
  return /^\/touren\/(?:meine\/)?[^/]+\/navigation$/.test(pathname);
}

// App-Ansicht für die iOS-App (/app/...): Seiten, die die native App in ihrem Safari-Fenster
// öffnet, heute die Rechtstexte (Adressen aus GET /api/app/v1/bootstrap). Dort darf NICHTS
// stehen, was auf die Website führt: kein Header, keine Tab-Leiste, keine Fussleiste, keine
// Toni-Blase, kein Pro-Gruss, kein Zurück-Knopf zur Karte. Grund ist App-Store-Regel 3.1.1(a):
// In der EU ist jeder Weg aus der App zu einem fremden Kauf verboten, und über die Navigation
// der Website wäre man mit zwei Tipps beim Stripe-Kauf. Reichweitenmessung läuft dort auch
// nicht: Die Datenschutzerklärung sagt für die App "kein Tracking".
//
// Eigener Pfad statt `?app=1`: Ein Query-Parameter liesse sich nur dynamisch (oder erst nach
// der Hydration im Browser) auswerten, bis dahin stünde die volle Navigation im HTML. Der
// Pfad ist beim Vorrendern bekannt, die Seiten bleiben statisch, und die normale Fassung
// unter /rechtliches rendert unverändert.
//
// Wer hier eine Seite ergänzt: Ordner unter src/app/[locale]/app/, Zeile in
// lib/public-routes.ts, Adresse in api/app/v1/bootstrap/route.ts.
export function isAppEmbedRoute(pathname: string): boolean {
  return pathname === "/app" || pathname.startsWith("/app/");
}

// Wo die Launch-Leiste der iOS-App stehen darf (components/app/LaunchBar.tsx). NICHT:
//   · Vollbild-Karten und Navigation: Die Leiste liegt im Seitenfluss, dort läge sie hinter
//     der fixen Karte und schöbe nur unsichtbaren Platz ein. Dort übernimmt, wenn er an ist,
//     Apples eigenes Banner.
//   · Pro und alles rund um den Kauf: Pro kaufen die Leute auf der Website (kein Apple-Anteil),
//     ein App-Hinweis daneben wäre ein zweiter Weg weg von der Kasse.
//     Ausnahme Tour-Seite (Anton 15.12.2026): Navigation gibt es nur in der App, darum führt ihr
//     großer Knopf auch bei gesperrten Pro-Touren in die App (TourView.tsx).
//   · Admin, Anmeldung, App-Ansicht und /iphone selbst (dort IST die Seite der Hinweis).
export function isAppPromoRoute(pathname: string): boolean {
  if (isFullscreenMapRoute(pathname) || isImmersiveRoute(pathname) || isAppEmbedRoute(pathname)) {
    return false;
  }
  return !/^\/(admin|pro|auth|iphone)(\/|$)/.test(pathname);
}

/**
 * Entdecken (Startliste, Regionen, Ideen): EIN leiser App-Hinweis, die Zeile in der Fusszeile. Keine Launch-Leiste
 * obendrauf, die Seiten sollen ruhig bleiben (Antons Regel gegen Überauswahl).
 */
export function isExploreRoute(pathname: string): boolean {
  return pathname === "/explore" || /^\/(region|ideen)\/[^/]+$/.test(pathname);
}

/**
 * Spot-Seiten tragen ihren App-Hinweis im Inhalt („Diesen Spot offline dabeihaben" bzw. unter der Wanderkarte). Eine
 * Launch-Leiste obendrauf wäre der zweite Hinweis auf derselben Seite (Prüfung 15.12.2026: ein Hinweis je Seite).
 */
export function hasOwnAppMoment(pathname: string): boolean {
  return /^\/spot\/[^/]+$/.test(pathname);
}
