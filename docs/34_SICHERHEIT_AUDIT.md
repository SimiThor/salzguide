# 34 — Sicherheits- & Datenschutz-Audit

Vollständiger Audit der gesamten Plattform (Code + DB-RLS + Konfiguration) gegen die
typischen „Vibe-Code"-Schwachstellen und die EU/AT-Rechtslage.
**Stand: Juli 2026.** Firma in Österreich (EU) → DSGVO + AT TKG 2021 + EU AI Act.

Recherche-Grundlage (extern, verifiziert): CVE-2025-48757 (offene Supabase-RLS, 10,3 %
der Lovable-Projekte), Supabase-Security-Best-Practices, LG München I (3 O 17493/20,
Google-Fonts-Selfhosting), AT TKG 2021 §165(3) (Cookie-Consent).

---

## A. Verifiziert GUT — kein Handlungsbedarf
Am echten Code/DB geprüft (nicht geraten):

1. **RLS auf ALLEN 17 Tabellen aktiv** mit korrekten Policies. Kein CVE-2025-48757-Muster
   (keine offene Tabelle). `is_admin()` = `SECURITY DEFINER` mit fixem `search_path`
   (kein Rekursions-/Injection-Risiko). Nutzer-Daten (`profiles`, `saved_*`,
   `ai_conversations/messages`) nur eigene Zeile; `profiles`-SELECT nur eigene → **kein
   E-Mail-Leak an fremde User**. `api_cache`/`ai_usage`/`event_research_log` = service-only
   (Default-deny).
2. **Secrets sauber:** `.env.local` nicht in Git (nur `.env.local.example`). **Kein Secret
   an `NEXT_PUBLIC_`** (nur Mapbox-Token, Supabase-URL, Anon-Key, Site-URL — alle öffentlich
   by design). Service-Role-Key + Anthropic-Key + Cron-Secret nur server-seitig; **von
   keiner `"use client"`-Datei importiert**.
3. **Admin-Actions alle abgesichert:** jede mutierende Action (`saveSpot`, `deleteSpot`,
   `saveEvent`, `saveAnchor`, KI-/Übersetzungs-Actions …) prüft `getUser()` + `profiles.role
   === 'admin'` (bzw. `requireAdmin()`). Zusätzlich RLS als zweite Schicht (Session-Client).
4. **Merklisten-Actions:** Login-Pflicht, `user_id`-Bindung, nur `status='published'`
   speicherbar → kein IDOR.
5. **Kein `dangerouslySetInnerHTML`, kein `eval`/`new Function`.** KI-Text wird über einen
   sicheren React-Renderer (nur `[Label](url)`/`**fett**`) gerendert — keine HTML-Injection.
   KI-Karten sind hallucinationssicher (nur real vom Tool gelieferte Spots/Events).
6. **Google Fonts lokal** via `next/font` (Self-Hosting, keine Laufzeit-Anfrage an Google)
   → DSGVO-konform gemäß LG München I (3 O 17493/20). Kein `<link>`/`@import` zu Google.
7. **Cron** (`/api/cron/events`) mit `CRON_SECRET`-Bearer, fail-closed (401 wenn Secret fehlt).
8. **Externe Links** `target="_blank"` überall mit `rel="noopener noreferrer"`.
9. **CVE-2025-29927** (Next.js Middleware-Auth-Bypass, CVSS 9.1): **nicht betroffen** — Next.js
   16.2.9 (Patch ab 15.2.3), und unsere Middleware (`proxy.ts`) macht KEINE Autorisierung
   (nur Locale + Session-Refresh); Authz liegt in Server-Actions + RLS.
10. **Storage** (`spot-media`): Bucket public-read (Bilder sind öffentlich), aber
    **Insert/Update/Delete nur `is_admin()`** (Storage-RLS) → kein Fremd-Upload. Dateiname
    `crypto.randomUUID().webp` (kein Path-Traversal, `upsert:false`); Canvas-WebP-Konvertierung
    **strippt EXIF/GPS** (DSGVO).
11. **Kein SSRF:** alle server-seitigen `fetch`-Hosts sind fest verdrahtet (Anthropic, ORS,
    Google Places, Meteoblue, Behörden-Open-Data) — kein user-kontrollierter Host/URL.
12. **Keine PostgREST/SQL-Injection:** kein User-Input in Text-Filtern; die `.or()`-Zeitfilter
    in `events.ts` nutzen server-generierte ISO-Zeitstempel, nicht User-Input.

---

## B. Sofort behoben — in diesem Audit umgesetzt
1. **XSS über Link-Schema:** externe URLs aus DB/KI (`website_url`, `ticket_url`,
   `source_url`) wurden ungefiltert als `href` gerendert → `javascript:`/`data:`-URLs möglich.
   Neuer Helfer `src/lib/url.ts` (`safeHttpUrl`/`safeHref`, nur http/https/tel/mailto);
   angewandt in `ActionTile` (fällt bei unsicherem Schema auf nicht-klickbares Element zurück)
   und `EventCard`. (KI-Nachrichten validierten `^https?://` bereits.)
2. **Security-Header** (`next.config.ts`, alle Routen): `X-Frame-Options: DENY` (Clickjacking),
   `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
   `Permissions-Policy` (nur eigene Geolocation für die Karte; Kamera/Mikro/USB/Payment aus),
   `Strict-Transport-Security` (HSTS).
3. **KI-Endpunkt Kosten-/DoS-Backstop:** Gast-Limit hing nur am Cookie (Cookie löschen →
   wieder 3 frei → Bot konnte unbegrenzt Claude-Calls auslösen). Ergänzt: **IP-Backstop**
   (SHA-256-gehashte IP + Server-Salt → kein Klartext-IP in DB, DSGVO-schonend),
   `IP_GUEST_CAP = 40`/Tag pro IP, nur für Gäste.
4. **Magic-Link Host-Header-Injection:** in Produktion wird die feste `NEXT_PUBLIC_SITE_URL`
   statt des angreifer-steuerbaren `Origin`-Headers als Redirect-Basis genutzt.
5. **🔴 Privilege Escalation über `profiles` (KRITISCH):** Die RLS erlaubte einem eingeloggten
   User, die eigene Zeile zu ändern — ohne Spaltenschutz. Ein User hätte per direktem
   PostgREST-Call `PATCH /profiles {"role":"admin"}` oder `{"is_pro":true}` sich selbst zum
   **Admin machen bzw. Pro erschleichen** können. **Fix:** Trigger `protect_profile_columns`
   (`0016_protect_profile_columns.sql`) setzt `role`/`is_pro`/`pro_since`/`pro_source`/
   `stripe_customer_id` für normale User (Bedingung `auth.uid() is not null and not is_admin()`)
   auf die alten Werte zurück. Service-Client, Migrationen und Admins bleiben ungehindert.
6. **Open Redirect im Auth-Callback:** `?next=` war user-kontrolliert. Jetzt wird das Ziel
   gegen unsere Origin aufgelöst und die **resultierende Origin geprüft** (`new URL().origin`)
   → bulletproof, deckt auch Steuerzeichen-Tricks ab (siehe Härtetests).

### Härtetest-Runde (adversarial getestet, Bypässe in den eigenen Fixes gefunden & geschlossen)
7. **`safeHttpUrl`/`safeHref` Backslash-Bypass:** `"/\evil.com"` wurde durchgelassen — Browser
   normalisieren `\`→`/`, d.h. es würde zu `//evil.com` (Open Redirect). Fix: Backslash im
   relativen Zweig verboten. **18/18 Angriffs-Payloads** (javascript:, data:, Tab/Newline im
   Schema, protocol-relative, Backslash) blockiert.
