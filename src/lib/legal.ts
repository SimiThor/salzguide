// ZENTRALE Firmen-/Rechtsdaten für alle Rechtstexte (Impressum, Datenschutz, AGB, Widerruf).
// HIER die echten Werte EINMAL eintragen -> alle Seiten aktualisieren sich automatisch.
// Betreiber: Anton Steiner, Einzelunternehmer (GISA statt Firmenbuch). Vor Live anwaltlich prüfen.
export const LEGAL = {
  brand: "SalzGuide",
  company: "Anton Steiner",
  owner: "Anton Steiner",
  // Unter dieser Bezeichnung tritt das Einzelunternehmen auf (nicht im Firmenbuch eingetragen).
  businessName: "Steiner Media",
  legalForm: "Einzelunternehmen",
  street: "Funkestraße 5",
  zip: "5020",
  city: "Salzburg",
  country: "Österreich",
  // EINE Adresse für alle Rechtstexte, auch das Impressum (Anton 03.12. und 04.12.2026: SalzGuide-Adresse).
  email: "anton@salzguide.com",
  phone: "+43 664 5279354",
  vatId: "ATU77969058",
  // GISA-Zahl (Gewerbeinformationssystem Austria) – für Einzelunternehmer statt Firmenbuch.
  gisa: "34773253",
  // Antons Vorgabe vom 04.12.2026 (am 03.12. kurz nur "Filmproduktion" wie bei der WKO).
  trade: "Filmproduktion sowie Betrieb des digitalen Reiseführers SalzGuide",
  authority: "Magistrat der Stadt Salzburg",
  chamber: "Wirtschaftskammer Salzburg",
  // Gewerbeordnung im RIS (geltende Fassung), Pflichtangabe nach § 5 ECG.
  tradeLawUrl:
    "https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10007517",
  // Grundlegende Richtung / Blattlinie nach §25 MedienG.
  editorialLine:
    "Unabhängiger, redaktionell kuratierter Reiseführer mit Empfehlungen zu Ausflugszielen, Lokalen und Veranstaltungen in Salzburg.",
  // Kanäle, die als audiovisuelle Mediendienste auf Abruf gelten (AMD-G), und ihre Aufsicht.
  mediaChannels:
    "„anton_steiner“ (Instagram, YouTube), „steineranton“ (TikTok) sowie „salzguide“ (Instagram, TikTok, YouTube)",
  mediaAuthority: "Kommunikationsbehörde Austria (KommAustria), Mariahilfer Straße 77 bis 79, 1060 Wien",
  // Muss mitwandern, sobald sich der Inhalt der Rechtstexte ändert: Ein "Stand" von gestern
  // unter einer Erklärung von heute ist selbst eine falsche Angabe. Zuletzt: Impressum mit allen Kanälen
  // (YouTube, TikTok "steineranton"), Unternehmensgegenstand mit SalzGuide (04.12.2026); Datenschutz o):
  // Toni-Zeile in der App ordnet die Frage nur auf dem Gerät ein (09.12.2026); Mitteilungen der App (09.12.2026);
  // Datenschutz h)/i) und Impressum: Hinweise auf die iPhone-App, ×-Merker, Apples Markenhinweis (10.12.2026);
  // Datenschutz c), 4 und 7: Interesse in Entdecken statt nur Suchen ohne Treffer (15.12.2026).
  updated: "15. Dezember 2026",
} as const;

// Vollständige Postanschrift als einzeiliger String.
export function legalAddress(): string {
  return `${LEGAL.street}, ${LEGAL.zip} ${LEGAL.city}, ${LEGAL.country}`;
}

// Metadaten für die Rechtstexte. Diese Seiten sind BEWUSST nur auf Deutsch (rechtlich
// verbindlich = deutsche Fassung), werden aber unter jeder Sprach-URL identisch gezeigt.
// Damit Google sie NICHT als „übersetzte Alternativen" missversteht, zeigt die Canonical
// immer auf die /de-Version und wir setzen KEINE per-Sprache-hreflang (nur x-default -> /de).
// (Ein `alternates`-Objekt auf der Seite ERSETZT die vom Root-Layout geerbten Alternates
// vollständig – deshalb hier explizit Canonical + x-default.) Zusätzlich sind die Seiten
// via rechtliches/layout.tsx auf `noindex` gesetzt.
export function legalMetadata(
  slug: "agb" | "datenschutz" | "impressum" | "widerruf",
  title: string,
): import("next").Metadata {
  const de = `/de/rechtliches/${slug}`;
  return {
    title,
    alternates: { canonical: de, languages: { "x-default": de } },
  };
}
