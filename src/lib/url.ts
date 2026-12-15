// Sicherheits-Helfer: nur http(s)-Links als href zulassen. Verhindert
// gespeichertes XSS über `javascript:`/`data:`-URLs, die aus KI-Recherche oder
// Admin-Eingaben in Feldern wie source_url/website_url/ticket_url landen könnten
// (React rendert `javascript:`-hrefs sonst ungefiltert). Client- & server-sicher.
export function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    // Relative Pfade sind erlaubt (interne Links) – aber KEIN Backslash: Browser
    // normalisieren "\" zu "/", d.h. "/\evil.com" würde zu "//evil.com" (protocol-
    // relative -> Open Redirect). Nur genau ein führender "/" ohne "\" zulassen.
    if (
      trimmed.startsWith("/") &&
      !trimmed.startsWith("//") &&
      !trimmed.includes("\\")
    )
      return trimmed;
    const u = new URL(trimmed);
    return u.protocol === "http:" || u.protocol === "https:" ? trimmed : null;
  } catch {
    return null;
  }
}

// Wie safeHttpUrl, erlaubt zusätzlich `tel:` und `mailto:` (Action-Tiles: Anrufen,
// E-Mail). Weiterhin blockiert: javascript:, data:, vbscript: usw.
const SAFE_SCHEMES = new Set(["http:", "https:", "tel:", "mailto:"]);
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  // Backslash-Bypass (siehe safeHttpUrl) auch hier ausschließen.
  if (
    trimmed.startsWith("/") &&
    !trimmed.startsWith("//") &&
    !trimmed.includes("\\")
  )
    return trimmed;
  try {
    return SAFE_SCHEMES.has(new URL(trimmed).protocol) ? trimmed : null;
  } catch {
    return null;
  }
}

/**
 * Ein Tour-Slug, dem wir zutrauen, in einen Pfad eingesetzt zu werden. Kein Pfad, kein Link,
 * NUR der Slug.
 *
 * WARUM SO ENG: Nach dem Bezahlen soll der Gast dorthin zurück, wo er aufgehört hat, also in
 * seine laufende Runde. Der naheliegende Weg wäre, den Zielpfad mitzuschicken. Genau das ist
 * eine offene Weiterleitung: Wer den Parameter setzen kann, schickt den frisch bezahlten
 * Käufer auf eine fremde Seite, die aussieht wie unsere und nach seinen Zugangsdaten fragt.
 *
 * Deshalb reist hier nur ein Slug mit, und den Pfad baut der Server daraus selbst. Ein Wert,
 * der diese Prüfung besteht, kann den Pfad gar nicht verlassen: keine Schrägstriche, keine
 * Punkte, keine Doppelpunkte, keine Prozentzeichen, kein Backslash.
 */
export function safeTourSlug(slug: string | null | undefined): string | null {
  if (!slug) return null;
  const trimmed = slug.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,79}$/.test(trimmed) ? trimmed : null;
}

/** Pfad (ohne Sprach-Praefix) zur Seite einer Runde: kuratiert /touren/<slug>, eigene (`meine-<id>`) /touren/meine/<id>.
 *  Rückweg nach dem Kauf und Ziel der Zugangs-Mail (seit 15.12.2026, vorher der Fahrbildschirm). */
export function tourPagePath(slug: string): string {
  const own = /^meine-(.+)$/.exec(slug);
  return own ? `/touren/meine/${own[1]}` : `/touren/${slug}`;
}

/**
 * Pfad (ohne Sprach-Praefix) zum Navigations-Bildschirm einer Runde, aus ihrem Slug.
 * EINE Stelle dafuer, weil der Pfad an vier Orten gebaut wird (Tour-Seite, Kasse-Rueckweg,
 * Kasse-Abbruch, Zugangs-Mail) und gespeicherte eigene Runden ANDERS liegen: Ihr Slug ist
 * `meine-<id>` (user-tours.ts), ihre Seiten unter /touren/meine/<id>. Bis 16.09.2026 fuehrte
 * der Rueckweg nach dem Kauf aus einer solchen Runde auf /touren/meine-<id>/navigation, und
 * das ist eine 404. Kuratierte Slugs duerfen deshalb nicht mit "meine-" beginnen.
 *
 * Erwartet einen Slug, der safeTourSlug() bestanden hat (oder aus der Datenbank kommt).
 */
/**
 * Seit 15.12.2026 gibt es im Web keine Navigation mehr (Anton: „nicht zuverlässig“, Touren führt die App). Die
 * Adressen leiten auf die Tour-Seite um; der Fahrbildschirm (components/tours/nav) bleibt bis Schritt 2 liegen.
 */
export function tourNavPath(slug: string): string {
  const own = /^meine-(.+)$/.exec(slug);
  return own ? `/touren/meine/${own[1]}/navigation` : `/touren/${slug}/navigation`;
}
