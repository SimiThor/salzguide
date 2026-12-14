import { appError, appFailure, appGuard, appJson, appSearchRateLimit } from "@/lib/app-api";
import type { AppExploreSearch } from "@/lib/app-api-types";
import { appCanSeePro } from "@/lib/app-auth";
import { normalizeQuery } from "@/lib/explore-home-shape";
import { loadExploreHome, searchExplore } from "@/lib/explore-home";

export const runtime = "nodejs";

// Suche in Entdecken. Zwei Grenzen: die allgemeine je IP (appGuard) und eine eigene für die Suche.
// Geheimtipps: Titel und Texte durchsucht nur die Pro-Fassung; ohne Pro kommt nur eine Anzahl.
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
    const [result, home] = await Promise.all([
      searchExplore(ctx.lang, q, s, canSeePro),
      loadExploreHome(ctx.lang, canSeePro),
    ]);
    // Nur Regionen und Ideen nennen, die die Startseite dieses Betrachters auch zeigt (sonst fehlt der App die
    // Kachel): z. B. keine Region, die für Gäste nur aus Geheimtipps besteht.
    const seasons = s ? [home[s]] : [home.summer, home.winter];
    const regions = new Set(seasons.flatMap((x) => x.regions.map((r) => r.key)));
    const ideas = new Set(seasons.flatMap((x) => x.ideas.map((i) => i.key)));
    const body: AppExploreSearch = {
      lang: ctx.lang,
      tier: canSeePro ? "pro" : "public",
      q,
      ...result,
      regions: result.regions.filter((k) => regions.has(k)),
      ideas: result.ideas.filter((k) => ideas.has(k)),
    };
    // Kurz im Gerät halten: Wer zurücktippt, bekommt dieselbe Suche ohne neue Anfrage.
    return appJson(body, "private");
  } catch (e) {
    return appFailure(req, e);
  }
}
