import { NextResponse } from "next/server";
import { LOCALE_CODES } from "@/i18n/locales";
import { webSearchRateLimit } from "@/lib/app-api";
import { normalizeQuery, type ExploreSearchResult } from "@/lib/explore-home-shape";
import { runExploreSearch } from "@/lib/explore-search";
import { logOps } from "@/lib/ops";
import { viewerCanSeePro } from "@/lib/spots";

export const runtime = "nodejs";

/** Antwort der Web-Suche. Gleiche Form wie /api/app/v1/explore/search, damit Web und App gleich suchen. */
export type WebExploreSearch = { lang: string; tier: "pro" | "public"; q: string } & ExploreSearchResult;

const error = (code: string, status: number) =>
  NextResponse.json({ error: code }, { status, headers: { "Cache-Control": "no-store" } });

// Suche in Entdecken fürs Web. Eigene Grenze je IP (webSearchRateLimit), Pro entscheidet das Cookie des Besuchers
// (viewerCanSeePro), außerhalb jedes Caches. Ohne Pro kommen Geheimtipps nur als Anzahl, nie mit Titel oder Slug.
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const q = normalizeQuery(params.get("q"));
  const s = params.get("season");
  const lang = params.get("lang") ?? "";
  if (!q || !LOCALE_CODES.includes(lang) || (s !== null && s !== "summer" && s !== "winter")) {
    return error("invalid", 400);
  }
  if (!(await webSearchRateLimit(req))) return error("rate_limit", 429);
  try {
    const canSeePro = await viewerCanSeePro();
    const result = await runExploreSearch(lang, q, s, canSeePro);
    const body: WebExploreSearch = { lang, tier: canSeePro ? "pro" : "public", q, ...result };
    // Privat und kurz: Die Antwort hängt am Konto (Pro oder nicht), darf also in keinen geteilten Cache.
    return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    await logOps("server_error", { error: e, path: "/api/explore/search", group: "explore-search" });
    return error("unavailable", 503);
  }
}
