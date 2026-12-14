import { appError, appFailure, appGuard, appJson, appSearchRateLimit } from "@/lib/app-api";
import type { AppExploreSearch } from "@/lib/app-api-types";
import { appCanSeePro } from "@/lib/app-auth";
import { normalizeQuery } from "@/lib/explore-home-shape";
import { runExploreSearch } from "@/lib/explore-search";

export const runtime = "nodejs";

// Suche in Entdecken. Zwei Grenzen: die allgemeine je IP (appGuard) und eine eigene für die Suche.
// Geheimtipps: Titel und Texte durchsucht nur die Pro-Fassung; ohne Pro kommt nur eine Anzahl.
// Dieselbe Suche wie im Web (/api/explore/search), beide über runExploreSearch.
export async function GET(req: Request) {
  const ctx = await appGuard(req);
  if (ctx instanceof Response) return ctx;
  const params = new URL(req.url).searchParams;
  const q = normalizeQuery(params.get("q"));
  const s = params.get("season");
  if (!q || (s !== null && s !== "summer" && s !== "winter")) return appError("invalid", 400);
  if (!(await appSearchRateLimit(req))) return appError("rate_limit", 429);
  try {
    const canSeePro = await appCanSeePro(ctx.userId);
    const result = await runExploreSearch(ctx.lang, q, s, canSeePro);
    const body: AppExploreSearch = { lang: ctx.lang, tier: canSeePro ? "pro" : "public", q, ...result };
    // Kurz im Gerät halten: Wer zurücktippt, bekommt dieselbe Suche ohne neue Anfrage.
    return appJson(body, "private");
  } catch (e) {
    return appFailure(req, e);
  }
}
