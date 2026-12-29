// ═══════════════════════════════════════════════════════════════════════════════════════
//  Der Katalog: was gemeldet wird, wie schlimm es ist, ab wann eine Mail rausgeht.
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// Das hier ist die EINE Liste. Jede Meldestelle im Code nennt einen Schlüssel aus diesem
// Katalog, und alles Weitere — Schwere, Schwelle, Ruhefenster, Überschrift, Handlungshinweis
// — steht nur hier. Der Grund ist derselbe wie beim Admin-Wächter (lib/admin-guard.ts):
// Stünde die Entscheidung „ist das eine Mail wert?" an jeder der hundert Meldestellen, wäre
// sie hundertmal anders, und beim Feintuning müsste man sie hundertmal suchen.
//
// WARUM DIESE DATEI KEIN "server-only" TRÄGT:
// Heute liest sie nur die Server-Seite. Aber sie enthält genau das, was eine Oberfläche
// braucht — Überschriften, Farben, Handlungshinweise — und sobald jemand daraus eine
// Filterleiste oder ein Kärtchen im Browser baut, wäre der Import aus einer server-only-Datei
// ein HTTP 500 auf JEDER Seite der App, ohne dass `tsc` oder ESLint ein Wort dazu sagen.
// Deshalb enthält diese Datei bewusst nur Daten und reine Funktionen. Alles, was eine
// Datenbank anfasst, steht in lib/ops.ts, und die trägt server-only.
//
// ───────────────────────────────────────────────────────────────────────────────────────
//  DIE VIER STUFEN, und wann welche
// ───────────────────────────────────────────────────────────────────────────────────────
//
//   info      Notiert, weil man es später vielleicht nachschlagen will. Nie eine Mail.
//             (Admin-Aktionen, geblockte Bots, erreichte Limits.)
//   warn      Auffällig, aber allein noch kein Grund aufzustehen. Mail erst als MUSTER,
//             also ab einer Schwelle.
//   error     Etwas hat nicht funktioniert. Mail, aber gedrosselt.
//   critical  Geld, Zugang oder Rechtsfrist betroffen. Mail sofort, Ruhefenster kurz.
//
// Die Zuordnung folgt der Frage: „Kostet es uns Geld, sperrt es jemanden aus, oder bricht
// es eine Zusage aus der Datenschutzerklärung?" Wenn ja, ist es critical. Alles andere darf
// warten, bis jemand hinschaut. Genau diese Trennung ist der Unterschied zwischen einem
// Alarm, den man liest, und einem Postfach, das man wegfiltert.

export type OpsSeverity = "info" | "warn" | "error" | "critical";

/** Grobe Ecke der Plattform. Nur zum Filtern in der Admin-Ansicht. */
export type OpsArea =
  | "app"
  | "auth"
  | "payment"
  | "ai"
  | "admin"
  | "cron"
  | "mail"
  | "media"
  | "data"
  | "security";

export type OpsPolicy = {
  area: OpsArea;
  severity: OpsSeverity;
  /** Überschrift in der Liste und in der Betreffzeile. Deutsch, kurz, ohne Fachjargon. */
  title: string;
  /**
   * Ab dem wievielten Vorfall im Ruhefenster geht eine Mail raus?
   *
   * 1 = sofort. Höher = erst als Muster (fünfzig Fehlversuche sind ein Angriff, einer ist
   * ein Tippfehler). 0 = nie mailen, nur ins Logbuch.
   */
  alertAfter: number;
  /**
   * Ruhefenster in Minuten. Innerhalb dieser Zeit geht zu demselben Fingerabdruck
   * HÖCHSTENS eine Mail raus, egal wie oft es knallt. Was dazwischen passiert, zählt die
   * nächste Mail nach ("und N weitere").
   */
  quietMinutes: number;
  /**
   * Was jetzt zu tun ist. Steht so in der Alarm-Mail.
   *
   * Bewusst als Pflichtfeld: Ein Alarm ohne nächsten Schritt ist eine Beunruhigung, keine
   * Information. Wer diese Mail um 23 Uhr auf dem Handy liest, soll in einem Satz wissen,
   * ob er aufstehen muss.
   */
  hint: string;
};

// ───────────────────────────────────────────────────────────────────────────────────────
//  Der Katalog
// ───────────────────────────────────────────────────────────────────────────────────────
//
// Reihenfolge nach Ecken, innerhalb einer Ecke nach Schwere. Wer hier etwas ergänzt, muss
// nur diese eine Stelle anfassen — die Datenbank kennt `kind` als freien Text, damit ein
// neuer Eintrag keine Migration braucht.

