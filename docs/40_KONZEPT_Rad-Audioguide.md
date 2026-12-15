# Rad-Audioguide: Navigation, Audio-Spots, Auslegung

> **Seit 15.12.2026 im Web abgeschaltet (Antons Entscheidung):** Die Navigation einer Runde gibt es nur noch in der
> iOS-App, im Web war sie nicht zuverlässig genug. `/touren/<slug>/navigation` und `/touren/meine/<id>/navigation`
> leiten auf die Tour-Seite um, dort führt der große Knopf in die App (am PC QR-Code, auf Android spielt er den ersten
> Stopp). Der Code unten bleibt vorerst liegen (Schritt 1). Gelöscht wird er in Schritt 2, sobald die App Touren
> direkt aus einem Web-Link öffnet. Bis dahin ist dieses Dokument die Beschreibung für die App.

Stand: 2026-09-16 · Code: `src/lib/bike-nav-core.ts`, `src/components/tours/nav/` · Prüfung: `npm run nav:check` (32 Prüfungen, davon 6 zu Fuss)

Seit 16.09.2026 gilt alles hier auch für die **Geh-Runden**: derselbe Bildschirm, derselbe
Kern, eine zweite Zahlentabelle. Der eigene Abschnitt „Zu Fuss" weiter unten nennt, was
sich unterscheidet und warum. Wo dieses Dokument „Rad", „fahren" oder „Lenker" sagt, gilt
die Regel zu Fuss sinngemäss, sofern der Abschnitt nichts anderes sagt.

Dieses Dokument war ab dem 24.08.2026 an neun Stellen im Code als „siehe docs/40" zitiert,
bevor es existierte. Es holt das nach: Es hält fest, was gebaut wird, mit welchen Zahlen,
und vor allem **warum**, damit niemand an einem Schwellwert dreht, ohne zu wissen, wogegen
er anläuft.

## Das Problem

