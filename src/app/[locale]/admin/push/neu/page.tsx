import Link from "next/link";
import { redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import NewsComposer, { type NewsOption } from "@/components/admin/NewsComposer";
import { getAdminUserId } from "@/lib/admin-guard";
import { NEWS_SCHEDULING_READY } from "@/lib/push/news-config";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
// „Jetzt senden" verteilt und verschickt in der Server-Action selbst (lib/push-news-actions.ts).
export const maxDuration = 300;

const eventWhen = new Intl.DateTimeFormat("de-AT", {
  timeZone: "Europe/Vienna",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
});

/** Ziele zum Auswählen: kommende veröffentlichte Events (60 Tage) und freie veröffentlichte Spots. */
async function loadOptions(): Promise<{ events: NewsOption[]; spots: NewsOption[] }> {
  const service = createServiceClient();
  const now = Date.now();
  const [ev, sp] = await Promise.all([
    service
      .from("events")
      .select("id, title, starts_at, ends_at")
      .eq("status", "published")
      .gte("starts_at", new Date(now - 30 * 86_400_000).toISOString())
      .lte("starts_at", new Date(now + 60 * 86_400_000).toISOString())
      .order("starts_at")
      .limit(200),
    service.from("spots").select("id, spot_translations(title, lang)").eq("status", "published").eq("is_pro", false).limit(500),
  ]);
  const events = (ev.data ?? [])
    .filter((e) => new Date((e.ends_at as string | null) ?? (e.starts_at as string)).getTime() > now - 12 * 3_600_000)
    .map((e) => ({ id: e.id as string, label: `${eventWhen.format(new Date(e.starts_at as string))} · ${e.title as string}` }));
  const spots = (sp.data ?? [])
    .map((s) => {
      const tr = (s.spot_translations as { title: string; lang: string }[] | null) ?? [];
      return { id: s.id as string, label: tr.find((t) => t.lang === "de")?.title ?? "" };
    })
    .filter((s) => s.label)
    .sort((a, b) => a.label.localeCompare(b.label, "de"));
  return { events, spots };
}

export default async function AdminPushNewsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  if (!(await getAdminUserId())) redirect(`/${locale}/profil`);
  const { events, spots } = await loadOptions();
  return (
    <div className="space-y-6 pb-12">
      <div>
        <Link href={`/${locale}/admin/push`} className="text-[15px] text-accent">
          ‹ Mitteilungen
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-ink">Neuigkeit</h1>
      </div>
      <NewsComposer events={events} spots={spots} backHref={`/${locale}/admin/push`} canSchedule={NEWS_SCHEDULING_READY} />
    </div>
  );
}
