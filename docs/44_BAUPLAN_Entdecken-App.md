# Bauplan: neue Entdecken-Startseite in der iOS-App (Etappe 4)

Stand 14.12.2026. Read-only erarbeitet aus `salzguide-ios` **origin/main** (Version 1.4). Alle `path:line`-Angaben beziehen
sich auf origin/main. Server-Seite: docs/41 (`/explore/home`, `/explore/search`), Web-Gegenstück: PR #387.
Die App-Sitzung baut in einem eigenen Worktree von origin/main (eigenes `SG_BAU`), nie im Checkout einer anderen Sitzung.

## 0. Entscheidungen für Anton
1. **Wasser-Eintrag:** `UtilityEntryRow` (ExploreView.swift:147-155) fällt aus dem Feed (Vier-Reihen-Regel, Web lässt ihn auch weg).
   Events kommen nur als Idee "events" zurück, solange `utility.showsEventsEntry` gilt (wie Web `hasEvents`). Wo lebt Wasser?
2. **Teaser-Zählung:** Die App hat keine `/track`-Route (docs/41:182 plant sie, `src/app/api/app/v1/` hat keinen `track`-Ordner).
   Die App trägt `surface` am `ProGateRequest`, sendet aber nichts, bis die Route existiert.
3. **Texte:** Die neuen `Explore.*`-Schlüssel kommen mit PR #387 (feedWhere, feedFirstVisit, feedIdeas, feedSecrets,
   feedSecretsPro, driveTime, driveStart, secretsCount, secretsLine, showMap, showList, search*, regionSecrets, ideaSecrets,
   spotCount, seasonEmpty, backToExplore). Erst #387 mergen, dann `./app.sh strings`.

## 1. API (Paket SalzAPI)
- Neu `Pakete/Sources/SalzAPI/ExploreHome.swift`, Spiegel von `app-api-types.ts` / `explore-feed.ts` / `explore-home-shape.ts`:
  `AppExploreHome {lang, tier, summer, winter}` mit `subscript(season:)`; `HomeSeason {firstVisit?, regions, ideas, secrets}`;
  `HomeRegion {key, name, line?, driveMinutes?, coverSlug?, slugs, lockedCount}`;
  `HomeIdea {key, kind: IdeaKind (OpenStringEnum, OpenEnum.swift:5-19), title, line?, coverSlug?, slugs, lockedCount}`;
  `HomeSecrets {count, slugs}`; `AppExploreSearch {lang, tier, q, spots:[{slug, match, snippet?}], lockedCount, regions, ideas, categories}`.
- `APIClient.swift`: `exploreHome(lang:)`, `exploreSearch(q:season:lang:)`. **Falle:** `makeRequest` überschreibt `queryItems`
  (APIClient.swift:184), Parameter `query: [URLQueryItem] = []` ergänzen. 429 wird schon `.rateLimit` (APIError.swift:71).
- Fixtures `explore-home-de.json`, `explore-search-de.json` (Gast, per curl); Tests in DecodingTests (unbekanntes `kind`) und
  APIClientTests (Query, 429).

## 2. Stores (Paket SalzApp)
- `AppAPI.swift:4-15`: beide Methoden, **ohne** Default im Protokoll (Debug-Hüllen würden den Feed still schlucken). Alle
  Konformer nachziehen: DebugLaunch.swift:474, :524; StoreDebug.swift:107; FakeAPI.swift:7; OfflineSpotRobustnessTests.swift:479;
  OfflineSpotStoreTests.swift:54; ToursTestSupport.swift:67.
- Neu `ExploreHomeCache.swift` nach Vorbild `FileExploreCache` (ExploreCache.swift:16-75) in **eigenem Ordner**
  `explore-home-cache`. **Falle:** `write` löscht alle fremden Dateien im Ordner (ExploreCache.swift:62-68).
- `ExploreStore`: `home: AppExploreHome?`; in `reload()` (:62-101) parallel zu `explore` unter demselben Ticket laden;
  bei Fehler Speicher/Cache behalten, sonst nil = alte Regale als Rückfall. `restore`, `clear`, `clearCache` mit.
  **Sicherheit:** Home nur nutzen, wenn `home.tier == data.tier`.