Eine geführte Radtour durch Salzburg kostet rund 50 Euro und braucht einen Menschen, der
mitfährt. Der Gast bekommt dafür Orientierung („wo geht es lang") und Geschichten („was ist
das hier"). Beides zusammen ist der Wert, und beides zusammen ist auch der Grund, warum es
teuer ist und nur zu festen Zeiten stattfindet.

Ein Audioguide ohne Navigation löst nur die Hälfte: Der Gast weiß, was er sieht, aber nicht,
wo er hinfahren soll. Eine Navigation ohne Audio löst die andere Hälfte. Wer beides trennt,
zwingt den Gast, zwischen zwei Apps zu wechseln, und zwar auf dem Rad.

## Die Lösung in einem Satz

Eine Webseite, die den Gast per Abbiege-Navigation eine feste Runde fahren lässt und kurz
vor jeder Sehenswürdigkeit einen Play-Knopf einblendet, den er im Vorbeifahren mit dem
Daumen trifft.

## Die vier Festlegungen

Am 24.08.2026 von Anton entschieden. Sie stehen hier, weil jede davon den Code an mehreren
Stellen prägt und sonst später neu verhandelt wird.

| Frage | Entscheidung | Was daraus folgt |
|---|---|---|
| Verkauf | Gratis-Einstieg, Rest über Pro | Kein neuer Kaufweg. `freeStops` und das bestehende Pro-Gate der Audio-Touren gelten unverändert, auch im Fahrmodus. |
| Fahrrad | Jedes Rad, nicht nur S-Bike | Die Runde darf keine S-Bike-Station als Pflicht-Start haben. Kein Feature darf ausfallen, wenn der Gast sein eigenes Rad schiebt. |
| Gruppen | Ein Handy pro Person | Keine Geräteverwaltung, keine Freischaltung für Dritte. Der Startbildschirm sagt es in einem Satz. |
| Umfang v1 | Eine Runde, fahren und hören | Siehe die Nicht-Liste unten. |

## Was die erste Fassung ausdrücklich NICHT kann

Diese Liste ist der wichtigste Abschnitt des Dokuments. Sie ist keine Wunschliste für
später, sondern eine Absage für jetzt. Wer eines davon baut, baut über den vereinbarten
Umfang hinaus.

- **Kein Leihrad-Schritt.** Keine Stationskarte, kein Fußweg zur Station, keine Übergabe an
  die Ausleih-App. Grund: Die Stationsdaten liegen nur als Seiteninhalt auf s-bike.at, ihre
  Nutzung ist nicht freigegeben, und Verfügbarkeitsdaten gibt es überhaupt nicht (Belege im
  Prüfbericht vom 24.08.2026).
- **Keine zweite Runde.** Jede weitere Runde kostet 13 Sprachvertonungen und eine eigene
  Abnahmefahrt. Erst wenn eine Runde erprobt ist, lohnt die zweite.
- **Keine gesprochenen Abbiegehinweise.** Die Abbiegung steht als Text und Pfeil da, dazu
  ein Ton. Sprachausgabe in 13 Sprachen ist ein eigenes Vorhaben.
- **Kein Offline-Betrieb.** Die Runde braucht Netz. Ausnahme ist das Audio, siehe unten.
- **Keine Höhenprofile, keine Zwischenzeiten, keine Bestenlisten.** Das ist eine
  Sightseeing-Runde, kein Sportgerät.

## Zielgruppe und Auslegung

**Der Gast** ist erwachsen, ortsfremd, allein oder zu zweit unterwegs, hat ein Handy in
einer Lenkerhalterung und Kopfhörer im Ohr oder eben nicht. Er ist kein Sportler und kein
Ortskundiger. Er hat womöglich kein EU-Roaming, denn die Sprachen, wegen derer es das
Produkt gibt (ko, zh, en), kommen überwiegend von außerhalb der EU.

**Auslegungstempo: 18 km/h, also 5 m/s.** Alle Distanzschwellen unten sind aus dieser Zahl
gerechnet, nicht geschätzt. Ein Pedelec wird bis 25 km/h unterstützt, in der Stadt mit
Kreuzungen und Ampeln bleiben davon im Schnitt rund 18 übrig. Wer das Tempo ändert, muss
alle abgeleiteten Zahlen mitziehen, deshalb steht es hier ganz oben.

**Dauer unter zwei Stunden.** Zwei Gründe, beide hart: Der Browser hält eine Dauer-Navigation
mit Karte, GPS und Audio im selben Tab nur begrenzt durch, bevor der Akku knapp wird. Und
ein S-Bike hat ein Mietlimit von vier Stunden, in das die Tour samt Pausen passen muss.

## Die Zahlen, und warum sie so sind

Sie leben in `NAV` in `src/lib/bike-nav-core.ts`. **Bis zur ersten echten Testfahrt sind es
Startwerte**, abgeleitet aus fremden Apps und aus 18 km/h. Sie gehören nach der ersten Fahrt
gegen die Wirklichkeit geprüft.

Die Tabelle listet jetzt getrennt, was im Code steht und was noch aussteht. Eine Zusage ohne
Code ist eine offene Baustelle, keine Eigenschaft.

### Umgesetzt

| Zweck | Konstante | Wert | Herkunft |
|---|---|---|---|
| Audio-Spot ankündigen | `SPOT_NEAR_M` | 200 m | 40 Sekunden bei 18 km/h (war 150 m; mit einer Abbiegung im Fenster blieben davon nur 10 m nutzbar). OsmAnd nimmt 167 m im Radprofil. |
| Spot als vorbei werten | `SPOT_PASSED_M` | 100 m | Der Gast war da, auch ungehört. Verhindert, dass ein verpasster Spot die Runde blockiert. |
| Kulanz für einen vorgemerkten Spot | `SPOT_GRACE_M` | 250 m | Wer wegen einer Sperrzone nie angeboten werden konnte, bekommt die Geschichte kurz nach dem Ort noch. |
| Sperrzone vor einer Abbiegung | `MANEUVER_QUIET_M` | 140 m | **Sicherheitsregel:** kein Play-Angebot, während eine Abbiegung bevorsteht. „Ankommen" zählt nicht als Abbiegung. |
| „Dort gewesen" als Luftlinie | `SPOT_ARRIVE_M` | 100 m | Netz unter der Phase, wenn der Fortschritt hängt. Altstadt-Ortung 11 bis 13 m daneben, dazu 50 m Abstand zum Anschauen; unter den 130 m zwischen Festung und Giselakai. |
| Gegenrichtung erkennen | `WRONG_WAY_M` | 60 m | Rückfall unter den letzten Scheitel. Greift wegen Fenster-Boden und Rückfall auf die globale Suche bei rund 100 m, also 20 s. |
| ...bestätigt über | `WRONG_WAY_FIXES` | 3 Fixe | Dieselbe Entprellung wie Off-Route; ein falsch geschnappter Fix an einer Sackgassen-Spitze reicht nicht. |
| ...aufgehoben nach | `WRONG_WAY_CLEAR_M` | 25 m | Vorwärts ab dem Tiefststand; über dem Stadtrauschen, unter dem 40-m-Fenster. |
| Ende der Runde | `FINISH_M` | 35 m | Stadtübliche GPS-Streuung. |
| ...bestätigt über | `FINISH_FIXES` | 2 Fixe | Ein einzelner Messwert reicht nicht (siehe unten). |
| ...und nur nach Annäherung | `FINISH_APPROACH_M` | 250 m | Ein Sprung von der halben Runde auf 20 m Rest ist kein Zieleinlauf. |
| ...zurücknehmbar ab | `FINISH_RELEASE_M` | 90 m | Hysterese. Wer weiterfährt, ist nicht fertig. |
| Größter Fortschritts-Sprung | `MAX_JUMP_M` | 400 m | Gedeckelt, plus Zeitbudget `JUMP_SLACK_M`. Begründung unten. |
| Off-Route | `OFF_ROUTE_M` | 40 m, 3 Messungen | Radweg neben der Fahrbahn plus Häuserschlucht. |
| Neuberechnung frühestens | `REROUTE_COOLDOWN_MS` | 10 s | Keine zwei in derselben Häuserschlucht. |
| Messwerte verwerfen ab | `MAX_ACCURACY_M` | 60 m | Schlechtere werden gar nicht bewertet. |
| Entscheidungen brauchen | `DECIDE_ACCURACY_M` | 35 m | Off-Route und Ende brauchen einen saubereren Fix. |
| Ausreißer-Filter | `MAX_SPEED_MPS` | 20 m/s | Schnellere Sprünge sind GPS-Ausreißer, kein Tempo. |
| Kamera-Neigung | `NAV_PITCH` | 58 Grad | **Weicht bewusst von Mapbox' 45 ab.** Am Gerät geprüft und für gut befunden; 45 wäre die flachere Alternative mit mehr Vorschau. Offen, ob ein Vergleich lohnt. |
| Kamera-Zoom | `NAV_ZOOM` | 17 | Mapbox nennt 16,3 als Startwert. Ebenfalls am Gerät geprüft. |
| Position des Punkts im Bild | `PUCK_AT` | 0,68 | Nicht die Mitte: Beim Fahren zählt, was vorne liegt. |

### Noch NICHT umgesetzt

Diese Zeilen standen als Zusage in der Tabelle, ohne dass Code dahinterstand. Sie sind
weiterhin richtig, aber sie sind Arbeit, keine Eigenschaft.

**Gemessen an Runde A:** 54 Schritte auf 9,6 km, also alle 178 m einer. Nach dem Filtern und
Bündeln sind es **41 Ansagen, eine alle 234 m**, und alle 34 echten Richtungswechsel sind
weiterhin dabei. Der Winkel war beim ersten Anlauf invertiert (eine Gerade ergab 180 Grad
statt 0), es wurde also nichts verworfen; deshalb steht er als eigene Prüfung in
`nav:check` Nr. 21.

| Zweck | Wert | Stand |
|---|---|---|
| Abbiegung dreistufig ansagen | 300 m / 80 bis 100 m / 15 bis 20 m | Es gibt nur eine Stufe: der Banner zeigt die Distanz durchgehend, die Farbe wechselt bei 120 m und 30 m. |
| Zwei Abbiegungen bündeln | unter 50 m Abstand | **erledigt 25.08.2026** (`lib/nav-steps.ts`). Die zweite bleibt ein eigener Schritt, hängt aber als „dann" schon an der ersten. Es geht nichts verloren. |
| Kurve ist keine Abbiegung | unter 35 Grad verwerfen | **erledigt 25.08.2026.** Verworfen wird nur, was flach UND harmlos ist: `turn`, `new name`, `continue` ohne echte Richtung. Ein `end of road` bleibt, auch mit 20 Grad. Ohne Winkel von Mapbox wird nie verworfen. |
| Mindestabstand zwischen Audio-Spots | 600 m | Redaktionsregel, kein Riegel im Code. Nach einer Neuberechnung entscheidet Mapbox, wo die Spots liegen. |
| Audio vor dem Start vorladen | rund 13 MB | fehlt. Ohne Roaming beginnt die Runde sonst mit einem Ladebalken. |
| Ruhezustand zwischen Abbiegungen | Bildschirm abdunkeln | fehlt. Akku-Maßnahme aus der Recherche. |

## Warum ein eigener Navigations-Screen

`SpotMap.tsx` ist für rund 15 Aufrufer auf eine flache Kamera, Einpassen per `fitBounds` und
ein Kamera-Gedächtnis festgelegt. Im Fahrmodus ist fast alles davon umgekehrt: geneigte,
dem Kurs folgende Kamera, die nie einen gespeicherten Ausschnitt wiederherstellt und bei
jedem GPS-Signal neu zentriert. Beide Regime in eine Komponente zu zwingen hätte jeden
bestehenden Aufrufer riskiert. Deshalb `NavMap.tsx` daneben, das sich nur die geteilten
Bausteine holt (`tryCreateMap`, `declutterBasemap`, die Routen-Layer, den Ladeschirm).

**Der Fahrmodus hat kein App-Chrome.** Kein Header, keine Tab-Leiste, keine Toni-Blase. Auf
dem Rad ist jede Fläche, die einen wegnavigieren kann, ein Risiko, und diese Elemente fressen
genau den Platz, den die Abbiege-Anzeige braucht. Geregelt über `isImmersiveRoute()` in
`src/lib/routes.ts`. Wer einen weiteren so immersiven Screen baut, ergänzt ihn dort, statt an
`AppChrome` einzeln vorbeizuprüfen.

**Eigene Farben im Fahrmodus.** Die Creme-Farbe `#faf6ec` mit rotem Akzent ist für einen
ruhigen Innenraum gemacht. Am Lenker bei direkter Sonne ist das der falsche Grund. Der
Fahrmodus bekommt dunklen Grund und helle Schrift, Kontrast Richtung 7:1. Das ist kein Bruch
mit der Marke, sondern derselbe Fall wie ein Nachtmodus.

**Drei Elemente, nicht mehr.** Oben die Anweisungskarte mit Pfeil, Distanzzahl und einem
kurzen Anker-Halbsatz. In der Mitte die Karte, mindestens 55 Prozent der Bildschirmhöhe.
Unten eine einzige Kennzahl. Wer mehr unterbringen will, nimmt etwas anderes weg.

## Warum eine Route und nicht viele Etappen

Der erste Prototyp holte für jeden Stopp eine eigene kleine Route (`fetchBikeLeg`, seit
dem Umbau entfernt). Das war die richtige erste Entscheidung: kürzere Schrittlisten, bleibt unter
dem Koordinatenlimit der Directions-API, und eine neue Etappe entsteht ohnehin bei jedem
erreichten Stopp.

**Seit dem 24.08.2026 umgesetzt: eine Anfrage für die ganze Runde**, mit den Spots als
stillen Zwischenpunkten. Die Antwort liefert dann die durchgehende Linie, die vollständige
Abbiegeliste und zu jedem Spot seine Position auf der Route als Zahl. Drei Dinge, die mit
Etappen grundsätzlich nicht gehen, fallen damit von selbst an:

1. **Route vor dem Gast farbig, hinter ihm ausgegraut.** Eine Etappe kennt nur den Weg zum
   nächsten Spot, nie die ganze Runde. Mit einer Linie ist es ein einziger Wert
   (`line-trim-offset`, die Quelle braucht `lineMetrics: true`).
2. **Exakter Audio-Vorlauf.** Die Entfernung bis zum nächsten Spot ist direkt ablesbar,
   statt je Etappe neu geschätzt zu werden. Diese eine Zahl trägt das ganze Produkt.
3. **Neuberechnung nach vorn.** Biegt der Gast falsch ab, wird nicht zum Fehler zurück
   geführt, sondern vorwärts an den noch nicht gehörten Spots vorbei. Gehörte Spots fallen
   aus der Anfrage.

Nebenbei sinken die Anfragen von rund 40 auf rund 11 je Fahrt.

Am 24.08.2026 gegen die echte API gemessen, damit niemand die Annahmen nachbauen muss:
Eine Anfrage über fünf Punkte liefert ein Leg mit 342 Geometriepunkten, 34 Abbiegungen und
je stillem Wegpunkt seine Stelle auf der Linie. Die Spot-Position wird aus dem
`geometry_index` gelesen, nicht aus `distance_from_start`: Beide stimmen auf wenige Meter
überein, aber der Index zeigt auf UNSERE Geometrie, also wird der Spot-Offset auf derselben
Linie gemessen wie der Fortschritt des Gastes. Gegengeprüft mit `nearestPointOnRoute`:
jeder Spot misst auf den Meter dort, wo sein Offset ihn hinsetzt. Unsere Haversine-Länge
weicht um 6 m auf 5,6 km von Mapbox' Distanz ab, das sind 0,11 Prozent.

**Der Preis, ehrlich benannt:** `nearestPointOnRoute()` braucht ein Vorwärtsfenster, und der
Fortschritt muss monoton werden. Ohne das springt eine Runde an ihren eigenen
Kreuzungspunkten, das Ausgrauen wird falsch und Audio feuert am falschen Ort. Bei einer
Salzburger Altstadtrunde ist das kein Randfall, sondern der Normalfall.

## Zwei Wege zu jeder Geschichte, nicht einer

Das automatische Angebot hängt an der Ortung, und die ist genau dort am schlechtesten, wo die
Spots stehen: In der Altstadt liegt sie gemessen 11 bis 13 m daneben, an einer Ampel zwischen
Häuserwänden kann sie ganz wegbleiben. Wäre das Angebot der einzige Weg, wäre die Geschichte
dann nicht zu hören, obwohl der Gast direkt davor steht.

Seit 25.08.2026 gibt es deshalb zwei Wege von Hand, beide nach dem Muster von Apple Maps und
Google Maps, wo jeder Pin immer antippbar ist:

1. **Tipp auf einen Pin.** Öffnet denselben Streifen wie das automatische Angebot.
2. **Tipp auf die Zielleiste unten.** Öffnet die Liste aller Stopps, jeder anspielbar.

Der zweite Weg ist der wichtigere, und das ist gemessen: Auf einem iPhone-Viewport war
während der Fahrt **einer von sieben Pins im Bild**. Die Kamera folgt dem Fahrer, alles andere
liegt außerhalb. Ein Weg, der nur über die Karte führt, wäre also für sechs von sieben Stopps
gar keiner.

Die Handauswahl hat VORRANG vor dem automatischen Angebot: Wer selbst tippt, hat gerade eine
Absicht, und die darf ein Vorschlag nicht überschreiben. Und sie startet nichts von selbst.
Der Play-Knopf kommt, gedrückt wird er vom Menschen.

Die Bezahlgrenze bleibt dabei sichtbar und ehrlich: In der Liste steht bei den Gratis-Stopps
die Dauer, bei den anderen „20 Sekunden gratis". Kein Schloss, keine graue Zeile.

**Es läuft immer nur eine Stimme, und das X hält an.** Auf einen anderen Spot zu tippen
pausiert die laufende Geschichte. Weiterlaufen zu lassen, während im Streifen schon etwas
anderes steht, ist der verwirrendste der drei möglichen Ausgänge. Das X hält ebenfalls an und
räumt den Streifen weg.

Dafür braucht es einen eigenen Merker: Der Streifen zeigt eine angefangene Geschichte auch im
PAUSIERTEN Zustand weiter (`audio.time > 0`), damit man sie wieder aufnehmen kann, und genau
diese Regel holte ihn nach jedem X sofort zurück. Der Streifen liess sich also gar nicht
schliessen. Das X ist aber eine Ansage, und die schlägt die Regel. Wer danach wieder Play
drückt, hebt sie auf.

Der Merker ist eine MENGE, kein einzelner Spot (seit 16.09.2026, Anton am Handy): Im Streifen
kann ein anderer Spot stehen als im Player. Wer Halt 1 startet und dann Halt 5 antippt, hat
Halt 1 pausiert im Player und Halt 5 im Streifen. Das X merkte sich nur Halt 5, und die Regel
holte Halt 1 sofort zurück: Hinter dem weggetippten Streifen kam der vorige wieder hoch.
Dasselbe passierte, wenn ein automatisches Angebot über eine laufende Geschichte kam. Das X
schickt deshalb beide weg, den gezeigten Spot und die angefangene Geschichte
(`closedSpotIds` in `BikeNavScreen`). Ein späterer Halt kommt weiterhin von selbst.

`pause()` ist dafür eine eigene Funktion im Player und nicht `toggle()`: Toggle STARTET,
wenn gerade nichts läuft, und das ist beim Schliessen das Gegenteil dessen, was gemeint ist.

## Warum die Karte fast leer ist

Am 25.08.2026 hat Anton den Fahrbildschirm am eigenen Gerät gesehen und gesagt, er wisse
nicht, wohin er fahren soll: mehrere rote Linien übereinander, kein erkennbarer Anfang.

**Gemessen:** 2,44 von 9,59 km der Runde sind doppelt befahren, also 25 Prozent. Zwei
Sackgassen (Nonnberg, Freisaal) und ein Uferkorridor, den sie zweimal benutzt. Auf diesen
Metern lagen der ausgegraute gefahrene Teil und die rote Linie auf DENSELBEN Pixeln.

Drei Änderungen, in der Reihenfolge ihrer Wirkung:

1. **Der gefahrene Teil verschwindet, statt grau zu werden.** Mapbox' Standardwert für
   `line-trim-color` ist `transparent` (nachgesehen im installierten Paket), wir hatten das
   aktiv auf Grau überschrieben. Eine graue Linie ist immer noch eine Linie. Und weil der
   Trim ENTLANG der Linie misst, löst sich damit auch jede Sackgasse von selbst: Sobald der
   Gast herausfährt, ist der Hinweg Vergangenheit und verschwindet, während der Rückweg auf
   derselben Straße stehenbleibt.
2. **Rot ist nur die aktuelle Etappe**, von Halt zu Halt (`sliceAlong` in `geo.ts`). Der
   zweite Durchgang durch denselben Korridor liegt in einer anderen Etappe und wird gar
   nicht gezeichnet, solange er nicht dran ist. Rot ist damit eine Zusage für JETZT, und die
   kann es nur einmal geben.
3. **Was noch kommt, bleibt sichtbar**: ab dem nächsten Halt bis zum Rundenende, als blasse
   Linie mit heller Fassung darunter. NICHT die ganze Runde, denn was hinter dem Gast liegt,
   hat er hinter sich; Googles Übersicht zeigt bei Mehrziel-Fahrten ausdrücklich nur „the
   untraveled portion of the route". Und bewusst erst AB dem nächsten Halt, nicht ab der
   aktuellen Position: So überlagern sich die blasse und die rote Linie nie, und die blasse
   muss nur siebenmal je Runde neu gesetzt werden statt bei jedem Messwert.

   **Gleiche Breite wie die rote Linie, nur andere Farbe.** Sie war erst dünn (2,5 px), und
   das las sich wie ein anderer Weg statt wie dieselbe Route in einem anderen Zustand. Mit
   derselben Breite ist sofort klar: Das ist die Straße, auf der es weitergeht, sie ist nur
   noch nicht dran. Google macht es bei Alternativrouten genauso, gleiche Stärke, andere
   Farbe. Unterschieden wird über die Farbe, nicht über die Größe.

   Die helle Fassung ist kein Zierrat. Eine dünne dunkle Linie hat auf einer bunten Karte
   mal Kontrast und mal keinen, über Wiese, Wald und Wasser jeweils anders. Erst mit der
   Fassung ist die Frage „was habe ich noch vor mir" auf jedem Untergrund beantwortet.
   Mapbox macht es bei der Hauptroute genauso.

Ausdrücklich NICHT gebaut: Richtungspfeile auf der Linie, Versatz für Hin- und Rückweg,
Abdunkelung ausserhalb eines Korridors. Alle drei lösen ein Problem, das nach 1 und 2 nicht
mehr existiert, und füllen den Bildschirm wieder.

**Was sonst noch wegfiel**, nach dem Vorbild von Googles Fahransicht, die im Ruhezustand
zwei Panels zeigt und sonst fast nichts:

- Die Zielflagge. Auf einer Rundtour liegt das Ziel am Start, die Flagge stand also neben
  Halt 1 und las sich wie „hier endet die Runde". Jeder Halt trägt jetzt seine Nummer, auch
  der letzte.
- Die Aufdringlichkeit der Pins, nicht ihre Information. Der nächste Halt steht groß und
  weiß da, alle anderen kleiner und in gedecktem Ton, aber **mit Nummer**. Erst war das ein
  bloßer grauer Punkt ohne Zahl; dann war die Karte zwar ruhig, aber man sah nicht mehr, der
  wievielte Halt das ist, und genau das sucht man beim Blick auf die Runde. Unterschieden
  wird über Farbe und Größe, nicht darüber, ob eine Zahl da ist. Die Trefferfläche bleibt
  bei allen voll.
- Eine von zwei Zahlen in der unteren Leiste. Der Restweg in Kilometern stand direkt neben
  einer zweiten Entfernung; das ist dieselbe Verwechslung, die im Kopf von `NextStopBar.tsx`
  schon einmal repariert wurde.
- Der Tourtitel im Zurück-Knopf, eine breite Textfläche direkt neben dem Abbiege-Banner.
- Die Zahl im Abschluss. „4 von 7 Stationen gehört" ist ersatzlos weg, samt Konfetti.
  Silverman und Barasch haben 2023 im Journal of Consumer Research gemessen, dass nicht das
  Auslassen demotiviert, sondern das ANZEIGEN des Auslassens: acht Prozentpunkte weniger
  Weitermachen bei identischer Handlung. Der Titel ist jetzt eine Ortsangabe („Wieder am
  Start"), die auch stimmt, wenn jemand bei Halt vier aufgehört hat.
- Das automatische Verschwinden des Play-Streifens. Er bleibt, bis Play, X oder der nächste
  Halt ihn ablöst. Wer an der Ampel steht und den Knopf schon weg findet, hat den Halt
  verloren und weiss nicht warum.

Dazu zwei Zahlen: `SPOT_NEAR_M` von 150 auf 200, weil bei einer Abbiegung im Angebotsfenster
von 150 m nur 10 m nutzbar blieben. Und der Abschlussvorhang fällt erst, wenn die Runde
wirklich durch ist, nicht schon beim ersten Ausreisser in Startnähe.

## Die vier Phasen eines Audio-Spots

Ein Spot durchläuft `open`, `pending`, `near`, `done`. Die dritte Phase ist der Grund, warum
die Zusage aus der Sperrzone überhaupt hält:

- **open**: noch zu weit weg.
- **pending**: in Reichweite, aber der Play-Knopf wartet, weil eine Abbiegung bevorsteht.
  Ohne diese Phase ging der Spot verloren: Der Übergang war blockiert, wurde nirgends
  gemerkt, und der Spot lief stumm von `open` auf `done`. In einer Gasse mit Abbiegungen
  alle 80 m lag sein ganzes Fenster in der Sperrzone.
- **near**: angeboten, der Play-Knopf steht.
- **done**: abgehakt. Heißt NICHT „gehört". Was wirklich lief, zählt der Fahrbildschirm
  getrennt mit, weil der Kern den Player bewusst nicht kennt.

**Drei Wege auf `done`, seit 15.09.2026 (Anton):** 100 m vorbeigefahren (250 m bei
`pending`), das X am Streifen, oder **gehört UND dort gewesen**, in beliebiger Reihenfolge.
„Dort" heißt: Phase `pending`/`near` (im 200-m-Fenster entlang der Route) ODER unter
`SPOT_ARRIVE_M` Luftlinie, falls der Fortschritt hängt. Damit hat der Gast **immer nur ein
Ziel**: Play am Ort rückt Leiste und rote Linie sofort zum nächsten Halt weiter, die
Geschichte läuft im Streifen weiter. Wer die Geschichte 500 m vorher startet, bekommt das
Ziel beim Ankommen weitergerückt, ohne noch einmal zu drücken. Wer sie zuhause oder aus der
Liste vorhört, bleibt auf dem Weg dorthin. Und **„gehört" heißt gestartet, nicht zu Ende
gehört**: Wer nach zehn Sekunden weiterfährt, hat den Halt abgeschlossen. Nichts in der
Navigation wartet je auf das Ende einer Geschichte. Kern: `settleSpot()` und `atSpot()`,
angewandt in `BikeNavScreen`, geprüft in `nav:check` Nr. 26.

**Höchstens ein Angebot gleichzeitig.** Die Oberfläche hat einen Streifen; zwei Angebote im
selben Rechenschritt hätten einander überschrieben, und der übergangene Spot hätte nie wieder
auslösen können. Der nächstgelegene gewinnt, der nächste rückt nach, sobald der erste
abgehakt ist.

## Warum eine Rundtour besondere Absicherung braucht

Eine Runde endet dort, wo sie beginnt. Drei Folgen, alle teuer erkauft:

**Das Ziel ist nicht der letzte Spot.** Bis 25.08.2026 routete die Navigation vom Gast über
alle Stopps zum letzten Stopp, und dort war Schluss. Bei Runde A ist der letzte Stopp Mülln,
und der liegt **692 m vom Leihrad entfernt**: Der Gast bekäme „Ziel erreicht", während sein
Rad noch sieben Minuten weiter steht. Der Zielpunkt aus Migration 0061 (`tours.end_lat/lng`)
wird jetzt hinter die Spots gehängt, als Wegpunkt OHNE Geschichte. Gemessen: 8,72 km und
692 m daneben werden zu 9,60 km und 4 m daneben, bei unverändert sechs Audio-Spots. Dass
das Ziel kein Spot sein darf, ist der Kern: Alles in der Spot-Liste bekommt einen
Play-Knopf, und ein Play-Knopf ohne Geschichte ist ein Knopf, der nichts tut.

**Jeder falsche Messwert in Startnähe sieht aus wie ein Zieleinlauf.** Deshalb reicht Nähe
allein nicht: Das Ende gilt erst nach `FINISH_FIXES` sauberen Messungen, und nur wenn der
Fortschritt vorher schon in Zielnähe lag. Es ist außerdem zurücknehmbar, und es sperrt die
Neuberechnung nicht mehr. Ein falsches „fertig" darf nicht die einzige Selbstheilung
abschalten, und der Abschlussbildschirm hat einen „Weiterfahren"-Knopf.

**Der Fortschritt darf auch nicht RÜCKWÄRTS laufen.** Am 25.08.2026 an der echten Runde A
gemessen: Zwei ihrer Spots liegen in Sackgassen (Nonnberggasse, Freisaal). Mapbox fährt
hinein, wendet und kommt auf demselben Weg zurück. Auf dem Rückweg liegt der Gast physisch
auf derselben Linie wie auf dem Hinweg, und die Suche nahm bei gleichem Abstand das zuerst
indizierte Segment, also den Hinweg. Weil das Suchfenster danach um diesen kleineren Wert
neu zentriert wurde, rutschte es beim nächsten Fix noch weiter zurück: **bei 3.690
gefahrenen Metern meldete der Kern 2.127 m**, und alle vier Spots dahinter blieben stumm.
Ein Boden unter dem Fenster allein half nicht, dann fror der Fortschritt bei 460 m fest,
weil die Korrektur nach vorn grösser war als der Stetigkeits-Riegel erlaubt.

Gelöst über die FAHRTRICHTUNG: Ein Segment, das ihr entgegenläuft, bekommt einen Aufschlag
und gewinnt nur noch, wenn es deutlich näher liegt. Die Richtung kommt vom Gerät, und wenn
das keine liefert (iOS gibt `heading` in der Geolocation-API oft gar nicht her), aus den
letzten beiden Messpunkten. NICHT aus der Richtung der Route an der Stelle: Die stammt aus
genau dem Segment, das bestimmt werden soll. Geprüft in `nav:check` Nr. 19, mit Rauschen
und ohne Geräterichtung.

**Der Fortschritt darf nicht springen.** Weil die Linie sich selbst nahe kommt, kann die
Suche auf einen ganz anderen Ast schnappen. Gemessen: ein einzelner Messwert ließ den
Fortschritt von 200 auf 1579 m springen, verbuchte vier Spots und meldete „Runde geschafft"
nach 200 gefahrenen Metern. Ein Sprung wird deshalb nur übernommen, soweit er in der
verstrichenen Zeit fahrbar war, gedeckelt auf `MAX_JUMP_M`. Der Deckel ist der Kern der
Sache: Nach einer langen Ortungslücke wissen wir ohnehin nicht, wo der Gast ist, dann ist
Stehenbleiben und Neuberechnen besser als Raten.

## Gegenrichtung, Ortungslücke, Wiedereinstieg (15.09.2026)

Drei Dinge, die ein echter Gast sofort erlebt und die keine der 21 Prüfungen bis dahin
abdeckte. Alle drei von Anton benannt, alle drei gemessen.

**Die Navigation fror nach einer Ortungslücke für immer ein.** Handy fünf Minuten in der
Tasche, 1,5 km weitergefahren. Der Stetigkeits-Riegel verwirft den Sprung zu Recht, aber der
Abstand zur Route kam danach vom GLOBAL nächsten Segment, und das lag direkt unter dem Gast:
crossTrack 0, kein Off-Route, keine Neuberechnung, „Nächster Halt in 100 m" auf dem Schirm,
1,5 km daneben. Der Kommentar im Code beschrieb die Absicht, der Code tat das Gegenteil.
Jetzt zählt nach einem verworfenen Sprung der Abstand zum **geglaubten Stand**
(`pointAlongRoute` in `geo.ts`), und die vorhandene Entprellung löst nach drei sauberen Fixen
die Neuberechnung ab der echten Position aus. Dieselbe Lücke traf die Rundtour rückwärts ab
Start, wo der Rückweg direkt unter dem Gast liegt. Geprüft in Nr. 22 und 25.

**Gegenrichtung war unsichtbar.** Wer die Route rückwärts fährt, liegt auf ihr (crossTrack 0)
und löste deshalb nie etwas aus; die Entfernung zum nächsten Halt zählte hoch, sonst nichts,
und schon passierte Abbiegungen wurden erneut angesagt. Jetzt: Rückfall des Fortschritts
unter seinen **letzten Scheitel** um `WRONG_WAY_M`, über `WRONG_WAY_FIXES` bewegte, saubere,
auf der Route liegende Fixe, dann „Bitte umdrehen" mit U-Turn-Pfeil statt der Abbiegekarte.
Aufgehoben nach `WRONG_WAY_CLEAR_M` vorwärts ab dem Tiefststand, dann wird der Scheitel auf
die aktuelle Stelle gesetzt. Gemessen: Mit dem globalen Höchststand statt des lokalen
Scheitels kam der Hinweis **dreimal** auf einem einzigen Rückweg, weil bis zum Höchststand
jeder Fix wie ein Rückfall aussah. Keine Neuberechnung dabei: Der Gast ist ja auf der Route.
Ausdrücklich geprüft (Nr. 24), dass der Rückweg aus einer Sackgasse (Nonnberg, Freisaal)
KEIN Umdreh-Hinweis ist, sauber, verrauscht und ohne Geräterichtung. Geprüft in Nr. 23.

**Neu öffnen hieß von vorn.** Tab zu, Handy aus, Rückkehr von der Stripe-Kasse: Halt 1,
GPS-Gate, Route über alles. Jetzt merkt sich `lib/bike-nav-memory.ts` je Runde in
**localStorage** die erledigten Halte und das Gehörte (Tour-Indizes, 12 Stunden gültig,
S-Bike-Limit 4 h plus Reserve). Nicht sessionStorage (stirbt mit dem Tab, und genau der Tab
ist weg), kein Cookie (ginge an den Server). Gespeichert wird nur, was der Kern nicht aus der
Position ableiten kann; Route und Fortschritt werden ab der echten Position neu geholt,
derselbe Weg wie eine Neuberechnung (`resumeDone` in `useBikeNavigation`). Das Gate zeigt
dann „Weiterfahren, Halt 4 von 7" als Hauptknopf und „Von vorne beginnen" als Textlink,
und seine Knöpfe erst, wenn der Speicher gelesen ist, damit nichts umspringt. Gespeichert
wird erst, wenn die Route steht, sonst überschriebe „alles offen" den Eintrag, bevor das Gate
ihn liest. Am Ziel wird der Eintrag gelöscht.

**Die rote Linie beginnt am Routenanfang.** Sie begann an der Marke des vorigen Halts, und
wer den Halt 200 m vor dem Ort abgehakt hatte, sah bis dorthin keine Linie unter seinem
Punkt. Die Ausblendung (`line-trim-offset`) macht den gefahrenen Teil ohnehin unsichtbar, die
Geometrie wechselt weiterhin nur mit dem nächsten Halt.

## Priorität 1 ist die Navigation, nicht das Audio

Wenn die Führung falsch ist, ist die Geschichte am falschen Ort oder gar nicht zu hören. Ein
Umweg kostet nicht nur Zeit, er kostet den Spot. Deshalb:

- Die reine Entscheidungslogik (Ankunft, Off-Route, Fahrtrichtung) lebt in
  `bike-nav-core.ts`, **ohne Mapbox, ohne DOM, ohne `Date.now()`**. Die Zeit kommt als Feld
  im Signal herein. Nur so lässt sie sich ohne Browser prüfen.
- `npm run nav:check` fährt sie gegen erfundene Signalfolgen. Das Skript ist Pflicht, nicht
  Kür: „beim Testen am Handy mal kurz schauen" geht hier nicht, dafür müsste man wirklich
  fahren.
- Jede Änderung an `NAV` oder an der Entscheidungslogik braucht einen Testfall, der den
  Grund für die Änderung festhält.

## Vier Grenzen, die nicht wegprogrammierbar sind

**Der Browser navigiert nicht im Hintergrund.** Sperrt der Gast das Handy oder wechselt die
App, wird der Bildschirmschutz freigegeben, die Standortverfolgung gedrosselt und das Audio
kann stoppen. Die Führung hängt daran, dass die Seite sichtbar bleibt. Der Startbildschirm
muss das in einem Satz sagen. Nach einer Rückkehr aus dem Hintergrund bleibt der Fortschritt
stehen (Stetigkeits-Riegel), und nach drei sauberen Fixen kommt die Neuberechnung ab der
echten Position (siehe „Ortungslücke" oben). Halte, die in der Lücke passiert wurden, sind
dann noch offen, und die neue Route führt zu ihnen zurück; das ist bewusst so, die Runde hat
eine Reihenfolge, und X oder die Liste sind der Ausweg.

**Der Akku.** Karte, GPS, Bildschirmschutz und Audio laufen im selben Tab. Zwischen den
Abbiegungen gehört ein Ruhezustand: sehr dunkler, sehr reduzierter Schirm, der rund 80 m vor
der nächsten Abbiegung von selbst aufwacht.

**Die Altstadt schaltet den Motor ab.** S-Bike drosselt in Fußgängerzonen per Geofence.
Genau dort liegen die schönsten Spots. Eine naiv gezeichnete Altstadtrunde lässt den Gast ein
40 Kilogramm schweres Rad schieben. Die Route wird um diese Flächen herum geplant, und wo
geschoben werden muss, steht es als eigene Markierung da: gestrichelte Linie, Schiebe-Symbol,
eigener Hinweis. **Nicht** still als Radweg durchgehen lassen. Das Werkzeug fürs Herumplanen
sind die Wegpunkte ohne Geschichte (eigener Abschnitt unten).

**Ein Profil, nicht zwei.** Der Prototyp fragt Rad- und Fußprofil ab und nimmt die kürzere
Strecke, weil das Radprofil in Parsch Umwege nahm. Das kann den Gast auf Treppen oder in eine
Einbahn gegen die Fahrtrichtung führen. Ab v1: Radprofil, und wo ein Fußweg gewinnt, wird er
als Schiebestelle markiert.

## Wegpunkte ohne Geschichte (seit 15.09.2026, Migration 0071)

Zwischen zwei Stationen entschied bis dahin allein Mapbox, welche Gasse oder welcher Radweg
genommen wird. Jetzt setzt der Admin im Runden-Editor Wegpunkte, die nur den Verlauf formen:
Tippen auf die Linie setzt einen, Ziehen verschiebt ihn, Entf oder der Chip entfernt ihn, und
die Linie passt sich von selbst an (eine halbe Sekunde nach der letzten Änderung, mit dem
Profil der Fortbewegung). Sie haben kein Audio, keine Nummer und erscheinen nirgends als
Station. Die Regeln, die man kennen sollte:

- **Ein Wegpunkt gehört zum Abschnitt** zwischen zwei aufeinanderfolgenden Punkten der Kette
  (Start, Stationen, Ziel), gespeichert in `tours.route_via` als `{from, to, coords}`.
  Station umsortiert (3 über 2): 2→3 überlebt als 3→2 in umgekehrter Reihenfolge, 1→2 und
  3→4 fallen weg, der Editor sagt wie viele. Station entfernt: Die Abschnitte davor und
  danach werden zusammengeklebt, nichts geht verloren (`reconcileVia` in
  `lib/tour-route.ts`). Warum kein Pool-Punkt ohne Text als Pseudo-Station: Der bekäme einen
  Play-Knopf ohne Geschichte (siehe „Rundtour" oben).
- **Eine Anfrageform für Editor und Fahrt.** Der Editor schickt seit 15.09.2026 dieselbe
  Anfrage wie die Navigation: alles zwischen erstem und letztem Punkt als stiller Wegpunkt
  (`waypoints=0;<letzter>`, braucht `steps=true`), Profil nach `tours.mode`. Vorher gingen
  die Stationen im Editor als echte Zwischenhalte mit, und die Vorschau war eine andere
  Linie als die gefahrene. Gegen die echte API geprobt: Geh- und Radprofil liefern beide ein
  Leg und je stillem Punkt seine Stelle auf der Linie; dieselben vier Punkte ergeben 2,3 km
  zu Fuß und 3,3 km mit dem Rad, das Profil ist also kein Detail.
- **Die Aktualitäts-Marke** (`route_hash`) enthält jetzt Fortbewegung, Stations-Koordinaten
  und Wegpunkte. Umstellen auf „Rad" oder ein im Punkt-Editor verschobener Punkt zeigt die
  Linie als veraltet, statt sie still stehen zu lassen. Der Server gibt die Wegpunkte
  zurück, die er wirklich verwendet hat, und das Formular übernimmt sie; sonst hieße ein
  verworfener Abschnitt „für immer veraltet".
- **Deckel 25 Koordinaten** je Mapbox-Anfrage, für Start, Stationen, Wegpunkte und Ziel
  zusammen; der Editor zählt mit („Punkte 12/25"). Die Navigation rechnet ab der
  GPS-Position: Origin + offene Halte + Ziel + Wegpunkte. Wird es eng, fallen die Wegpunkte
  der hintersten Abschnitte weg, nie ein Halt, nie das Ziel (vorher kürzte `.slice(0, 25)`
  still und nahm als Erstes das Ziel).
- **Die Navigation fährt die Wegpunkte mit** (`selectNavVias` in `lib/bike-directions.ts`):
  Die Abschnitte werden an die Kette der offenen Halte angepasst, über erledigte oder per X
  übersprungene Halte hinweg zusammengeklebt. Nur im ersten Abschnitt ab dem Start fällt ein
  Wegpunkt weg, wenn der Gast dem Zielhalt schon näher ist als der Wegpunkt (Wiedereinstieg
  mitten in der Runde). Bei einer Neuberechnung fällt zusätzlich weg, was laut der letzten
  Route schon hinter ihm liegt. Diese Regel auf alle Abschnitte anzuwenden nahm jeder
  Rundtour beim Start die Wegpunkte des letzten Abschnitts, weil dort Start = Ziel ist; das
  steht als Fall in `npm run tour-route:check`.

## Audio im Fahrbetrieb

- **Play statt Autoplay.** Der Knopf erscheint, der Gast entscheidet. Nie von selbst starten,
  schon gar nicht während einer Abbiegung (siehe Sperrzone oben).
- **Der Player schrumpft, die Führung bleibt.** Läuft eine Geschichte, wird aus dem Sheet
  eine schmale Leiste. Die Karte und die nächste Abbiegung bleiben sichtbar. Wegwischen darf
  **niemals** zum nächsten Stopp weiterschalten, das sind zwei verschiedene Absichten.
- **Vorladen vor dem Start.** Das Audio der gewählten Sprache wird vor der Abfahrt vollständig
  geladen, mit sichtbarem Fortschritt (Größenordnung 13 MB). Gäste aus Korea, China, den USA
  und Großbritannien haben kein EU-Roaming, und das sind genau die Sprachen, wegen derer es
  das Produkt gibt.
- **Die Abbiegung hat Vorrang.** Kommt ein Hinweis, während eine Geschichte läuft, wird die
  Geschichte leiser geregelt. Die Browser-Schnittstelle dafür gibt es nicht, das muss die
  Seite selbst tun.
- **Signale ohne Sprache.** Ein Piep für „Abbiegung kommt", zwei für „jetzt". Das funktioniert
  in allen 13 Sprachen ohne Übersetzung. Vibration gibt es im iOS-Browser nicht, jedes Konzept
  damit ist auf der Hälfte der Geräte wirkungslos.

## Die erste Runde: A, "Die Stadt von außen"

Am 25.08.2026 entschieden, nachdem drei Runden gegen echte OSM-Wegedaten gerechnet und
verglichen wurden (BRouter, Profil trekking; Beläge und Poller aus Overpass; Straßennamen
über Nominatim alle 300 m entlang der Linie abgetastet).

**9,05 km · 33 Höhenmeter · 7 Audio-Spots · rund 55 Minuten · 0 m Fußgängerzone · keine
Schiebestelle.** Start und Ziel: S-Bike-Station Hanuschplatz, 47.80132/13.04160.

Die Spots in Reihenfolge: Marko-Feingold-Steg (km 0,00) · Festung und Dom von unten (0,95) ·
Stift Nonnberg von unten (1,70) · Schloss Freisaal im Weiher (2,70) · Giselakai, die Altstadt
von gegenüber (5,80) · Mirabellplatz und Mirabellgarten (7,28) · Mülln, Müllner Kirche und
Augustiner (8,24). Kleinster Abstand 750 m, also über der 600-m-Regel.

**Warum A und nicht B oder C.** A ist die einzige, die Festung, Dom, Nonnberg, Mirabell und
Augustiner liefert und dabei um jede gesperrte Fläche herumfährt. Genau das ist die Aufgabe
aus dem Problem-Abschnitt oben: Die schönsten Spots liegen dort, wo S-Bike den Motor
drosselt. Dazu stehen vier der sieben Spots ganz oder teilweise schon in der Datenbank, und
bei 13 Vertonungen je Spot ist das die halbe Produktionsrechnung.

B ("Wasser und Wiese", 7,56 km) ist die schönste, hängt aber am Neutor: ab Mitte September
2026 Vollsperre, für Radfahrende eine Schiebestrecke, in Phase 2 eingeschränkt bis August
2030. Sie ist die Vorlage für Runde 2, sobald das Neutor wieder offen ist. C ("Der Fluss",
8,88 km, 4 Höhenmeter) ist technisch die beste, hat aber keinen einzigen berühmten Namen auf
der Strecke und wäre mit fünf von sechs neuen Spots die teuerste.

**Zwei Stellen entscheiden über A, und beide nur vor Ort:**

1. **Die Unterführung an der Karolinenbrücke, km 5,3.** Rang 7 der neun amtlich benannten
   gefährlichsten Radstellen der Stadt: 13 Unfälle in drei Jahren, 3,5 m Breite bei 4,5 m
   Bedarf, an Spitzentagen 9.000 Radfahrende je Seite. Dort darf kein Audio-Spot liegen, der
   nächste steht bei km 5,80. Dorthin gehört eine gesprochene Tempo-Ansage.
2. **Der Mirabell-Abstecher, km 6,4 bis 7,3.** Drei Versenkpoller, einer mit Radfreigabe,
   zwei ohne. Lässt sich das nicht sauber fahren, fällt der Abstecher weg: Runde 8,1 km,
   sechs Spots, und der bekannteste Spot ist raus.

**Die Audio-Auslöser gehören in `tour_points`, nicht auf `spots`.** `spots.lat/lng` ist bei
allen 48 Spots mit Route der ERSTE ROUTENPUNKT, also der Ausgangspunkt eines Weges, nicht die
Sehenswürdigkeit. Wer die Koordinate vom Spot kopiert, startet die Richterhöhe-Geschichte
870 m vor der Richterhöhe und die Hellbrunner-Allee-Geschichte 1,5 km vor der Allee. Aus den
Spots kommen Text und Bild, nie die Position.

## Bevor eine Runde live geht

1. Die Runde **einmal wirklich abfahren**, Etappe für Etappe abhaken, mit Datum und Fassung
   festhalten. Eine Route, die niemand gefahren ist, darf nicht veröffentlicht werden.
2. Die Sperrzonen prüfen: Startet irgendwo ein Audio-Spot zu nah an einer Abbiegung?
3. Die Schiebestellen prüfen: Ist jede als solche markiert?
4. Die Abfahrt-Prüfung **zweimal im Jahr** wiederholen, nicht nur einmal vor dem Start.
   Baustellen und Sperren ändern sich.
5. Wetter und Tageslicht: Eine Runde, die nach Sonnenuntergang minus Fahrdauer beginnen
   würde, wird gar nicht erst angeboten.

## Der Kauf mitten in der Fahrt

Die ersten zwei Stopps sind gratis, ab dem dritten ist die Geschichte Pro. Der Übergang
passiert also auf einem Rad, in einer laufenden Runde.

**Der Rücksprung ist der erste Baustein, und er war kaputt.** Bis 25.08.2026 endete jeder
Kauf fest auf `/pro`, egal wo er begonnen hatte. Im Fahrbetrieb heisst das: Karte weg, Route
weg, Ortung weg, Wake Lock weg, und die Navigation muss am Straßenrand neu gestartet werden.
Wer bezahlen wollte, verlor dafür seine Fahrt. Jetzt reist der Slug der Runde in den
Metadaten der Stripe-Session mit und führt Erfolg, Abbruch und den Anmeldelink aus der Mail
dorthin zurück.

**Es reist ein SLUG mit, kein Pfad.** Ein Zielpfad von aussen ist eine offene Weiterleitung,
und der Moment direkt nach dem Bezahlen ist der denkbar schlechteste dafür: Der Käufer
erwartet gerade, dass etwas passiert, und würde eine Seite, die nach seinen Zugangsdaten
fragt, für unsere halten. Der Pfad entsteht deshalb serverseitig aus einem Slug, der weder
Schrägstrich noch Punkt noch Doppelpunkt enthalten darf (`safeTourSlug` in `lib/url.ts`).
Geprüft in `npm run pro:check` gegen fünfzehn Ausbruchsversuche.

**Statt eines Schlosses eine Kostprobe.** Am ersten bezahlten Stopp stand ein graues Schloss,
wo eben noch der Play-Knopf war. Ein Schloss sagt nein; es sagt nicht, was es kostet und was
danach kommt, und es nimmt dem Fahrbildschirm ausgerechnet den 56-Pixel-Knopf weg, der als
einziger im Fahren wirklich zu treffen ist. Seit Migration 0065 hat jeder Punkt eine
Kostprobe von rund 20 Sekunden, und der Knopf bleibt stehen.

Die Kostprobe ist eine EIGENE DATEI und kein Abschnitt der Volldatei. Wer die Volldatei
ausliefert und nach 20 Sekunden stoppt, hat kein Gate gebaut, sondern eine Bitte: Ein Blick
in die Netzwerkspur, und die ganze Geschichte liegt da. `stopAudioAccess()` in
`lib/tour-audio-gate.ts` ist die eine Stelle, die entscheidet, welcher Pfad signiert wird,
und sie fällt ausdrücklich NICHT auf die Volldatei zurück, wenn eine Kostprobe fehlt. Geprüft
in `npm run pro:check`.

Sie ist auch nicht der abgeschnittene Anfang, sondern ein eigener Text: Bei einem Schnitt
endet der Ton mitten im Satz, ein eigener Text darf aufhören, wo es spannend wird. Für die
Vertonung heisst das eine zweite, kurze Datei je Punkt und Sprache.

**Die Kostproben waren weg (gefunden 15.09.2026 im Fahrsimulator).** Halt 3 zeigte einem
Gast ohne Pro ein Schloss statt der 20 Sekunden. Alle sieben deutschen Kostproben standen
in `tour_point_audio.teaser_url`, aber keine einzige Datei lag mehr im Bucket
(„Object not found"), die Volldateien schon. Ursache: `scripts/lib/storage-refs.mjs`
sammelte für den wöchentlichen Waisen-Sweep (`api/cron/events`, `storage-orphans.ts`) nur
`audio_url`, nicht `teaser_url` aus Migration 0065. Der Sweep hielt die Kostproben für
Waisen und löschte sie. Behoben im Sammler; die sieben Dateien müssen neu vertont werden
(`npm run seed:runde-a` mit `FORCE_TTS=1` vertont ALLES neu, ein gezielter Lauf nur für die
Kostproben ist die sparsamere Variante). Lehre: Wer eine Spalte mit Objektpfaden anlegt,
trägt sie im selben Commit in `storage-refs.mjs` ein, sonst löscht der Sweep Inhalte.

**Die Kauffläche selbst (16.09.2026).** Anton am Handy: „Es öffnet sich nicht weit genug und
ist nicht kompakt genug aufs Wesentliche reduziert." Nachgestellt im Fahrsimulator, drei
Fehler, alle drei kosten Abschlüsse:

1. **Der Kauf-Knopf lag unter der Kante.** Das Blatt ging auf einer Stufe von 0,46 auf, und
   0,46 ist auf jedem Gerät eine andere Menge Inhalt: am iPhone 15 blieb vom Knopf ein roter
   Streifen am unteren Rand. Schlimmer, ein Sheet unterhalb seiner obersten Stufe scrollt
   nicht (`BottomSheet.tsx`). Der Knopf war also nicht bloss unten, er war unerreichbar,
   bis man das Blatt aufzog.
2. **Drei Kopfzeilen vor dem Preis:** „Angekommen" als Blatt-Titel, „Stopp 3 von 6", dann in
   der Karte darunter noch einmal „Ab hier geht es mit Pro weiter". Und „Angekommen" stimmte
   oft nicht, das Blatt geht auch bei einem Halt 1,7 km weiter auf.
3. **Das Schloss im Streifen war ein totes `<span>`.** Der Daumen ging an die Stelle, an der
   sonst Play sitzt, und es passierte nichts.

Jetzt: ein eigenes Blatt für den gesperrten Halt (`LockedStopSheet` in `nav/ArrivalSheet.tsx`)
mit **fester Höhe in Pixeln statt eines Anteils**: Derselbe Inhalt braucht auf jedem Gerät
dieselbe Höhe, und `BottomSheet` nimmt seit 16.09.2026 Stufen wahlweise als Anteil (≤ 1) oder
in Pixeln (> 1) entgegen. Der Kaufblock (`ProPurchase`, `density="sheet"`) steht im **Fuss**,
also ausserhalb des Scrollbereichs: Er kann in keiner Sprache und auf keinem Bildschirm unter
die Kante rutschen. Im Körper steht nur noch, worum es geht: Bild oder Emoji mit der
Halt-Nummer, der Name des Ortes, ein Satz. Der Knopf „Weiter zur nächsten Station" fehlt hier bewusst; er
war die zweite gleich laute Aufforderung direkt unter dem Kauf-Knopf. Hinaus geht es, wie aus
jedem iOS-Sheet: runterwischen.

**Ein Tipp, nicht drei.** Ein Tipp auf einen gesperrten Halt (Liste oder Pin) macht die
Kauffläche direkt auf, so wie überall sonst in der App ein Tipp auf gesperrten Pro-Inhalt ein
Sheet öffnet (`ProGate`). Nur die automatische Ankunft bleibt ein Streifen: Auf dem Rad soll
nichts von selbst die Karte zumachen. Gezählt wird der Moment als `pro_gate`-Ereignis mit
`target = tour-stop`.

**Gemessen** (Fahrsimulator, Chrome for Testing): 520 px Blatt, Kauf-Knopf in allen 13
Sprachen und auf iPhone SE / 15 / Pro Max / iPad / Desktop sichtbar, ohne Ziehen und ohne
Scrollen, auch im ungünstigsten Fall (Französisch am iPhone SE mit eingeblendeter
Fehlermeldung).

## Die Seite davor: die Runden-Übersicht (16.09.2026)

Der Fahrbildschirm ist nur die zweite Seite. Davor liegt `/touren/<slug>`, und die entschied
bisher nichts: Im Ruhezustand stand dort der Mini-Player des ersten Stopps, also
„STOPP 1 VON 6 – Marko-Feingold-Steg". Der Name der Runde stand nirgends sichtbar, nur im
`sr-only`-`<h1>`; wer über die Runden-Liste oder einen geteilten Link kam, las den Namen
einer Brücke. Dazu zwei rote Knöpfe untereinander (Navigation und Play), das Transkript des
ersten Stopps als längster Text der Seite, und ganz unten – hinter der Stopp-Liste UND den
Anfahrt-Kacheln, am iPhone nach 1700 px Scrollen – ein Fließtext mit einem Knopf auf /pro.
Ohne Preis.

**Jetzt: die Runde und eine Aktion.** Der Ruhezustand des Sheets (der Peek-Anker) trägt den
Titel, eine leise Faktenzeile in derselben Form wie die Runden-Liste (`6 Stopps · 38 Min ·
8,3 km`) und genau EINEN Knopf: bei einer S-Bike-Runde „Navigation starten", sonst
„Tour starten" (spielt den ersten offenen Stopp). Gemessen 121 px Anker in allen 13 Sprachen,
Titel und Faktenzeile je einzeilig.

**Die Liste IST der Player.** Eine Zeile je Stopp, dieselbe Form wie im Fahrbildschirm
(Kachel mit Nummer, Titel, leise Unterzeile, rechts der Zustand). Ein Tipp wählt den Stopp,
die Karte fliegt hin, und er spielt sofort – der aufgeklappte Stopp zeigt Wiedergabe,
Stimmen-Hinweis und Text zum Mitlesen. Vorher stand derselbe Stopp zweimal auf dem
Bildschirm: oben als Block mit Foto und Transkript, unten noch einmal in der Liste.
Beim Laden ist nichts aufgeklappt (sechs Zeilen à 68 px statt einer à 349 px), der Kaufblock
rückt damit um eine Bildschirmhöhe nach oben.

**Der Kauf steht direkt unter den Schlössern**, mit Preis und § 18-Häkchen, und es ist
derselbe Block wie im Fahrbildschirm (`ProPurchase`, `density="sheet"`). Nach dem Bezahlen
führt `returnTour` zurück auf diese Runde. Gemessen: Kauf-Knopf am iPhone 15 bei 611 px, am
iPhone SE bei 333 px, auf dem Desktop ohne Scrollen im Panel.

## Zu Fuss: derselbe Bildschirm, andere Zahlen (16.09.2026)

Bis dahin hatte nur die Radrunde einen Navigations-Bildschirm. Der grosse Knopf einer
Geh-Runde spielte den ersten Stopp, und der Gast stand mit einer laufenden Geschichte in der
Getreidegasse, ohne zu wissen, wohin. Anton am 16.09.2026: einheitlich wie am Rad, Übersicht
und Knopf gleich, dahinter dieselbe Navigation, „nur dass es halt an Gehen angepasst ist",
und ohne die Bestätigung, dass das Handy in einer Halterung steckt.

**Was gleich ist, mit Absicht:** Übersichts-Seite mit EINEM roten Knopf „Navigation
starten", derselbe Bildschirm (`BikeNavScreen`, der Name blieb, weil er an neun Stellen
zitiert wird), dieselbe Abbiegekarte, dieselbe Zielleiste, derselbe Play-Streifen, dieselbe
Stopp-Liste, dieselbe Kauffläche am gesperrten Halt, dasselbe Gedächtnis für den
Wiedereinstieg (`bike-nav-memory.ts`, jetzt unter dem neutralen Schlüssel `sg-tour-nav:`),
dieselbe Rundtour-Absicherung. Wer die Radrunde kennt, findet sich zu Fuss sofort zurecht.
Auch der Startbildschirm bleibt: `watchPosition()` braucht eine Geste, also gibt es weiter
einen Knopf. Er sagt zu Fuss nur in einem Satz, wofür der Standort gebraucht wird
(„Die Führung von Stopp zu Stopp braucht deinen Standort."); der Halterungs-Hinweis mit dem
Warndreieck ist eine StVO-Sache fürs Rad und fällt weg.

**Was sich unterscheidet, alles an `tours.mode` aufgehängt:**

| Stelle | Rad | Zu Fuss | Warum |
|---|---|---|---|
| Mapbox-Profil (`bike-directions.ts`) | cycling | walking | Dieselbe Zuordnung wie im Runden-Editor; der Gast geht die Linie, die der Admin gesehen hat. Treppen und Gassen sind zu Fuss der Weg, nicht das Hindernis. |
| Zahlentabelle (`bike-nav-core.ts`) | `NAV` | `WALK_NAV` | Auslegungstempo 1,4 statt 5 m/s. Tabelle unten. |
| Kamera (`NavMap.tsx`) | Zoom 17, 58° | Zoom 18, 45° | Näher und flacher: Es zählt die nächste Gasse, nicht die Strasse in 300 m; Hausecken und Plätze liest man flach als Flächen. |
| Kartenausrichtung | Gerätekurs ab 1,5 m/s, sonst Route | immer die Richtung der Route | Bei 1,4 m/s ist der Gerätekurs Rauschen, die Karte zappelte bei jedem Schritt (`MOVING_MPS: Infinity`). |
| Farbstufen des Abbiege-Banners | 30 / 120 m | 10 / 40 m | Dieselben Sekunden (6 und 25), andere Meter. Mit den Rad-Zahlen stünde zu Fuss jede Abbiegung anderthalb Minuten lang rot. |
| Ankunftsschätzung (`nav-format.ts`) | Pauschale 3,3 m/s, gemessen ab 1 m/s | 1,25 m/s, gemessen ab 0,5 m/s | 1 m/s ist zu Fuss fast normales Tempo; mit der Rad-Schwelle fiele der Fussgänger fast immer auf die Pauschale zurück. |
| Vier Texte | „Weiterfahren", Halterungs-Hinweis | „Weitergehen", Standort-Satz | Und „Am Ziel" statt „Wieder am Start", wenn die Runde kein Rundweg ist (`isLoop`, 50 m Toleranz). |

**Die Zahlen zu Fuss** (`WALK_NAV`), gemessen an `antons-hausrunde`: 14 Halte auf 5,6 km,
kleinster Abstand zwischen zwei Halten 106 m. Jede Distanz muss deutlich darunter bleiben,
sonst überlappen zwei Halte im selben Fenster.

| Zweck | Rad | Zu Fuss | Warum |
|---|---|---|---|
| Audio-Spot ankündigen | 200 m | 60 m | Dieselben rund 40 Sekunden. Mehr wäre bei 106 m Halt-Abstand ein Angebot für den übernächsten Halt. Gemessen (nav:check 27): 56 m. |
| Spot als vorbei werten | 100 m | 40 m | 30 Sekunden weitergegangen. Gemessen: 43 m. |
| Kulanz für vorgemerkte Spots | 250 m | 80 m | |
| Sperrzone vor Abbiegung | 140 m | **0 m** | Am Rad eine Sicherheitsregel, zu Fuss bleibt man stehen. In einer Altstadt mit einer Gasse alle 40 m verschluckte die Regel sonst jedes Angebot (nav:check 30). |
| „Dort gewesen" als Luftlinie | 100 m | 45 m | 11 bis 13 m Ortungsfehler plus 25 m Abstand zum Anschauen; unter der Hälfte von 106 m, sonst hakte eine Geschichte den Nachbarn ab. |
| Fenster-Boden | 40 m | 30 m | |
| Gegenrichtung | 60 m, 3 Fixe, aufgehoben nach 25 m | 45 m, 3 Fixe, aufgehoben nach 15 m | Greift über Fenster-Boden + Rückfall auf die globale Suche bei rund 65 bis 85 m Rückweg, also unter einer Minute. Gemessen: 85 m im Kern (nav:check 28), 66 m im Browser (Geh-Simulator d). |
| Ende der Runde | 35 m, 2 Fixe, Annäherung 250 m, Rücknahme ab 90 m | 25 m, 3 Fixe, 120 m, 60 m | Zu Fuss hat man Zeit für einen dritten sauberen Fix. |
| Grösster Fortschritts-Sprung | 400 m + 50 m Zugabe | 150 m + **80 m** Zugabe | Die Zugabe muss den Rücksprung beim Umdrehen decken (unten). |
| Off-Route | 40 m, 3 Fixe, Ruhe 10 s | 35 m, 4 Fixe, Ruhe 20 s | Ein Platz ist zu Fuss der Normalfall: Wer den Residenzplatz diagonal quert, ist 30 m von der Linie am Rand entfernt und nicht verloren. |
| Ausreisser-Filter | 20 m/s | 8 m/s | Doppeltes Joggen. Nicht tiefer: Im Stand streut die Ortung leicht 5 bis 8 m je Sekunde, und das darf kein verworfener Fix sein, sonst friert die Anzeige an jeder Ampel ein (nav:check 31). |

**Zwei Dinge am Kern mussten sich ändern, damit das zu Fuss überhaupt funktioniert:**

1. **Der Kurs über Grund kommt von einem Anker, nicht vom letzten Fix.** Bis dahin wurde er
   zwischen zwei aufeinanderfolgenden Fixen gerechnet, und die liegen am Rad 5 m auseinander,
   zu Fuss aber nur 1,4 m: unter der 3-m-Schwelle, also gab es zu Fuss nie einen Kurs, nie
   die Stichweg-Absicherung und nie einen Umdreh-Hinweis. `NavState.moveAnchor` ist die letzte
   Stelle, von der aus der Gast 3 m weit gekommen ist; er sammelt die Schritte. Am Rad rückt
   er bei jedem Fix weiter, das Ergebnis ist dort dasselbe wie vorher (nav:check 32 hält das
   fest). Dazu zählt die Gegenrichtung nur noch **bewegte** Fixe; ein Fix im Stand lässt die
   Reihe stehen, statt sie zu löschen. Zu Fuss ist nur jeder dritte Fix bewegt, mit dem alten
   „sonst null" kam die Reihe nie über eins.
2. **Die Sprung-Zugabe ist zu Fuss gross (80 m).** Gefunden im Geh-Simulator: Wer umdreht,
   wird vom Fenster-Boden erst festgehalten, bis der Abstand dorthin die Off-Route-Schwelle
   übersteigt; dann fällt die Suche auf die echte Stelle zurück, und das sind auf einen
   Schlag rund 35 bis 85 m. Mit 30 m Zugabe (Deckel 38 m je Sekunde) wurde genau dieser
   Rücksprung verworfen, der Fortschritt fror ein, und statt „Bitte umdrehen" kam nach vier
   Fixen eine Neuberechnung. Die Zugabe darf gross sein, weil räumliche Ausreisser vorher der
   Teleport-Filter fängt; sie begrenzt nur das Schnappen entlang der Linie.

**Geh-Simulator** (Scratchpad `walk.mjs`, nach dem Muster des Fahrsimulators, bewusst nicht
im Repo): Szenarien o (Übersicht → Knopf → Navigation), gate (Text ohne Halterung, Profil
walking), a (ganze Runde), b (250 m abseits), c (Play am Halt rückt die Leiste weiter),
d (Gegenrichtung), e (Neuladen → „Weitergehen, Halt 3 von 14"), g (Ortungslücke → genau eine
Neuberechnung), x (gesperrter Halt 3 → Kauffläche mit Preis und sichtbarem Knopf), z
(Zieleinlauf mit vorbelegtem Gedächtnis: 200 m vor Halt 14 starten → „Weitergehen, Halt 14
von 14", Angebot am Mönchsberg, „Wieder am Start", ein Routen-Abruf). Gemessen am
16.09.2026: Halte 1 bis 13 in Reihenfolge angeboten (Rad-Simulator-Lauf über route_geo), Halte
1 bis 6 auf der Live-Route ohne eine einzige Neuberechnung, dann z für den Schluss; der
Komplettdurchlauf am Stück ist noch offen, weil der Dev-Server zweimal von aussen beendet
wurde (ein fremder `next dev` aus einem anderen Projekt übernahm Port 3000).

Eine Lehre daraus für beide Simulatoren: **abgegangen wird die Live-Route der Seite, nicht
`tours.route_geo`.** Die Navigation holt ihre Linie selbst ab der aktuellen Position, und die
weicht von der gespeicherten Linie des Editors stellenweise ab (anderer Fussweg, andere
Strassenseite). Wer die gespeicherte Linie abgeht, läuft neben der Live-Route und löst
Neuberechnungen aus, die ein Gast, der der Anzeige folgt, nie sähe (gemessen: zwei je
Szenario, und eine davon verdeckte genau den Umdreh-Hinweis, den das Szenario prüfen sollte).

**Gespeicherte eigene Runden** (`/touren/meine/<id>`, aus dem KI-Builder, immer zu Fuss)
haben dieselbe Navigation unter `/touren/meine/<id>/navigation`. Ihr Ziel ist ihr Start
(`getUserTourDetail` setzt `end`), denn der Builder plant nur Rundwege; ohne Ziel endete die
Führung am letzten Halt. Der Rückweg aus der Kasse kennt beide Arten seit demselben Tag
(`tourNavPath` in `lib/url.ts`, geprüft in `npm run pro:check` Nr. 6): Vorher führte er aus
einer eigenen Runde auf `/touren/meine-<id>/navigation`, eine 404. Die Vorschau im Builder
(noch ohne URL) behält den Play-Knopf.

**Was zu Fuss offen bleibt:** Der Kompass. Apple Maps dreht die Karte beim Gehen nach der
Blickrichtung des Geräts; im Browser braucht das `DeviceOrientationEvent` mit einer eigenen
Erlaubnis-Geste auf iOS. Bis dahin zeigt die Karte in Richtung der Route, und wer sich
umdreht, sieht seinen Punkt nach unten wandern und die Ansage „Bitte umdrehen". Und der
Bildschirm bleibt an (Wake Lock), obwohl das Handy zu Fuss oft in der Tasche steckt; ein
Ruhezustand zwischen den Abbiegungen steht schon beim Rad als offen.

## Eine Stimme je Runde (seit 09/2026)

Route 66 spricht Simon, der Giro später Anton, und die Erzählstimme „Toni" bleibt für alles
andere. Damit man das hört, ohne dass eine Runde je zwei Stimmen mischt, ist das Modell so:

- **Text je Punkt und Sprache** (`tour_point_audio`: Sprechtext, Kostproben-Text, Dauer).
- **Dateien je Punkt, Sprache UND Stimme** (`tour_point_voice_files`, Migration 0068). Ein
  Punkt kann in zwei Runden mit verschiedenen Stimmen stecken, weil er für jede Stimme eigene
  Dateien hat. Jede Datei trägt den Hash des Textes, aus dem sie entstand.
- **Die Runde trägt ihre Stimme** (`tours.voice_id`, Pflichtfeld) und liest ausschließlich
  deren Dateien. Fehlt eine Sprache, fällt sie auf die deutsche Datei DERSELBEN Stimme zurück,
  nie auf eine fremde Stimme.
- **Vertont wird nur, was fehlt oder veraltet ist.** „Prüfen" an der Runde zeigt, welche
  Dateien fehlen (auch solche, deren Objekt im Bucket weg ist, wie die sieben Kostproben vom
  15.09.), welche einen älteren Text sprechen und wie viele Zeichen das kostet. Erst danach
  „Vertonen". Ein zweiter Lauf findet nichts mehr.
- **Veröffentlichen sichert die Stimme, nicht die Übersetzung:** jede veröffentlichte
  Station braucht die deutsche Volldatei der Runden-Stimme (Deutsch ist die Rückfall-Sprache
  des Players), und keine Datei darf einen älteren Text sprechen. Fehlende andere Sprachen
  blockieren nicht, der Gast hört dann wie bisher Deutsch, in derselben Stimme; „Prüfen"
  zeigt die Lücke. Ein Stimmwechsel einer Live-Runde ist damit atomar: erst die Dateien der
  neuen Stimme erzeugen, dann die Stimme speichern. Bis dahin spielt die alte Stimme.
- Ersetzte Dateien werden nie sofort gelöscht. Der wöchentliche Waisen-Sweep räumt sie nach
  48 Stunden, und nur, wenn keine Zeile mehr auf sie zeigt (`storage-refs.mjs` kennt die neue
  Tabelle seit demselben Commit wie die Migration).

Die Offenlegung im Player folgt der Stimm-Art (docs/39 §2): KI-Stimme, „Die Stimme von
Simon, per KI gesprochen" oder „Gesprochen von …" bei echten Aufnahmen.

**Alle Stimmen gleich laut (seit 15.09.2026).** Simons geklonte Stimme kam mit -34 LUFS aus
ElevenLabs, Toni mit -16: fast 19 LU, gefühlt ein Viertel der Lautstärke. Geregelt wird das
nicht im Player (`volume` ignoriert iOS, Web Audio verträgt sich schlecht mit Sperrbildschirm
und Hintergrund), sondern in der Datei, einmal beim Erzeugen (`lib/loudness.ts`): -16 LUFS
integriert nach BS.1770-4, dieselbe Messung wie Apple Podcasts und Sound Check, Spitzen unter
-1 dB über einen Vorausschau-Begrenzer, gemessen wird die fertig kodierte Datei. Innerhalb von
±1 LU bleibt eine Datei bytegleich, deshalb blieben Toni und der Bestand (-16,2 bis -16,4)
unangetastet. `npm run loudness:check` hält die Messung gegen ffmpeg `ebur128`;
`npm run tts:normalize-stock` misst den Bestand und zieht Ausreißer nach (Trockenlauf ohne
`APPLY=1`). Von Hand hochgeladene MP3s (echte Aufnahmen, „MP3 wählen" im Punkt-Editor) gehen
denselben Weg: beim Anhängen gemessen, bei Bedarf als neues Objekt angeglichen, die Dauer aus
den Samples statt aus der Dateigröße. Kein Weg in den Bucket führt an der Messung vorbei.

**Jahreszahlen: Ziffern im Text, Wörter für die Stimme (Migration 0070).** ElevenLabs liest
„1945" nicht als „neunzehnhundertfünfundvierzig", in keiner Stimme, und der Sprach-Parameter
seines Normalisierers gilt für unser Modell nicht. ElevenLabs empfiehlt für den Fall selbst
den Weg über ein LLM, und so läuft es: `audio_text` bleibt die geschriebene Fassung mit
Ziffern (Transkript, Editor), `audio_spoken` ist die gesprochene Fassung (Zahlen, Daten,
Einheiten, Abkürzungen ausgeschrieben, wie man sie in der Sprache spricht), und nur die geht
an ElevenLabs (`lib/spoken-text.ts`, aus `lib/tts-files.ts` heraus). Einmal je Textstand,
dann gespeichert; ein Text ohne Ziffern kostet keinen Aufruf. Ein Wächter (`lib/spoken-rules.ts`,
`npm run spoken:check`) lässt nur durch, was ausschließlich Zahlen zu Wörtern macht: jedes
Original-Wort muss als ganzes Wort in derselben Reihenfolge wieder vorkommen, keine Ziffer
darf bleiben. Fällt er zweimal, wird der Originaltext vertont wie bisher und das Logbuch sagt
es (`tts_spoken_failed`). Bestehende Dateien bleiben; „neu vertonen" holt die neue Aussprache.
Der Punkt-Editor zeigt die Sprechfassung je Sprache einklappbar zum Nachsehen.

**Sprech-Einstellungen gehören zur Stimme (Migration 0069).** Stabilität, Ähnlichkeit, Stil,
Tempo und Speaker Boost stehen je Stimme in `tts_voices` und sind unter Einstellungen →
Stimmen editierbar, mit Probehören daneben. Vorher galt für alle Stimmen Tempo 0,9 und
Stabilität 0,55 (Tonis Erzählton), und Simons Klon klang damit weniger nach Simon als in
ElevenLabs direkt, wo jede Stimme ihre eigene Empfehlung hat. Neue Stimmen starten mit den
ElevenLabs-Standardwerten (0,5 / 0,75 / 0 / 1,0 / an), „Empfehlung von ElevenLabs laden" holt
die Werte der Stimme aus dem Konto (Schlüssel braucht dafür `voices_read`). Toni behält seine
alten Werte, damit der Bestand und neue Toni-Dateien gleich klingen. Geänderte Einstellungen
vertonen nichts von selbst neu: Der Text-Hash bleibt gleich, „neu vertonen" je Sprache im
Punkt-Editor holt den neuen Klang, wenn man ihn will.

**Was noch fehlt**, in dieser Reihenfolge: Apple Pay und Google Pay im selben Fenster (der
Sprung zu Stripes Kasse ist der letzte verbliebene Seitenwechsel), und eine Preiszeile vor
dem Start, damit Stopp 3 als Bestätigung ankommt und nicht als Überraschung.

**Drei Fragen gehören vor dem Weiterbauen zu einem Anwalt.** Der EuGH hat am 09.07.2026 in
einem österreichischen Fall entschieden (C-234/25, Sky gegen VKI), dass laufend gepflegte
Angebote digitale Dienstleistungen sind und der Rücktrittsausschluss aus § 18 Abs. 1 Z 11
FAGG dort nicht greift; Sky hatte fast unsere Formel verwendet. Dazu: ob ein Häkchen reicht
oder zwei nötig sind, und der Widerrufsbutton nach § 13a FAGG ab 01.10.2026.

## Was noch offen ist

- **Bekommen wir Stationsdaten für S-Bike freigegeben?** Daran hängt der Leihrad-Schritt,
  der bewusst nicht in v1 ist. Anfrage an den Salzburger Verkehrsverbund, ausdrücklich
  inklusive Stationsbelegung.
- **Ein eigener Fahrmodus-Farbsatz** ist beschlossen, aber noch nicht entworfen.
- ~~Manöver-Texte in 13 Sprachen~~ **erledigt, war ein Fehlalarm.** Hier stand, Mapbox
  liefere nicht alle Sprachen und cs, hu, sk, ko und zh bräuchten eigene Bausteine. Am
  24.08.2026 gegen die echte API gemessen: Alle 13 Sprachen kommen als echte Übersetzung
  zurück, und `bike-directions.ts` übergibt den Sprachparameter längst. Was bleibt, ist
  eine Stilfrage: Die Texte nennen Straßennamen ("Leicht nach links auf
  Kreuzbergpromenade abbiegen"), und ein deutscher Straßenname hilft einem Gast aus Korea
  wenig. Ein sichtbarer Anker wäre besser ("nach der Brücke rechts"), aber den kennt nur,
  wer die Route zur Autorenzeit vor sich hat.
- ~~**Der Testhaken muss weg.**~~ **erledigt am 25.08.2026.** `lib/test-sbike-tour.ts`,
  `lib/test-sbike-slug.ts`, der Footer-Link und beide Aufrufstellen sind entfernt, sobald es
  eine echte Runde in der Datenbank gab. Die Parsch-Runde war nie eine Runde, sondern eine
  Attrappe mit erfundenen Stationen und geliehener Vertonung; sie stand nur, weil `mode`
  sonst nirgends "bike" werden konnte. Vorher nötig war die Spalte: **ebenfalls erledigt am
  25.08.2026:** Migration 0064 legt das Enum `tour_mode` und die Spalte `tours.mode` an
  (Default `walk`), `lib/tours.ts` liest sie an allen drei Stellen statt hart "walk"
  zurückzugeben, und das Admin-Formular hat ein Feld "Fortbewegung". Alle Lesestellen fangen
  eine fehlende Spalte ab, damit die Seite auch vor der Migration aufgeht. Was jetzt noch
  fehlt, ist die Runde selbst: Gebiet, sieben Punkte, Texte, Vertonung.