export const OPS_EVENTS = {
  // ── App: alles, was als Ausnahme hochkommt ────────────────────────────────────────
  server_error: {
    area: "app",
    severity: "error",
    title: "Serverfehler",
    // Nicht sofort: Ein einzelner Fehler kann ein Bot sein, der eine kaputte Adresse
    // aufruft. Zwei gleiche in einer Stunde sind ein echtes Problem.
    alertAfter: 2,
    quietMinutes: 60,
    hint: "Pfad und Fehlermeldung unten prüfen. Kam es mit dem letzten Deploy (Release-Zeile)? Dann dorthin zurückrollen.",
  },
  client_error: {
    area: "app",
    severity: "warn",
    title: "Fehler im Browser",
    // Browser werfen viel: Erweiterungen, abgebrochene Ladevorgänge, uralte Geräte. Erst
    // eine Häufung an derselben Stelle ist ein Hinweis auf einen echten Fehler von uns.
    alertAfter: 10,
    quietMinutes: 180,
    hint: "Wenn viele Geräte denselben Fehler melden, liegt es an uns. Betrifft es nur eines, ist es meist eine Browser-Erweiterung.",
  },
  client_chunk_load: {
    area: "app",
    severity: "info",
    title: "Nachgeladener Seiten-Teil fehlt (alter Build oder Netz)",
    // Nach einem Deploy normal: Ein offener Tab mit altem HTML findet seine nachladbaren
    // Teile nicht mehr, der Browser lädt einmal neu (ops-client.ts) und steht damit auf
    // dem frischen Build. Am Umzugstag 09.08.2026 füllte genau das als „Fehler im
    // Browser" das Logbuch — mit einem NEUEN Fingerabdruck pro Deploy (der Chunk-Name
    // wechselt), sodass die Schwelle nie griff und echte Fehler darunter verschwanden.
    // Ein fester Fingerabdruck je Gerät sammelt sie jetzt ein; die Schwelle bleibt hoch,
    // weil erst eine Häufung OHNE frischen Deploy ein Problem ist.
    //
    // NACHGEMESSEN AM 21.08.2026: Von 104 Meldungen trug in 104 Fällen der fehlende Teil
    // die Kennung genau des Deployments, aus dem auch die Seite kam. Der alte Tab, für den
    // das Neuladen gebaut ist, kam also NIE vor. Es waren abgebrochene Anfragen (Maschinen,
    // die im Sekundentakt weiterklicken) und mobiles Netz. Seither lädt ops-client.ts nur
    // noch bei echtem Versatz neu, siehe versionsVersatz() dort.
    alertAfter: 50,
    quietMinutes: 180,
    hint: "In der Meldung steht ?dpl=<Deployment>. Ist das dasselbe wie der Stand der Zeile, war es KEIN alter Tab, sondern eine abgebrochene Anfrage oder mobiles Netz (der Normalfall, wir laden dann auch nicht mehr neu). Nur eine ANDERE Kennung heisst Versions-Versatz. Häuft sich das ohne frischen Deploy, verweist der aktuelle Build auf Teile, die es nicht gibt, oder das CDN klemmt.",
  },
  client_webgl: {
    area: "app",
    severity: "info",
    title: "Karte nicht darstellbar (WebGL fehlt)",
    // Geräte-Realität, kein Fehler von uns: Hardware-Beschleunigung abgeschaltet, uralte
    // Treiber, nur WebGL 1 (Mapbox 3 verlangt WebGL 2). Die Karten fangen das seit 08/2026
    // selbst ab (tryCreateMap in MapUnavailable.tsx) und zeigen einen Hinweis statt der
    // Karte — vorher fiel die GANZE Seite auf die Fehlergrenze. Notiert wird es trotzdem,
    // denn eine plötzliche Häufung hieße: WIR haben WebGL für alle gekippt.
    //
    // SEIT 20.08.2026 STEHEN HIER NUR NOCH ECHTE GERÄTE. Bis dahin kamen rund 37 Meldungen
    // am Tag herein und die Schwelle unten mailte regelmässig, obwohl nichts kaputt war:
    // Der Löwenanteil stammte von Maschinen, die die Sitemap über alle 13 Sprachen abgehen
    // (nachgemessen in api/ops/client-error, dort steht die Rechnung). Die werden jetzt
    // schon dort abgewiesen. Damit trägt die Schwelle wieder, was sie tragen soll: Echte
    // Geräte scheitern nur zu wenigen Prozent, zwanzig davon in sechs Stunden gibt es nur,
    // wenn WIR etwas gekippt haben. Kommen trotzdem weiter Mails, hat der Absender-Filter
    // die Maschinen nicht erwischt (sie geben sich als Browser aus), DANN erst die Schwelle
    // anheben — nicht vorher, sonst versteckt sie beides auf einmal.
    //
    // GENAU DAS KAM AM 07.11.2026: 40 Meldungen an einem Tag, zwei Mails, alle Desktop,
    // 38 davon mit einem gezählten Aufruf „USA, Desktop, direkt" in derselben Minute. Ein
    // Renderer ohne Grafikkarte mit Browser-Kennung, über neun Sprachen. Die echten Besucher
    // derselben Stunden (Österreich, Deutschland, Kroatien, fast alle am Handy) meldeten
    // nichts. Statt die Schwelle für alle anzuheben, ist Desktop jetzt ein eigener Eintrag
    // OHNE Mail (client_webgl_desktop, gleich darunter). Hier zählen nur noch Handy, Tablet
    // und Unbekanntes, und dort gab es in drei Monaten höchstens 5 Meldungen in 6 Stunden.
    // Darum die Schwelle 10: doppelter Abstand zum Normalfall, und ein echter Ausfall nach
    // einem Deploy fällt auch an einem ruhigen Tag auf. Fast das ganze Publikum ist am Handy.
    alertAfter: 10,
    quietMinutes: 360,
    hint: "Gezählt werden hier nur Handys und Tablets. Einzelne Treffer sind normal (zu altes Gerät für WebGL 2, Energiesparmodus). Der Besucher sieht einen Hinweis statt der Karte. Eine Häufung direkt nach einem Deploy heisst: Eine Änderung (CSP, Mapbox-Update) hat WebGL für alle gekippt, dorthin zurückrollen.",
  },
  client_webgl_desktop: {
    area: "app",
    severity: "info",
    title: "Karte am Desktop nicht darstellbar (WebGL fehlt)",
    // Nur Logbuch, nie eine Mail. Am Desktop sind es fast immer Maschinen, die sich als
    // Browser ausgeben (Begründung und Zahlen bei client_webgl direkt darüber). Ein Ausfall,
    // den WIR verursachen, trifft auch die Handys und mailt dort.
    alertAfter: 0,
    quietMinutes: 360,
    hint: "Meist eine Maschine ohne Grafikkarte, selten ein Rechner mit abgeschalteter Hardware-Beschleunigung. Kein Handlungsbedarf, solange „Karte nicht darstellbar“ für Handys ruhig bleibt.",
  },
  client_stream_desktop: {
    area: "app",
    severity: "info",
    title: "Browser ohne Daten-Strom am Desktop (getReader fehlt)",
    // Nur Logbuch, nie eine Mail. Am 25.11.2026 kamen 12 Meldungen „Cannot read properties
    // of undefined (reading 'getReader')“ auf /de/pro und /en/pro, eine Alarm-Mail. Jede
    // hatte eine Sekunde davor einen gezählten Aufruf „USA, Desktop, direkt“, nur /pro,
    // jede Adresse ein- bis zweimal im Minutentakt: ein Renderer mit Browser-Kennung, dessen
    // fetch keinen lesbaren Strom liefert. Unser Code ruft getReader nirgends auf (das tut
    // Next.js beim Laden der Seitendaten). Dasselbe Muster gab es schon im September und
    // Oktober auf anderen Seiten, immer Desktop. Vom Handy bleibt es ein normaler
    // „Fehler im Browser“ und mailt, denn dort hiesse es, dass echte Besucher hängen.
    alertAfter: 0,
    quietMinutes: 180,
    hint: "Fast immer eine Maschine, deren Browser keine Daten-Ströme kann. Kein Handlungsbedarf, solange vom Handy kein „Fehler im Browser“ mit getReader kommt.",
  },
  ops_selftest: {
    area: "app",
    // „Notiz" und trotzdem `alertAfter: 1` — der einzige Eintrag im Katalog, bei dem Stufe
    // und Mail auseinandergehen, und zwar mit Absicht: Der Test-Knopf im Admin soll die
    // GANZE Kette beweisen (Schreiben, Zählen, Rendern, Resend, Postfach), ohne dabei einen
    // roten Eintrag zu hinterlassen, der beim nächsten Blick nach einem echten Fehler
    // aussieht. Ruhefenster 0 heisst: Der Knopf funktioniert auch beim zweiten Drücken.
    severity: "info",
    title: "Testalarm",
    alertAfter: 1,
    quietMinutes: 0,
    hint: "Das war der Test-Knopf im Admin. Diese Mail zu sehen bedeutet: Die Alarmkette funktioniert. Nichts zu tun.",
  },
  db_unreachable: {
    area: "app",
    severity: "critical",
    title: "Datenbank nicht erreichbar",
    alertAfter: 1,
    quietMinutes: 30,
    hint: "Supabase-Status prüfen (status.supabase.com) und im Dashboard nachsehen, ob das Projekt pausiert oder am Verbindungslimit ist. Solange das anliegt, geht auf der Seite fast nichts.",
  },

  // ── Auth: der Weg ins Konto ───────────────────────────────────────────────────────
  login_mail_failed: {
    area: "auth",
    severity: "critical",
    title: "Anmeldelink konnte nicht verschickt werden",
    // Sofort. Diese Mail ist für alle ohne Google-Konto der EINZIGE Weg hinein
    // (siehe lib/login-link.ts) — hier hängt der Zugang der zahlenden Kunden dran.
    alertAfter: 1,
    quietMinutes: 30,
    hint: "Resend prüfen (Kontingent, Domain-Verifizierung, RESEND_KEY). Bis dahin kommt niemand ohne Google in sein Konto.",
  },
  auth_callback_failed: {
    area: "auth",
    severity: "warn",
    title: "Anmeldung am Rücksprung gescheitert",
    // Einzelfälle sind normal: abgelaufener Link, Link aus dem Spam-Ordner von gestern.
    // Eine Häufung heisst, der Weg ist kaputt. Bis 18.10.2026 kam hier jeder Hotmail-Kunde
    // an, weil Outlooks Link-Prüfer den Link vor ihm einlöste (siehe auth/callback/route.ts).
    alertAfter: 5,
    quietMinutes: 60,
    hint: "Einzeln meist ein abgelaufener Link (normal). Häufen sie sich: Redirect-Allowlist in Supabase und NEXT_PUBLIC_SITE_URL prüfen. Steht \"linkart: pkce\" dabei, betrifft es Google oder Supabases Notausgang-Mail.",
  },
  login_rate_limited: {
    area: "auth",
    severity: "warn",
    title: "Anmelde-Bremse hat gegriffen",
    // Der Zweck der Bremse ist, ein fremdes Postfach nicht zuschütten zu lassen. Dass sie
    // greift, ist ein Erfolg — aber gehäuft ist es ein Versuch, genau das zu tun.
    alertAfter: 20,
    quietMinutes: 60,
    hint: "Jemand fordert massenhaft Anmeldelinks an (Mail-Bombing). Die Bremse hält. Wenn es anhält, Turnstile-Einstellungen bei Cloudflare verschärfen.",
  },
  admin_forbidden: {
    area: "auth",
    severity: "critical",
    title: "Angemeldeter Nutzer hat eine Admin-Aktion versucht",
    // SOFORT, und ohne Schwelle. Das passiert im Normalbetrieb NIE: Wer keine Admin-Rolle
    // hat, sieht den Admin-Bereich gar nicht. Wer hier auftaucht, hat eine Server-Action
    // von Hand aufgerufen — das ist entweder ein Sicherheitstest oder ein Angriff auf ein
    // Konto, das schon in unserer Datenbank steht.
    alertAfter: 1,
    quietMinutes: 60,
    hint: "Das passiert nicht aus Versehen. Konto in Supabase (Auth -> Users) ansehen; im Zweifel sperren. Der Wächter hat gehalten, es ist nichts passiert.",
  },
  admin_page_denied: {
    area: "auth",
    severity: "warn",
    title: "Nutzer ohne Rechte auf einer Admin-Seite",
    // Anders als admin_forbidden: Eine Seite erreicht man durch Tippen in der Adresszeile,
    // und das macht früher oder später jeder neugierige Mensch einmal. Erst als Muster ist
    // es ein Abklopfen.
    alertAfter: 10,
    quietMinutes: 60,
    hint: "Meist Neugier. Kommt es gehäuft von derselben Kennung, das Konto in Supabase ansehen. Der Wächter hält, es ist nichts passiert.",
  },
  turnstile_failed: {
    area: "auth",
    severity: "info",
    title: "Roboter-Check nicht bestanden",
    alertAfter: 50,
    quietMinutes: 60,
    hint: "Bots klopfen am Login. Der Check hält sie. Nur relevant, wenn gleichzeitig echte Nutzer klagen, sie kämen nicht durch.",
  },
  apple_revoke_failed: {
    area: "auth",
    severity: "error",
    title: "Apple-Token nicht widerrufen",
    alertAfter: 1,
    quietMinutes: 360,
    hint: "Jemand hat sein Konto mit „Mit Apple anmelden“ gelöscht. Das Konto ist weg, aber Apples Token wurde nicht widerrufen (Apple-Richtlinie 5.1.1). Die Meldung sagt, welcher Fall: „ohne authorizationCode“ = die App hat keinen Code mitgeschickt (Fehler in der App, an Anton melden). „Apple-Widerruf fehlgeschlagen“ = Apple hat abgelehnt oder war nicht erreichbar (Schlüssel, Team-ID und Bundle-ID in Vercel prüfen, ist der Schlüssel in der Apple-Entwicklerkonsole noch gültig?). Der Nutzer kann den Zugriff selbst beenden: Einstellungen, Apple-Konto, Mit Apple anmelden.",
  },

  // ── Zahlung: hier hängt Geld dran ─────────────────────────────────────────────────
  stripe_fulfillment_failed: {
    area: "payment",
    severity: "critical",
    title: "Bezahlt, aber Pro nicht freigeschaltet",
    // Der teuerste Fehler, den diese App machen kann: Jemand hat gezahlt und bekommt
    // nichts. Sofort, kurzes Ruhefenster.
    alertAfter: 1,
    quietMinutes: 15,
    hint: "Sofort ansehen. Stripe-Dashboard -> Zahlung suchen, im Admin unter Nutzer Pro von Hand setzen und die Person anschreiben. Stripe stellt den Webhook mehrfach zu, es kann sich auch von selbst lösen.",
  },
  stripe_webhook_failed: {
    area: "payment",
    severity: "critical",
    title: "Stripe-Webhook fehlgeschlagen",
    alertAfter: 1,
    quietMinutes: 15,
    hint: "Im Stripe-Dashboard unter Developers -> Webhooks die fehlgeschlagenen Zustellungen ansehen. Stripe versucht es mehrfach erneut.",
  },
  stripe_not_configured: {
    area: "payment",
    severity: "critical",
    title: "Stripe ist nicht eingerichtet",
    alertAfter: 1,
    quietMinutes: 720,
    hint: "STRIPE_SECRET_KEY oder STRIPE_WEBHOOK_SECRET fehlt in Vercel. Solange das so ist, kann niemand kaufen.",
  },
  stripe_bad_signature: {
    area: "payment",
    severity: "warn",
    title: "Webhook mit falscher Signatur",
    // Einzelne sind harmlos (Stripe-Testereignisse, alte Endpunkte). Eine Häufung heisst,
    // jemand schickt uns selbstgebaute Zahlungsereignisse.
    alertAfter: 5,
    quietMinutes: 120,
    hint: "Wenn das gehäuft kommt, versucht jemand gefälschte Zahlungen einzuspielen. Die Signaturprüfung hält. Detail stripeAbsender: false heisst sicher NICHT Stripe (Fälschung oder fremdes System); true heisst nur, der Absender behauptet es, den Header kann jeder setzen. Vor einem Tausch von STRIPE_WEBHOOK_SECRET erst im Stripe-Dashboard nachsehen, ob dort wirklich fehlgeschlagene Zustellungen stehen.",
  },
  stripe_foreign_session: {
    area: "payment",
    severity: "info",
    title: "Fremder Stripe-Kauf ignoriert",
    // Das Stripe-Konto bedient auch die alte WordPress-Seite. Deren Membership-Käufe
    // (client_reference_id „swpm_…") erreichen denselben Webhook, sind aber keine
    // SalzGuide-Käufe: nichts verbuchen, niemanden anlegen, nur notieren.
    alertAfter: 0,
    quietMinutes: 720,
    hint: "Ein Kauf aus einem anderen System (alte WordPress-Seite) hat den Webhook erreicht und wurde bewusst nicht verbucht. Nur prüfen, wenn das lange nach dem Ende der alten Seite noch auftaucht.",
  },

  // ── Apple-Kauf (iOS-App, docs/41 Abschnitt 7) ──────────────────────────────────────
  apple_purchase_failed: {
    area: "payment",
    severity: "error",
    title: "Apple-Kauf nicht verbucht",
    // Derselbe Gedanke wie bei stripe_fulfillment_failed: Jemand hat bei Apple gezahlt, und wir
    // konnten es nicht verbuchen oder nicht freischalten. Sofort, aber "error": Die App
    // wiederholt den Aufruf (Wiederherstellen, nächster Start), Apple stellt Benachrichtigungen
    // erneut zu, es löst sich oft von selbst.
    alertAfter: 1,
    quietMinutes: 30,
    hint: "Ein Apple-Kauf oder eine Erstattung konnte nicht verarbeitet werden (Datenbank oder Apple nicht erreichbar, Migration 0074/0075 nicht eingespielt?). Die Meldung nennt den Schritt. Die App versucht es von selbst erneut, Apple stellt Benachrichtigungen mehrfach zu. Hält es an: im Admin unter Nutzer Pro von Hand setzen und die Person anschreiben.",
  },
  apple_purchase_invalid: {
    area: "payment",
    severity: "warn",
    title: "Apple-Transaktion abgelehnt",
    // Einzelne sind harmlos (Testkäufe aus TestFlight im falschen Modus, kaputter Client).
    // Eine Häufung heisst: Konfiguration (Bundle-ID, App-ID, Umgebung, Wurzelzertifikate)
    // passt nicht, und KEIN echter Kauf geht durch.
    alertAfter: 3,
    quietMinutes: 60,
    hint: "Die Signatur oder die Angaben einer eingereichten Transaktion stimmen nicht (Grund steht in der Meldung). Wenn es sich häuft und echte Käufer betroffen sind: APPLE_IAP_BUNDLE_ID, APPLE_IAP_PRODUCT_ID, APPLE_IAP_APP_APPLE_ID und APPLE_IAP_ENVIRONMENT in Vercel prüfen. Reine TestFlight-Käufe brauchen APPLE_IAP_ENVIRONMENT=Both oder Sandbox.",
  },
  apple_purchase_foreign: {
    area: "payment",
    severity: "warn",
    title: "Apple-Kauf gehört zu anderem Konto",
    // Kein Alarm, aber ein Mensch hat bezahlt und bekam nichts: Support-Fall. Sofort sichtbar.
    alertAfter: 1,
    quietMinutes: 120,
    hint: "Jemand hat einen Apple-Kauf eingereicht, der einem anderen, noch bestehenden Konto gehört (oder dessen Token auf ein anderes Konto zeigt). Es wurde NICHTS umgebunden. Meist: zweites Konto desselben Menschen. Person fragen, welches Konto sie nutzen will; im Admin Pro von Hand setzen, wenn der Kauf wirklich ihr gehört.",
  },
  apple_anon_cleanup_failed: {
    area: "payment",
    severity: "info",
    title: "Leeres anonymes Konto nicht gelöscht",
    // Nur Logbuch. Der Kauf ist schon im echten Konto, es bleibt nur ein leeres Konto übrig.
    alertAfter: 0,
    quietMinutes: 360,
    hint: "Nach einem Kauf ohne Konto und späterer Anmeldung sollte der Server das anonyme Konto löschen, das hat nicht geklappt. Der Kauf gilt. Im Admin steht dann ein Eintrag „(keine E-Mail)“ ohne Pro, er schadet nicht. Häuft es sich, Supabase Auth (Admin-Schnittstelle) prüfen.",
  },
  stripe_refund_kept: {
    area: "payment",
    severity: "info",
    title: "Erstattet, Pro bleibt (anderer bezahlter Kauf)",
    // Nur Logbuch: Der Server hat richtig entschieden, es ist nichts zu tun.
    alertAfter: 0,
    quietMinutes: 360,
    hint: "Ein Web-Kauf wurde erstattet (oder per Chargeback zurückgebucht), aber das Konto hat noch einen anderen bezahlten Kauf (Apple oder Web). Pro bleibt deshalb. Nichts zu tun.",
  },
  stripe_dispute: {
    area: "payment",
    severity: "warn",
    title: "Stripe-Rückbuchung (Chargeback)",
    alertAfter: 1,
    quietMinutes: 60,
    hint: "Eine Bank hat eine Web-Zahlung für Pro angefochten (Zahlungen der alten WordPress-Seite werden ignoriert). Eine Anfrage nimmt nichts weg. Bucht die Bank das Geld ab (charge.dispute.funds_withdrawn), nimmt der Server Pro wie bei einer Erstattung, außer ein anderer bezahlter Kauf trägt es. Gewonnen oder Anfrage geschlossen: Der Anspruch gilt wieder, Pro bei den genannten Konten im Admin von Hand setzen, falls es fehlt. Den Streitfall im Stripe-Dashboard unter Zahlungen › Angefochten beantworten. Der Webhook braucht dafür charge.dispute.created, charge.dispute.funds_withdrawn und charge.dispute.closed.",
  },
  apple_purchase_manual: {
    area: "payment",
    severity: "warn",
    title: "Apple-Kauf braucht einen Blick",
    alertAfter: 1,
    quietMinutes: 120,
    hint: "Ein Apple-Vorgang, den der Server bewusst nicht allein entscheidet. Die Meldung nennt den Fall: Doppelt bezahlt (Konto hatte schon Pro aus anderer Quelle, Erstattung bei Apple prüfen), Erstattung rückgängig gemacht (REFUND_REVERSED, Pro von Hand setzen, wenn der Käufer es zurückhat).",
  },
  apple_notification_invalid: {
    area: "payment",
    severity: "warn",
    title: "Apple-Benachrichtigung abgewiesen",
    alertAfter: 3,
    quietMinutes: 120,
    hint: "Eine Server-Benachrichtigung an /api/app/v1/apple/notifications hatte keine gültige Apple-Signatur oder gehörte zu einer anderen App. Einzelne sind Rauschen (jemand testet die Adresse). Häufung bei echten Erstattungen: Wurzelzertifikate, Bundle-ID und App-ID prüfen, in App Store Connect die Zustellung ansehen.",
  },
  apple_notification_app_mismatch: {
    area: "payment",
    severity: "error",
    title: "Apple-Benachrichtigung: andere App",
    // Eine echte, von Apple signierte Benachrichtigung passt nicht zu unserer Konfiguration. Dann
    // landet keine Erstattung mehr: Pro bliebe nach einer Rückzahlung stehen. Sofort.
    alertAfter: 1,
    quietMinutes: 60,
    hint: "Apple hat eine signierte Benachrichtigung geschickt, deren Bundle-ID oder App-ID nicht zu APPLE_IAP_BUNDLE_ID bzw. APPLE_IAP_APP_APPLE_ID passt (oder eine Sandbox-Meldung bei APPLE_IAP_ENVIRONMENT=Production). Variablen in Vercel prüfen, solange das nicht stimmt, werden Erstattungen NICHT verarbeitet. Apple stellt die Meldung mehrfach zu.",
  },
  apple_notification_ignored: {
    area: "payment",
    severity: "info",
    title: "Apple-Benachrichtigung ohne Aktion",
    // Typen, die für einen einmaligen Kauf nichts zu tun haben (TEST, CONSUMPTION_REQUEST, ...).
    alertAfter: 0,
    quietMinutes: 1440,
    hint: "Eine gültige Apple-Benachrichtigung, für die der Server nichts tun muss. Nur zur Nachvollziehbarkeit.",
  },

  // ── KI: hier hängt ebenfalls Geld dran, nur andersherum ───────────────────────────
  ai_provider_error: {
    area: "ai",
    severity: "error",
    title: "KI-Dienst antwortet nicht",
    alertAfter: 3,
    quietMinutes: 60,
    hint: "status.anthropic.com prüfen und das Guthaben in der Anthropic-Konsole. Toni antwortet solange nicht.",
  },
  spot_create_ai_failed: {
    area: "ai",
    severity: "warn",
    title: "Neuer Spot: KI-Vorschlag fehlt",
    // Admin › Neuer Spot fragt die KI nach Name und Unterkategorie (lib/spot-create-actions.ts).
    // Fällt sie aus, geht der Ablauf mit der Heuristik weiter, nur ohne Vorauswahl.
    alertAfter: 3,
    quietMinutes: 180,
    hint: "Status in der Meldung ansehen: 400 heißt meist, das Modell nimmt die Anfrage so nicht (Modellname, tool_choice), 401/403 der Schlüssel, 429/529 Last.",
  },
  tts_spoken_failed: {
    area: "ai",
    severity: "warn",
    title: "Sprechfassung nicht erzeugt",
    // Das Modell hat zweimal mehr geaendert als die Zahlen, oder nicht geantwortet. Vertont
    // wurde trotzdem, mit Ziffern; nur Jahreszahlen koennen dann komisch klingen.
    alertAfter: 5,
    quietMinutes: 180,
    hint: "Den Punkt-Text der genannten Sprache ansehen (ungewöhnliche Zeichen, sehr lange Zahlenreihen?) und die Sprache neu vertonen. Häuft es sich, den Prompt in lib/spoken-text.ts prüfen.",
  },
  tts_failed: {
    area: "ai",
    severity: "error",
    title: "Vertonung fehlgeschlagen",
    // ElevenLabs antwortet nicht oder lehnt ab. Einmal ist ein Schluckauf, dreimal im
    // Fenster ist das Guthaben, der Schlüssel oder eine falsche Stimmen-ID. Nie der Text
    // im Detail: Der Sprechtext ist Pro-Ware.
    alertAfter: 3,
    quietMinutes: 60,
    hint: "ElevenLabs-Status und Guthaben prüfen, dann die Stimmen-ID unter Einstellungen → Stimmen (Probehören). Bis dahin entstehen keine neuen Aufnahmen.",
  },
  nav_voice_incomplete: {
    area: "app",
    severity: "warn",
    title: "Aktive Ansage-Stimme unvollständig",
    // Ein Ansagetext wurde geändert (oder eine Datei ging verloren), nachdem die Stimme
    // aktiviert war. Die App spricht dann mit der System-Stimme. Eine Mail je Sprache und
    // Ruhefenster reicht, der Befund ändert sich nicht von allein.
    alertAfter: 1,
    quietMinutes: 720,
    hint: "Unter Einstellungen → Stimmen die Ansagen der Wanderführung öffnen und die fehlenden oder veralteten Dateien neu erzeugen.",
  },
  ai_global_cap_hit: {
    area: "ai",
    severity: "warn",
    title: "Toni-Grenze über alle erreicht (Tag oder Monat)",
    // Einmal am Tag reicht: Danach pausiert Toni ohnehin bis zum nächsten Fenster.
    alertAfter: 1,
    quietMinutes: 720,
    hint: "Alle zusammen haben heute (AI_GLOBAL_DAILY_CAP) oder in diesem Monat (AI_GLOBAL_MONTHLY_CAP) so viele Fragen gestellt wie erlaubt, beim Runden-Bauer BUILDER_GLOBAL_DAILY_CAP. Schutz des Claude-Guthabens, das sich SalzGuide mit Steiner Studio teilt. Toni zeigt 'Pause' bis Mitternacht bzw. Monatsende. Echte Nutzer, keine Bots? Dann die Zahl in Vercel erhöhen und das Guthaben in der Anthropic Console prüfen. Kosten je Frage stehen im Vercel-Log unter [ai-usage].",
  },
  ai_guard_failed: {
    area: "ai",
    severity: "error",
    title: "KI-Zählung ausgefallen, Toni abgewiesen",
    alertAfter: 3,
    quietMinutes: 60,
    hint: "Eine Zählung für Toni oder den Runden-Bauer (Datenbank-Funktion) antwortet nicht. Aus Sicherheit fragt der Server Claude dann nicht. Meist ist Supabase gerade gestört; sonst die Funktionen hit_ai_burst, bump_ai_usage und hit_rate_limit prüfen.",
  },
  ai_credit_exhausted: {
    area: "ai",
    severity: "critical",
    title: "Claude-Guthaben leer",
    alertAfter: 1,
    quietMinutes: 180,
    hint: "Anthropic lehnt ab, weil das Guthaben aufgebraucht ist. Toni und der Runden-Bauer antworten nicht, Steiner Studio ist ebenfalls betroffen (gleiches Konto). In der Anthropic Console unter Billing nachsehen; das Aktionsguthaben kommt monatlich neu.",
  },
  ai_ip_cap_hit: {
    area: "ai",
    severity: "warn",
    title: "KI-Tageslimit einer Adresse ausgeschöpft",
    // Denial of Wallet: Wer unser Claude-Kontingent verbrennen will, läuft genau hier
    // gegen die Wand. Einzelne Treffer sind ein neugieriger Mensch, viele sind ein Skript.
    alertAfter: 10,
    quietMinutes: 180,
    hint: "Jemand fährt den KI-Chat automatisiert. Die Obergrenze hält und schützt die Rechnung. Bei Dauerbeschuss IP_GUEST_CAP senken.",
  },

  // ── Admin: die Nachvollziehbarkeit unserer eigenen Eingriffe ──────────────────────
  admin_action: {
    area: "admin",
    severity: "info",
    title: "Admin-Aktion",
    // Nie eine Mail — das sind wir selbst. Aber im Logbuch, weil OWASP A09 genau das
    // verlangt: Wer hat wann was über die Admin-Oberfläche geändert? Ohne diese Spur lässt
    // sich nach einem Zwischenfall nicht sagen, ob eine Änderung von uns kam.
    alertAfter: 0,
    quietMinutes: 0,
    hint: "Nur zur Nachvollziehbarkeit. Kein Handlungsbedarf.",
  },
  admin_action_failed: {
    area: "admin",
    severity: "error",
    title: "Admin-Aktion fehlgeschlagen",
    alertAfter: 3,
    quietMinutes: 60,
    hint: "Eine Änderung im Admin ist nicht durchgegangen. Meldung unten lesen und noch einmal versuchen.",
  },

  // ── Cron: die Läufe, die niemand sieht ────────────────────────────────────────────
  cron_failed: {
    area: "cron",
    severity: "error",
    title: "Hintergrund-Lauf fehlgeschlagen",
    alertAfter: 1,
    quietMinutes: 360,
    hint: "In Vercel unter Logs den Lauf ansehen. Ein Ausfall holt der nächste Lauf meist auf.",
  },
  cron_missing: {
    area: "cron",
    severity: "critical",
    title: "Hintergrund-Lauf bleibt aus",
    // Der Totmannschalter. Kritisch, weil am Aufräum-Cron die Löschfristen aus der
    // Datenschutzerklärung hängen: Läuft er nicht, sagt die Erklärung etwas Falsches zu
    // (Art. 13 DSGVO), und niemand würde es merken.
    //
    // Der Hinweis nennt BEIDE Ursachen, weil der Alarm sie nicht unterscheiden kann: Er
    // sieht nur, dass das Lebenszeichen fehlt. Im November 2026 schickte er zwei Wochen
    // lang „CRON_SECRET prüfen", dabei lief die Event-Recherche an, brauchte aber länger als
    // Vercels 300 s und wurde vor dem Stempel abgebrochen. Das Unterscheidungsmerkmal: Ist
    // das Secret falsch, fallen ALLE Crons aus und im Logbuch steht cron_unauthorized.
    alertAfter: 1,
    quietMinutes: 720,
    hint: "Laufen die anderen Hintergrund-Jobs, wurde dieser meist nach 300 s abgebrochen: In Vercel unter Logs nach „Task timed out“ suchen. Fallen alle aus, unter Settings -> Cron Jobs prüfen, ob der Job aktiv ist und CRON_SECRET dort und in den Umgebungsvariablen gleich ist.",
  },
  cron_unauthorized: {
    area: "cron",
    severity: "warn",
    title: "Fremder Zugriff auf einen Cron-Endpunkt",
    alertAfter: 5,
    quietMinutes: 120,
    hint: "Jemand klopft an /api/cron/* ohne gültiges Secret. Der Riegel hält. Nur handeln, wenn es massenhaft kommt.",
  },

  // ── Mail: die Zustellbarkeit selbst ───────────────────────────────────────────────
  mail_send_failed: {
    area: "mail",
    severity: "error",
    title: "E-Mail konnte nicht zugestellt werden",
    alertAfter: 2,
    quietMinutes: 60,
    hint: "Resend-Dashboard prüfen: Kontingent aufgebraucht, Domain nicht mehr verifiziert oder Key abgelaufen.",
  },
  mail_channel_down: {
    area: "mail",
    severity: "critical",
    title: "Mailversand ist blockiert",
    // ═══════════════════════════════════════════════════════════════════════════════
    //  DER EINZIGE AUSFALL, DEN DAS MELDEWESEN NICHT MELDEN KANN
    // ═══════════════════════════════════════════════════════════════════════════════
    //
    // Am 19.09.2026 um 09:58 hat Resend unseren Schlüssel zum ersten Mal abgewiesen
    // (401, "API key is invalid"). Was danach passierte, ist die ganze Begründung für
    // diesen Eintrag: Vier Anmeldelinks gingen nicht raus, die Montags-Erinnerung über
    // elf wartende Events auch nicht, und VIER KRITISCHE ALARME (login_mail_failed)
    // liefen ins Leere, weil der Alarmweg genau der Weg ist, der kaputt war. Im Logbuch
    // standen fünf graue "E-Mail konnte nicht zugestellt werden" zwischen vierzig
    // CSP-Zeilen. Gemerkt hat es Anton erst zwei Tage später, weil eine Mail AUSBLIEB,
    // die er erwartet hat.
    //
    // Unterschied zu mail_send_failed: Dort ist EIN Versand gescheitert (falsche
    // Adresse, einmal 5xx). Hier ist der KANAL zu, und das heisst: kein Anmeldelink,
    // keine Kaufbestätigung, kein Alarm, bis jemand etwas tut.
    //
    // alertAfter: 0, weil eine Alarm-Mail über einen kaputten Mailversand das Papier
    // nicht wert ist, auf dem sie nicht ankommt. Die Meldung geht stattdessen über den
    // zweiten Kanal, den es schon gibt: das Banner im Admin (components/admin/
    // MailChannelBanner.tsx) steht auf JEDER Admin-Seite, nicht nur im Logbuch.
    alertAfter: 0,
    quietMinutes: 720,
    hint: "Kein Anmeldelink, keine Kaufbestätigung und kein Alarm kommt an, solange das anliegt. In Resend einen neuen API-Key anlegen, ihn in Vercel als RESEND_KEY eintragen (alle Umgebungen) und neu deployen. Steht der Schlüssel auch in Supabase unter Auth als SMTP-Passwort, dort mit tauschen, sonst bleibt der Notausgang für Anmeldelinks zu. Danach auf der Systemseite einmal „Testalarm schicken\" drücken.",
  },

  // ── Medien ────────────────────────────────────────────────────────────────────────
  upload_failed: {
    area: "media",
    severity: "warn",
    title: "Upload fehlgeschlagen",
    alertAfter: 3,
    quietMinutes: 120,
    hint: "Storage-Kontingent in Supabase prüfen. Betrifft nur den Admin-Upload, nicht die Seite.",
  },
  intro_export_failed: {
    area: "media",
    severity: "warn",
    title: "Clean-Export eines Intros fehlgeschlagen",
    // Bewusst NICHT alertAfter 1, obwohl der Fehlschlag sofort interessiert: Wer den Export
    // angefordert hat, bekommt bereits eine eigene Mail mit Grund und Protokoll-Link
    // (lib/intro-export-mail.ts). Diese Zeile ist die Aufzeichnung, nicht die Nachricht.
    // Eine Alarm-Mail obendrauf wäre dieselbe Information ein zweites Mal.
    alertAfter: 5,
    quietMinutes: 180,
    hint: "Der Anforderer hat den Grund schon per Mail. Häuft es sich, ist es meist Mapbox (fehlende Kacheln) oder das Zeitlimit des Runners.",
  },
  intro_export_unauthorized: {
    area: "media",
    severity: "warn",
    title: "Fremder Zugriff auf den Export-Rückkanal",
    alertAfter: 5,
    quietMinutes: 120,
    hint: "Jemand klopft ohne gültiges RENDER_SECRET an /api/intro-export/ready. Der Riegel hält. Nur handeln, wenn es massenhaft kommt.",
  },

  // ── Daten: Fristen und Aufräumen ──────────────────────────────────────────────────
  retention_failed: {
    area: "data",
    severity: "critical",
    title: "Löschfristen nicht eingehalten",
    // Kritisch aus Rechtsgründen, nicht aus technischen: Die Datenschutzerklärung nennt
    // konkrete Fristen (2 Tage Salt, 90 Tage KI-Zähler). Werden die nicht eingehalten,
    // steht dort eine falsche Angabe (siehe lib/data-retention.ts).
    alertAfter: 1,
    quietMinutes: 720,
    hint: "Das Aufräumen ist nicht durchgelaufen. Wenn das mehrere Tage anhält, stimmen die Fristen in der Datenschutzerklärung nicht mehr. Meldung unten prüfen.",
  },

  // ── Sicherheit: Muster, die von aussen kommen ─────────────────────────────────────
  abuse_blocked: {
    area: "security",
    severity: "info",
    title: "Missbrauchs-Bremse hat gegriffen",
    alertAfter: 100,
    quietMinutes: 60,
    hint: "Eine Obergrenze hat gehalten. Nur bei massenhaftem Auftreten interessant.",
  },
  suspicious_request: {
    area: "security",
    severity: "warn",
    title: "Schreibzugriff von einer fremden Seite",
    // ═══════════════════════════════════════════════════════════════════════════════
    //  WARUM DIESES SIGNAL UND NICHT DAS NAHELIEGENDE
    // ═══════════════════════════════════════════════════════════════════════════════
    //
    // Der erste Gedanke war, 404-Scanner mitzuschreiben (/wp-login.php, /.env,
    // /.git/config). Dagegen sprechen zwei Dinge, und das zweite ist das entscheidende:
    //
    //   1. SIGNALWERT. Das bekommt JEDE Seite im Netz, rund um die Uhr, seit es das Netz
    //      gibt. Eine Meldung, die immer da ist, sagt nichts.
    //   2. TECHNISCH TEUER UND WACKLIG. Diese Pfade tragen einen Punkt und fallen deshalb
    //      aus dem Middleware-Matcher (proxy.ts). Sie einzufangen hiesse, Anfragen durch die
    //      Middleware zu schicken, die heute gar nicht erst hineinlaufen — und dort gibt es
    //      weder `node:crypto` noch den Service-Client, weil die Edge-Laufzeit beides nicht
    //      kennt. Man baute also eine zweite, andersartige Meldekette für das schwächste
    //      aller Signale.
    //
    // Was HIER gemeldet wird, ist stattdessen das, was wir ohnehin schon prüfen und was
    // wirklich etwas heisst: Ein POST auf unsere Schreib-Endpunkte, dessen `Origin` nicht
    // unsere Seite ist. Ein Browser setzt diesen Kopf selbst und lässt ihn nicht fälschen.
    // Wer dort auftaucht, hat entweder ein Skript gebaut oder unsere Seite in eine fremde
    // eingebettet. Beides ist Absicht, und Absicht ist das, was man sehen will.
    alertAfter: 30,
    quietMinutes: 120,
    hint: "Jemand schickt Daten von einer fremden Seite aus an unsere Endpunkte. Der Same-Origin-Riegel hält. Nur bei anhaltenden Wellen genauer hinsehen.",
  },
  csp_violation: {
    area: "security",
    severity: "warn",
    title: "Inhalts-Richtlinie hat etwas blockiert",
    // ═══════════════════════════════════════════════════════════════════════════════
    //  WARUM WARN UND NICHT INFO — dieses Signal zeigt in ZWEI Richtungen
    // ═══════════════════════════════════════════════════════════════════════════════
    //
    // Seit dem 11.08.2026 ist die CSP scharf (next.config.ts): Was nicht in der Liste
    // steht, lädt der Browser nicht. Eine Meldung hier heisst also entweder
    //
    //   a) UNSERE Liste hat eine Lücke — dann ist gerade ein Stück der App bei echten
    //      Besuchern kaputt, und zwar still: Der Server sieht davon nichts, weil die
    //      Anfrage den Browser nie verlässt. Genau dieser Fall ist der Grund, warum es
    //      die Meldestelle überhaupt gibt.
    //   b) Die Richtlinie hat GEHALTEN und etwas Fremdes abgewehrt.
    //
    // ═══════════════════════════════════════════════════════════════════════════════
    //  DIESE ART MAILT NIE (alertAfter: 0). Zwei Anläufe waren nötig, hier stehen beide.
    // ═══════════════════════════════════════════════════════════════════════════════
    //
    // Am 11.08.2026, Stunden nach dem Umstellen auf scharf, kamen zwei Alarmmails über
    // `cdn.honey.io` — die Honey-Shopping-Erweiterung in Antons eigenem Browser. Sie lädt
    // ihre Bilder und Styles per https nach und geht deshalb durch den Schema-Filter der
    // Route (der fängt nur `chrome-extension:` und Verwandte).
    //
    // ERSTER ANLAUF, richtig aber nicht ausreichend: Die Route zählt jede Person je
    // Fingerabdruck nur EINMAL pro Ruhefenster (siehe api/ops/csp-report). `imFenster`
    // bedeutet seither „so viele VERSCHIEDENE Besucher" statt „so oft". Antons ein Rechner
    // ergibt damit eine Zeile statt fünf. Das bleibt so, es ist die ehrlichere Zahl.
    //
    // WARUM DAS NICHT REICHT: Honey hat Millionen Nutzer. Sobald echter Verkehr da ist,
    // bringen fünf verschiedene Besucher mit derselben Erweiterung die Schwelle wieder ins
    // Rutschen — seltener, aber genauso falsch. Und eine Liste bekannter
    // Erweiterungs-CDNs zu pflegen ist aussichtslos, es kommen ständig neue dazu.
    //
    // WARUM NICHT EINFACH DIE SCHWELLE HOCH: Weil der Unterschied nicht in der Menge
    // liegt. Das hier ist die EINZIGE Ereignis-Art, deren Meldungen mehrheitlich von
    // Software erzeugt werden, die uns nicht gehört, auf Geräten, die uns nicht gehören.
    // Eine Zahl, die fremde Erweiterungen zuverlässig aussperrt UND eine echte Lücke
    // zuverlässig durchlässt, gibt es nicht.
    //
    // ALSO: nur Logbuch, nie Mail. Was dadurch NICHT verloren geht — jeder Verstoß steht
    // weiterhin vollständig in der Chronik, und das war der eigentliche Zweck: Ohne die
    // Route wüssten wir von einer Lücke gar nichts, weil eine blockierte Anfrage den
    // Browser nie verlässt. Was eine echte Lücke stattdessen verrät: Sie trifft ALLE
    // Besucher, also fällt das kaputte Stück App sofort auf (und meldet sich meist
    // ohnehin als `client_error`). Nach einem Deploy, der eine neue fremde Quelle
    // dazunimmt, gehört ein Blick ins Logbuch — so steht es in docs/34 §C3.
    alertAfter: 0,
    quietMinutes: 180,
    hint: "Nur Logbuch, diese Art verschickt keine Mail. Unten steht Direktive und blockierte Herkunft. Kennst du die Herkunft nicht (honey.io, grammarly und ähnliche), war es eine Browser-Erweiterung eines Besuchers — die Richtlinie hat getan, was sie soll, nichts zu tun. Ist es eine von UNS genutzte Quelle (mapbox, supabase, cloudflare, blob), fehlt sie in der CSP in next.config.ts, und dann ist dieser Teil der App für alle kaputt. „Im Zeitfenster\" zählt verschiedene Besucher: eine hohe Zahl heisst „trifft alle\" und damit uns.",
  },
  routing_failed: {
    area: "app",
    severity: "error",
    title: "Routendienst antwortet nicht",
    // Einzelne Ausfälle (Neustart des Geo-Servers, ein Netzaussetzer) sind normal. Ein
    // Muster ist es, wenn drei in einer Stunde fehlschlagen.
    alertAfter: 3,
    quietMinutes: 60,
    hint: "Der eigene Routendienst (BRouter auf dem Geo-Server) liefert keine Route. Die Gruppe nennt den Code: auth = Token abgelehnt (ROUTING_TOKEN in Vercel und im Caddy vergleichen); timeout oder unreachable = Geo-Server oder Caddy prüfen (docker compose ps); bad-response = BRouter-Version oder Antwort kaputt. Solange das anhält, rechnet der Runden-Editor nicht, die App bekommt kein Offline-Paket und kein Umrouten, und die Navigation im Web (Rad und zu Fuß) zeigt \"Navigation gerade nicht verfügbar\" bzw. bleibt auf der alten Linie.",
  },
  routing_no_route: {
    area: "app",
    severity: "info",
    title: "Routendienst: kein Weg",
    // Normal: ein Punkt neben dem Weg, ausserhalb der Wegdaten. Nur im Logbuch, damit ein
    // ploetzlicher Anstieg auffaellt (Wegdaten oder Profil auf dem Geo-Server weg).
    alertAfter: 0,
    quietMinutes: 1440,
    hint: "Der Routendienst fand zwischen den Punkten keinen Weg. Einzelne sind normal. Viele auf einmal heissen: Wegdaten oder Profil auf dem Geo-Server prüfen (E10_N45, trekking.brf, hiking-mountain.brf).",
  },
  push_send_failed: {
    area: "app",
    severity: "error",
    title: "Mitteilungen: Apple lehnt ab",
    // Ungültige Gerätekennungen sind normal (App gelöscht) und kommen hier NICHT an, die schaltet
    // der Versand still ab. Hier landen nur Ablehnungen, die an UNS liegen.
    alertAfter: 1,
    quietMinutes: 360,
    hint: "Apple hat Mitteilungen abgelehnt. Grund steht unten: InvalidProviderToken / BadCertificate = APNS_KEY_ID, APNS_TEAM_ID oder APNS_PRIVATE_KEY in Vercel prüfen (Schlüssel bei developer.apple.com › Keys mit Push aktiviert?). TopicDisallowed / BadTopic = APNS_TOPIC muss die Bundle-ID der App sein. PayloadTooLarge = Text zu lang, Fehler im Code.",
  },
  push_news_failed: {
    area: "app",
    severity: "error",
    title: "Neuigkeit: Verteilen ging nicht",
    alertAfter: 1,
    quietMinutes: 60,
    hint: "push_news_fanout ist gescheitert (Admin-Knopf „Senden“ oder Zeitplan). Die Wetter-Tipps laufen weiter. Fehler unten lesen; meist fehlt Migration 0080 oder eine Neuigkeit hat kaputte Texte (Admin › Mitteilungen › Neuigkeiten).",
  },
  push_expired: {
    area: "app",
    severity: "error",
    title: "Mitteilungen verfallen",
    alertAfter: 1,
    quietMinutes: 1440,
    hint: "Mitteilungen waren geplant, gingen aber nicht rechtzeitig hinaus (höchstens zwei Stunden nach der Sendezeit). Kam gleichzeitig „Mitteilungen: Apple lehnt ab“ oder „Wichtige Einstellung fehlt“, dann ist das die Ursache. Sonst den Fahrplan ansehen: Supabase › Integrations › Cron › salzguide-push › History (Migration 0093).",
  },
  push_plan_missing: {
    area: "app",
    severity: "error",
    title: "Mitteilungen: Planung ausgeblieben",
    alertAfter: 1,
    quietMinutes: 600,
    hint: "Zehn Minuten vor der Sendezeit war in dieser Tageshälfte noch keine Planung gelaufen. Fahrplan ansehen: Supabase › Integrations › Cron › salzguide-push › History (Migration 0093). Von Hand nachholen: GitHub › Actions › „Push notifications (manual)“ › push-plan.",
  },
  push_weather_missing: {
    area: "app",
    severity: "warn",
    title: "Mitteilungen: kein Wetter",
    // Kommt nur, wenn alle Planungsläufe einer Tageshälfte ohne Vorhersage blieben (lib/push/schedule-watch.ts).
    alertAfter: 1,
    quietMinutes: 1440,
    hint: "GeoSphere Austria hat keine Vorhersage geliefert, darum wurde nichts geplant. Meist eine Störung dort, die von selbst vergeht. Erst wenn die Meldung zwei Tage hintereinander kommt, prüfen: https://dataset.api.hub.geosphere.at/v1/timeseries/forecast/nwp-v2-1h-1km/metadata erreichbar? Grenzen 5 je Sekunde, 240 je Stunde.",
  },
  config_missing: {
    area: "security",
    severity: "critical",
    title: "Wichtige Einstellung fehlt",
    alertAfter: 1,
    quietMinutes: 1440,
    hint: "Eine Umgebungsvariable fehlt in Vercel, und der zugehörige Schutz ist damit aus. Unten steht welche.",
  },
} as const satisfies Record<string, OpsPolicy>;