8. **Auth-Redirect Steuerzeichen-Bypass:** `"/⇥//evil.com"` (Tab) hätte die String-Prüfung
   umgangen (`new URL` entfernt den Tab → `//evil.com`); die Error-Weiterleitung feuert sogar
   ohne gültigen Code. Fix = Origin-Vergleich (Punkt 6). **12/12 Angriffe bleiben on-origin.**
9. **KI-IP-Backstop war fälschbar:** nahm den linkesten `x-forwarded-for` (client-gesetzt →
   Cap umgehbar + `ai_usage`-Zeilen flutbar). Jetzt `x-real-ip` (vom Vercel-Edge gesetzt,
   client-seitig nicht fälschbar; Vercel überschreibt eingehendes XFF).
10. **KI-Endpunkt:** Body-Size-Cap (413 bei > 100 KB) + **Same-Origin-Check** (403 bei
    Cross-Site-`Origin`) → keine fremde Seite kann fremde KI-Kontingente verbrauchen.
11. **Gesperrte Pro-Pins:** zeigten die EXAKTEN Koordinaten des geheimen Spots. Jetzt auf
    ~1 km grob gerundet (`fuzzCoord`) → Teaser zeigt die Gegend, nicht den Punkt.

---

## C. VOR DEPLOYMENT zwingend — dokumentiert (noch offen)

### C1. ✅ BEHOBEN — Pro-Inhalte waren über den Anon-Key direkt lesbar (Paywall-Bypass)
`spots_public_read` erlaubte alle `status='published'`-Zeilen **inklusive `is_pro=true`**.
Damit waren Pro-Spot-Inhalte über die öffentliche PostgREST-API mit dem **Anon-Key** direkt
abrufbar — an der App vorbei. **Konkret nachgewiesen:** der Anon-Key lieferte den Pro-Spot
„Liechtensteinklamm" mitsamt Titel aus.

**Fix umgesetzt:**
- `public.is_pro_user()` (`SECURITY DEFINER`) + verschärfte RLS in
  `0017_pro_content_rls.sql`: anon/Nicht-Pro lesen nur `is_pro=false` published Spots
  (+ deren translations/media); Pro-Zeilen nur für Pro-User bzw. Admin.
- `getExploreData`/`getSpotDetail` (`src/lib/spots.ts`) laufen über den **Service-Client**
  mit **autoritativem Blanking** (Pro-Felder werden server-seitig genullt, bevor etwas zum
  Client geht) und ermitteln `canSeePro` aus der Session (Pro-User/Admin). `getPublishedSpots`
  bleibt am Session-Client → RLS blendet Pro automatisch aus. Doppelte Schicht: RLS schützt
  den Direktzugriff, Code-Blanking den App-Pfad.

**Nach Anwendung von 0017 verifizieren:** Anon-Query auf Pro-Spots muss **0** liefern:
```
GET /rest/v1/spots?select=slug&status=eq.published&is_pro=eq.true   (apikey = Anon)
```

### C2. 🔴 Supabase Auth — Redirect-URL-Allowlist
Im Supabase-Dashboard die erlaubten Redirect-URLs strikt auf `https://salzguide.com/**`
(+ lokal `http://localhost:3000/**`) begrenzen. Das ist die eigentliche Sperre gegen
Magic-Link-Phishing (der Code härtet bereits, die DB-Allowlist ist maßgeblich).

### C3. ✅ Content-Security-Policy — ENFORCING seit 11.08.2026
**Umgesetzt:** `Content-Security-Policy` (ohne `-Report-Only`) in `next.config.ts`, nur in
Produktion. Die vollständige Liste steht dort samt Begründung je Direktive; sie hier zu
wiederholen hiesse, zwei Fassungen zu pflegen. `report-uri` schickt jeden Verstoß an
`/api/ops/csp-report` und damit in den Ops-Katalog (`csp_violation`) — ohne diese Zeile
bräche eine Lücke in der Liste STILL, weil die blockierte Anfrage den Browser nie verlässt.

**Was das Umstellen gefunden hat.** Gemessen an einem Produktions-Build, nicht geraten:
`script-src` und `connect-src` fehlte `blob:`. ffmpeg.wasm (`lib/ffmpeg.ts`) lädt seinen
Core zwar selbst-gehostet, reicht ihn aber als blob:-URL an einen `type: "module"`-Worker
weiter, der ihn per `await import()` holt; danach zieht der Core sein `.wasm` per fetch von
einer zweiten blob:-URL. Ohne beide Einträge wäre der Video-Tab im Story-Maker stehen
geblieben — auf der ÖFFENTLICHEN Spot-Seite, nicht nur im Admin. Genau die Art Lücke, die
Report-Only jahrelang meldet, ohne dass jemand hinsieht.

**Vorschau-Deployments** erzwingen dieselbe Policy plus `vercel.live` (Vercels
Kommentar-Leiste). Bewusst nicht „Vorschau auf Report-Only": Dann prüfte die Vorschau die
Richtlinie nicht mehr und der erste echte Test wäre die Produktion.

**`csp_violation` mailt NICHT, es steht nur im Logbuch** (Katalog-Eintrag in
`lib/ops-events.ts`, dort auch die ausführliche Begründung). Kurz: Es ist die einzige
Ereignis-Art, deren Meldungen mehrheitlich von fremden Browser-Erweiterungen auf fremden
Geräten stammen — am 11.08.2026 kamen prompt zwei Fehlalarme über `cdn.honey.io`. Die Route
zählt seither je Person nur einmal, „Im Zeitfenster" bedeutet also **verschiedene Besucher**.
**Daraus folgt eine Gewohnheit:** Nach jedem Deploy, der eine neue fremde Quelle dazunimmt
(Kartendienst, Widget, Schriftart, Zahlungs-Widget), einmal ins Logbuch auf `csp_violation`
schauen. Eine echte Lücke trifft ALLE Besucher, steht dort also mit einer hohen Zahl.

### C3a. ⏸️ Nonce statt `'unsafe-inline'` — am 11.08.2026 GEMESSEN und BEWUSST VERTAGT

> ⏸️ heisst hier: **entschieden, nicht offen.** Kein Rest-Punkt, den noch jemand abarbeiten
> muss (dafür steht ⬜ in diesem Dokument), sondern eine Abwägung mit Zahlen und einem
> Auslöser, ab dem sie neu zu treffen ist. Wer den Punkt aufgreifen will, liest zuerst
> „Wann neu prüfen" ganz unten.

`script-src` trägt weiter `'unsafe-inline'` (Next.js hängt Hydrations-Daten inline ein,
JSON-LD ebenso). Gegen eingeschleustes Inline-JavaScript schützt die Policy deshalb nicht.
Wohl aber gegen Abfluss (`connect-src`), fremde Skript-Herkünfte, `<base>`-Umbiegen und
Formular-Exfiltration.

