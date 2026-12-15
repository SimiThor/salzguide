import { redirect } from "next/navigation";
import { tourPagePath } from "@/lib/url";

// Die Navigation einer Runde gibt es seit 15.12.2026 nur noch in der App (Antons Entscheidung: im Web nicht
// zuverlässig genug). Alte Links, Lesezeichen und Mails landen auf der Tour-Seite, dort steht der Weg in die App.
// Schritt 1: nur umleiten. Der Fahrbildschirm (components/tours/nav/BikeNavScreen.tsx) bleibt vorerst liegen, damit
// er sich zurückholen lässt; gelöscht wird er, wenn die App Touren direkt aus einem Web-Link öffnet.
// redirect (307) statt permanentRedirect: Ein Browser merkt sich 308 dauerhaft, dann gäbe es keinen Weg zurück.
export default async function TourNavigationPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  redirect(`/${locale}${tourPagePath(slug)}`);
}
