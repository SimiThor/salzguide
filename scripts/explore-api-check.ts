// Prüft die Routen der neuen Entdecken-Seite gegen einen LAUFENDEN Server und das ECHTE Supabase.
// Aufruf: npm run explore-api:check -- --base=http://localhost:3005
//    oder npm run explore-api:check -- --base=direct   (Route-Handler ohne Server, ohne Next-Cache)
//
// Geprüft wird:
//   1. /explore/home als Gast: kein Slug und kein Titel eines Geheimtipps, beide Saisonen, jeder Slug ist eine
//      offene Karte aus /explore (sonst könnte die App ihn nicht zeichnen).
//   2. /explore/home als Pro (Wegwerf-Konto): Geheimtipps stehen in secrets.slugs.
//   3. /explore/search: falsche Eingaben = 400; als Gast findet die Suche nach Pro-Titeln keinen Geheimtipp und
//      die Antwort enthält den Titel nicht; ab der Such-Grenze kommt 429.
//   4. /explore (alte Route) liefert weiter dieselbe Form.
//
// --base ist Pflicht (auf Port 3000 kann Produktion laufen). Die Prüfung schickt eine Test-IP aus dem
// Dokumentationsnetz (198.51.100.0/24) im Header x-real-ip, damit die Grenze nur diese Test-IP trifft.
// WEGWERF-KONTO wie in app-api-check.ts, wird immer gelöscht. Die Ausgabe nennt nie Titel oder Slugs von
// Geheimtipps.
import { randomInt } from "node:crypto";
import { createTempUser, deleteTempUser, serviceClient, setProfile } from "./lib/temp-user.ts";
import type { AppExplore, AppExploreHome, AppExploreSearch } from "@/lib/app-api-types";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const BASE = arg("base");
const LANG = arg("lang") ?? "de";
if (!BASE) {
  console.error("--base=http://localhost:<port> fehlt");
  process.exit(2);
}
const IP = `198.51.100.${randomInt(1, 255)}`;

let fehler = 0;
const pruefe = (ok: boolean, was: string) => {
  console.log(`${ok ? "✓" : "✗"} ${was}`);
  if (!ok) fehler++;
};

// --base=direct: die Route-Handler ohne Server aufrufen (gleicher Code, echtes Supabase, ohne Next-Cache).
const ROUTES: Record<string, string> = {
  "/explore": "@/app/api/app/v1/explore/route",
  "/explore/home": "@/app/api/app/v1/explore/home/route",
  "/explore/search": "@/app/api/app/v1/explore/search/route",
};

async function get(path: string, token?: string): Promise<{ status: number; body: unknown; text: string }> {
  const url = `${BASE === "direct" ? "http://direct.test" : BASE}/api/app/v1${path}`;
  const init = { headers: { "x-real-ip": IP, ...(token ? { Authorization: `Bearer ${token}` } : {}) } };
  let res: Response;
  if (BASE === "direct") {
    const mod = (await import(ROUTES[path.split("?")[0]])) as { GET: (r: Request) => Promise<Response> };
    res = await mod.GET(new Request(url, init));
  } else {
    res = await fetch(url, init);
  }
  const text = await res.text();
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* bleibt null */ }
  return { status: res.status, body, text };
}

const homeSlugs = (h: AppExploreHome) => (["summer", "winter"] as const).flatMap((s) => [
  ...(h[s].firstVisit?.slugs ?? []),
  ...h[s].regions.flatMap((r) => [...r.slugs, r.coverSlug ?? ""]),
  ...h[s].ideas.flatMap((i) => [...i.slugs, i.coverSlug ?? ""]),
  ...h[s].secrets.slugs,
]).filter(Boolean);

// Geheimtipps aus der Datenbank: nur zum Vergleichen, nie ausgeben.
const svc = serviceClient();
const { data: pro, error } = await svc.from("spots")
  .select("slug, spot_translations(lang, title)").eq("is_pro", true).eq("status", "published");
if (error || !pro?.length) {
  console.error("Geheimtipps nicht lesbar:", error?.message);
  process.exit(2);
}
const proSlugs = new Set(pro.map((p) => p.slug));
// Titel, die auch ein freier Spot nennt (ein bekannter Berg, ein Ort), sind öffentlich und zählen nicht als Leck.
const { data: freeTexts } = await svc.from("spot_translations")
  .select("title, short_desc, general, section_a, section_b, location_text, insider_tip, spots!inner(is_pro)")
  .eq("spots.is_pro", false);
const freeBlob = JSON.stringify(freeTexts ?? []);
const proTitles = pro.flatMap((p) => (p.spot_translations ?? []).filter((t) => t.lang === LANG || t.lang === "de").map((t) => t.title))
  .filter((t): t is string => typeof t === "string" && t.length >= 4 && !freeBlob.includes(t));

// ── 1: Gast ──────────────────────────────────────────────────────────────────────────
const cardsOf = (r: { status: number; body: unknown }) =>
  new Set(r.status === 200 ? ((r.body as AppExplore).spots ?? []).filter((s) => !s.locked).map((s) => s.slug) : []);