/** Alle bekannten Ereignis-Arten. Meldestellen können nur diese Schlüssel nennen. */
export type OpsKind = keyof typeof OPS_EVENTS;

export const OPS_KINDS = Object.keys(OPS_EVENTS) as OpsKind[];

/**
 * Welche Art eine fehlende Karte bekommt. Desktop meldet nur ins Logbuch, alles andere
 * zählt für die Mail (Begründung bei client_webgl). `device` aus classifyDevice().
 */
export function webglOpsKind(device: string): "client_webgl" | "client_webgl_desktop" {
  return device === "desktop" ? "client_webgl_desktop" : "client_webgl";
}

/**
 * Fehlt dem Browser der lesbare Daten-Strom (`response.body.getReader`)? Chrome meldet
 * „Cannot read properties of undefined (reading 'getReader')“, Safari „undefined is not an
 * object (evaluating '….getReader')“. Nur wenn getReader auf undefined/null trifft, nicht
 * bei jeder Meldung, in der das Wort vorkommt.
 */
export function isStreamReaderMissing(message: string): boolean {
  return /getReader/.test(message) && /undefined|null/i.test(message);
}

/**
 * Welche Art ein fehlender Daten-Strom bekommt. Desktop nur Logbuch (Begründung bei
 * client_stream_desktop), alles andere bleibt ein normaler Browser-Fehler mit Mail.
 */
