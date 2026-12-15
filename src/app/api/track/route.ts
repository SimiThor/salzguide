// Analytics-Ingestion (docs/34 §H) — cookieless Beacon vom Client. Setzt/liest
// NICHTS am Gerät. Berechnet Gerät/Quelle/Land/Visitor-Hash serverseitig und
// schreibt ein aggregierbares Event. Antwortet immer schnell (Tracking unkritisch).
//
// ═══════════════════════════════════════════════════════════════════════════════════════
//  DIE MEISTAUFGERUFENE ROUTE DER APP — hier zählt jede Millisekunde und jede Zeile
// ═══════════════════════════════════════════════════════════════════════════════════════
//
// Diese Route läuft bei JEDEM Seitenaufruf jedes Besuchers. Was hier eine Datenbank-Abfrage
// kostet, kostet sie mal Seitenaufrufe pro Tag. Zwei Dinge folgen daraus:
//
// 1. DIE ANTWORT WARTET AUF NICHTS (`after`). Bis 07/2026 hat der Browser gewartet, bis
//    Salt-Abfrage, Kategorie-Abfrage und INSERT durch waren — drei Roundtrips zur Datenbank,
//    bevor ein 204 zurückkam, für eine Zahl, die niemand in Echtzeit braucht. Jetzt geht die
//    Antwort sofort raus und die Arbeit passiert danach.
//
// 2. ES GIBT EINE OBERGRENZE. Der Same-Origin-Riegel unten greift nur, wenn ein Origin-Header
//    DA ist — und der ist bei einem Aufruf ausserhalb des Browsers schlicht nicht da. Ihn zur
//    Pflicht zu machen wäre der naheliegende Schluss und der falsche: Nicht jeder Browser
//    schickt ihn bei same-origin, und wir würden echte Aufrufe verlieren, um einen Angreifer
//    zu ärgern, der ohnehin einen Header setzen kann. Was wirklich schützt, ist ein Limit:
//    Ohne eines konnte eine Schleife auf der Kommandozeile `analytics_events` unbegrenzt
//    vollschreiben, bis die Datenbank voll ist. Das ist kein Datenleck, aber ein Ausfall.
import { NextResponse, after } from "next/server";
import { createHash } from "node:crypto";
import { LOCALE_CODES } from "@/i18n/locales";
import { createServiceClient } from "@/lib/supabase/service";
import { logOps, subjectFromRequest, isRealSite } from "@/lib/ops";
import { foreignOrigin } from "@/lib/same-origin";
import {
  trackEvent,
  visitorHash,
  clientIp,
  clientCountry,
  classifyDevice,
  classifySource,
  classifyPath,
  spotSubtype,
  isBotUserAgent,
} from "@/lib/analytics";
import { isProGateSurface } from "@/lib/pro-gate-track";
import { isHoursSlug } from "@/lib/hours-track";
import { isAppPromoPlacement } from "@/lib/app-promo";
import { WEB_INTEREST_DIMS } from "@/lib/explore-interest-track";
import { logExploreInterest } from "@/lib/explore-interest";

export const runtime = "nodejs";

// Obergrenze je IP. BEWUSST hoch: Ein verlorener Seitenaufruf verfälscht eine Statistik,
// ein zu strammes Limit verfälscht sie systematisch — hinter dem WLAN eines Hotels oder
// eines Campingplatzes teilen sich alle Gäste eine Adresse. 600 in einer Viertelstunde
// erreicht keine Besuchergruppe, eine Schleife auf der Kommandozeile in Sekunden.
const TRACK_WINDOW_SECONDS = 900;
const TRACK_MAX_PER_IP = 600;

const clip = (v: unknown, n: number): string | null =>
  typeof v === "string" && v.trim() ? v.slice(0, n) : null;

/**
 * Zähl-Schlüssel, pseudonymisiert — gleiches Muster wie lib/login-link.ts.
 *
 * In `rate_limits` steht nie eine Klartext-IP: Die Tabelle soll zählen können, nicht wissen,
 * wer wer ist. Das ist hier besonders wichtig, weil diese Route sonst die einzige wäre, die
 * von JEDEM Besucher eine Spur hinterlässt — und die Datenschutzerklärung sagt zu, dass die
 * IP nur transient verarbeitet wird.
 */
function ipSubject(ip: string): string {
  const salt = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "salzguide";
  return `track-ip:${createHash("sha256").update(`${ip}:${salt}`).digest("hex").slice(0, 32)}`;
}

const CAP_MESSAGE = "Interesse in Entdecken: Tagesgrenze neuer Zeilen erreicht";

/**
 * Darf diese IP noch schreiben? Nutzt `hit_rate_limit` aus Migration 0055 — dieselbe
 * Funktion wie der Anmeldelink, kein zweiter Mechanismus für dieselbe Aufgabe.
 *
 * FÄLLT OFFEN AUS wie überall: Hakt die Datenbank, wird gezählt statt geblockt. Ein Limit
 * soll Missbrauch bremsen, nicht die Reichweitenmessung abschalten.
 *
 * Läuft in `after()` und kostet den Besucher deshalb keine Wartezeit.
 */
