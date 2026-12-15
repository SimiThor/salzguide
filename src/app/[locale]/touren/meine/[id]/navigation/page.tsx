import { redirect } from "next/navigation";

// Wie touren/[slug]/navigation: Navigation nur noch in der App, die Adresse führt zurück zur eigenen Runde.
export default async function MyTourNavigationPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  redirect(`/${locale}/touren/meine/${encodeURIComponent(id)}`);
}