- Ableitung `feed(for: Season)`: Slugs gegen `data.spots` (nur `!locked`, in Saison); Unbekanntes fällt weg; Region/Idee ohne
  Spot fällt weg. `lockedPreviews` = erste 3 `previewUrl` gesperrter Spots der Saison. `ExploreSelection` (home, region, idea,
  category, secrets, search). `pins` für home unverändert lassen (OnboardingDemoScreen.swift:194).
- Neu `ExploreSearchStore` (@Observable, in AppSession neben `explore`): Mindestens 2 Zeichen, Server; bei rateLimit, network,
  unavailable, 5xx, decoding lokal suchen (nur Titel offener Spots, Regionsnamen, Ideentitel). Normalisieren wie
  `searchCacheKey`. Letzte 3 Suchen in UserDefaults, in `clearPersonalData` löschen. Regionen/Ideen gegen `feed(for: season)` auflösen.
- Tests: Feed-Zuordnung, gesperrter Slug nie sichtbar, Tier-Abweichung, Kaltstart offline, Rückfall; Suche: 429/offline lokal,
  "fuschl", ß, gesperrte Titel nie, späte Antwort per Ticket verworfen.

## 3. Hülle, Navigation, Start
- `ExploreRoute` in AppModel.swift (neben `SpotRoute` :30); `shell.explorePath` (AppShell.swift neben `savedPath` :166);
  `openSpot` (:421-440) setzt den Explore-Pfad nicht zurück.
- Startet voll offen: `initialStop` (:596) und `DebugLaunch.sheet` (:177) auf `.large`.
- Karte folgt der Auswahl: `mapPins` (:828), `mapFitKey` (:861) mit Auswahl; `allowFit` (:928) um `|| !gate.revealed` ergänzen,
  sonst kommt bei `.large` nie `onFramed` (ExploreMapView.swift:577) und der Start hängt 2,5 s.
- Start wartet auf den Feed: `LaunchGate.mapRequired`; `evaluate()` (LaunchCover.swift:106-111) ohne Kartenpflicht, wenn das
  Sheet groß ist und kein Panel. iPad, Mac, offenes Duo warten weiter auf die Karte. Tests in LaunchGateTests.
- `SwipeBackEnabler` (Components.swift:352-390) bekommt `canBegin`, damit eine offene Spotkarte das Zurückwischen sperrt.

## 4. ExploreView und Seiten im Sheet
- Muster von Saved (SavedView.swift:25-60): `NavigationStack(path:)` ohne Systemleiste, `sheetPageHeader`, SwipeBackEnabler.
- Spotkarte bleibt über der aktuellen Seite: `ExploreSpotHost(depth:)` zeigt `SpotDetailView` nur auf der obersten Seite;
  Schließen führt zurück zur Region.
- Höhe entscheidet: groß = ganze Seite, halb/Peek = nur die Auswahl (Kopfzeile + eine waagrechte Reihe, **keine** senkrechte
  ScrollView). Kompakte Kopfzeile schreibt `stripBottom`, Reihe schreibt `firstShelfHeight` (wie :102-104, :161-172).
- Knopf "Karte" setzt nur `shell.stop = .medium`, ausgeblendet per `if`, nicht im Panel.
- Neu `ExploreFeedView.swift`: Saison-Schalter links (SeasonPill, MapChrome.swift:159-189), Suchfeld; ein `ConnectionNote`;
  Reihen in Web-Reihenfolge: Wohin geht's (Regionen mit Fahrzeit), Erster Besuch, bis 4 Ideen (tours → Tab 1, events →
  `utilitySheet = .events`, spots → Seite), Geheimtipps (Gast: eine ruhige Kachel mit Zahl und 3 unscharfen Vorschauen →
  ProGate `.exploreSecrets`; Pro: echte Karten). Ohne `home` die alten Regale (`LegacyExploreList`).
- Neu `ExplorePages.swift` (Region, Idee, Kategorie, Geheimtipps): Kopf, Titelbild, Zeile + Fahrzeit, Raster, am Ende eine
  Teaser-Kachel bei `lockedCount > 0` → ProGate `.exploreRegion` / `.exploreIdea`.
