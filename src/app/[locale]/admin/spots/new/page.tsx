import { guardAdminPage } from "@/lib/admin-guard";
import { getCategoriesAll } from "@/lib/admin";
import SpotCreateFlow from "@/components/admin/SpotCreateFlow";

// Die Server-Actions der Seite erben diese Grenze (wie die Runden-Seiten): "Anpassen" fragt
// den Routendienst je Stück bis 20 s, eine lange Spur hat mehrere Stücke (lib/routing/snap-spot.ts);
// die KI-Texte mit Web-Recherche brauchen bis zu einer Minute.
export const maxDuration = 60;

export default async function NewSpotPage() {
  await guardAdminPage();
  const categories = await getCategoriesAll();
  // Der Zurück-Knopf sitzt im Ablauf selbst: Ab dem zweiten Schritt geht er eine Frage zurück.
  return <SpotCreateFlow categories={categories} />;
}