async function withinTrackLimit(ip: string | null): Promise<boolean> {
  if (!ip) return true;
  try {
    const { data } = await createServiceClient().rpc("hit_rate_limit", {
      p_subject: ipSubject(ip),
      p_window_seconds: TRACK_WINDOW_SECONDS,
      p_max: TRACK_MAX_PER_IP,
    });
    return data !== false;
  } catch {
    return true;
  }
}

export async function POST(req: Request) {
  // Same-Origin: keine Cross-Site-Beacons (kein fremdes Skript kann Daten einkippen).
  // Die Entscheidung „ist das unsere Seite?" trifft lib/same-origin.ts — EINE Stelle
  // für alle schreibenden Endpunkte, inklusive der www-Frage.
  const foreign = foreignOrigin(req);
  if (foreign) {
    // Gemeldet, aber ohne Wartezeit: Der Riegel hält ohnehin, die Meldung ist nur das
    // Signal „jemand schickt uns von aussen Daten". Der Fingerabdruck ist bewusst fest,
    // damit tausend verschiedene fremde Adressen EINE Meldung ergeben und nicht tausend.
    after(() =>
      logOps("suspicious_request", {
        message: `Beacon von fremder Herkunft (${foreign}) abgewiesen.`,
        path: "/api/track",
        subject: subjectFromRequest(req),
        group: "origin:track",
      }),
    );
    return new NextResponse(null, { status: 403 });
  }
  if (Number(req.headers.get("content-length") ?? 0) > 4000) {
    return new NextResponse(null, { status: 413 });
  }

  // Maschinen zählen nicht mit — und zwar VOR allem anderen. Der Bot-Anteil ist bei einer
  // öffentlichen Seite der grösste Einzelposten im Verkehr; ihn hier abzufangen spart
  // Datenbank-Arbeit (Limit-Prüfung, Kategorie-Abfrage, INSERT) für jeden einzelnen
  // Crawl-Aufruf. Ein Textvergleich statt drei Roundtrips. Warum überhaupt: lib/analytics.ts.
  const ua = req.headers.get("user-agent");
  if (isBotUserAgent(ua)) return new NextResponse(null, { status: 204 });

  // Nur die echte Seite zählt — und die Entscheidung fällt HIER, auf dem Server.
  //
  // Analytics.tsx prüft schon `NODE_ENV !== "production"` und schickt lokal nichts. Das
  // reicht aber nicht, weil `NODE_ENV` in einer Client-Komponente beim BUILD eingebacken
  // wird: Ein Produktions-Build, den man lokal mit `next start` zum Prüfen startet, trägt
  // "production" im Bündel und feuert den Beacon munter in die ECHTE Tabelle. Genau so sind
  // am 11.08.2026 beim CSP-Durchlauf Test-Seitenaufrufe in der Reichweitenmessung gelandet.
  // Dieselbe Wurzel wie beim Logbuch, siehe `isRealSite()` in lib/ops.ts.
  //
  // Die Prüfung des Clients bleibt trotzdem stehen: Sie spart im Normalfall den Umweg über
  // das Netz. Verlassen tun wir uns auf diese hier.
  if (!isRealSite()) return new NextResponse(null, { status: 204 });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  // Volle Locale erfassen (alle 9), nicht auf en/de reduzieren; unbekannt -> null.
  const locale =
    typeof body.locale === "string" && (LOCALE_CODES as readonly string[]).includes(body.locale)
      ? body.locale
      : null;
  const device = classifyDevice(ua);
  const country = clientCountry(req);
  // Headers JETZT auslesen: In `after()` ist das Request-Objekt nicht mehr garantiert
  // lesbar, und ein `clientIp(req)` dort wäre eine stille Null.
  const ip = clientIp(req);

  // ── Event-Link-Klick (Klick auf die Quell-Seite eines Events) ──────────────
  if (body.type === "event_link") {
    const target = clip(body.target, 128);
    if (!target) return new NextResponse(null, { status: 204 });
    const category = clip(body.category, 40);
    after(async () => {
      if (!(await withinTrackLimit(ip))) return;
      await trackEvent({ type: "event_link", kind: "event", target, category, device, locale, country });
    });
    return new NextResponse(null, { status: 204 });
  }

  // ── Pro-Hinweis gesehen (lib/pro-gate-track.ts) ────────────────────────────
  // Wie der Event-Link: eine Anzahl mit Gerät, Land und Sprache, OHNE Besucher-Hash. Die
  // Stelle muss aus der festen Liste kommen, sonst stünde in `target` beliebiger Text.
  if (body.type === "pro_gate") {
    const target = isProGateSurface(body.target) ? body.target : null;
    if (!target) return new NextResponse(null, { status: 204 });
    after(async () => {
      if (!(await withinTrackLimit(ip))) return;
      await trackEvent({ type: "pro_gate", kind: "pro", target, device, locale, country });
    });
    return new NextResponse(null, { status: 204 });
  }

  // ── App-Hinweis gezeigt oder angetippt (lib/app-promo.ts) ───────────────────
  // Eine Anzahl wie der Pro-Hinweis, ohne Besucher-Hash. Stelle und Aktion nur aus den festen
  // Listen; `kind` ist hier die Aktion (view|click), `target` die Stelle.
  if (body.type === "app_promo") {
    const target = isAppPromoPlacement(body.target) ? body.target : null;
    const kind = body.kind === "view" || body.kind === "click" ? body.kind : null;
    if (!target || !kind) return new NextResponse(null, { status: 204 });
    after(async () => {
      if (!(await withinTrackLimit(ip))) return;
      await trackEvent({ type: "app_promo", kind, target, device, locale, country });
    });
    return new NextResponse(null, { status: 204 });
  }

  // ── Google-Öffnungszeiten angezeigt (lib/hours-track.ts) ────────────────────
  // Eine Anzahl wie der Pro-Hinweis, ohne Besucher-Hash. Nur ein gültiger Slug kommt durch.
  if (body.type === "hours_view") {
    const target = isHoursSlug(body.target) ? body.target : null;
    if (!target) return new NextResponse(null, { status: 204 });
    after(async () => {
      if (!(await withinTrackLimit(ip))) return;
      await trackEvent({ type: "hours_view", kind: "web", target, device, locale, country });
    });
    return new NextResponse(null, { status: 204 });
  }

  // ── Interesse in Entdecken (lib/explore-interest-track.ts, Migration 0088) ──
  // Nur eine Tageszahl: Plattform, Sprache, Saison, Art, Schlüssel. KEIN Besucher-Hash, kein Land, kein Gerät,
  // und es landet nicht in analytics_events. Region, Idee und Spot kommen nicht von hier, sondern aus dem
  // Seitenaufruf unten, sonst zählten sie doppelt.
  if (body.type === "explore") {
    const dim = (WEB_INTEREST_DIMS as readonly unknown[]).includes(body.kind)
      ? (body.kind as (typeof WEB_INTEREST_DIMS)[number])
      : null;
    if (!dim || !locale) return new NextResponse(null, { status: 204 });
    const key = body.target;
    const season = body.season;
    after(async () => {
      if (!(await withinTrackLimit(ip))) return;
      const r = await logExploreInterest({ platform: "web", lang: locale, season, dim, key });
      if (r === "capped") {
        await logOps("abuse_blocked", { group: "explore_interest_cap", message: CAP_MESSAGE });
      }
    });
    return new NextResponse(null, { status: 204 });
  }

  // ── Pageview ───────────────────────────────────────────────────────────────
  const path = clip(body.path, 512) ?? "/";
  const referrer = clip(body.referrer, 512);
  const info = classifyPath(path);
  if (!info) return new NextResponse(null, { status: 204 }); // z.B. /admin -> nicht tracken

  // Kampagnen-Attribution (IG/TikTok-Ads): utm_* bzw. Kurzform s/c aus der Einstiegs-URL.
  const utm = (body.utm ?? {}) as Record<string, unknown>;
  const utmSource = clip(utm.source, 60);
  const utmMedium = clip(utm.medium, 60);
  const utmCampaign = clip(utm.campaign, 80);
  const source = classifySource(referrer, req.headers.get("host"));

  // Ab hier wartet der Browser nicht mehr mit: Limit prüfen, Kategorie nachschlagen,
  // Besucher-Hash bilden und schreiben passiert NACH der Antwort.
  after(async () => {
    if (!(await withinTrackLimit(ip))) return;

    // Spot-Kategorie-Snapshot (nur bei Spot-Seiten, gecachte Einzelabfrage).
    const category = info.kind === "spot" && info.target ? await spotSubtype(info.target) : null;

    // Interesse in Entdecken: Spot-, Regions- und Ideen-Seiten zählen zusätzlich als Tageszahl ohne Hash (0088), egal
    // woher der Aufruf kommt (Entdecken, Google, Merkliste). Die Saison kennt der Seitenaufruf nicht (der Beacon
    // schickt keine Cookies), darum "all". Läuft neben dem Schreiben des Seitenaufrufs, nicht davor.
    const interest =
      (info.kind === "spot" || info.kind === "region" || info.kind === "idea") && info.target && locale
        ? logExploreInterest({ platform: "web", lang: locale, season: null, dim: info.kind, key: info.target }).then(
            (r) => (r === "capped" ? logOps("abuse_blocked", { group: "explore_interest_cap", message: CAP_MESSAGE }) : undefined),
          )
        : null;

    const pageview = trackEvent({
      type: "pageview",
      kind: info.kind,
      target: info.target,
      category,
      source,
      utmSource,
      utmMedium,
      utmCampaign,
      country,
      device,
      locale,
      visitorHash: await visitorHash(ip, ua),
    });
    await Promise.all([pageview, interest]);
  });

  return new NextResponse(null, { status: 204 });
}
