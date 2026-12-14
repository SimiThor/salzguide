import { appFailure, appGuard, appJson } from "@/lib/app-api";
import type { AppExploreHome } from "@/lib/app-api-types";
import { appCanSeePro } from "@/lib/app-auth";
import { loadExploreHome } from "@/lib/explore-home";

export const runtime = "nodejs";

// Neue Entdecken-Startseite. Eigene Route statt neuer Felder in /explore: Ältere App-Versionen laden /explore
// unverändert weiter, nur die neue App fragt zusätzlich hier.
export async function GET(req: Request) {
  const ctx = await appGuard(req);
  if (ctx instanceof Response) return ctx;
  try {
    // Wie /explore: Die Pro-Entscheidung fällt hier, außerhalb des Caches.
    const canSeePro = await appCanSeePro(ctx.userId);
    const home = await loadExploreHome(ctx.lang, canSeePro);
    const body: AppExploreHome = { lang: ctx.lang, tier: canSeePro ? "pro" : "public", ...home };
    return appJson(body, "private");
  } catch (e) {
    return appFailure(req, e);
  }
}