export function streamOpsKind(device: string): "client_stream_desktop" | "client_error" {
  return device === "desktop" ? "client_stream_desktop" : "client_error";
}

/**
 * Die Regel zu einer Art. Nimmt auch einen unbekannten String, weil die Admin-Ansicht
 * alte Zeilen aus der Datenbank rendert — auch solche, deren Art es im Code nicht mehr gibt.
 */
export function opsPolicy(kind: string): OpsPolicy {
  return (
    (OPS_EVENTS as Record<string, OpsPolicy>)[kind] ?? {
      area: "app",
      severity: "warn",
      title: kind,
      alertAfter: 0,
      quietMinutes: 60,
      hint: "Unbekannte Ereignis-Art (vermutlich aus einer älteren Version).",
    }
  );
}

/**
 * Sieht diese Browser-Meldung nach einem gescheiterten Chunk-Nachladen aus?
 *
 * Reine Funktion, bewusst HIER: Browser (ops-client.ts entscheidet über den einmaligen
 * Neu-Lade-Versuch) und Server (client-error-Route wählt den Katalog-Eintrag) müssen
 * dieselbe Frage gleich beantworten, und diese Datei ist die einzige, die beide Seiten
 * importieren dürfen. Die Muster decken Turbopacks BEIDE Deploy-Versatz-Würfe ab
 * („Failed to load chunk … from module …" aus dem Chunk-Lader und „… but the module
 * factory is not available …" aus instantiateModule, wenn der Chunk zwar lädt, aber
 * zum alten Graphen gehört), dazu das alte webpack-Wording und die Browser-
 * Formulierungen für dynamische import()-Fehler. Bewusst NICHT das nackte
 * „Failed to fetch": zu allgemein, das würde bei jedem Netz-Schluckauf neu laden.
 */