Dieser Abschnitt hielt jahrelang „besser: Nonce statt unsafe-inline" fest, ohne dass jemand
den Preis kannte. Der ist jetzt gemessen, damit die Frage nicht alle paar Monate von vorn
beginnt.

**Drei Befunde, die den Umbau bestimmen:**

1. **Eine Nonce kostet das Vorrendern.** Next liest sie aus dem Header der ANFRAGE
   (`app-render.js`, `getScriptNonceFromHeader`). Was pro Aufruf verschieden ist, kann nicht
   beim Build gebacken werden. Betroffen: **100 Seiten**, darunter die Startseite in allen 13
   Sprachen, `/ki` und alle Rechtstexte.
2. **`style-src 'unsafe-inline'` bliebe trotzdem stehen.** Eine Nonce wirkt auf
   `<style>`-Blöcke, nicht auf `style="…"`-Attribute. Bei 67 Stellen mit `style={{…}}` plus
   Framer Motion in 23 Dateien (schreibt Style-Attribute während jeder Animation) ist das
   nicht erreichbar. „CSP ganz ohne unsafe-inline" ist mit diesem Stack kein mögliches Ziel.
3. **Der Header käme aus zwei Quellen.** Die Nonce entsteht nur im Proxy, und der läuft
   bewusst nicht auf `/api`, `/_next`, `/render` und Dateien. Die Policy müsste also nach
   `src/lib/csp.ts` und von dort in Proxy UND `next.config.ts` gelesen werden, dazu die
   404-Route (baut ihr HTML selbst und bringt ein eigenes Inline-Skript mit).

**Die Messung** (gleiche Seite, gleicher Produktions-Build, nur der Renderweg getauscht;
je 40 Aufrufe, Median):

| | TTFB Median | p90 | Cache |
|---|---|---|---|
| vorgerendert (heute) | 2,7 ms | 3,5 ms | `x-nextjs-cache: HIT` |
| pro Aufruf gerendert | 14,6 ms | 17,5 ms | keiner |

Also **rund 12 ms zusätzliche Rechenzeit je Aufruf**, Faktor 5,4. Zwei Vorab-Befürchtungen
hat die Messung ausgeräumt: Die vier DB-Abfragen der Startseite laufen NICHT pro Aufruf neu
(14,6 ms sind für eine Supabase-Runde zu schnell, die Daten bleiben gecacht), und gegen die
echten **230 ms** TTFB von salzguide.com sind 12 ms rund 5 Prozent, also für Besucher nicht
wahrnehmbar. Nicht gemessen: Verhalten unter paralleler Last.

**Entscheidung (Anton, 11.08.2026): nicht bauen.** Nicht wegen der Geschwindigkeit, die
Zahlen geben das nicht her, sondern weil dauerhafte Komplexität (zwei Header-Quellen,
Nonce-Durchreichung, 100 Seiten ohne Cache-Treffer) gegen einen Nutzen steht, für den es
heute keinen Weg gibt: Fremdes HTML kommt nirgends in eine Seite. React escapet, die zwei
`dangerouslySetInnerHTML`-Stellen sind JSON-LD (dort wird jede spitze Klammer vor dem
Einsetzen in ihre Unicode-Escape-Form umgeschrieben, siehe `components/JsonLd.tsx`) und ein
fest verdrahteter Style-String. Tonis Parser baut React-Knoten statt HTML.

**Wann neu prüfen (der Auslöser, nicht ein Datum):** Sobald irgendwo fremder oder
nutzergenerierter Text als HTML gerendert wird. Also wenn eine Stelle `dangerouslySetInnerHTML`
mit nicht-konstantem Inhalt bekommt, eine Markdown-Bibliothek mit HTML-Ausgabe dazukommt, oder
Nutzer Inhalte beisteuern (Kommentare, Bewertungen, eigene Spots). Dann kippt die Rechnung
sofort, und die drei Befunde oben sind der Bauplan.

**Was stattdessen gemacht wurde**, weil es dasselbe Risiko billiger trifft: Tonis Links
laufen seit dem 11.08.2026 über eine Erlaubnis-Liste (`src/lib/ai-links.ts`, PR #229). Der
Prüfauftrag dorthin kam aus genau dieser Abwägung, und er hat eine echte Lücke gefunden,
gegen die eine Nonce nichts ausgerichtet hätte.

Anthropic-/Google-/ORS-/ElevenLabs-Calls laufen server-seitig → gehören NICHT in `connect-src`.

### C4. 🟡 Bot-Schutz & Burst-Rate-Limit
- **✅ Burst-Limit umgesetzt:** `hit_ai_burst`-RPC + Tabelle `ai_burst`
  (`0018_ai_burst_limit.sql`) → max. 6 Anfragen/Minute pro Subjekt am KI-Endpunkt (auch Pro).
  Atomarer Fixed-Window-Zähler, eine Zeile/Subjekt (in-place), veraltete Zeilen putzt der Cron.
- **⬜ noch offen (du):** **Cloudflare Turnstile** (o.ä.) auf KI-Chat + Magic-Link (braucht Keys);
  Supabase-Auth-eigene Rate-Limits bestätigen.

### C5. 🟠 Mapbox-Token restringieren
Im Mapbox-Dashboard URL-Restriction (nur `salzguide.com`) + minimale Scopes. Der Token
ist öffentlich (NEXT_PUBLIC) — die Domain-Restriktion ist der Schutz gegen Fremdnutzung.

### C6. ✅ Analytics & Cookie-Consent
Die App setzt **nur essenzielle/funktionale Cookies** (Supabase-Auth, next-intl-Locale,
`sg_aid` Abuse-Schutz). Analytics ist **cookieless umgesetzt** (§H) → nach AT TKG §165(3)
**kein Consent-Banner erforderlich**. Datenschutzerklärung um den Analytics-Baustein (§H)
ergänzen. **Falls** je ein cookie-basiertes Tool dazukommt (z.B. PostHog mit Cookies,
Marketing-Pixel), dann ist ein **Opt-in-Consent-Banner** nötig (Consent-Cookie = exempt).

### C7. 🟡 Rechtstexte & Betroffenenrechte (DSGVO)
- **✅ Self-Service Account-Löschung + Datenexport (Art. 15/17/20) umgesetzt:** Profil-Seite
  → „Deine Daten & Datenschutz". Export = JSON-Download (`exportMyData`, Session-Client/RLS =
  nur eigene Daten). Löschung (`deleteMyAccount`) entfernt `ai_usage` (Text-Subject, kein FK)
  + `auth.users` via Auth-Admin-API → `on delete cascade` räumt profiles/saved_*/ai_* restlos.
  Cascade-Kette + Query-Formen gegen die Live-DB verifiziert.
  **✅ Newsletter-Widerruf** (Einwilligung jederzeit abschaltbar, `setNewsletter`) in derselben
  Sektion — Toggle auf `profiles.newsletter_opt_in` (nicht vom Privilegien-Trigger blockiert).
- **⬜ noch offen (du):** Datenschutzerklärung (nennt Auftragsverarbeiter **Supabase, Vercel,
  Anthropic, Google Places, Mapbox, Resend** + EU/Drittland), Impressum/ECG, AGB, Widerruf/FAGG.
