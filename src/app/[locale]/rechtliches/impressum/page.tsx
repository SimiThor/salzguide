import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import LegalLink from "@/components/LegalLink";
import LegalShell from "@/components/LegalShell";
import { LEGAL, legalAddress, legalMetadata } from "@/lib/legal";

export const metadata: Metadata = legalMetadata("impressum", "Impressum");

// Rechtsstand Österreich, Dezember 2026. SalzGuide ist kein eigenes Unternehmen, sondern läuft über das
// Einzelunternehmen von Anton Steiner (Steiner Media, nicht im Firmenbuch eingetragen, darum keine
// Angaben nach § 14 UGB). Anschrift ohne Top-Nummer (Anton, 03.12.2026: Privatsphäre).
// Kein Hinweis auf die OS-Plattform der EU: Die ODR-Verordnung ist seit 20.07.2025 aufgehoben.
// Der Text steht serverseitig im HTML (diese Seite rendert statisch) und ist aus jeder Fußzeile
// verlinkt (lib/legal-links.ts).
export default async function ImpressumPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <LegalShell locale={locale} title="Impressum" updated={LEGAL.updated}>
      <p>
        Informationen und Offenlegung gemäß §&nbsp;5 E-Commerce-Gesetz (ECG), §&nbsp;25
        Mediengesetz (MedienG) und dem Audiovisuelle Mediendienste-Gesetz (AMD-G).
      </p>

      <h2>Medieninhaber und Betreiber</h2>
      <p>
        <strong>
          {LEGAL.company} ({LEGAL.businessName})
        </strong>
        <br />
        {LEGAL.legalForm}, nicht im Firmenbuch eingetragen
        <br />
        {legalAddress()}
      </p>

      <h2>Kontakt</h2>
      <p>
        Telefon: {LEGAL.phone}
        <br />
        E-Mail: <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>
      </p>

      <h2>Unternehmensgegenstand</h2>
      <p>{LEGAL.trade}</p>

      <h2>Umsatzsteuer und Gewerbe</h2>
      <p>
        UID-Nummer: {LEGAL.vatId}
        <br />
        GISA-Zahl: {LEGAL.gisa}
      </p>

      <h2>Kammer und Aufsicht</h2>
      <p>
        Mitglied der {LEGAL.chamber}
        <br />
        Gewerbebehörde: {LEGAL.authority}
        <br />
        Anwendbare Rechtsvorschrift: Gewerbeordnung, abrufbar unter{" "}
        <a href={LEGAL.tradeLawUrl} target="_blank" rel="noopener noreferrer">
          www.ris.bka.gv.at
        </a>
      </p>

      <h2>Offenlegung gemäß §&nbsp;25 Mediengesetz</h2>
      <p>
        Medieninhaber: {LEGAL.owner}, {LEGAL.city}
        <br />
        Unternehmensgegenstand: {LEGAL.trade}
        <br />
        Grundlegende Richtung (Blattlinie): {LEGAL.editorialLine}
      </p>

      <h2>Audiovisuelle Mediendienste auf Abruf</h2>
      <p>
        Anbieter der audiovisuellen Mediendienste auf Abruf {LEGAL.mediaChannels}: {LEGAL.owner},{" "}
        {legalAddress()}
        <br />
        Telefon: {LEGAL.phone}, E-Mail:{" "}
        <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>
        <br />
        Aufsichtsbehörde gemäß AMD-G: {LEGAL.mediaAuthority}
      </p>

      <h2>Verbraucherstreitbeilegung</h2>
      <p>
        Wir sind nicht verpflichtet und grundsätzlich nicht bereit, an Streitbeilegungsverfahren vor
        einer Verbraucherschlichtungsstelle teilzunehmen. Verbraucher:innen können sich freiwillig an
        die{" "}
        <a href="https://ombudsstelle.at" target="_blank" rel="noopener noreferrer">
          Internet Ombudsstelle
        </a>{" "}
        wenden. Bei Fragen oder Beschwerden erreichst du uns jederzeit direkt unter{" "}
        <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>.
      </p>

      <h2>Haftung für Inhalte und Links</h2>
      <p>
        Die Inhalte dieser Anwendung werden mit größtmöglicher Sorgfalt erstellt. Für Richtigkeit,
        Vollständigkeit und Aktualität, insbesondere bei Öffnungszeiten, Wegen, Wetter- und
        Veranstaltungsdaten, wird keine Gewähr übernommen. Unser Angebot enthält Verweise auf externe
        Websites Dritter, auf deren Inhalte wir keinen Einfluss haben; für diese ist stets der
        jeweilige Anbieter verantwortlich.
      </p>

      <h2>Urheberrecht</h2>
      <p>
        Sämtliche Inhalte (Texte, Fotos, Videos, Karten, Audio-Touren, Software) sind urheberrechtlich
        geschützt. Eine Verwertung außerhalb der gesetzlich zulässigen Fälle bedarf der vorherigen
        schriftlichen Zustimmung von {LEGAL.company}. Kartendaten stammen von Mapbox und
        OpenStreetMap-Mitwirkenden.
      </p>
      {/* Apples Markenhinweis: einmal auf der Website, dort, wo die rechtlichen Angaben stehen
          (App Store Marketing Guidelines, nicht neben dem Badge). Nennt Apple und das Apple-Logo,
          weil die Seite das Badge zeigt; App Store ist bei Apple eine Dienstleistungsmarke. */}
      <p>
        Apple, das Apple-Logo und iPhone sind Marken der Apple Inc., eingetragen in den USA und
        weiteren Ländern. App Store ist eine Dienstleistungsmarke der Apple Inc.
      </p>

      <h2>Datenschutz</h2>
      <p>
        Wie wir mit deinen Daten umgehen, steht in der{" "}
        <LegalLink href="/rechtliches/datenschutz">Datenschutzerklärung</LegalLink>.
      </p>
    </LegalShell>
  );
}