const CHUNK_LOAD_PATTERNS = [
  /failed to load chunk/i,
  /module factory is not available/i,
  /chunkloaderror/i,
  /loading chunk \S+ failed/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /failed to fetch dynamically imported module/i,
];
export function isChunkLoadError(message: string): boolean {
  return CHUNK_LOAD_PATTERNS.some((re) => re.test(message));
}

/**
 * Sieht diese Browser-Meldung nach fehlendem WebGL aus?
 *
 * Gleiche Arbeitsteilung wie beim Chunk-Erkenner: Der Browser (tryCreateMap in
 * MapUnavailable.tsx) entscheidet damit, ob er den Karten-Hinweis zeigt statt den
 * Fehler weiterzuwerfen, der Server (client-error-Route) wählt damit den leisen
 * Katalog-Eintrag — auch für Meldungen aus Builds von VOR dem Abfangen.
 * „Failed to initialize WebGL." ist Mapbox' Wortlaut; das breitere Muster fängt
 * auch die Kontext-Varianten der Browser („Error creating WebGL context").
 *
 * „UBO size 16384 exceeds device limit 0" ist dieselbe Geräte-Wirklichkeit ohne das Wort
 * WebGL: Mapbox braucht Uniform-Puffer, ein Renderer ohne echte Grafik meldet 0 davon.
 * Nachgemessen am 01.12.2026: seit Oktober drei Läufe, alle desktop, je 3 bis 11 Meldungen
 * in einer Sekunde, am 01.12. /de und /en desselben Spots in derselben Sekunde. Maschinen,
 * kein Besucher; bisher liefen sie als client_error mit Mail.
 */
