# 43 Neuigkeiten als Mitteilung (Stufe 2 der Mitteilungen)

Stand 10.12.2026, Entscheidungen Anton im Chat. Stufe 1 (Wetter- und Reise-Tipps, Testknopf) steht in
lib/push/* und im App-Repo doku/MITTEILUNGEN.md.

## Ziel

Anton oder Simon kündigen im Admin etwas an (Event am Wochenende, neue Audio-Tour, Gewinnspiel), so einfach wie
möglich: Anlass als freien Text eintippen, die KI schlägt eine kurze deutsche Mitteilung im SalzGuide-Stil vor, nach
dem OK wird sie in alle App-Sprachen übersetzt, dann geht sie sofort oder zur gewählten Zeit hinaus. Sie darf nie
nerven: Wer abschaltet, verliert auch die Wetter-Tipps.

## Entscheidungen (Anton, 10.12.2026)

| Frage | Entscheidung |
|---|---|
| Wann bauen | Jetzt. Senden geht nur an Geräte mit App 1.4 und eingeschaltetem Schalter |
| Zustimmung | Eigener Schalter „Neuigkeiten“ in Profil › Mitteilungen, Standard aus, plus EINE kurze Frage nach dem Erlauben der Mitteilungen |
| Häufigkeit | Höchstens eine Neuigkeit je Gerät in 14 Tagen, hart im Server (auch wenn wir öfter senden) |
| Ziel beim Tippen | Optional ein Event oder ein freier Spot, sonst öffnet sich nur die App |
| Zielgruppe | Alle · Gäste gerade hier (Reisetage laufen) · Salzburger |

## Apple

- Richtlinie 4.5.4: Mitteilungen mit Werbung oder Ankündigungen nur mit ausdrücklicher Zustimmung in der App, mit Text,
  der sagt, worum es geht, und einer Möglichkeit zum Abschalten in der App. Deshalb Schalter Standard aus, Frage mit
  klarem Text („Events und neue Touren, höchstens zweimal im Monat“), Abschalten in Profil › Mitteilungen.
- Nie Time Sensitive, keine kritischen Hinweise. Ton ja (interruption-level active), wie die Wetter-Tipps.
- Prüfer-Notiz für 1.4: wo der Schalter ist, dass er aus ist, wie oft höchstens.

## Ablauf im Admin (Admin › Mitteilungen › „Neuigkeit“)

1. **Worum geht's?** Freier Text, Deutsch, gern schlampig. Dazu optional: Event oder Spot (nur freie Spots, Pro-Spots
   wären für Gratis-Nutzer gesperrt), Zielgruppe, Zeitpunkt (sofort oder Tag + Uhrzeit, nur 9 bis 20 Uhr).
2. **Vorschlag** (KI-Knopf mit AiSparkle): Titel und Text auf Deutsch, als Sperrbildschirm-Vorschau. Beide Felder
   bleiben änderbar, Zähler zeigt die Länge. Neu vorschlagen jederzeit.
3. **Übersetzen**: nach dem OK in einem Schritt in alle App-Sprachen. Die Liste steht offen da, jede Sprache ist
   änderbar. Gesendet wird nur, wenn JEDE Sprache einen eigenen, passenden Text hat (`checkNewsTexts` in
   lib/push/news-config.ts, gleich im Admin und am Server): nicht leer, nicht zu breit, keine Zeilenumbrüche oder
   Auszeichnung, nicht mehr Deutsch, Chinesisch/Koreanisch in ihrer Schrift. Was nicht passt, steht rot da;
   „Fehlende übersetzen“ holt nur diese Sprachen neu, oder man trägt sie selbst ein. Übersetzte Titel, die am
   Sperrbildschirm gekürzt würden (Breite über 36), sind gelb markiert.
4. **Test an meine Geräte**: wie der Testknopf, mit diesem Text.
5. **Planen bzw. Jetzt senden**: Rückfrage mit der Zahl („An 214 Geräte senden?“, davon wie viele die 14-Tage-Pause
   oder heute schon eine Mitteilung ausschließt). Die Rückfrage gilt nur für genau den gezeigten Stand (jede Änderung
   nimmt sie zurück) und höchstens 10 Minuten. Der Text muss am Tag seiner Übersetzung hinausgehen („heute“,
   „morgen“ im Text), sonst lehnt der Server ab. Geplante Neuigkeiten lassen sich bis zum Versand absagen.
   Danach ist der Text eingefroren.

Die Liste darunter zeigt geplante und gesendete Neuigkeiten mit „gesendet · geöffnet“.

## Server

- **Migration 0080_push_news.sql**
  - Tabelle `push_news`: id, created_by, status (scheduled, sent, canceled; „sent“ heisst verteilt), audience (all, guests,
    locals), send_at, spot_id, event_id, source_text, texts jsonb (Sprache → {title, body}), Zähler, Zeitstempel.
    RLS an, keine Policy: nur der Service-Schlüssel (Admin-Aktionen, Versand).
  - `push_devices.wants_news boolean not null default false`. `push_register_device` bekommt `p_wants_news`
    (Standard false, alte App-Fassungen melden nichts und bleiben aus). Alte Signatur ersetzen, nicht überladen.
  - `push_messages.kind` erlaubt zusätzlich `news`, neue Spalte `news_id` (Verweis auf push_news).
  - SQL-Funktion `push_news_fanout(id)`: legt in EINER Anweisung je passendem Gerät eine Zeile in push_messages an
    (Titel und Text immer aus derselben Sprache: Gerätesprache, sonst Englisch, sonst Deutsch; der Rückfall ist nur
    die zweite Sicherung, die Admin-Aktion verlangt jede Sprache). Ausgeschlossen: wants_news aus, abgeschaltet,
    Selbstbremse (3 ungeöffnet), schon eine Neuigkeit in den letzten 14 Tagen, Zielgruppe passt nicht. Heute schon
    eine Mitteilung: `on conflict do nothing` auf (device_id, local_date), die eine-pro-Tag-Regel bleibt hart.
- **Versand** über dieselbe Warteschlange und denselben push-send wie die Wetter-Tipps (Ruhezeit, Ablauf, Abschalten
  abgelehnter Geräte gelten unverändert).
  - „Jetzt senden“: Admin-Aktion verteilt und startet den Versand gleich selbst (hängt nicht am Zeitplan).
  - Geplant: push-send verteilt fällige Neuigkeiten zuerst. Status-Wechsel `scheduled → sending` nur per
    `update … where status = 'scheduled'`: ein Doppelklick oder zwei Läufe verteilen nie zweimal.
  - Geplante Neuigkeiten brauchen einen verlässlichen Zeitplan. Der GitHub-Zeitplan lief nur rund viermal am Tag
    und Stunden zu spät, bis 29.12.2026 verfielen darum alle geplanten Mitteilungen. Seit Migration 0093 läuft er in
    der Datenbank (pg_cron, alle 10 Minuten von 8 bis 21 Uhr). „Später“ bleibt vorerst aus
    (`NEWS_SCHEDULING_READY` in `lib/push/news-config.ts`, Oberfläche und Server). Vor dem Einschalten: Der neue
    Zeitplan hat sich live bewährt, überfällige Neuigkeiten per logOps melden, und die Eingabe im Admin als Wiener Zeit lesen (heute nimmt `datetime-local` die Zeitzone des Browsers).
  - Scheitert das Verteilen bei „Sofort“, wird die Neuigkeit abgesagt (nichts geht später still hinaus). Im Lauf
    von push-send wird ein Fehler nur gemeldet (`push_news_failed`), die Wetter-Tipps gehen weiter.
  - Probebetrieb (PUSH_MODE nicht live): Zeilen als `dry`, die zählen nicht zur 14-Tage-Pause, der Admin sieht
    „Probebetrieb: nichts verschickt“.
  - Ein Event wird beim Verteilen neu geprüft (veröffentlicht, nicht über 12 h vorbei), sonst öffnet die App nur sich.
  - Die Wetter-Planung sieht Neuigkeiten in push_messages und plant für diesen Tag nichts mehr (gleiche Regel).
- **Ablauf bei Apple**: 2 h ab dem Verteilen (`created_at` der Zeile, nie `send_after`, das Wiederholungen
  verschieben), nie nach 21 Uhr.
- **Payload** (Vertrag mit der App): `aps.thread-id = "news"`, `sg = { m: <message id>, k: "news", id: <spot id>
  | null, s: <slug> | null, img: null }`, mit Event zusätzlich oben `sgEvent: <event id>` (wie die Event-Erinnerungen).
- **Admin-Aktionen**: jede mit requireAdmin als erster Zeile, Protokoll per logAdminAction, Eingaben geprüft
  (Längen, Zeitfenster, Spot frei und veröffentlicht, Event veröffentlicht und nicht vorbei).

## KI

- Vorschlag: eigener kurzer Prompt aus BRAND_VOICE (Kumpel-Ton, nichts erfinden, keine Floskeln), Titel höchstens
  ~32 Zeichen, Text höchstens ~110 Zeichen, eine Botschaft, Rückgabe per Tool, danach stripEmDash. Nur Fakten aus dem
  freien Text und dem gewählten Event oder Spot.
- Übersetzung: ein Aufruf für alle Sprachen, Sonnet 5.5 mit Glossar (cs/hu/pl/sk-Kanon, „Dom“ = Kathedrale,
  durchgehend duzen). Vergleich 10.12.2026 an fünf Mitteilungen: Sonnet 4.6 machte Grammatikfehler (cs/sk) und liess
  „Dom“ stehen, 5.5 nicht. Länge als Breite (Chinesisch, Koreanisch, Emoji doppelt): Titel höchstens 50, Text 150.
  Abgeschnittene KI-Antworten (max_tokens) gelten als gescheitert.
- EU AI Act: Admin-Werkzeug mit redaktioneller Prüfung (docs/39 §2 und §4). Ein Mensch gibt jede Fassung frei.

## App (salzguide-ios, Version 1.4)

- `PushPrefs.news` (Standard false) und `AppPushDevice.wantsNews`, mit jeder Meldung an den Server.
- Schalter „Neuigkeiten“ in Profil › Mitteilungen mit Satz darunter: was kommt, höchstens zweimal im Monat.
- Einmalige Frage direkt nach dem Erlauben der Mitteilungen (Onboarding bzw. PushInvite): Ja schaltet ein,
  „Nein danke“ lässt aus, beides wird gemerkt, nie wieder gefragt.
- Tippen: mit `sgEvent` das Event, mit Slug den Spot, sonst nur die App. Der Server schickt eine Neuigkeit ohne Ziel
  ohne Art (`sg.k = null`, apns.ts), damit auch 1.3 nie das Pro-Fenster öffnet. Test in 1.4: „Neuigkeit ohne Ziel
  öffnet nur die App und meldet geöffnet“.
- Bekannt: Eine Neuigkeit zu einem Event, das jemand gemerkt hat, kann am selben Tag wie die lokale
  Event-Erinnerung der App kommen (die kennt der Server nicht).
- Texte in allen App-Sprachen, Tests für Prefs, Meldung und Tippen.

## Reihenfolge

1. Web: Migration + Server + Admin (ein PR). Anton spielt 0080 im SQL Editor ein, dann merge. Senden erreicht noch
   niemanden (kein Gerät hat wants_news).
2. App 1.4: Schalter + Frage (eigener PR), TestFlight, Einreichung mit Antons Wort.
3. Zeitplan verlässlich machen (Migration 0093), dann erste Neuigkeit.
