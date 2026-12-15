import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import LegalLink from "@/components/LegalLink";
import LegalShell from "@/components/LegalShell";
import { LEGAL, legalAddress, legalMetadata } from "@/lib/legal";

export const metadata: Metadata = legalMetadata("datenschutz", "Datenschutzerklärung");

export default async function DatenschutzPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <LegalShell locale={locale} title="Datenschutzerklärung" updated={LEGAL.updated}>
      <p>
        Wir nehmen den Schutz deiner personenbezogenen Daten ernst. Diese Erklärung informiert dich
        gemäß Datenschutz-Grundverordnung (DSGVO), österreichischem Datenschutzgesetz (DSG) und
        Telekommunikationsgesetz 2021 (TKG) darüber, welche Daten wir verarbeiten, zu welchem Zweck
        und welche Rechte dir zustehen.
      </p>

      <h2>1. Verantwortlicher</h2>
      <p>
        <strong>{LEGAL.company}</strong>
        <br />
        {legalAddress()}
        <br />
        E-Mail: <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>
      </p>

      <h2>2. Grundsätze</h2>
      <p>
        Wir verarbeiten Daten nur, soweit es für den Betrieb der App nötig ist, auf Basis einer
        Rechtsgrundlage und – wo möglich – datensparsam bzw. pseudonymisiert. Server und Datenbank
        stehen in der EU (Supabase, Region Frankfurt/Deutschland).
      </p>

      <h2>3. Welche Daten wir verarbeiten</h2>
      <h3>a) Konto &amp; Login</h3>
      <p>
        Für Registrierung und Anmeldung verarbeiten wir deine E-Mail-Adresse. Die Anmeldung erfolgt
        passwortlos per Magic-Link, über „Anmelden mit Google“ oder über „Mit Apple anmelden“. Bei
        Google-Login erhalten wir von Google deine E-Mail-Adresse und die Bestätigung, dass sie
        verifiziert ist. Bei der Anmeldung mit Apple erhalten wir von Apple eine stabile Nutzer-ID,
        deine E-Mail-Adresse (auf Wunsch eine Apple-Weiterleitungsadresse, wenn du
        „E-Mail-Adresse verbergen“ wählst) und, falls du es freigibst, deinen Namen. Die Angabe
        der E-Mail-Adresse ist für Registrierung, Login und Kauf erforderlich; ohne sie können diese
        Funktionen nicht bereitgestellt werden.
      </p>
      <h3>b) Newsletter</h3>
      {/* Muss beschreiben, was der Code WIRKLICH tut (Art. 13 DSGVO). Seit dem Umbau des
          Logins ist das ein Double-Opt-in: Das Häkchen im Formular reist nur als Merker am
          Bestätigungslink mit, gespeichert wird die Einwilligung erst im Auth-Callback,
          also nachdem der Link im betreffenden Postfach geöffnet wurde. Wer eine fremde
          Adresse einträgt, erzeugt damit keine Einwilligung. Siehe profil/actions.ts und
          auth/callback/route.ts. */}
      <p>
        Der Newsletter ist freiwillig und vom Konto unabhängig: Du kannst dich anmelden, ohne ihn zu
        abonnieren, und du bekommst ohne dein Häkchen keine Werbung von uns. Setzt du das Häkchen
        beim Anmelden, speichern wir deine Einwilligung erst, wenn du den Link in der E-Mail an
        diese Adresse geöffnet hast (Double-Opt-in) &ndash; zusammen mit dem Zeitpunkt, damit wir die
        Einwilligung nachweisen können. Widerrufen kannst du jederzeit mit Wirkung für die Zukunft,
        über den Abmeldelink in jeder E-Mail oder in deinem Profil unter „Daten &amp; Einwilligungen“.
        Der Widerruf ist genauso einfach wie die Erteilung und kostet dich nichts.
      </p>
      <h3>c) Nutzung der App</h3>
      <p>
        Gespeicherte Spots/Events, selbst erstellte Touren und ähnliche Einstellungen werden deinem
        Konto zugeordnet, damit sie dir geräteübergreifend zur Verfügung stehen.
      </p>
      {/* Suche und Interesse in Entdecken (Web und App). Fristen = RETENTION_DAYS.exploreInterest* in
          lib/data-retention.ts, Filter = searchWordKey in lib/explore-home-shape.ts, Schwelle = K_WORDS in
          lib/explore-interest-queries.ts, Tabellen aus Migration 0088. Wer eine Zahl ändert, ändert sie hier mit. */}
      <p>
        <strong>Suche und Entdecken:</strong> Was du in die Suche tippst, geht zum Suchen an unseren Server; die
        einzelne Anfrage legen wir nicht ab (zu den kurzlebigen Server-Logs siehe g). Damit wir sehen, was Gäste
        interessiert und wo noch Spots fehlen, zählen wir im Web und in der App nur Tageszahlen: welches Suchwort in
        Entdecken gesucht wurde, sobald du es fertig getippt hast, und ob es Treffer gab; welche Kategorien in
        Entdecken angetippt und welche Spot-, Regions- und Ideenseiten aufgerufen wurden; ob Sommer oder Winter
        eingestellt war und wie oft umgeschaltet wird; dazu die Sprache und ob Web oder App. Dabei speichern wir kein
        Konto, keine IP-Adresse, keinen Hashwert, kein Gerät und keine Uhrzeit. Auf deinem Gerät legen wir dafür
        nichts ab; mitgeschickt wird nur, was du gerade gesucht oder angetippt hast, und die Saison, die du
        eingestellt hast. Suchwörter mit Ziffern oder einem @ (etwa Telefonnummern oder Mail-Adressen) zählen wir
        nie, und ein Suchwort erscheint in unserer Auswertung erst, wenn es mindestens dreimal gesucht wurde. Die
        Suchwörter löschen wir nach 90 Tagen. Vorher zählen wir sie je Monat zusammen, ohne Sprache, Saison und
        Plattform; ein einzelnes Wort bleibt dabei nur, wenn es im Monat mindestens fünfmal gesucht wurde. Diese
        Monatszahlen und alle übrigen Zahlen löschen wir nach rund 14 Monaten, damit ein Vergleich mit dem Vorjahr
        möglich bleibt. Für die Auswertung können diese Zahlen samt den häufigen Suchwörtern an unseren
        KI-Dienstleister (Anthropic, siehe 5) gehen, nie einzelne Anfragen. Deine letzten Suchen bleiben nur auf
        deinem Gerät.
      </p>
      <h3>d) KI-Assistent „Toni“</h3>
      <p>
        Stellst du dem KI-Assistenten Fragen, wird dein Text zur Beantwortung an unseren
        KI-Dienstleister (Anthropic) übermittelt. Bitte gib dort keine sensiblen personenbezogenen
        Daten ein. Bist du angemeldet, speichern wir deinen Chat-Verlauf, damit du ihn später
        wieder öffnen kannst: bis du ihn löschst, spätestens 24 Monate nach der letzten
        Aktivität; er ist im Datenexport enthalten. Als Gast wird kein Verlauf auf unseren
        Servern gespeichert. Angemeldet nutzt Toni außerdem die Art deiner gemerkten Spots
        (z.&nbsp;B. Seen oder Wanderungen) für passendere Vorschläge; ein Werbeprofil entsteht
        daraus nicht. Zur Verbesserung des Angebots speichern wir ausschließlich anonyme
        Auswertungen (z.&nbsp;B. Themen-Kategorien) ohne Bezug zu deiner Person, deinem Konto
        oder deiner IP. Wo überall KI mithilft, erklärt unsere Seite{" "}
        <LegalLink href="/ki">„Mit Liebe und KI gemacht“</LegalLink>.
      </p>
      <h3>e) Kauf von SalzGuide Pro</h3>
      {/* Muss beschreiben, was der Code WIRKLICH tut (Art. 13 DSGVO). Seit dem Gast-Kauf ist
          das mehr als vorher: Pro lässt sich ohne Konto kaufen, die E-Mail kommt aus Stripes
          Kasse, und aus ihr entsteht danach das Konto. Gespeichert wird die Zeile in
          pro_purchases (Migration 0053). Siehe lib/pro-purchase.ts. */}
      <p>
        Du kannst Pro ohne Konto kaufen. Die Zahlung wickelt unser Zahlungsdienstleister Stripe
        ab. Zahlungsdaten (z. B. Kartendaten) werden ausschließlich von Stripe verarbeitet und
        erreichen unsere Server nicht. Von Stripe erhalten wir die E-Mail-Adresse, mit der du
        bezahlt hast, den bezahlten Betrag und die Kennungen des Vorgangs (Checkout-Sitzung,
        Kunden- und Zahlungskennung). Das speichern wir mit dem Zeitpunkt, um dir den Zugang zu
        geben, die Freischaltung deinem Konto zuzuordnen und den Kauf im Rückerstattungs- oder
        Streitfall belegen zu können. Hast du noch kein Konto, entsteht es aus genau dieser
        Adresse; du bekommst den Zugang dazu passwortlos per Link an dieselbe Adresse.
        Rechtsgrundlage ist die Erfüllung des Vertrags (Art. 6 Abs. 1 lit. b DSGVO), für die
        Aufbewahrung des Zahlungsvorgangs zusätzlich unsere gesetzlichen Aufbewahrungspflichten
        (Art. 6 Abs. 1 lit. c DSGVO). Löschst du dein Konto, bleibt der Zahlungsvorgang als
        Nachweis bestehen, ohne Verknüpfung zu einem Konto.
      </p>
      <h3>f) Bot-Schutz an unseren Formularen</h3>
      {/* Stand bis 07/2026 als „Bot-Schutz am Login" da und war damit zu eng: Turnstile läuft
          auch am Support- und am Widerrufsformular (verifyTurnstile in support-actions.ts und
          rechtliches/widerruf/actions.ts). Wer hier ein Formular ergänzt, ergänzt die Liste. */}
      <p>
        Zum Schutz vor automatisiertem Missbrauch (Bots, Massen-Mailversand) setzen wir an unseren
        Formularen Cloudflare Turnstile ein: beim Anmelden, beim Absenden einer Support-Anfrage und
        beim Online-Widerruf. Dabei werden technische Signale deines Browsers sowie deine IP-Adresse
        durch Cloudflare verarbeitet, um „Mensch oder Bot“ zu unterscheiden.
      </p>
      <h3>g) Server-Logs &amp; Sicherheit</h3>
      {/* Nannte bis 07/2026 nur die Verbindungsdaten des Hosters und verschwieg, dass wir
          selbst zwei Dinge schreiben: die Zähler gegen Missbrauch (Migration 0055,
          lib/login-link.ts + api/track) und das Betriebs-Logbuch (Migration 0056, lib/ops.ts).
          In beiden steht ein aus der IP-Adresse gebildetes Pseudonym. Eine Verarbeitung, die
          in der Erklärung nicht vorkommt, ist ein Verstoß gegen Art. 13 DSGVO, auch wenn in
          der Tabelle nur Hashwerte stehen. */}
      <p>
        Beim Aufruf fallen technisch notwendige Verbindungsdaten an (z. B. gekürzte/verarbeitete
        IP-Adresse, Zeitpunkt, aufgerufene Ressource), die der Auslieferung, Stabilität und
        Missbrauchsabwehr dienen. Zusätzlich führen wir selbst zwei Aufzeichnungen:
      </p>
      <ul>
        <li>
          <strong>Zähler gegen Missbrauch:</strong> Damit niemand ein fremdes Postfach mit
          Anmeldelinks zuschütten oder unsere Messung vollschreiben kann, zählen wir
          kurzzeitig, wie oft von derselben Stelle etwas kommt. Als Schlüssel dient nie die
          Adresse selbst, sondern ein daraus errechneter Hashwert. Diese Zähler löschen wir
          täglich, sobald sie älter als einen Tag sind.
        </li>
        <li>
          <strong>Betriebs-Logbuch:</strong> Fehler, abgewiesene Zugriffe und Änderungen im
          Verwaltungsbereich halten wir fest, um Störungen und Angriffe nachvollziehen zu
          können. Freitexte werden dabei geschwärzt, Personen erscheinen nur als Hashwert.
          Nach 90 Tagen wird gelöscht.
        </li>
      </ul>
      <p>
        Rechtsgrundlage für beides ist unser berechtigtes Interesse an einem sicheren,
        funktionierenden Betrieb (Art. 6 Abs. 1 lit. f DSGVO).
      </p>

      <h3>h) Reichweitenmessung (cookielos)</h3>
      {/* Muss beschreiben, was der Code WIRKLICH tut (Art. 13 DSGVO). Hier standen bis
          07/2026 vier Zeilen, die WENIGER sagten, als passiert: Sie nannten kein einziges
          erhobenes Merkmal, keine Speicherdauer der Ereignisse und behaupteten „ohne dich
          wiederzuerkennen" — obwohl der Tages-Hash genau dazu da ist, Aufrufe EINES Tages
          zusammenzuführen (sonst gäbe es weder Besucher- noch Sitzungszahlen). Der
          vollständige Baustein lag seit der Umsetzung in docs/34 §H unter „bitte übernehmen".

          Die Liste unten ist abschliessend und entspricht Zeile für Zeile den Spalten von
          `analytics_events` (Migrationen 0019-0021) samt den Aufrufstellen von trackEvent().
          Wer ein Feld ergänzt, ergänzt diese Liste. */}
      <p>
        Wir messen selbst und mit eigenen Mitteln, wie unsere Seiten genutzt werden. Kein
        Google Analytics, keine Werbenetzwerke, keine Weitergabe an Dritte. Auf deinem Gerät
        wird dafür <strong>nichts gespeichert und nichts ausgelesen</strong>; ein
        Cookie-Hinweis ist dafür nicht erforderlich (§ 165 Abs. 3 TKG).
      </p>
      <p>Zu einem Aufruf halten wir fest:</p>
      <ul>
        <li>
          welche Seite aufgerufen wurde (bei einem Spot oder einer Tour deren Kürzel, sonst
          nur die Art der Seite),
        </li>
        <li>
          woher du gekommen bist: die Art der Quelle (direkt, Suchmaschine, soziales Netzwerk)
          oder die Domain der verweisenden Seite, und die Kampagne aus dem angeklickten Link,
        </li>
        <li>
          das Land als Länderkürzel (z. B. „AT“, nie ein genauerer Ort), die Geräteart (Handy,
          Tablet, Computer) und die eingestellte Sprache,
        </li>
        <li>
          welche Spots und Events gemerkt, welche Event-Links angeklickt, wie viele Fragen an
          den KI-Assistenten gestellt, wie oft ein Hinweis auf SalzGuide Pro angezeigt (und
          an welcher Stelle der Seite), wie oft ein Hinweis auf unsere iPhone-App angezeigt und
          angetippt wurde (und an welcher Stelle), wie oft Öffnungszeiten von Google angezeigt wurden (und
          bei welchem Spot), wie oft der Bezahlvorgang gestartet und wie viele Käufe
          abgeschlossen wurden, jeweils nur als Anzahl.
        </li>
      </ul>
      <p>
        Um abschätzen zu können, wie viele verschiedene Menschen an einem Tag da waren, bilden
        wir aus deiner IP-Adresse, deiner Browserkennung und einem Zufallswert, der jede Nacht
        wechselt, einen Hashwert. <strong>Die IP-Adresse selbst speichern wir nicht.</strong>{" "}
        Innerhalb eines Tages erkennen wir daran, dass mehrere Aufrufe zusammengehören &ndash;
        nur so entstehen überhaupt Besuchs- und Besucherzahlen. Über den Tag hinaus, auf ein
        anderes Gerät oder auf andere Websites ist keine Wiedererkennung möglich und auch nicht
        gewollt. Den Zufallswert löschen wir nach spätestens zwei Tagen; danach lässt sich der
        Hashwert niemandem mehr zuordnen. Die anonymen Ereignisse selbst bewahren wir rund
        14 Monate auf, damit ein Vergleich mit dem Vorjahr möglich bleibt.
      </p>
      <p>
        Nicht mitgezählt werden Aufrufe aus unserem eigenen Betrieb und die von Suchmaschinen-
        und Vorschau-Robotern. Rechtsgrundlage ist unser berechtigtes Interesse an einer
        datensparsamen Reichweitenmessung (Art. 6 Abs. 1 lit. f DSGVO). Du kannst dieser
        Verarbeitung jederzeit widersprechen (Art. 21 DSGVO), formlos an{" "}
        <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>. Wir werten ausschließlich
        zusammengefasste Zahlen aus; eine Ansicht einzelner Personen gibt es nicht und ist mit
        diesen Daten auch nicht herstellbar.
      </p>
      {/* App-Werbung (lib/app-promo.ts): Geräteerkennung nur im Browser (lib/app-promo-boot.ts),
          Kampagnenname im Link (appCampaign) ist immer nur der Name der Stelle. */}
      <p>
        <strong>Hinweise auf unsere iPhone-App:</strong> Ob du ein iPhone, ein anderes Handy oder
        einen Computer nutzt, erkennt die Seite in deinem Browser, damit sie den passenden Hinweis
        zeigt (oder keinen). Diese Angabe verlässt dein Gerät dafür nicht. Tippst du auf einen
        Link zur App, öffnet sich Apples App Store; dort gelten Apples Datenschutzbestimmungen. Der
        Link trägt nur den Namen der Stelle, an der du getippt hast (z. B. „web-footer“), damit
        Apple uns Downloads je Stelle als Summe zeigt. Angaben über dich enthält er nicht.
      </p>
      <h3>i) Cookies und ähnliche Technologien</h3>
      {/* Hieß bis 07/2026 nur „Cookies" und nannte nur Cookies. § 165 Abs. 3 TKG (und die
          EDPB-Leitlinien 2/2023 zu Art. 5 Abs. 3 ePrivacy) erfassen JEDE Speicherung im
          Endgerät und jeden Zugriff darauf, also auch localStorage und sessionStorage. Die
          Aufzählung unten ist die vollständige Liste dessen, was der Code wirklich ablegt:
          supabase/server.ts (Session), api/ai/chat/route.ts (sg_aid), stripe-actions.ts
          (sg_buy), lib/season.ts (sg-season, Cookie), toni-chat-store.ts, ToniLauncher.tsx,
          app/LaunchBar.tsx (sg-app-bar), plus
          mapbox-gl selbst.
          Wer hier etwas hinzufügt, das nicht für eine aufgerufene Funktion nötig ist,
          braucht eine Einwilligung und damit einen Banner. Genau deshalb steht die Liste
          hier vollständig und nicht als „insbesondere". */}
      <p>
        Wir setzen ausschließlich <strong>technisch notwendige</strong> Cookies und
        vergleichbare Speicher ein. Es gibt bei uns keine Marketing-, Werbe- oder
        Tracking-Cookies und keine Dienste, die dich über Websites hinweg wiedererkennen.
        Deshalb musst du bei uns auch keinen Cookie-Hinweis wegklicken. Im Einzelnen:
      </p>
      <ul>
        <li>
          <strong>Anmeldung (Cookie):</strong> Das Session-Cookie von Supabase hält dich
          angemeldet. Ohne es müsstest du auf jeder Seite neu einsteigen.
        </li>
        <li>
          <strong>Gast-Kennung „sg_aid“ (Cookie):</strong> Eine Zufallszahl, damit das
          Gratis-Limit des KI-Assistenten (drei Fragen ohne Konto) überhaupt zählbar ist. Sie
          enthält keine Angaben über dich, ist für Skripte nicht auslesbar (httpOnly) und
          läuft nach 90 Tagen ab.
        </li>
        <li>
          <strong>Kauf-Nachweis „sg_buy“ (Cookie):</strong> Eine Zufallszahl, die beim Start
          des Bezahlvorgangs gesetzt wird. Sie belegt bei der Rückkehr von Stripe, dass es
          derselbe Browser ist, der bezahlt hat &ndash; nur deshalb können wir dir den Zugang
          sofort geben, ohne dass du erst eine E-Mail suchen musst. Sie enthält keine Angaben
          über dich, ist für Skripte nicht auslesbar (httpOnly) und läuft nach zwei Stunden ab.
        </li>
        <li>
          <strong>Sommer oder Winter „sg-season“ (Cookie):</strong> deine Wahl zwischen Sommer und
          Winter, damit die Seite gleich in der richtigen Saison lädt. Sie gilt nur bis zum nächsten
          Saisonwechsel, enthält keine Angaben über dich und läuft nach spätestens 200 Tagen ab.
        </li>
        <li>
          <strong>Deine Einstellungen (lokaler Speicher):</strong> dein laufender Chat mit Toni (damit er da ist, wenn du zurückkommst),
          ein Merker, dass der Hinweis auf Toni in dieser Sitzung schon erschienen ist, und, falls
          du die Leiste zu unserer iPhone-App weggetippt hast, der Zeitpunkt dafür (damit sie 30
          Tage nicht wieder erscheint; gespeichert erst mit dem Tipp aufs ×).
          Das bleibt auf deinem Gerät und wird nicht an uns übertragen.
        </li>
        <li>
          <strong>Karte (lokaler Speicher):</strong> siehe Punkt l).
        </li>
      </ul>
      <p>
        All das ist für die Funktionen erforderlich, die du aufrufst; eine Einwilligung ist
        dafür nicht nötig (§ 165 Abs. 3 TKG). Löschen kannst du es jederzeit über die
        Einstellungen deines Browsers.
      </p>
      <h3>j) Support- und Kontaktanfragen</h3>
      {/* Fehlte bis 07/2026 ganz, obwohl das Formular Daten speichert UND eine Mail auslöst
          (lib/support-actions.ts schreibt in support_requests). Eine Verarbeitung, die in der
          Erklärung nicht vorkommt, ist ein Verstoß gegen Art. 13 DSGVO, auch wenn sie noch so
          harmlos ist. */}
      <p>
        Schreibst du uns über das Hilfe-Formular, verarbeiten wir deine E-Mail-Adresse, deinen
        Namen (falls angegeben), deine Nachricht und die gewählte Sprache, um zu antworten. Bist
        du angemeldet, ordnen wir die Anfrage deinem Konto zu, damit wir den Zusammenhang sehen.
        Die Anfrage wird bei uns gespeichert und zusätzlich per E-Mail an uns zugestellt.
        Rechtsgrundlage ist unser berechtigtes Interesse an der Beantwortung deiner Anfrage
        (Art. 6 Abs. 1 lit. f DSGVO), bei Anfragen zu einem Kauf die Vertragserfüllung
        (Art. 6 Abs. 1 lit. b DSGVO). Wir bewahren Anfragen so lange auf, wie es für die
        Bearbeitung und für Rückfragen nötig ist.
      </p>

      <h3>k) Online-Widerruf</h3>
      <p>
        Nutzt du das Online-Widerrufsformular, verarbeiten wir die angegebenen Daten (Name,
        E-Mail-Adresse, Vertrags-/Bestellkennung, ggf. Anschrift) zur Bearbeitung deines Widerrufs
        und für die gesetzlich vorgeschriebene Eingangsbestätigung. Rechtsgrundlage ist die Erfüllung
        einer rechtlichen Verpflichtung sowie die Vertragsabwicklung.
      </p>

      <h3>l) Karte</h3>
      {/* Der einzige Grenzfall der ganzen Liste, deshalb steht er offen da: mapbox-gl (3.25)
          legt „mapbox.eventData" im localStorage ab und meldet Kartenaufrufe an
          events.mapbox.com. Das ist Mapbox' eigene Sitzungszählung, über die unser Vertrag
          abgerechnet wird. Abschalten wäre technisch möglich, würde aber genau diese
          Abrechnung umgehen. Einordnung: erforderlich für den Kartendienst, den der Nutzer
          mit dem Öffnen der Karte ausdrücklich aufruft. Wer das anders sieht, braucht eine
          Einwilligung VOR dem ersten Kartenaufruf – bei einer Karten-App also einen Banner
          vor der Hauptfunktion. */}
      <p>
        Die Karten kommen von Mapbox (auf Basis von OpenStreetMap). Beim Laden einer Karte
        legt Mapbox eine anonyme Kennung im lokalen Speicher deines Browsers ab und meldet den
        Kartenaufruf an Mapbox. Das dient der Nutzungsmessung, über die unser Kartenvertrag
        abgerechnet wird, nicht der Werbung und nicht der Wiedererkennung über andere
        Websites. Dabei wird auch deine IP-Adresse an Mapbox übermittelt (Sitz in den USA,
        siehe Punkt 6). Nutzt du die Standortanzeige, wertet dein Gerät den Standort aus; wir
        speichern ihn nicht.
      </p>
      {/* Ergänzt am 24.08.2026 mit der Rad-Navigation, umgeschrieben am 23.10.2026: Die Route
          rechnet seit docs/42 NICHT mehr Mapbox aus dem Browser, sondern unser eigener Server
          (POST /api/tours/[slug]/route) über einen eigenen Routendienst auf OpenStreetMap-Daten
          (BRouter, Geo-Server). Die Position verlässt das Gerät also weiter, geht aber an uns
          und unseren Routendienst, nicht mehr an Mapbox. Hoster und Standort stehen unten und in
          Punkt 5 (Hostinger, Frankfurt, bestaetigt 23.10.2026). LEGAL.updated in lib/legal.ts
          wird beim MERGE nachgezogen, nicht vorher. */}
      <p>
        Startest du eine Navigation, kommt zur Kartendarstellung die Routenberechnung hinzu:
        Deine Position wird dabei aus deinem Browser an unseren Server übermittelt, beim Start
        und noch einmal bei jeder Neuberechnung, etwa wenn du von der Route abkommst. Unser
        Server rechnet die Route mit einem eigenen Routendienst auf Grundlage von
        OpenStreetMap-Daten, der auf einem Server von Hostinger in Frankfurt am Main
        (Deutschland) läuft; deine IP-Adresse wird dabei nicht weitergegeben. Anders als bei
        der reinen Standortanzeige verlässt der Standort dein Gerät hier also. Wir speichern
        ihn nicht: Es entsteht bei uns keine Fahrtaufzeichnung und kein Bewegungsprofil, weder
        während der Fahrt noch danach. Die Navigation startet nie von allein, sondern erst,
        wenn du sie ausdrücklich beginnst und deinem Browser den Standortzugriff erlaubst. Die
        Erlaubnis kannst du jederzeit in den Browser-Einstellungen wieder entziehen.
      </p>

      <h3>m) Unsere Profile auf Instagram und TikTok</h3>
      <p>
        Wir betreiben Profile auf Instagram (Meta) und TikTok. Rufst du eines auf, verarbeiten
        diese Plattformen deine Daten nach ihren eigenen Bestimmungen, auf die wir keinen
        Einfluss haben. Für die Nutzungsstatistiken, die uns die Plattformen zu unseren
        Profilen bereitstellen, sind wir gemeinsam mit ihnen verantwortlich (Art. 26 DSGVO);
        wir sehen daraus nur zusammengefasste Zahlen, keine einzelnen Personen. Bestimmungen
        der Plattformen:{" "}
        <a href="https://privacycenter.instagram.com/policy" target="_blank" rel="noopener noreferrer">
          Meta
        </a>{" "}
        und{" "}
        <a href="https://www.tiktok.com/legal/privacy-policy-eea" target="_blank" rel="noopener noreferrer">
          TikTok
        </a>
        . Rechtsgrundlage für unsere Präsenz ist unser berechtigtes Interesse an
        Öffentlichkeitsarbeit (Art. 6 Abs. 1 lit. f DSGVO).
      </p>

      <h3>n) Instagram-Beiträge auf unserer Seite</h3>
      {/* Das ist der Grund, warum diese Seite keinen Cookie-Banner braucht, obwohl
          Instagram-Beiträge darauf zu sehen sind: Es sind unsere eigenen Bilder aus unserem
          eigenen Speicher (Supabase, EU), im Admin hochgeladen. Es gibt weder im Browser noch
          auf unserem Server einen Kontakt zu Meta. Wer diesen Abschnitt ändert, weil er auf
          ein Embed, ein Widget oder einen automatischen Abruf umbaut, macht aus der Aussage
          unten eine Falschangabe UND braucht dann eine Einwilligung samt Banner. */}
      <p>
        Auf der Startseite und unter „Über uns“ zeigen wir eine Auswahl unserer
        Instagram-Beiträge. Die Bilder dafür laden wir selbst in unseren Speicher in der EU
        und liefern sie von dort aus.{" "}
        <strong>Dein Browser nimmt dabei keine Verbindung zu Instagram oder Meta auf</strong>
        , es werden keine Cookies gesetzt und keine Daten über dich an Meta übertragen. Es gibt
        auch keinen automatischen Abruf bei Meta. Erst wenn du einen Beitrag antippst,
        wechselst du zu Instagram; wir geben dabei nicht mit, von welcher unserer Seiten du
        kommst.
      </p>

      <h3>o) SalzGuide-App für iPhone</h3>
      {/* Ergänzt am 23.10.2026 für die iOS-App (App-Store-Regel 5.1.1(i): die Erklärung muss
          sagen, was die App verarbeitet). Muss beschreiben, was die App WIRKLICH tut:
            Anmeldung    -> api/app/v1/auth/email-code, Apple/Google nativ, Sitzung im Schlüsselbund
            Konto löschen -> DELETE api/app/v1/me (widerruft das Apple-Token)
            Kauf          -> api/app/v1/purchases/apple + apple/notifications, Tabelle
                             apple_purchases (Migration 0075, user_id "on delete set null")
            Standort      -> nur "Beim Verwenden"; Hintergrund nur, solange eine gestartete Tour oder
                             Wanderung läuft (blaue Anzeige, endet mit dem Bildschirm; TourLocationService
                             in SalzNavLocation, Aufrufer TourStartView und HikeView im App-Repo);
                             POST api/app/v1/route für die Anfahrt zum Tourstart, für die Tour-Route,
                             wenn die Tour nicht als Paket auf dem Gerät liegt, und zurück auf die Route
                             (Approach, TurnNavSession; docs/42)
            Karte         -> Mapbox Maps SDK; Telemetrie-Schalter SG_MAPBOX_TELEMETRY im App-Repo
            Toni-Zeile    -> ToniIntent + ToniIntentReader im App-Repo (Apple FoundationModels, nur am
                             Gerät, kein Netz; doku/TONI_FIGUR.md)
          Bewusst ein eigener Punkt und nicht in a) oder l) eingearbeitet: Die Web-Navigation in
          l) wird getrennt gepflegt (docs/42), und die App kommt hier an EINER Stelle zusammen.
          Wer an der App etwas davon ändert, ändert diesen Punkt mit und zieht LEGAL.updated in
          lib/legal.ts nach. */}
      <p>
        Für unsere App auf dem iPhone gilt diese Erklärung ebenso, soweit die App dieselben
        Funktionen bietet. Folgendes kommt in der App dazu oder läuft dort anders:
      </p>
      <ul>
        <li>
          <strong>Anmeldung:</strong> In der App meldest du dich mit einem Code an, den wir dir
          per E-Mail schicken, mit „Mit Apple anmelden“ oder mit „Anmelden mit Google“. Wir
          erhalten dabei dieselben Angaben wie unter Punkt a), die Anmeldung läuft auch hier über
          Supabase. Damit du angemeldet bleibst, legt die App deine Sitzung im Schlüsselbund
          deines iPhones ab.
        </li>
        <li>
          <strong>Konto löschen:</strong> Dein Konto kannst du direkt in der App löschen, im
          Profil unter „Konto löschen“. Es wird genauso gelöscht wie über die Website. Hast du
          dich mit Apple angemeldet, heben wir dabei auch die Verbindung zu deiner Apple-ID auf.
        </li>
        <li>
          <strong>Kauf von SalzGuide Pro in der App:</strong> In der App kaufst du Pro über den
          App Store. Die Zahlung wickelt Apple ab, nach den Bestimmungen von Apple; Zahlungsdaten
          erreichen uns nicht. Nach dem Kauf und wenn du „Käufe wiederherstellen“ wählst, schickt
          uns die App die von Apple signierte Bestätigung des Kaufs. Daraus speichern wir die
          Kennung des Kaufs, das Produkt, den Kaufzeitpunkt und ob es ein Testkauf war, verbunden
          mit deinem Konto, damit Pro freigeschaltet ist, in der App und auf der Website. Erstattet
          Apple einen Kauf, erfahren wir das von Apple und nehmen die Freischaltung zurück.
          Rechtsgrundlage ist die Erfüllung des Vertrags (Art. 6 Abs. 1 lit. b DSGVO). Löschst du
          dein Konto, bleibt der Kauf als Nachweis bestehen, ohne Verknüpfung zu deinem Konto.
          Kaufst du, ohne angemeldet zu sein, legt die App dafür ein anonymes Konto an: nur eine
          zufällige Kennung, ohne Namen und ohne E-Mail-Adresse, abgelegt im Schlüsselbund deines
          iPhones. Meldest du dich später an, übertragen wir den Kauf in dein Konto. Nutzt du die App
          auf einem Gerät mit derselben Apple-ID ohne Anmeldung, verbinden wir den Kauf auch mit der
          anonymen Kennung dieses Geräts (höchstens vier Geräte), damit Pro dort gilt. Diese
          Verbindung bleibt, bis Apple den Kauf erstattet oder ein neues Gerät sie ersetzt.
        </li>
        <li>
          <strong>Standort:</strong> Die App nutzt deinen Standort nur, wenn du es ihr erlaubst,
          und nur, während du sie verwendest. Im Hintergrund nutzt sie ihn ausschließlich, solange
          eine von dir gestartete Tour oder Wanderung läuft: Dann führt sie dich auch bei
          gesperrtem Bildschirm weiter, und iOS zeigt dir das mit der blauen Standortanzeige.
          Beendest du die Tour oder Wanderung, endet das. Um dich auf der Karte zu zeigen und dich
          zu führen, wertet dein iPhone den Standort selbst aus; an uns geht er dafür nicht. Für
          den Weg zum Start einer Tour, für eine Tour, die du nicht offline gespeichert hast, und
          für den Weg zurück auf die Route schickt die App deine Position an unseren Server, der
          daraus mit unserem eigenen Routendienst den Weg berechnet (siehe Punkt l). Wir
          speichern sie dabei nicht.
          Öffnest du einen Weg in Apple Karten, gelten dort die Bestimmungen von Apple. Die
          Erlaubnis kannst du jederzeit in den Einstellungen deines iPhones entziehen.
        </li>
        <li>
          <strong>Karte:</strong> Die Karte in der App kommt ebenfalls von Mapbox (Mapbox Maps
          SDK, auf Basis von OpenStreetMap). Beim Laden der Karte wird deine IP-Adresse an Mapbox
          übermittelt (Sitz in den USA, siehe Punkt 6). Das Kartenmodul von Mapbox kann
          außerdem Nutzungs- und Diagnosedaten mit einer zufälligen, von Mapbox vergebenen
          Kennung an Mapbox senden; hast du der App den Standort erlaubt, gehören dazu auch
          Standortdaten. Mapbox nutzt diese Daten, um seine Karten und Dienste zu verbessern. Diese
          Übermittlung ist in der App ausgeschaltet, solange du sie nicht selbst über das „i“ auf
          der Karte einschaltest (Einwilligung). Du kannst sie dort jederzeit wieder ausschalten.
          Wir erhalten diese Daten nicht und verknüpfen sie nicht mit deinem Konto.
        </li>
        {/* Mitteilungen (Migration 0079, lib/push/*, api/app/v1/push/*, doku/MITTEILUNGEN.md im
            App-Repo). Fristen = RETENTION_DAYS.push* in lib/data-retention.ts. */}
        <li>
          <strong>Mitteilungen:</strong> Erlaubst du der App Mitteilungen, schickt sie uns die
          Push-Kennung deines iPhones, deine Sprache, ob du hier wohnst oder an welchen Tagen du zu
          Besuch bist, und welche Mitteilungen du eingeschaltet hast. Wir speichern das mit deinem
          Konto (ohne Anmeldung mit einer anonymen Kennung, wie beim Kauf beschrieben), um dir
          Bescheid zu geben, wenn sich ein Spot am nächsten Tag lohnt, und dir an deinen
          Reisetagen einen Tipp zu schicken. Dazu halten wir fest, was wir dir wann geschickt haben
          und ob du es geöffnet hast, damit du nicht zu viele Mitteilungen bekommst. Zugestellt
          werden sie über den Push-Dienst von Apple, der dafür die Push-Kennung und den Text
          erhält. Das Wetter dafür kommt von GeoSphere Austria; dorthin gehen nur die Koordinaten
          unserer Spots. Erinnerungen an gemerkte Events plant dein iPhone selbst, sie laufen nicht
          über uns. Rechtsgrundlage ist deine Einwilligung (Art. 6 Abs. 1 lit. a DSGVO). Ausschalten
          kannst du Mitteilungen jederzeit in der App unter Profil › Mitteilungen oder in den
          Einstellungen deines iPhones. Die Reisetage löschen wir nach der Reise, den Verlauf nach
          90 Tagen und die Push-Kennung, wenn du die App 120 Tage nicht öffnest oder dein Konto
          löschst. Schaltest du die Mitteilungen aus, löschen wir die Reisetage sofort und Push-Kennung
          samt Verlauf nach 14 Tagen.
        </li>
        <li>
          <strong>Audio-Touren:</strong> Die Aufnahmen spielt die App direkt aus unserem Speicher
          in der EU ab (Supabase, siehe Punkt 5).
        </li>
        <li>
          <strong>Auf deinem iPhone:</strong> Neben der Sitzung speichert die App Einstellungen
          und zwischengespeicherte Inhalte wie Bilder, damit sie schneller lädt. Das bleibt auf
          deinem Gerät.
        </li>
        <li>
          <strong>Toni in der App:</strong> Damit unter Toni passend steht, was er gerade sucht,
          ordnet die App deine Frage ein, auf iPhones mit Apple Intelligence mit Apples Sprachmodell
          auf dem Gerät. Das passiert nur auf deinem iPhone, dafür wird nichts an uns oder an Apple
          gesendet.
        </li>
        <li>
          <strong>Kein Tracking:</strong> Die App enthält keine Werbung und kein Tracking, liest
          die Werbe-ID deines iPhones nicht aus und gibt keine Daten an Werbenetzwerke weiter.
          Einen Besuch mit Seitenaufrufen misst die App nicht. Unser Server zählt wie in Punkt h)
          nur, wie oft Spots gemerkt, Fragen an Toni gestellt und Öffnungszeiten von Google
          angezeigt werden, jeweils als Anzahl mit Land und Sprache, beim Merken und bei
          Öffnungszeiten mit dem Spot. Bei Fragen an Toni gehört der täglich wechselnde Hashwert
          aus Punkt h) dazu. Dazu kommen die Tageszahlen aus Entdecken wie in Punkt c) (Suchwörter,
          Kategorien, geöffnete Spots, Regionen und Ideen, Saison), ohne Land und ohne Hashwert, mit
          den Fristen aus Punkt c) und 7. Rechtsgrundlage und dein Widerspruchsrecht sind dieselben
          wie in Punkt h).
        </li>
      </ul>

      <h2>4. Rechtsgrundlagen</h2>
      <ul>
        <li>
          <strong>Vertrag (Art. 6 Abs. 1 lit. b DSGVO):</strong> Konto, gespeicherte Inhalte,
          Bereitstellung und Abwicklung von SalzGuide Pro.
        </li>
        <li>
          <strong>Einwilligung (Art. 6 Abs. 1 lit. a DSGVO):</strong> Newsletter, Mitteilungen in der App. Widerruf jederzeit
          mit Wirkung für die Zukunft möglich.
        </li>
        <li>
          <strong>Berechtigtes Interesse (Art. 6 Abs. 1 lit. f DSGVO):</strong> Sicherheit und
          Missbrauchsabwehr (Turnstile, Rate-Limits), stabiler Betrieb, cookielose
          Reichweitenmessung, Zählung des Interesses in Entdecken (Suchwörter, Kategorien, aufgerufene Spot-,
          Regions- und Ideenseiten, Saison), unsere Profile auf Instagram und TikTok samt Anzeige unserer
          eigenen Beiträge.
        </li>
        <li>
          <strong>Rechtliche Verpflichtung (Art. 6 Abs. 1 lit. c DSGVO):</strong> Aufbewahrung von
          Rechnungs-/Buchhaltungsdaten (§ 132 BAO).
        </li>
      </ul>

      <h2>5. Empfänger &amp; Auftragsverarbeiter</h2>
      <p>
        Wir setzen sorgfältig ausgewählte Dienstleister ein, mit denen – soweit erforderlich –
        Auftragsverarbeitungsverträge (Art. 28 DSGVO) bestehen:
      </p>
      <ul>
        <li>
          <strong>Supabase</strong> – Datenbank, Authentifizierung, Speicher (Hosting in der EU;
          Unternehmenssitz USA).
        </li>
        <li>
          <strong>Vercel</strong> – Hosting/Auslieferung der Anwendung (CDN), USA.
        </li>
        <li>
          <strong>Stripe</strong> – Zahlungsabwicklung, Irland/USA.
        </li>
        <li>
          <strong>Anthropic</strong> – KI-Assistent, KI-gestützte Inhalte und die Auswertung unserer Zahlen
          (nur Summen und häufige Suchwörter, siehe 3c und h), USA.
        </li>
        <li>
          <strong>Google</strong> – „Anmelden mit Google“, Irland/USA. Öffnungszeiten (Google
          Places) fragt unser Server bei Google ab, ohne Daten von dir zu übermitteln.
        </li>
        <li>
          <strong>Apple</strong> (Apple Distribution International Ltd.) – „Mit Apple anmelden“ sowie
          Kauf in der iPhone-App über den App Store (siehe Punkt 3o), Irland/USA.
        </li>
        <li>
          <strong>Mapbox</strong> (mit OpenStreetMap) – Kartendarstellung, USA.
        </li>
        <li>
          <strong>Hostinger</strong> (Hostinger International Ltd.) – Server für unseren eigenen
          Routendienst (Navigation und Offline-Routen, siehe Punkt 3l); Serverstandort Frankfurt
          am Main, Deutschland (EU).
        </li>
        <li>
          <strong>Cloudflare</strong> – Bot-Schutz (Turnstile), USA.
        </li>
        <li>
          <strong>ElevenLabs</strong> – Sprachausgabe der Audio-Touren (unsere Texte, keine Nutzerdaten), USA.
        </li>
        <li>
          <strong>Open-Meteo</strong> – Wetterdaten, Deutschland (es werden nur gerundete Koordinaten des
          jeweiligen Ortes übermittelt, keine personenbezogenen Daten).
        </li>
        <li>
          <strong>GeoSphere Austria</strong>: Wetterdaten für die Mitteilungen der App, Österreich
          (es werden nur die Koordinaten unserer Spots übermittelt, keine personenbezogenen Daten).
        </li>
        <li>
          <strong>Apple</strong> (Apple Push Notification Service): Zustellung der Mitteilungen
          der App (Push-Kennung und Text der Mitteilung), USA.
        </li>
        <li>
          <strong>Resend</strong> bzw. Supabase-Mailversand – Versand von System-, Login-,
          Kauf- und Widerruf-Bestätigungs-E-Mails, USA.
        </li>
      </ul>

      <h2>6. Übermittlung in Drittländer</h2>
      <p>
        Einzelne Dienstleister haben ihren Sitz in den USA. Übermittlungen erfolgen nur bei
        geeigneten Garantien: entweder auf Basis eines Angemessenheitsbeschlusses (EU-U.S. Data
        Privacy Framework, sofern der Anbieter zertifiziert ist) oder gestützt auf
        Standardvertragsklauseln der EU-Kommission samt ergänzender Schutzmaßnahmen.
      </p>

      <h2>7. Speicherdauer</h2>
      {/* DIESE LISTE IST EIN VERSPRECHEN, KEINE ABSICHT. Jede Zahl hier steht als Konstante in
          lib/data-retention.ts und wird nachts um 03:30 vom Cron durchgesetzt; wer eine ändert,
          ändert beide. Eine Frist, die in der Erklärung steht und im Betrieb nicht eingehalten
          wird, ist eine falsche Angabe nach Art. 13 DSGVO.

          Bis 07/2026 fehlten hier drei Zeilen, obwohl der Code sie schon löschte (Reichweiten-
          Ereignisse, Betriebs-Logbuch) bzw. NICHT löschte (Missbrauchs-Zähler, die deshalb
          unbefristet lagen). */}
      <ul>
        <li>Kontodaten: bis zur Löschung deines Kontos durch dich oder auf deine Anfrage.</li>
        <li>
          Anonyme KI-Auswertungen: ohne Personenbezug; Nutzungszähler der KI max. 90 Tage;
          gespeicherte Chat-Verläufe: bis du sie löschst, spätestens 24 Monate nach der
          letzten Aktivität.
        </li>
        <li>
          Reichweitenmessung: der Zufallswert nach spätestens 2 Tagen gelöscht, die Ereignisse
          danach ohne Personenbezug und nach rund 14 Monaten gelöscht.
        </li>
        <li>Zähler gegen Missbrauch: 1 Tag.</li>
        <li>Betriebs-Logbuch (Fehler, abgewiesene Zugriffe, Verwaltungsspur): 90 Tage.</li>
        <li>
          Entdecken (nur Zahlen ohne Konto, IP-Adresse oder Gerät): Suchwörter als Tageszahl 90 Tage; ihre
          Monatszahlen (einzelne Wörter ab fünf Suchen) und die Zahlen zu Kategorien, Regionen, Ideen, Spots und
          Saison rund 14 Monate.
        </li>
        <li>
          Mitteilungen der App: Reisetage bis nach der Reise, Verlauf 90 Tage, Push-Kennung bis
          120 Tage nach dem letzten Öffnen der App oder bis zur Löschung deines Kontos.
        </li>
        <li>Support-Anfragen: solange die Bearbeitung und mögliche Rückfragen es erfordern.</li>
        <li>Rechnungs-/Zahlungsdaten: gesetzliche Aufbewahrungsfrist (i. d. R. 7 Jahre, § 132 BAO).</li>
      </ul>

      <h2>8. Deine Rechte</h2>
      <p>Dir stehen jederzeit folgende Rechte zu:</p>
      <ul>
        <li>Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17),</li>
        <li>Einschränkung (Art. 18), Datenübertragbarkeit (Art. 20),</li>
        <li>Widerspruch gegen Verarbeitungen auf Basis berechtigter Interessen (Art. 21),</li>
        <li>Widerruf erteilter Einwilligungen mit Wirkung für die Zukunft (Art. 7 Abs. 3).</li>
      </ul>
      <p>
        Auskunft, Export und Löschung kannst du großteils selbst im Bereich{" "}
        <LegalLink href="/profil/daten">„Deine Daten &amp; Datenschutz“</LegalLink> in deinem Profil
        ausführen. Es
        besteht kein automatisiertes Entscheidungsverfahren mit rechtlicher Wirkung; der
        KI-Assistent liefert ausschließlich unverbindliche Informationen.
      </p>

      <h2>9. Beschwerderecht</h2>
      <p>
        Du hast das Recht auf Beschwerde bei einer Aufsichtsbehörde. In Österreich ist dies die
        Österreichische Datenschutzbehörde, Barichgasse 40–42, 1030 Wien,{" "}
        <a href="https://www.dsb.gv.at" target="_blank" rel="noopener noreferrer">
          www.dsb.gv.at
        </a>
        .
      </p>

      <h2>10. Änderungen</h2>
      <p>
        Wir passen diese Datenschutzerklärung an, wenn sich die Rechtslage oder unsere Verarbeitungen
        ändern. Es gilt die jeweils hier veröffentlichte Fassung (Stand siehe oben).
      </p>
    </LegalShell>
  );
}