export function isWebglInitError(message: string): boolean {
  if (/\bUBO size \d+ exceeds device limit\b/i.test(message)) return true;
  return /webgl/i.test(message) && /initiali[sz]|creat|unsupported|not supported/i.test(message);
}

/** Rangfolge der Stufen. Für „ab error aufwärts" in Filtern und Zusammenfassungen. */
export const SEVERITY_RANK: Record<OpsSeverity, number> = {
  info: 0,
  warn: 1,
  error: 2,
  critical: 3,
};

/** Farbe und Wort je Stufe. Eine Quelle für Admin-Liste und Alarm-Mail. */
export const SEVERITY_LOOK: Record<OpsSeverity, { label: string; hex: string }> = {
  // Warmes Grau statt Blau: Die App kennt kein Blau, und „info" soll nicht wie ein
  // Hinweisdialog aussehen.
  info: { label: "Notiz", hex: "#6C5B57" },
  warn: { label: "Auffällig", hex: "#b8791f" },
  error: { label: "Fehler", hex: "#cc2924" },
  // Das Rot der Marke ist schon für „Fehler" vergeben. Kritisch bekommt ein dunkleres,
  // damit die Stufen auch nebeneinander unterscheidbar bleiben.
  critical: { label: "Kritisch", hex: "#8c1a16" },
};

