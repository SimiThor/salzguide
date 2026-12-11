# EU AI Act: KI-Transparenz bei SalzGuide (Stand 02.08.2026)

Dieses Dokument ist der Compliance-Nachweis zur KI-Verordnung (EU) 2024/1689 ("AI Act")
für salzguide.com. Es hält fest, welche KI-Funktionen es gibt, welche Pflicht wofür gilt,
was umgesetzt ist (mit Dateipfaden) und was bewusst nicht. Wer eine KI-Funktion baut oder
ändert, gleicht sie gegen dieses Dokument ab.

## 1. Rechtsgrundlage (geprüft am 02.08.2026, drei unabhängige Quellen)

- **Art. 50 gilt seit 02.08.2026** (Art. 113 AI Act). Der **Digital Omnibus on AI**
  (EU-Amtsblatt 24.07.2026) verschiebt einzig die maschinenlesbare Kennzeichnung nach
  Art. 50(2) für Systeme, die vor dem 02.08.2026 am Markt waren, auf den **02.12.2026**.
  Inhalte von vor dem 02.08.2026 müssen nicht rückwirkend gekennzeichnet werden.
- **Art. 50(1)** (Anbieterpflicht): Wer mit einem KI-System direkt interagiert, muss das
  erkennen können; Ausnahme "offensichtlich" ist eng auszulegen. Info spätestens bei der
  ersten Interaktion, klar, erkennbar, barrierefrei (Art. 50(5)).
- **Art. 50(2)** (Anbieterpflicht): Ausgaben generativer Systeme (Text, Bild, Audio,
  Video) maschinenlesbar als KI-generiert kennzeichnen, "soweit technisch machbar".
- **Art. 50(4)** (Betreiberpflicht): Deepfakes offenlegen. KI-Text nur dann, wenn er die
  Öffentlichkeit über Angelegenheiten von öffentlichem Interesse informiert UND keine
  menschliche Prüfung mit redaktioneller Verantwortung stattfindet.
- **Anbieter-Begriff** (Art. 3 Nr. 3): Wer auf einer GPAI-API (Claude) ein System unter
  eigener Marke betreibt, ist Anbieter DIESES Systems. Für "Toni" sind wir also Anbieter;
  Anthropic bleibt Anbieter des Modells.
- **Deepfake** (Art. 3 Nr. 60) umfasst auch Inhalte, die bestehenden **Orten** ähneln und
  fälschlich echt wirken. Fotorealistische KI-Bilder von Salzburger Orten wären Deepfakes.
- **Strafen**: Art. 99(4)(g) bis 15 Mio. € oder 3 % Weltumsatz; für KMU gilt der
  **niedrigere** Wert (Art. 99(6)).
- **Art. 4 KI-Kompetenz** gilt seit 02.02.2025 für Anbieter und Betreiber.
- Auslegungsquellen: Kommissions-**Leitlinien zu Art. 50** (final 20.07.2026) und
  **Code of Practice on Transparency of AI-generated Content** (final 10.06.2026,
  freiwillig; wir richten uns inhaltlich danach, unterzeichnen aber nicht).
- Österreich: **KI-Servicestelle bei der RTR** (KISG) ist Anlauf- und Beratungsstelle.

## 2. Einstufung je Funktion