- **⬜ AVV/DPAs** mit allen Auftragsverarbeitern; USA-Verarbeiter (Anthropic, Google) via **DPF/SCCs**.
- **✅ EU AI Act:** Seit 02.08.2026 vollständig umgesetzt (nicht nur der Chat-Disclaimer:
  KI-Offenlegung im Greeting, Disclaimer in jedem Zustand, maschinenlesbare Kennzeichnung,
  /ki-Transparenzseite, KI-Stimmen-Hinweis der Audio-Touren). Nachweis + Einstufung:
  **docs/39_RECHT_KI-Transparenz.md** (dort auch die Fristen).

### C8. 🟠 EU-Datenresidenz & Supabase-Härtung
- Supabase-Projekt in EU-Region (Frankfurt) bestätigen; Vercel EU wo möglich.
- Supabase-Dashboard: **Leaked-Password-Protection** an, **MFA** für Admin-Accounts,
  Postgres aktuell, Backups/PITR, DB-Netzwerkzugriff einschränken.

---

## D. Hardening — nice-to-have
- Admin-Check konsolidieren: 1 gemeinsamer `requireAdmin()`-Helper statt 3 Varianten
  (`admin-actions.ts` inline, `event-actions.ts`, `anchor-actions.ts`) → weniger Drift-Risiko.
- **Prompt-Injection ist bewusst begrenzt:** die KI hat nur Lese-Tools auf `published`-Daten,
  keine sensiblen/schreibenden Tools → keine Datenexfiltration möglich. So lassen (keine
  sensiblen Tools ergänzen).
- Log-Hygiene: keine PII/Secrets in Logs (aktuell nur Fehlermeldungen — ok).
- **`ai_usage`-Retention (DSGVO-Datensparsamkeit): ✅ umgesetzt** — der wöchentliche Cron
  (`/api/cron/events`) löscht pseudonyme Zähler-Zeilen (gehashte IP, Gast-UUIDs) älter als
  90 Tage (`cleanupOldAiUsage`). Chat-Verlauf löscht bereits per `on delete cascade` mit dem Account.
- **`profiles.email` vom User änderbar** (nur Anzeige-Kopie; Auth läuft über `auth.users`, nicht
  über diese Spalte) → geringes Risiko; bei Bedarf in den `protect_profile_columns`-Trigger
  aufnehmen. Notiert.
- **Koordinaten-Rundung (Punkt 11) ist tunebar:** gröber runden oder Pro-Pins ganz verstecken —
  Produktentscheidung (Teaser-FOMO vs. maximaler Geheimnis-Schutz).
- **Dependencies:** `npm audit` = 3× **moderate** (PostCSS „XSS via unescaped `</style>`",
  GHSA-qx2v-qp2m-jg93), transitiv über `next`/`next-intl`. **Build-Zeit-Tool, nicht ausnutzbar**
  (wir verarbeiten keine fremde CSS). Kein Force-Update (bräche Next); mit dem nächsten
  regulären Next-Update mitziehen. Regelmäßig `npm audit` vor Deployment.

---

## F. User-Daten-Härtetest (live, adversarial) — bestanden
Mit **zwei echten Test-Usern (A/B) + deren Tokens** direkt gegen die Produktions-REST-API
getestet (Angriffsmethoden aus der Recherche: direkte REST-Umgehung, **`gt`/`lt`-UUID-Trick**,
Mass-Assignment, Enumeration, Cross-User-Insert, SECURITY-DEFINER-RPC). **19/19 dicht:**
- **IDOR/BOLA:** A liest B's Profil NICHT; `gt`-Trick auf profiles gibt nur die eigene Zeile
  (RLS filtert wirklich, nicht nur `.eq()`). ai_conversations/ai_messages/saved_events/
  saved_lists per `gt`-Trick alle leer für Fremdzugriff.
- **Mass-Assignment (0016 LIVE bestätigt):** A kann sich per Direkt-PATCH **weder `role=admin`
  noch `is_pro=true`** setzen; legitime Änderung (eigener Newsletter) funktioniert weiter.
- **Enumeration:** A sieht nur die eigene profiles-Zeile (keine fremden E-Mails).
- **Cross-User:** A kann B's Profil nicht ändern und kein `saved_event` für B anlegen (with-check).
- **`ai_usage`** (pseudonyme Daten) für Authenticated NICHT lesbar; **`bump_ai_usage`**-RPC für
  Authenticated gesperrt (revoke greift).