const explore = await get(`/explore?lang=${LANG}`);
const openSlugs = cardsOf(explore);
pruefe(explore.status === 200 && openSlugs.size > 0, "/explore antwortet wie bisher");
const gast = await get(`/explore/home?lang=${LANG}`);
const gh = gast.body as AppExploreHome;
pruefe(gast.status === 200 && gh.tier === "public" && !!gh.summer && !!gh.winter, "/explore/home: Gast, Sommer und Winter");
pruefe(homeSlugs(gh).every((s) => !proSlugs.has(s)), "Gast: kein Geheimtipp-Slug");
pruefe(proTitles.every((t) => !gast.text.includes(t)), "Gast: kein Geheimtipp-Titel");
pruefe(homeSlugs(gh).every((s) => openSlugs.has(s)), "jeder Slug ist eine offene Karte aus /explore");
pruefe(gh.summer.regions.length >= 3 && gh.summer.secrets.count > 0 && gh.summer.secrets.slugs.length === 0,
  "Regionen da, Geheimtipps nur gezählt");
pruefe(gh.summer.ideas.length <= 4 && gh.winter.ideas.length <= 4, "höchstens 4 Ideen je Saison");
console.log(`  Sommer: ${gh.summer.regions.map((r) => `${r.key} ${r.slugs.length}+${r.lockedCount}`).join(", ")}`);
console.log(`  Winter: ${gh.winter.regions.map((r) => `${r.key} ${r.slugs.length}+${r.lockedCount}`).join(", ")}`);
console.log(`  Ideen Sommer: ${gh.summer.ideas.map((i) => i.key).join(", ")} · Winter: ${gh.winter.ideas.map((i) => i.key).join(", ")}`);
console.log(`  Erster Besuch: Sommer ${gh.summer.firstVisit?.slugs.length ?? 0}, Winter ${gh.winter.firstVisit?.slugs.length ?? 0}`);

// ── 2: Pro ───────────────────────────────────────────────────────────────────────────
const user = await createTempUser();
try {
  await setProfile(user.id, { is_pro: true });
  const p = await get(`/explore/home?lang=${LANG}`, user.session.access_token);
  const ph = p.body as AppExploreHome;
  pruefe(p.status === 200 && ph.tier === "pro", "/explore/home: Pro");
  pruefe(ph.summer.secrets.slugs.length === ph.summer.secrets.count && ph.summer.secrets.slugs.every((s) => proSlugs.has(s)),
    "Pro: Geheimtipps in secrets.slugs");
  pruefe(ph.summer.regions.every((r) => r.lockedCount === 0), "Pro: keine Schlösser");
  const proCards = cardsOf(await get(`/explore?lang=${LANG}`, user.session.access_token));
  pruefe(homeSlugs(ph).every((s) => proCards.has(s)), "Pro: jeder Slug ist eine Karte aus /explore (Pro)");
} finally {
  console.log(`  Wegwerf-Konto gelöscht: ${await deleteTempUser(user.id)}`);
}

// ── 3: Suche ─────────────────────────────────────────────────────────────────────────
for (const [q, was] of [["", "ohne q"], ["a", "zu kurz"], ["see&season=herbst", "falsche Saison"]] as const) {
  pruefe((await get(`/explore/search?lang=${LANG}&q=${q}`)).status === 400, `Suche ${was}: 400`);
}
const ok = await get(`/explore/search?lang=${LANG}&q=see&season=summer`);
const ob = ok.body as AppExploreSearch;
pruefe(ok.status === 200 && ob.spots.length > 0 && ob.categories.includes("lakes"), "Suche \"see\": Treffer und Kategorie");
const nurGeheim = gh.summer.regions.some((r) => r.key === "lungau") ? null
  : await get(`/explore/search?lang=${LANG}&q=lungau&season=summer`);
if (nurGeheim) pruefe(!(nurGeheim.body as AppExploreSearch).regions.includes("lungau"), "Suche nennt keine Region, die die Startseite nicht zeigt");
let calls = nurGeheim ? 2 : 1; // "see" oben; die 400er zählen nicht (Prüfung vor der Grenze)
let leak = 0;
for (const t of proTitles.slice(0, 12)) {
  const r = await get(`/explore/search?lang=${LANG}&q=${encodeURIComponent(t)}`);
  calls++;
  const b = r.body as AppExploreSearch;
  // Ohne das Echo der eigenen Eingabe (q): Der Titel darf nur nicht aus der Datenbank zurückkommen.
  const ohneEcho = JSON.stringify({ ...b, q: undefined });
  const grund = r.status !== 200 ? "status" : b.spots.some((s) => proSlugs.has(s.slug)) ? "slug" : ohneEcho.includes(t) ? "titel" : "";
  if (grund) { leak++; console.log(`  Geheimtipp-Titel Nr. ${proTitles.indexOf(t) + 1}: ${grund}`); }
}
pruefe(leak === 0 && proTitles.length > 0, `Suche nach ${Math.min(12, proTitles.length)} Geheimtipp-Titeln: kein Treffer, kein Titel`);
let first429 = 0;
while (calls < 70 && !first429) {
  const r = await get(`/explore/search?lang=${LANG}&q=wandern${calls}`);
  calls++;
  if (r.status === 429) first429 = calls;
}
pruefe(first429 > 0 && first429 <= 62, `Such-Grenze: 429 nach ${first429 || "keiner"} Anfragen`);
pruefe((await get(`/explore/home?lang=${LANG}`)).status === 200, "Startseite geht trotz Such-Grenze weiter");

console.log(fehler ? `\n${fehler} Fehler` : "\nalles grün");
process.exit(fehler ? 1 : 0);
