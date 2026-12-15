import { after } from "next/server";
import { appError, appGuard, appInterestRateLimit, appReadJson } from "@/lib/app-api";
import { parseInterestBatch } from "@/lib/explore-interest-track";
import { logExploreInterest } from "@/lib/explore-interest";
import { logOps, isRealSite } from "@/lib/ops";
import { createServiceClient } from "@/lib/supabase/service";

export const runtime = "nodejs";

// Interesse in Entdecken aus der App zählen (Migration 0088). Dieselben Arten und Regeln wie im Web
// (lib/explore-interest-track.ts). Body: { "events": [{ "dim": "category", "key": "lakes", "season": "summer" }, ...] },
// höchstens 20 auf einmal (die App darf sammeln und gebündelt schicken). Die Sprache kommt aus dem Kopf wie bei jeder
// App-Route. Gespeichert wird nur eine Tageszahl: kein Konto, keine IP, kein Gerät.
//
// Gegen Fluten (Prüfung 15.12.2026): appGuard begrenzt alle App-Aufrufe je IP, dazu ein eigener enger Topf für diese
// Route (10 Bündel je Minute und IP), und ein Bündel zählt jede Art und jeden Schlüssel nur einmal. Die Datenbank
// deckelt neue Zeilen je Tag, Suchwörter getrennt von festen Kürzeln; erreicht sie die Grenze, kommt eine Meldung.
//
// Antwortet immer 204, sobald die Anfrage gültig aussieht: Zählen ist best effort und darf die App nie aufhalten.
export async function POST(req: Request) {
  const ctx = await appGuard(req);
  if (ctx instanceof Response) return ctx;
  const body = await appReadJson(req, 4000);
  const events = parseInterestBatch(body);
  if (!events) return appError("invalid", 400);

  // Testläufe gegen eine Vorschau- oder lokale Fassung zählen nicht (wie /api/track).
  if (!isRealSite()) return new Response(null, { status: 204 });
  if (!(await appInterestRateLimit(req))) return appError("rate_limit", 429);

  after(async () => {
    // Der Betreiber zählt nicht mit (wie im Web, lib/analytics-operator.ts).
    if (ctx.userId && !ctx.anonymous) {
      const { data } = await createServiceClient().from("profiles").select("role").eq("id", ctx.userId).maybeSingle();
      if (data?.role === "admin") return;
    }
    let capped = false;
    for (const e of events) {
      const r = await logExploreInterest({ platform: "app", lang: ctx.lang, season: e.season, dim: e.dim, key: e.key });
      if (r === "capped") capped = true;
    }
    if (capped) {
      await logOps("abuse_blocked", { group: "explore_interest_cap", message: "Interesse in Entdecken: Tagesgrenze neuer Zeilen erreicht" });
    }
  });
  return new Response(null, { status: 204 });
}