- **Anonym:** kein Lesezugriff auf profiles/ai_conversations/ai_usage/saved_events.
- **Consent:** Newsletter-Checkbox nicht vorangekreuzt (EuGH „Planet49" ok); Opt-out vorhanden.
- **Keine PII in Logs**; Auth-Cookies via @supabase/ssr (httpOnly/secure/sameSite), Gast-Cookie ebenso.
- **Alle SECURITY-DEFINER-Funktionen** ohne Ownership-Gap (is_admin/is_pro_user param-los = eigener
  Status; bump/hit_ai_burst revoked = nur Service).

**GDPR-2026-Einordnung:** Verschlüsselung at-rest = Supabase-Standard (AES-256, managed Postgres —
im Dashboard bestätigen). Pseudonymisierung (gehashter IP) umgesetzt. DSAR (Auskunft/Export/
Löschung) umgesetzt & verifiziert. Datensparsamkeit (Retention) umgesetzt.
**Rest organisatorisch (du):** DPIA, Verzeichnis von Verarbeitungstätigkeiten (Art. 30),
72h-Breach-Prozess, Backup-Retention (Löschung rollt aus Backups aus), AVVs/EU-Region (C7/C8).
**Kleiner Rest-Punkt (unkritisch):** keine Rectification-UI (Art. 16) für display_name/E-Mail-
Änderung — bei Bedarf als Feature; `profiles.email` ist eine Anzeige-Kopie (nur eigene Zeile
änderbar, kein Fremdeinfluss).

## G. Moderne Angriffsflächen (OWASP LLM Top 10 2025/26, DoW, TOCTOU, ReDoS)
- **🔴→✅ TOCTOU-Race auf dem Rate-Limit (Denial-of-Wallet-Vektor):** die Limit-Prüfung war
  „erst lesen, später hochzählen" → nebenläufige Requests konnten den Zähler gemeinsam
  unterlaufen (Free-Kontingent per Concurrency überziehen). **Fix:** Reihenfolge = Burst zuerst,
  dann **bump-first atomar** (Tages- und IP-Zähler werden VOR dem Lauf über den atomaren Upsert
  hochgesetzt und geprüft). **Live bewiesen:** 20 gleichzeitige Increments → Zähler 1..20
  lückenlos & doppelfrei (kein Lost Update). Free-Limit ist jetzt exakt statt „~burst-viele".
- **Denial of Wallet (OWASP LLM):** abgedeckt durch Tages- (Gast 3/Free 15) + IP-Cap (40) +
  Burst (6/min, atomar) + Body-Cap (100 KB) + Input-Cap (800 Zeichen × 24 Turns). Query-Pattern-
  Monitoring/Alerting = organisatorisch (empfohlen).
- **ReDoS:** kein Regex mit verschachtelten Quantoren; die auf User-/KI-Input laufenden Regexe
  sind linear (negierte Zeichenklassen). Sauber.
- **Cache-Poisoning von Pro-Inhalten:** keine `force-static`/`revalidate`-Direktiven; die DB-
  Seiten sind dynamisch (per-User, `viewerCanSeePro` liest Cookies) → kein CDN-Cache über User.
- **Image-Optimizer-SSRF:** `next/image` wird nicht genutzt (App rendert `<img>`) → kein
  Optimizer-Endpunkt exponiert.
- **Prompt-Injection / Jailbreak (Restrisiko, akzeptiert + mitigiert):** die KI hat NUR Lese-
  Tools auf öffentliche `published`-Daten (kein User-/Schreib-/Fetch-Tool) → keine Datenexfil,
  kein SSRF. Scope-Prompt begrenzt Off-Topic. Indirekte Injection via Spot-/Event-Text ist
  admin-gated (nur Admins schreiben Inhalte). Vollständige LLM-Guardrails sind inhärent
  begrenzt — Rate-Limits + Scope + fehlende sensible Tools sind die robuste Absicherung.
  Zusätzlich: `sanitizeMessages` erlaubt nur die Rollen `user`/`assistant` → **keine
  „system"-Rolle** aus dem Client injizierbar (kein System-Prompt-Override).

### Runde 4 (Auth-Session, Admin, Cache-Deception, Storage-Abuse)
- **✅ `getSession` vs `getUser`:** die App nutzt für **jede** server-seitige Autorisierung
  `getUser()` (validiert gegen den Auth-Server) — **kein** `getSession()`-Authz-Pfad (der Cookie
  ungeprüft vertraut). Der bekannte Supabase-Auth-Bypass existiert nicht.
- **✅ Admin-Bereich:** komplett server-seitig durch das **Layout-Guard** (`getAdminUserId()` +
  `redirect`) geschützt — kein „nur client-seitig versteckt".
- **✅ CDN-Token-Refresh-Cache-Bug:** `@supabase/ssr 0.12.0` (> 0.10.0) sendet die nötigen
  Cache-Header beim Token-Refresh → keine Fremd-Session aus dem CDN.
- **✅ Web-Cache-Deception:** App-Router matcht exakte Routen (`/profil/x.css` → 404, nicht die
  Profil-Seite); DB-Seiten sind dynamisch (kein Cache); Middleware-Matcher schließt `*.*` aus.
- **✅ E-Mail-Header-Injection:** eigener Versand läuft ausschließlich über Resends
  JSON-API (`lib/email.ts`) — Empfänger, Betreff und Reply-To gehen als JSON-Werte an die
  API, es werden nie rohe SMTP-Header aus Nutzereingaben zusammengesetzt (Zeilenumbrüche
  können daher keine Header einschleusen). Der OTP-Fallback geht über Supabase mit
  Redirect-Allowlist.
- **✅ Prototype-Pollution:** kein rekursives Mergen von User-Input; JSON-Felder werden per Key
  gelesen, nicht in gemeinsame Objekte gemischt.
- **🟠→✅ `locale` aus Formularfeld ungeprüft:** `sendMagicLink`/`signOut` nahmen `locale` roh
  → jetzt `safeLocale()` gegen die Whitelist `["de","en"]` festgenagelt (keine getürkten
  Redirect-/Pfad-Werte).
- **🟠→✅ Gast-Cookie Storage-Abuse:** ein manuell gesetztes, überlanges `sg_aid` hätte riesige
  `ai_usage`/`ai_burst`-Subjekte anlegen können → jetzt wird nur ein **UUID-förmiges** Cookie
  akzeptiert, sonst neu generiert.

## H. Analytics — datenschutzkonform (First-Party, cookieless)
**Rechtslage AT/EU (Juli 2026):** TKG 2021 §165 greift auf der Geräte-Zugriffs-Ebene —
„berechtigtes Interesse" hebelt die Consent-Pflicht für Cookies/Storage NICHT aus. Nur
**echtes cookieless** Tracking (null Lesen/Schreiben am Gerät) umgeht den Banner. Das
Plausible-Modell (täglich rotierender, verworfener Salt-Hash) wurde von der **DSK 2022
akzeptiert**; Rechtsgrundlage = berechtigtes Interesse (Art. 6(1)(f)), aggregat-only.

**Umsetzung (robust & sauber):**
- **Null Cookies/Storage** am Client — Beacon `<Analytics>` sendet nur Pfad+Referrer an
  `/api/track` (`credentials:'omit'`, kein localStorage). **Nur in Produktion aktiv.**
- **IP wird NIE gespeichert** — nur transient zu `visitor_hash = sha256(tages-salt : ip : ua)`.
  Salt liegt in `analytics_salt`, wird vom Cron **nach 2 Tagen gelöscht** → Hashes danach
  unumkehrbar anonym. Events werden nach ~14 Monaten gelöscht.
- **Nur Aggregate** im Admin (`/admin/analytics`), Zeitraum umschaltbar (30 T / 3 / 6 / 12 Monate):
  Seitenaufrufe, **Besuche/Sessions, Bounce-Rate, Ø Verweildauer** (cookieless aus der Pageview-
  Abfolge je visitor_hash rekonstruiert, Plausible-Methode), **Merkungen** (Spots/Events, eigene
  Events), **Event-Link-Klicks**, **Kategorie-Beliebtheit** (Spot-subtype nach Aufrufen, Event-
  Kategorie nach Merkungen), **Top-Spots/Events nach Merkungen**, **Kampagnen/UTM** (Ad-Qualität:
  Besuche, Seiten/Besuch, Bounce je Kampagne), **Quellen, Land** (2-Letter aus Edge-Geo, keine IP),
  Geräte, Sprache, KI-Anfragen, **Conversions** (vorbereitet für Stripe). RPCs SECURITY DEFINER,
  für User gesperrt; Admin-Guard; keine Einzel-Nutzer-Ansicht.
- **Kampagnen-URLs**: `?utm_source/medium/campaign` oder Kurzform `?s=` / `?c=`
  (z.B. `salzguide.com/?c=ig-sommer24`). Attribution über die Einstiegs-Session (cookieless,
  first-session; Cross-Device/Cross-Visit nicht möglich = bewusst datensparsam).
- **Retention**: Salt nach **2 Tagen** gelöscht → Visitor-Hashes danach **irreversibel anonym**
  (fallen aus der DSGVO → Jahresvergleiche zulässig). Roh-Events ~14 Monate (Cron), damit der
  12-Monats-Bereich direkt funktioniert; danach Löschung. Skalierungspfad: tägliche Rollups.
- **EU-Residenz** (Supabase EU), **Same-Origin**-Ingestion, `/admin` wird NICHT getrackt.
- Migrationen `0019_analytics.sql` + `0020_analytics_v2.sql` einspielen; Klassifizierer 22/22 getestet.

**v3-Erweiterungen (in 0020):**
- **Filter** (jede RPC, optionale Params): Sprache, Land, Gerät, Quelle, Kampagne — für
  Zielgruppen-Segmentierung. Save-/KI-Events tragen Land/Gerät/Sprache (aus Headers), damit
  die Filter überall greifen (Quelle/Kampagne bleiben traffic-scoped).
- **Custom-Zeitraum** von–bis zusätzlich zu den Presets; Bucket automatisch (Tag/Woche/Monat).
- **Top-Spots nach Aufrufen UND Merkungen**; Merkrate (Saves/100 Aufrufe).
- **Ad-Link-Generator** im Dashboard (Kurz-URLs `?s=&c=`, rein clientseitig).
- **KI-Auswertung** (`src/lib/analytics-ai.ts`, Button im Dashboard): schickt **ausschließlich
  anonyme Aggregat-Kennzahlen** (keine Roh-Events/Hashes/IP) an Claude → kurze, umsetzbare
  Einschätzung. Da keine personenbezogenen Daten übertragen werden, DSGVO-unkritisch; Anthropic
  ist ohnehin als Auftragsverarbeiter gelistet (AVV/DPF, §C7). Admin-only (Server-Action prüft).
- **Live verifiziert** (Testdaten mit echten Sessions → alle RPCs exakt, Filter, Sicherheit,
  /api/track end-to-end; 48/48 Checks). **Fund + Fix:** die alte 0019-`analytics_breakdown`
  (4 Args) kollidierte mit der neuen (9 Args) → PostgREST-Mehrdeutigkeit (PGRST203). Behoben
  im Code (Dashboard ruft breakdown immer 9-armig auf) + Migration `0021_fix_breakdown_overload.sql`
  (droppt die alte Signatur, saubere Endform). Demo-Vorschau greift jetzt bei `pageviews===0`
  (nicht mehr durch einzelne Server-Events wie KI-Anfragen gestört).

**Datenschutzerklärung:** ✅ **übernommen** (27.07.2026), ausführlicher als der ursprüngliche
Baustein hier. `rechtliches/datenschutz` §3h nennt jetzt jedes erhobene Merkmal einzeln (Zeile
für Zeile die Spalten von `analytics_events`), benennt die Tages-Wiedererkennung offen statt sie
mit „ohne dich wiederzuerkennen" zu bestreiten, und nennt die 14 Monate für die Ereignisse.
§3g beschreibt zusätzlich die Missbrauchs-Zähler und das Betriebs-Logbuch, §7 die drei Fristen,
die dort fehlten. Fristen und Texte hängen an `lib/data-retention.ts` — wer eine Zahl ändert,
ändert beide Stellen.

**Prüfung 27.07.2026 (Genauigkeit) — 8 Funde, alle behoben:**
1. **Conversions wurden nie gezählt.** `trackConversion()` war „vorbereitet für Stripe" und
   hatte keine Aufrufstelle → die Kachel stand dauerhaft auf 0 und die KI-Auswertung bekam
   diese 0 als Tatsache. Jetzt am Unique-Index in `recordPurchase()` (lib/pro-purchase.ts),
   dem einzigen Punkt, der pro Kauf genau einmal „neu" sagt (Webhook + Rücksprung sind
   absichtlich mehrfach durchlaufbar).