| Funktion | Unsere Rolle | Pflicht | Umsetzung |
|---|---|---|---|
| Toni-Chat (Claude API, eigene Marke) | Anbieter | 50(1)+(5) sofort, 50(2) spätestens 02.12.2026 | Greeting nennt KI (Ai.greeting, alle 13 Sprachen), Disclaimer in jedem Zustand sichtbar inkl. Paywall (AiAssistant.tsx), Header "dein KI-Local", maschinenlesbar: aiGenerated-Feld + X-AI-Generated-Header (api/ai/chat/route.ts) und data-ai-generated im DOM (AiMessage.tsx) |
| Toni-Chat in der **iOS-App** (5. Tab, `POST /api/app/v1/toni`, derselbe Kern wie das Web) | Anbieter | 50(1)+(5) sofort, 50(2) spätestens 02.12.2026; dazu App-Store-Richtlinie 5.1.2(i): ausdrückliche Einwilligung, bevor personenbezogene Daten an eine Dritt-KI gehen | Einmalige Einwilligung vor der ersten Nachricht (Anthropic/Claude, was gesendet wird: Nachricht, Verlauf des Gesprächs, App-Sprache; keine Standortdaten, kein Tracking), je Gerät gespeichert, im Profil widerrufbar. KI-Hinweis in jedem Zustand sichtbar (Ai.disclaimer + Link auf die Datenschutzerklärung; /ki hat keine App-Fassung), Greeting nennt die KI, maschinenlesbar: `aiGenerated`-Feld + `X-AI-Generated`-Header, in der App als Accessibility-Hinweis an der Antwort |
| Spot-, Event-, Home-Texte: KI-Entwürfe + 8 KI-Übersetzungen | Betreiber (Redaktion) | 50(4) nicht einschlägig: Reisetipps sind kein "öffentliches Interesse" im Sinn der Kommissions-FAQ, UND es gilt die Ausnahme menschliche Prüfung + redaktionelle Verantwortung (Anton) | Redaktions-Workflow in §4; freiwillige Offenlegung auf /ki |
| Insider-Tipps in Ich-Form benannter Locals | Betreiber | 50(4) nicht einschlägig, aber Irreführungsrisiko (UWG) | Regel in §4: nur mit Freigabe der benannten Person; Kommentar an generateSpotTexts (admin-actions.ts) |
| Audio-Touren: synthetische Erzählstimme „Toni" (ElevenLabs, Stimm-Art `synthetic`) | Betreiber (ElevenLabs ist TTS-Anbieter) | Kein Deepfake (imitiert keine bestimmte reale Person), Offenlegung trotzdem: Vertrauen + UWG | Sichtbarer Hinweis Tours.aiVoice im Player-Peek (VoiceDisclosure.tsx in TourView + ArrivalSheet), `data-ai-voice="synthetic"`, ehrliches Tours.subtitle, Abschnitt auf /ki |
| Audio-Touren: **geklonte Stimme eines benannten Teammitglieds** (ElevenLabs Voice Clone, Stimm-Art `cloned`, seit 09/2026 je Runde wählbar, Tabelle tts_voices) | Betreiber | **Art. 50(4) einschlägig**: Audio, das einer bestehenden realen Person ähnelt und echt wirkt (Art. 3 Nr. 60). Offenlegung ist PFLICHT, nicht freiwillig. Zusätzlich Persönlichkeitsrecht/DSGVO der Person: nur mit schriftlicher Einwilligung zu Klonung UND Nennung | Namensnennung im Player-Peek VOR Play (Tours.aiVoiceClone: „Die Stimme von {name}, per KI gesprochen"), `data-ai-voice="cloned"` maschinenlesbar, Abschnitt auf /ki. Einwilligungen in §8. Widerruf = Runde im Admin auf eine andere Stimme stellen, neu vertonen, alte Dateien räumt der Waisen-Sweep |
| Audio-Touren: echte Aufnahme einer Person (Stimm-Art `human`, manuell hochgeladene MP3) | keine KI | keine 50er-Pflicht | Der Player sagt es trotzdem (Tours.humanVoice: „Gesprochen von {name}"), damit die drei Fälle für Hörer unterscheidbar bleiben |
| Gesprochene Ansagen der Wanderführung in der App (feste Sätze wie "Du bist vom Weg abgekommen", ElevenLabs, Stimme `tts_voices.is_nav`, Migration 0077) | Betreiber | Gleiche Einstufung wie die Audio-Touren: Ist die Ansage-Stimme eine Kunststimme, gilt `synthetic`; ist sie ein Klon, ist Art. 50(4) einschlägig (Offenlegung mit Namen Pflicht, Einwilligung der Person muss die Navigation ausdrücklich einschließen, nicht nur Touren) | Die Manifest-Route liefert Name, Art und Person der Stimme (nie die ElevenLabs-ID). Die App zeigt auf dem Wanderbildschirm die Zeile der Stimm-Art (Tours.aiVoice / Tours.aiVoiceClone), solange Clips statt der System-Stimme sprechen. Ohne aktive Stimme spricht die System-Stimme des Handys, dann ist nichts offenzulegen |
| Eigene Runden (TourBuilder im Web und Runden-Bauer in der App, KI wählt Stopps + Name + Emoji) | Anbieter | 50(1) | Alle Bauer-Texte nennen die KI und die Quelle (`Tours.buildLead`, `buildCardSub`, `buildCardSubPro`, `buildProTeaser`: "die KI baut dir aus unseren Spots ...", Antons Entscheidung 27.10.2026), dazu das Sparkle-Symbol auf Karte und Knopf (Web und App gleich). Die Stimme der fertigen Runde trägt den KI-Hinweis des Players. Name und Emoji laufen durch stripEmDash bzw. werden auf ein Zeichen gekappt und sind als KI-Ausgabe in diesem Dokument erfasst |
| Intro-Flyover-Videos | keine KI (Playwright + Mapbox, deterministisch) | keine | dokumentiert, §5 |
| Fotos, Blur-Teaser, Icons | im Regelfall keine KI (sharp); AUSNAHMEN tragen media.ai_origin bzw. LandingImage.aiOrigin und damit das sichtbare KI-Label | 50(4) nur bei Deepfake; Teil-Bearbeitungen ohne Sinn-Änderung sind Standard-Bearbeitung (Ausnahme) | Marker-System seit 08/2026, §5a |
| Startseiten-Hero, Desktop-Variante (Ränder mit KI verbreitert, Mitte = echtes Foto) | Betreiber | KEIN Deepfake i.S.v. Art. 3 Nr. 60: Motiv, Ort und Aussage unverändert, die Verbreiterung ist Standard-Bearbeitung ohne wesentliche Sinn-Änderung (Kriterien der Kommissions-FAQ, doppelt geprüft 03.08.2026). Label daher FREIWILLIG | Entscheidung Anton 03.08.2026: dezent labeln ('extended'), nur auf der Desktop-Variante sichtbar (md-Grenze = picture-Umschaltpunkt); Handy zeigt das echte Foto ohne Label |
| Neuigkeiten als Mitteilung (Admin › Mitteilungen › Neuigkeit, docs/43, 12/2026): KI schlägt aus dem Anlass Titel und Text vor und übersetzt die freigegebene Fassung in alle Sprachen | Betreiber (Redaktion) | 50(4) nicht einschlägig (kein Text zu Angelegenheiten von öffentlichem Interesse), dazu menschliche Prüfung: Der deutsche Text und jede Übersetzung stehen offen und änderbar im Admin, gesendet wird nur nach ausdrücklicher Bestätigung mit Gerätezahl | Redaktions-Workflow §4; Vorschlag nur auf Knopfdruck (AiButton), Übersetzung erst nach der deutschen Freigabe, alle Texte durch stripEmDash |
| Admin › Neuer Spot (12/2026, lib/spot-create-actions.ts): KI schlägt aus den Schreibweisen von Google und Mapbox einen Namen und eine Unterkategorie aus einer festen Liste vor und sucht per Web-Recherche den offiziellen Namen (wie sich der Ort selbst nennt bzw. wie der Tourismusverband eine Wanderung führt, officialName); danach schreibt generateSpotTexts die deutschen Texte automatisch | intern / Betreiber (Redaktion) | 50(1) durch Offensichtlichkeit erfüllt (nur Admins), Texte wie Zeile „Spot-, Event-, Home-Texte“ | Vorschläge sind sichtbar markiert („Vorschlag“) und änderbar; ein Name ohne gemeinsames Wort mit Eingabe, Schreibweisen der Dienste oder Adresse wird verworfen, ein selbst geänderter Name nie überschrieben; gespeichert wird nur als Entwurf, Veröffentlichung erst nach Übersetzung und Prüfung (§4). An die KI gehen nur Ortsname, Adresse und Art des Ortes, keine Personendaten |
| Admin-KI-Werkzeuge (Texte, Events, Insights) | intern | 50(1) durch Offensichtlichkeit erfüllt (Sparkle-Knöpfe, Admins wissen es) | AiButton.tsx + AiSparkle.tsx |
| Haiku-Klassifizierer für anonyme Chat-Insights | intern, kein Nutzerkontakt | keine 50er-Pflicht | anonym per Design, docs/34 §C zur Analytik |
| Toni-Avatar, auch als bewegte Figur im Chatkopf der iOS-App (Clips mit Kling aus dem Avatar erzeugt, 12/2026) | Bild und Clips sind KI-generiert (Anton, 02.08.2026 bzw. 09.12.2026) | kein Deepfake-Fall (Kunstfigur, kein echter Ort, keine echte Person), Offenlegung freiwillig | Satz auf /ki (AiTransparency.toniBody) |
| Zeile unter Toni in der iOS-App („sucht Wanderwege am Gaisberg“): Apple Intelligence am Gerät (FoundationModels) ordnet die Frage einem festen Thema und Ort zu, ab 12/2026 | Betreiber eines fremden Modells, nur intern | keine 50er-Pflicht: Niemand interagiert mit diesem Modell, und es erzeugt keine Inhalte für Nutzer; die Zeile stammt aus einem festen, von uns geschriebenen Textpool. Datenschutz: läuft nur auf dem iPhone, nichts verlässt das Gerät | Satz in der Datenschutzerklärung, Punkt o) (09.12.2026); Regeln im App-Repo doku/TONI_FIGUR.md |

## 3. Maschinenlesbare Kennzeichnung: Machbarkeits-Notiz (Art. 50(2))

Toni liefert kurze, interaktive Chat-Texte. Robuste Text-Wasserzeichen existieren dafür
nach aktuellem Stand nicht (der Code of Practice behandelt Wasserzeichen und signierte
Metadaten primär für Bild, Audio, Video und Dateiformate mit Metadaten). Wir kennzeichnen
deshalb auf jeder Auslieferungsschicht, die wir kontrollieren:

1. API-Antwort: Feld `aiGenerated: true` + Header `X-AI-Generated: true`
   (src/app/api/ai/chat/route.ts),
2. DOM: `data-ai-generated="true"` an jeder KI-Nachricht (src/components/ai/AiMessage.tsx),
3. sichtbar: Disclaimer + Greeting (Art. 50(1), wirkt zugleich als Label).

Das ist "soweit technisch machbar" im Sinn von Art. 50(2) und folgt dem Metadaten-Ansatz
des Code of Practice. Frist für Bestandssysteme wäre der 02.12.2026; umgesetzt seit
02.08.2026. Die gespeicherten MP3s der Audio-Touren erzeugt ElevenLabs (deren
Anbieterpflicht); optionales Härten unsererseits (ID3-Tag "AI-generated" beim Upload in
tour-pool-actions.ts) steht als Phase 2 offen.

## 4. Redaktions-Workflow (die Ausnahme in Art. 50(4), die uns trägt)

- JEDER veröffentlichte Text läuft durch das Admin: KI liefert Entwürfe, ein Mensch
  (Anton) prüft, ändert oder verwirft inhaltlich (inkl. Faktencheck) und speichert.
  Reine Rechtschreibprüfung würde laut Kommissions-FAQ nicht genügen; unsere Prüfung ist
  inhaltlich (Spot-Fakten, Ton, Sicherheitshinweise).
- Events aus der Wochen-Recherche entstehen IMMER als `status: "draft"` und werden erst
  durch einen Menschen veröffentlicht (event-research.ts).
- Insider-Tipps in Ich-Form: nur live, wenn die benannte Person den Text freigegeben hat
  (Kommentar an generateSpotTexts in admin-actions.ts).
- Redaktionelle Verantwortung: Anton Steiner (wie Impressum/Blattlinie).
- Der Em-Dash-Stripper (lib/em-dash.ts) ist eine Stilregel und keine Umgehung von
  Kennzeichnungspflichten: Die Offenlegung passiert über Chat-Kennzeichnung, /ki und
  diesen Nachweis, nicht über Satzzeichen.

## 5. Was ohne KI läuft (Negativ-Abgrenzung)

- Intro-Videos: Playwright nimmt die echte Mapbox-3D-Route auf (scripts/render-intro.ts),
  deterministisch, kein generatives Modell. Damit außerhalb von Art. 50(2)/(4).
- Fotos: von Menschen aufgenommen, nur WebP-Re-Encoding (lib/image-upload.ts).
  Blur-Teaser: deterministisches sharp-Resize (lib/blur-preview.ts).
- Keine Emotionserkennung, keine biometrische Kategorisierung (Art. 50(3) leer),
  keine vollständige KI-Bildgenerierung im Produkt.
- REGEL (verschärft 03.08.2026): KEINE fotorealistischen, VOLL KI-generierten Bilder oder
  Videos von echten Orten oder Personen; das wären Deepfakes (Art. 3 Nr. 60) mit
  Labelpflicht, und wir wollen sie grundsätzlich nicht. KI-BEARBEITUNGEN echter Fotos
  (Retusche, Rand-Erweiterung für Breitbild) sind erlaubt, MÜSSEN aber beim Speichern
  als ai_origin markiert werden (§5a). Erst dieses Dokument erweitern, dann bauen.

## 5a. Bild-Marker ai_origin (seit 08/2026)

Jedes hochgeladene Bild kann eine KI-Herkunft tragen. EINE Werte-Quelle:
src/lib/ai-origin.ts ('generated' | 'edited' | 'extended' | null = ohne KI).

- Rechtliche Einordnung (doppelt geprüft am 03.08.2026 gegen Kommissions-FAQ und
  Praxisleitfäden): Die MASCHINENLESBARE Markierung nach Art. 50(2) ist Pflicht des
  WERKZEUG-Anbieters (z. B. Adobe/Firefly), nicht unsere. Unsere Betreiberpflicht aus
  Art. 50(4) greift nur bei Deepfakes. Teil-Bearbeitungen ohne wesentliche Änderung von
  Inhalt/Semantik sind ausgenommen (Standard-Bearbeitung). Unser sichtbares Label ist
  bei 'edited'/'extended' also FREIWILLIG (Vertrauen), bei einem fotorealistischen
  'generated'-Bild echter Orte/Personen wäre es PFLICHT; solche Bilder sind per Regel
  in §5 aber ohnehin verboten.
- Speicherung: media.ai_origin (Migration 0062, Spot-Fotos, eine Schreibstelle
  writeSpotImages) und LandingImage.aiOrigin (home_content.media, Parser
  lib/landing-media.ts). Beim Foto-Ersetzen und Speichern wird der Wert wie der
  Alt-Text am BILD mitgeführt.
- Admin: Kachel-Umschalter im PhotoUploader (Spot-Fotos) und Auswahl je Startseiten-Slot
  (HomeMediaManager).
- Anzeige: EIN Bauteil AiImageBadge.tsx (dunkle Glas-Pille, Marken-Sparkle, Text aus
  AiMedia.* in 13 Sprachen, data-ai-origin als maschinenlesbares Attribut).
- VOLLSTÄNDIGE Abdeckung (seit 03.08.2026, zweiter Durchgang): Die Offenlegung muss
  spätestens bei der ERSTEN Exposition stehen (Art. 50(4)+(5)), und die erste Exposition
  eines Hero-Fotos ist meist eine Karte. Deshalb ist imageAiOrigin ein PFLICHTFELD in
  SpotCardData: TypeScript zwingt jeden neuen Karten-Erzeuger, den Wert zu liefern.
  Verdrahtet sind ALLE Flächen mit Spot-Fotos:
  Spot-Detail (Hero, Galerie, Lightbox über den Galerie-Kontext), Explore-Karussell
  (SpotCard), Desktop-Panel (SpotCardDesktop), Karten-Sheet (SpotSheet),
  Startseiten-Featured (FeaturedSpots), Ähnliche Spots (Detailseite), Gespeichert
  (SavedSpots), Toni-Chat-Spotkarten inkl. Wasser-Empfehlungen (AiSpotCard),
  /wasser-Seeliste, Startseiten-Hero (je picture-Variante).
- Grenzfälle, bewusst OHNE sichtbares Label (Begründung je Fall):
  - 48px-Thumbnails (/wasser-Liste): Label wäre unleserlich; das data-ai-origin-Attribut
    sitzt trotzdem am Element, das sichtbare Label trägt die nächste größere Fläche.
  - Blur-Teaser gesperrter Pro-Spots (~160px, stark unscharf): kein erkennbarer
    Bildinhalt, damit keine Exposition im Sinn von Art. 50(4); das echte Foto erscheint
    erst nach Freischaltung, dann mit Label.
  - og:image / Link-Vorschau (WhatsApp & Co.): rohe Bild-URL an fremde Plattformen, ein
    Overlay ist technisch nicht möglich. Deshalb bleibt die harte Regel aus §5: kein
    'generated' bei fotorealistischen Ortsbildern; für 'edited'/'extended' ist das Label
    ohnehin freiwillig.
  - Alte Toni-Chat-Verläufe: gespeicherte Karten von vor 08/2026 tragen das Feld nicht;
    Inhalte von vor dem 02.08.2026 sind laut Kommissions-FAQ nicht rückwirkend zu
    kennzeichnen.
- Andere Bildspalten OHNE Marker (events.image_url, tour_points.image_url,
  tours/areas.cover_url, locals.avatar_url): dort gilt die Regel aus §5 (keine
  KI-Bilder verwenden). Wer sie doch braucht: ERST Spalte + Badge nachziehen wie bei
  media.ai_origin, DANN hochladen. Toni-Avatar: als KI-Bild auf /ki offengelegt.
- WebP-Re-Encode beim Upload entfernt eingebettete Herkunfts-Metadaten (C2PA) des
  Werkzeugs; unser ai_origin-Marker ist der Ersatz auf Plattform-Ebene. Optionales
  Härten (Metadaten durchreichen) wäre Phase 2.

## 6. Sichtbare Transparenz (Nutzerseite)

- /ki ("Mit Liebe und KI gemacht"): erklärt alle KI-Hilfen in 13 Sprachen,
  src/app/[locale]/ki/page.tsx, Namensraum AiTransparency. Seit 03.08.2026 sagt der
  Abschnitt "Was ohne KI läuft" ehrlich, dass einzelne Bilder mit KI erweitert und
  am Bild gekennzeichnet sind. Seit 09/2026 sagt AiTransparency.voiceBody nicht mehr
  "Es spricht keine echte Person": Manche Runden sprechen mit der KI-Kopie der Stimme
  eines Teammitglieds, mit dessen Zustimmung, und welche, steht direkt beim Player.
- Stimmen der Audio-Touren: EIN Bauteil VoiceDisclosure.tsx entscheidet aus der Stimm-Art
  (tts_voices.kind) zwischen Tours.aiVoice, Tours.aiVoiceClone und Tours.humanVoice und
  setzt `data-ai-voice`. Es steht im Player-Peek (TourView) und im Ankunfts-Sheet der
  Radnavigation (ArrivalSheet), also überall dort, wo ein Play-Knopf ist, und sichtbar,
  BEVOR jemand drückt. Eine Runde hat genau eine Stimme (tours.voice_id), deshalb reicht
  ein Hinweis je Runde.
- Fußzeile: Legal.aiMotto verlinkt /ki (LegalFooter.tsx). Chat verlinkt /ki neben dem
  Disclaimer (Ai.transparencyLink). Sitemap führt /ki, llms.txt nennt die KI-Nutzung.
- iOS-App: Toni steht im 5. Tab. Vor der ersten Nachricht erscheint die Einwilligung (Link auf die Datenschutzerklärung, §3d); der KI-Hinweis steht unter dem Eingabefeld, auch am Tageslimit.
- Datenschutzerklärung §3d: Anthropic-Übermittlung, Chat-Verlauf (24-Monate-Frist,
  data-retention.ts aiConversations), Personalisierung über gemerkte Spots, Verweis /ki.

## 7. Art. 4 KI-Kompetenz (seit 02.02.2025)

Team: Anton (Betrieb/Redaktion) und Simon (Merges). Maßnahmen: dieses Dokument als
Pflichtlektüre bei Änderungen an KI-Funktionen; einmal jährlich (erstmals 08/2027) die
Kommissions-Leitlinien zu Art. 50 und die RTR-FAQ auf Änderungen prüfen; bei neuen
KI-Features vor dem Bau die Einstufungstabelle in §2 ergänzen.

## 8. Offene Punkte

- [ ] Phase 2 (optional): ID3-Metadaten in Audio-MP3s beim Upload.
- [ ] DPAs abschließen: Anthropic und ElevenLabs (docs/35 §Auftragsverarbeiter).
- [ ] Einwilligungen Stimm-Klone schriftlich ablegen, BEVOR die Stimme in einer
      veröffentlichten Runde spricht: Simon (Klonung + Nennung im Player, Datum: ____),
      Anton (sobald geklont, Datum: ____). Dazu die ElevenLabs-Bedingungen für Voice
      Clones (Zustimmung der gesprochenen Person) einmal geprüft ablegen.
- [x] Einwilligung Simon für gesprochene Navigations-Ansagen (Migration 0077): von Simon bestätigt (Antons Auskunft, 29.10.2026); seine Stimme ist seit 29.10.2026 die Ansage-Stimme. Die schriftliche Einwilligung oben muss die Navigation ausdrücklich mit nennen.
- [ ] 02.12.2026: Frist-Check Art. 50(2) (bei uns bereits erfüllt, nur bestätigen).
- [ ] Jährlicher Review 08/2027 (§7).