- Neu `ExploreSearchView.swift`: Pillen + letzte Suchen; Entprellen per `.task(id:)` + 300 ms + Live-Stand prüfen;
  Gruppen Regionen/Ideen/Spots (je 3, gesamt 8), gesperrte Treffer als eine Zeile → ProGate `.exploreSearch`;
  Rückfall: online eine Zeile, offline nur ConnectionNote; keine Treffer: Hinweis, Toni nur wenn verfügbar.
- `ProGateRequest` (AppModel.swift:21-27) bekommt `surface` mit `explore_secrets`, `explore_region`, `explore_idea`,
  `explore_search` (gleich wie Web).
- Saison: `store.season` bleibt die Quelle; fehlt die geöffnete Seite in der neuen Saison, zurück.
- Gerüst `ExploreFeedSkeleton` nur aus Skeletons.swift (:16, :117).

## 5. Gerätegrößen
- `FeedMetrics(width:)`: Reihe bis 8 unter 700 pt, sonst 12; große Karten `min(300, w*0.76)`, ab 600 pt 2,3 sichtbar;
  Regionen ~2,6 am Handy, 4,5 ab 600 pt; Raster 2/3/4 Spalten ab 0/600/900 pt.
- Kleines iPhone: Kopf + Suche + Anfang Regionen sichtbar. Quer: `mediumHeight` bleibt bei 0,75 gedeckelt, am Gerät prüfen.
- iPad/Mac/offenes Duo: Panel 380-420 pt (AppShell.swift:998), immer groß, kein Karte-Knopf, Pins folgen. Mac nur `appSheet`.
- Duo zu: `tabBarReserve = 0` (:193), `minStopHeight` (:200) beachten; halb offen: nichts auf dem Falz.

## 6. Debug-Schalter (DebugLaunch.swift)
`-sgExploreRoute region:<key>|idea:<key>|category:<key>|secrets|search:<q>`, `-sgSlowHome <s>`,
`-sgSearchFail ratelimit|offline`, `-sgLegacyExplore`, Skript-Schritte `region=`, `idea=`, `search=`, `xpop`, `list`;
`-sgNoExploreCache` leert auch den Home-Cache; Pro-Feed mit `-sgFakeMe pro` + `-sgFakeUser`.

## 7. UI-Tests (`ExploreFeedUITests.swift`)
Start groß mit Feed; Karte zeigt Auswahl; Region + Zurückwischen; Spot schließen führt zur Region; Idee; Suche-Rückfall
("Fusch" bei `-sgSearchFail ratelimit`); Geheimtipp-Kachel öffnet genau einen ProGate; Saisonwechsel auf Regionsseite;
offline; iPad drehen. Bestehende Tests mit implizitem Peek-Start (`SheetDragUITests.testRecenter` :56, `MapCompassUITests` :20,
Store-Screenshot-Skripte) auf `-sgSheet peek` umstellen.

## 8. Reihenfolge für Builder
1 API → 2 Stores → 3 Hülle → 4 Feed-UI → 5 Seiten + Suche → 6 Texte (nach #387) → 7 Debug + UI-Tests → 8 Gerätedurchgang
(SE, Pro Max, quer, iPad 13 gedreht, Duo zu/offen/halb, Mac, offline; Sheet-Ziehen mit Time Profiler am Release-Bau;
Tab-Haltezeit AppShell.swift:309-314 nicht ändern).

## 9. Fallen
Gemeinsamer Cache-Ordner; Start hängt ohne Gate-Modus; Query-Parameter gehen verloren; Protokoll-Default; Live-Höhen nie im
Shell-Body (:207-211); zweite ScrollView stiehlt die Sheet-Geste; Mittelhöhe braucht gemessene Reihe (:482); nie Titel eines
`locked-N`-Spots; Tour-Audio hängt am Touren-Tab (RootTabView.swift:29); per Deckkraft versteckte Knöpfe bleiben im
VoiceOver-Baum; alter Server / 404 → alte Regale ohne Fehler; Such-Schlüssel gegen die aktuelle Saison auflösen.