2. **Zeitraum in UTC, Auswertung in Wiener Zeit.** `${von}T00:00:00.000Z` = 02:00 Wiener Zeit
   im Sommer → jeder Bericht begann und endete zwei Stunden daneben, der erste Balken war
   systematisch zu niedrig. Neu: `lib/vienna-day.ts` (Zwei-Pass-Auflösung, an beiden
   Umstellungstagen geprüft) als einzige Quelle für Tagesgrenzen und Balken.
3. **Zeitreihe mit Löchern.** Balken ohne Ereignis fehlten in der Antwort, das Diagramm malte
   die verbliebenen gleich breit über die volle Breite → frei erfundene Kurve bei korrekten
   Einzelzahlen. Jetzt wird über `bucketRange()` lückenlos aufgefüllt.
4. **Ganze Bereiche in `kind:"other"`:** /touren (ein komplettes Produkt), /pro (die
   Verkaufsseite), /ueber-uns, /support, /rechtliches, /demo. Jetzt eigene kinds; private
   Touren (/touren/meine/…) bewusst **ohne** Kennung.
5. **Keine Bot-Erkennung.** Googlebot & Co. führen JS aus, feuerten also den Beacon: je Crawl
   hunderte Aufrufe, dazu ein „eindeutiger Besucher" mit langer Sitzung und null Absprüngen.
   `isBotUserAgent()` sortiert sie **vor** jeder DB-Arbeit aus (spart obendrein Roundtrips).
6. **Filter, die eine Kennzahl nicht beantworten kann, zeigten 0** statt „nicht auswertbar":
   Quelle/Kampagne hängen nur an Pageviews, ein Kauf kennt nur die Sprache. Neu: `Answerable`
   → Kachel zeigt „–", die KI bekommt „nicht erhoben" statt einer Null.
7. **`rate_limits` wurde nie aufgeräumt** (fehlte in `data-retention.ts`). /api/track legt je
   Besucher-IP ein **nicht rotierendes** Pseudonym mit Zeitstempel an → unbefristete Liste
   „welcher Anschluss war wann zuletzt da", quer zur Erklärung und zu Art. 5 Abs. 1 lit. e.
   Jetzt 1 Tag (längstes genutztes Fenster: 1 h).
8. **Zwei Kacheln „KI-Anfragen"** auf einer Seite mit verschiedenen Fenstern und verschiedenen
   Quellen (`analytics_events` vs. `ai_insights`). Fenster angeglichen, untere Kachel als
   „davon eingeordnet" benannt.

**Regressionsschutz:** `npm run analytics:check` (scripts/analytics-check.ts) prüft die echten
Funktionen — Einordnung **jeder** Route der App (schlägt an, sobald eine neue in „other"
fällt), deutsche Beschriftung für jede Seitenart, Bot-Liste gegen echte Browser- und
Crawler-Kennungen, 800 Wiener Kalendertage inkl. beider Umstellungen, Balkenraster gegen
Postgres' `date_trunc`.

**v4 — Dashboard nach Entscheidungen statt nach Tabellen (27.07.2026, Migration 0058):**

Die Seite zeigte achtzehn gleich aussehende Kärtchen untereinander, jedes für sich richtig.
Man musste selbst wissen, welche zwei man nebeneinanderhalten muss, damit etwas daraus folgt.
Jetzt folgt die Gliederung den Fragen: *Läuft es besser als vorher? · Verkauft Pro? · Was
fehlt und was ist zu schwach? · Woher kommen sie? · Was fragen sie Toni?*

- **Diagramm mit Werten.** Vorher rote Balken ohne eine einzige Ziffer: Man sah, welcher
  höher ist, aber nicht, ob „mehr" acht oder achthundert Aufrufe sind. Jetzt Achse mit
  0/Mitte/Höchstwert, beschriftete Zeitachse und darüber Summe, Ø je Balken und der
  Höchstwert **mit Datum**. Besucher liegen IM Balken statt daneben, der Rest darüber sind
  weitere Aufrufe derselben Leute. **In HTML/CSS, nicht SVG:** Die erste Fassung war ein SVG
  mit viewBox — am iPhone-Viewport nachgemessen 6 px Achsenschrift, also unlesbar, weil eine
  viewBox die Schrift mitskaliert. Jetzt 16,5 px auf beiden Viewports.
