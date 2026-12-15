import { NextResponse } from "next/server";
import { LOCALE_CODES } from "@/i18n/locales";
import { formatProPrice, getProPrice } from "@/lib/pro";

export const runtime = "nodejs";

// Der Pro-Preis für den Pro-Hinweis (ProGate). Das Sheet hängt im Layout, und das Layout darf keine Daten holen
// (sonst fällt das statische Rendern aller Seiten weg). Darum fragt das Sheet hier, erst wenn es aufgeht.
// Quelle ist Stripe (getProPrice, 1 h gecacht): Anzeige == Zahlung. Ohne Stripe kommt price null, dann zeigt das
// Sheet nur „einmalig · kein Abo".
export async function GET(req: Request) {
  const lang = new URL(req.url).searchParams.get("lang") ?? "";
  if (!LOCALE_CODES.includes(lang)) {
    return NextResponse.json({ error: "invalid" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  const price = formatProPrice(await getProPrice(), lang) || null;
  // Kurz im CDN, damit eine Preisänderung in Stripe bald auch hier steht (Anzeige == Zahlung). Kein Preis (Stripe
  // gerade nicht erreichbar) wird nie zwischengespeichert, sonst stünde er eine Stunde lang ohne Preis da.
  return NextResponse.json(
    { price },
    { headers: { "Cache-Control": price ? "public, max-age=60, s-maxage=600" : "no-store" } },
  );
}