// ───────────────────────────────────────────────────────────────────────────────────────
//  Der Totmannschalter: welche Jobs es gibt und wann sie als überfällig gelten
// ───────────────────────────────────────────────────────────────────────────────────────
//
// Die Fristen sind grosszügig gegenüber dem Fahrplan aus vercel.json: Der tägliche Lauf
// darf einen Tag ausfallen, der wöchentliche zehn Tage. Sonst meldet sich ein Alarm bei
// jeder kleinen Verzögerung — und ein Alarm, der oft grundlos kommt, wird weggeklickt,
// gerade dann, wenn er einmal stimmt.

export type OpsJob = {
  /** Schlüssel in ops_heartbeats. */
  job: string;
  /** Wie er in der Ansicht heisst. */
  label: string;
  /** Fahrplan im Klartext (aus vercel.json). */
  schedule: string;
  /** Ab wie vielen Stunden ohne Lauf gilt er als überfällig? */
  overdueHours: number;
};

export const OPS_JOBS: readonly OpsJob[] = [
  {
    job: "cleanup",
    label: "Tägliches Aufräumen",
    // UTC dazugesagt, weil Vercel Cron-Pläne in UTC fährt: 03:30 UTC ist bei uns 05:30 im
    // Sommer und 04:30 im Winter. Ohne den Zusatz sucht man einen 03:30-Lauf, den es zu
    // dieser Uhrzeit nie gab (so geschehen bei der Fehlersuche am 28.07.2026).
    schedule: "täglich 03:30 UTC",
    // 36 statt 24 Stunden: Vercel schiebt Cron-Läufe um bis zu eine Stunde, und ein
    // einzelner verpasster Lauf ist noch kein Problem. Zwei aufeinanderfolgende schon.
    overdueHours: 36,
  },
  {
    job: "events",
    label: "Wöchentliche Event-Recherche",
    schedule: "montags 05:00 UTC",
    overdueHours: 24 * 10,
  },
  {
    job: "apple-secret",
    label: "Apple-Secret erneuern (Web-Login)",
    schedule: "monatlich am 1., 04:00 UTC",
    // Das Secret gilt 180 Tage. 45 Tage ohne Lauf = ein Lauf verpasst, noch ~135 Tage Puffer.
    overdueHours: 24 * 45,
  },
  {
    job: "push-plan",
    label: "Mitteilungen planen",
    // Fahrplan in der Datenbank (Migration 0093, pg_cron), nicht in vercel.json: Vercels Gratis-Tarif erlaubt nur
    // einen Lauf am Tag. Dreimal je Tageshälfte, weil der nächste nachholt, was am Wetter scheiterte (wiederholbar).
    // 14 Stunden: Über Nacht liegen rund 13 zwischen zwei Läufen. Ein ausgefallener Abend schlägt hier an, ein
    // ausgefallener Vormittag nicht; den meldet der Versand (lib/push/schedule-watch.ts).
    schedule: "täglich 07:10, 07:40, 08:10 und 17:10, 17:40, 18:10 Wiener Zeit (Supabase)",
    overdueHours: 14,
  },
  {
    job: "push-send",
    label: "Mitteilungen versenden",
    schedule: "alle 10 Minuten von 8:00 bis 20:50 Wiener Zeit (Supabase)",
    overdueHours: 14,
  },
] as const;