- **Vergleich zum Vorzeitraum an jeder Kachel.** Die billigste Ergänzung (ein RPC-Aufruf,
  parallel) und die einzige, die jede Zahl darüber aufwertet: „1.240 Aufrufe" ist keine
  Entscheidung, „+18 % zu den 30 Tagen davor" schon. Bounce-Rate zählt umgekehrt. Kein
  Vergleich gegen einen leeren Vorzeitraum („unendlich mehr" ist keine Aussage).
- **Weg zu Pro** statt einer nackten Conversion-Kachel: Besuche → /pro-Aufrufe → Käufe, mit
  beiden Verhältnissen. Wenige Pro-Aufrufe = das Angebot wird nicht gefunden; viele Aufrufe
  und wenige Käufe = es überzeugt nicht. Bewusst **kein** verfolgter Trichter, das gäbe die
  cookielose Messung nicht her, und genau so steht es auch auf der Kachel.
- **Spots: Aufrufe → Merkungen** (neue RPC `analytics_spot_performance`). Beides gab es
  schon, aber als zwei getrennte Top-8-Listen — die Aussage steht zwischen ihnen. Quote erst
  ab 25 Aufrufen, sonst wäre „33 % aus drei Aufrufen" der oberste Eintrag.
- **Seitenarten** (`kind` in der Breakdown-Whitelist): wohin die Aufmerksamkeit wirklich
  geht. Lohnt sich erst, seit `classifyPath` die Bereiche trennt.
- **Content-Lücken nach oben**, sie sind laut §I das wertvollste Produkt-Signal und standen
  am Seitenende.
- Nebenbei: Quoten in deutscher Schreibweise (stand „6.1" neben „5 130"), und die
  Beispieldaten-Vorschau widerspricht sich nicht mehr selbst (Kachel 5 130 vs. Diagramm
  4 498 für dieselbe Sache).

### H2. Interesse in Entdecken (15.12.2026, Migration 0088)
**Wozu (Anton):** sehen, wonach Gäste suchen, welche Kategorien, Regionen und Ideen sie öffnen, Sommer oder Winter,
und wo dafür Spots fehlen. Übersichtlich für Menschen (Dashboard-Block „Was suchen die Leute in Entdecken?") und
für eine KI (derselbe Block als Text, auch in der KI-Auswertung).

**Datenmodell, bewusst getrennt von `analytics_events`:** Tabelle `explore_interest` mit nur
`day, platform (web|app), lang, season, dim, key, hits`. **Kein** Besucher-Hash, keine IP, kein Land, kein Gerät,
keine Uhrzeit, keine Zeile je Ereignis (nur Tageszahl). Arten (`dim`): `search`, `search_empty`, `category`,
`region`, `idea`, `season`, `spot`. Code und Migration teilen die Liste (`explore:check` prüft das).
- **Suchwörter** zählen erst „fertig": wenn das Ergebnis 1,5 s unverändert steht oder ein Treffer angetippt wird,
  je geöffneter Suche einmal (sonst zählte jeder Tippschritt). Normalform ohne Ziffern und ohne @
  (`searchWordKey`), 2 bis 40 Zeichen; die Datenbank prüft dasselbe noch einmal.
- **Feste Kürzel** prüft `log_explore_interest` gegen ihre Tabelle (Kategorie, Region, Idee, veröffentlichter
  Spot), sonst könnte jemand beliebigen Text einschleusen. Neue Zeilen je Tag getrennt gedeckelt: Suchwörter 2000,
  feste Kürzel 5000 (wer mit erfundenen Wörtern flutet, hält Kategorien und Spots nicht auf). Bei erreichter Grenze
  meldet der Server `abuse_blocked` (Gruppe `explore_interest_cap`). Unsichtbare Zeichen (`\p{C}`) fallen vorher weg.
- **Web:** Kategorie, Saison und Suche über `/api/track` (`type: "explore"`, gleiche Riegel: Same-Origin, Bots,
  nur echte Seite, Grenze je IP, Betreiber zählt nicht). Spot-, Regions- und Ideen-Seiten zählt der Seitenaufruf
  selbst mit (kein zweiter Beacon), egal woher der Aufruf kommt (Entdecken, Google, Merkliste).
- **App:** `POST /api/app/v1/explore/interest`, bis 20 Ereignisse gebündelt, je Art und Schlüssel einmal je Bündel
  (`parseInterestBatch`), höchstens 3 Suchwörter je Bündel, eigener Topf 10 Bündel je Minute und IP (`appInterestRateLimit`), Admin zählt nicht. Die
  App zählt Spot-, Regions- und Ideen-Seiten ebenso von überall (gleiche Regel wie das Web). Bis die App das sendet,
  fehlen ihre Suchen ganz (die Server-Suche zählt seit 0088 nicht mehr selbst). Gezählt wird am Tag des Eingangs.
- **Ersetzt** die Zählung „Suchen ohne Treffer" (0084): Tabelle und Funktion entfernt, die alten Zeilen bewusst
  NICHT übernommen (sie entstanden bei jeder Server-Anfrage, auch für halbe Wörter beim Tippen).

**Fristen (Anton: „mit Vorjahr"):** Suchwörter als Tageszahl 90 Tage. Davor jede Nacht Monatszahlen
(`explore_interest_rollup`, idempotent) in `explore_interest_monthly`, nur Monat, Art, Wort und Anzahl (ohne
Plattform, Sprache, Saison): je Wort nur ab 5 Suchen im Monat über alle Zellen, dazu je Art eine Gesamtzahl ohne
Wort. 14 Monate. Feste Kürzel als Tageszahl 14 Monate. Alles in `lib/data-retention.ts`, Datenschutzerklärung § 3c,
3o, 4, 5 und 7.

**Anzeige:** Suchwörter erst ab 3 Suchen (`K_WORDS`), seltenere nur als Anzahl „verborgen". Vor der 90-Tage-Grenze
ganze Kalendermonate (die Summen vollständig, Wörter ab 5); mit Sprachfilter nur der Teil mit Tageszahlen. Lücken =
Interesse (Kachel + Spot-Aufrufe) je vorhandenem Spot, ab 10 Interesse (`pickGaps`). Der Block und die
KI-Auswertung kennen nur den Sprachfilter; bei Land, Gerät, Quelle oder Kampagne sagen beide das, statt Nullen oder
ungefilterte Zahlen zu zeigen. Saison-Anteil = Suchen und geöffnete Kacheln/Spots mit bekannter Saison.

**Prüfung:** `scripts/sql/explore-interest-check.sql` (Wegwerf-Postgres: Rechte, ungültige Eingaben, getrennte
Deckel, Monatsschwelle je Wort, Idempotenz, Auswertung), `npm run explore:check` (Listen, Schlüssel, Bündel).
Unabhängige KI-Prüfung (Prüfagent, rechtlich und technisch) 15.12.2026, Befunde behoben.

**Rechtliche Einordnung (Stand 12/2026, KI-Prüfung, keine Anwaltsprüfung):**
- *Endgerät (§ 165 Abs. 3 TKG 2021, Art. 5 Abs. 3 ePrivacy-RL):* Für diese Zählung wird am Gerät nichts abgelegt.
  Der Beacon schickt nur, was der Gast gerade getan hat (Suchwort, Tipp) und die Saison, die er selbst eingestellt
  hat und die die Seite ohnehin zum Anzeigen liest. Der österreichische Wortlaut erfasst das Speichern und den
  Zugriff auf bereits gespeicherte Information. Die EDPB-Leitlinien 2/2023 legen Art. 5 Abs. 3 weiter aus (auch
  vom Skript veranlasstes Senden); danach bliebe ein Restrisiko, dasselbe wie bei der bestehenden
  Reichweitenmessung, hier kleiner, weil es keine Kennung gibt. Bewusst gleiche Linie wie §H, kein Banner.
  Bekannt und für beide gleich: `isOperatorClient()` liest die eigene Anmeldung, um den Betreiber auszunehmen.
- *Personenbezug:* Die Zeilen beziehen sich auf keine Person (Tageszahl, keine Kennung, keine Uhrzeit, kein Land).
  Restrisiko: eingetippte Namen Dritter in Suchwörtern. Begrenzt durch Ziffern-/@-Filter, Länge 2 bis 40,
  Anzeige ab 3, Tageszahl nur 90 Tage, danach nur Wörter ab 5 je Monat ohne weitere Merkmale.
- *Rechtsgrundlage und Abwägung (Art. 6 Abs. 1 lit. f DSGVO), soweit doch personenbezogen:* Interesse: Angebot
  verbessern, fehlende Spots finden (Kernzweck der Seite). Erforderlich: ohne Zählung kein Wissen, was fehlt;
  mildere Mittel genutzt (keine Kennung, keine Einzelanfrage, kurze Frist). Erwartung der Gäste: eine Suchseite
  wertet aus, wonach gesucht wird, in Summen. Auswirkung: keine Entscheidung über Personen, kein Profil, keine
  Weitergabe außer an Anthropic als Auftragsverarbeiter für die Auswertung (nur Summen und Wörter ab 3).
  Widerspruch (Art. 21) wie bei §H; mangels Kennung praktisch ohne Gegenstand, steht trotzdem drin.
- *Information (Art. 13):* Datenschutzerklärung § 3c (was, wie lange, Anthropic), § 3o (App), § 4, § 5, § 7.
  App-Store-Datenschutzangaben vor dem ersten App-Build mit dieser Zählung prüfen (Nutzungsdaten/Suchverlauf,
  nicht verknüpft, kein Tracking).

## §I — Anonyme KI-Chatbot-Auswertung (Anton-Insights)

**Ziel:** Verstehen, was Nutzer den Chatbot fragen, um die Plattform weiterzuentwickeln (welche Spots/Infos fehlen, welche Themen/Regionen gefragt sind, Sprach-Nachfrage) — **ohne personenbezogene Daten**.

**Rechtslage (Stand Juli 2026, recherchiert):**
- Chatbot-**Freitext ist besonders heikel** (kann Namen, Orte, sogar Art.-9-Daten enthalten) und mit `user_id` verknüpft = personenbezogen.
- **EDPB-Leitlinien 01/2025 (Pseudonymisierung):** pseudonymisierte/„geschwärzte" Freitexte bleiben personenbezogen, solange Re-Identifikation (auch theoretisch) möglich ist → **Roh-Logs schwärzen und auswerten ist KEIN sicherer Weg**.
- **Legitimes-Interesse-Weg (CNIL)** für Chatlog-Auswertung existiert, verlangt aber LIA + Information + jederzeitigen Widerspruch + Zweckbindung + Löschfristen → Aufwand + Restrisiko (vgl. TikTok-Bußgeld 530 Mio. € 2025 für Zweck-Ausweitung). **Bewusst NICHT gewählt.**
- **DSGVO Recital 26:** echt anonyme Daten (Aggregation/k-Anonymität) sind **außerhalb der DSGVO** → keine Rechtsgrundlage, kein Consent, keine Auskunfts-/Löschpflicht.

**Umsetzung = „Anonymisierung an der Quelle":** Aus jeder Anfrage werden per billigem Klassifikator (Claude Haiku, `tool_choice` erzwungen) NUR **geschlossene Codes** abgeleitet und gespeichert: `intent`, `category`, `region` (grob), `answered` (bool), `unmet_reason`, `locale`, `day`. **Nie gespeichert:** Rohtext, `user_id`, Session/Konversations-ID, IP, Uhrzeit (nur Tag; UUID v4 = zeitfrei). Damit ist jede Zeile für sich anonym → Recital 26. Zusätzlich **k-Anonymität (k≥5)** in den Read-RPCs (kleinere Buckets werden ausgeblendet). Gilt für Gäste UND eingeloggte (weil anonym → kein Consent nötig); Prod-Gate + Betreiber-Ausschluss wie die übrige Analytik. Die Klassifikation nutzt denselben Auftragsverarbeiter (Anthropic), der ohnehin antwortet → kein neuer Datenfluss; nichts Personenbezogenes wird persistiert. Läuft via `after()` NACH der Antwort → keine Latenz.

**Dateien:** `0022_ai_insights.sql` (Tabelle + `ai_insights_overview/_breakdown/_gaps`, k-anonym, service-only), `src/lib/ai-insights.ts` (Klassifikator + Read), `src/lib/ai-insights-summary.ts` (KI-Zusammenfassung, nur Aggregate), `src/components/admin/AiInsightsSummary.tsx`, Dashboard-Sektion „KI-Insights" in `admin/analytics/page.tsx`, Einhängung in `api/ai/chat/route.ts` via `after()`.

**Produkt-Nutzen:** Content-Lücken (unbeantwortete Wünsche → Spots aufnehmen), Datenlücken (fehlende Öffnungszeiten/Anfahrt → Spot-Daten ergänzen), Nachfrage-Landkarte (Themen/Regionen), Sprach-Nachfrage (→ EN-Übersetzung priorisieren), Pro-Interesse.

**AI Act, Art. 50 (gilt seit 02.08.2026):** Der Disclaimer allein hätte NICHT gereicht (er hing am Eingabefeld und verschwand hinter der Paywall-Karte; das Greeting nannte die KI nicht). Seit 08/2026 vollständig: Offenlegung im Greeting, Disclaimer in jedem Zustand, maschinenlesbare Kennzeichnung der Ausgaben, /ki-Seite. Nachweis: docs/39_RECHT_KI-Transparenz.md.

**Datenschutz-Baustein (Ergänzung Datenschutzerklärung):**
> *„KI-Assistent: Anfragen an unseren KI-Assistenten werden zur Beantwortung an unseren Auftragsverarbeiter (Anthropic) übermittelt. Zur Verbesserung der App werten wir Anfragen zusätzlich in ausschließlich **anonymisierter, aggregierter** Form aus (Themen-/Kategorie-Codes, keine Speicherung des Nachrichtentextes, kein Personenbezug). Diese anonymen Auswertungen erlauben keinen Rückschluss auf einzelne Personen."*

## Pre-Deploy-Checkliste
- [x] **C1** Pro-RLS (`0017_pro_content_rls.sql`) + `is_pro_user()` + Service-Client-Blanking — **Migration hochladen + Anon-Test = 0**
- [ ] **AI-Insights** `0022_ai_insights.sql` hochladen → danach RPCs live verifizieren; Datenschutz-Baustein §I in DSE übernehmen
- [ ] **C2** Supabase Redirect-URL-Allowlist
- [~] **C3** CSP — Report-Only live & verifiziert; nach Testphase auf enforce umstellen
- [~] **C4** Burst-Limit ✅ (0018); Turnstile offen (du)
- [ ] **C5** Mapbox-Token URL-Restriction
- [x] **C6** Analytics cookieless umgesetzt (kein Banner nötig); Datenschutz-Baustein §H übernehmen
- [~] **C7** Löschung/Export ✅ umgesetzt; Rechtstexte + AVVs offen (du)
- [ ] **C8** EU-Region + Supabase-Härtung (Leaked-PW, MFA, Backups)
