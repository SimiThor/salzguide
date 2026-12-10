import { setRequestLocale } from "next-intl/server";
import BackButton from "@/components/BackButton";
import AppPromoSettings from "@/components/admin/AppPromoSettings";
import { getAppPromoConfig } from "@/lib/app-promo-config";
import { IPHONE_LINK_SOURCES, appCampaign, type AppPromoPlacement } from "@/lib/app-promo";
import { createServiceClient } from "@/lib/supabase/service";
import { getAdminUserId } from "@/lib/admin-guard";
import { redirect } from "next/navigation";

// Die App-Werbung auf der Website (lib/app-promo.ts): drei Schalter und je Stelle, wie oft der
// Hinweis gezeigt und angetippt wurde. Downloads je Stelle zeigt nur Apple (App Store Connect ›
// App-Analysen › Kampagnen), unter dem Kampagnennamen in der letzten Spalte.
// Liest mit der Service-Rolle, darum prüft die Seite selbst noch einmal (wie /admin/push).
export const dynamic = "force-dynamic";

const DAYS = 28;
// Nur die Stellen, die wir selbst zählen können. QR-Code, Kurzlink und Apples Banner führen
// direkt in den Store, ihre Zahlen gibt es nur bei Apple (Liste unter der Tabelle).
const COUNTED: { p: AppPromoPlacement; label: string }[] = [
  { p: "launch-bar", label: "Leiste oben" },
  { p: "home", label: "Startseite Ende" },
  { p: "footer", label: "Fusszeile" },
  { p: "hike", label: "Wanderkarte" },
  { p: "spot", label: "Spot offline" },
  { p: "tour", label: "Audio-Tour" },
  { p: "saved", label: "Merkliste" },
  { p: "pro-done", label: "Nach dem Pro-Kauf" },
  { p: "toni", label: "Toni" },
];
const APPLE_ONLY = [
  appCampaign("qr"),
  appCampaign("link"),
  ...IPHONE_LINK_SOURCES.filter((s) => s !== "qr").map((s) => appCampaign("link", s)),
  appCampaign("smart-banner"),
];

async function counts(): Promise<Record<string, { view: number; click: number }>> {
  const svc = createServiceClient();
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const out: Record<string, { view: number; click: number }> = {};
  await Promise.all(
    COUNTED.flatMap(({ p }) =>
      (["view", "click"] as const).map(async (kind) => {
        const { count } = await svc
          .from("analytics_events")
          .select("id", { count: "exact", head: true })
          .eq("type", "app_promo")
          .eq("target", p)
          .eq("kind", kind)
          .gte("created_at", since);
        (out[p] ??= { view: 0, click: 0 })[kind] = count ?? 0;
      }),
    ),
  );
  return out;
}

export default async function AdminAppPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  if (!(await getAdminUserId())) redirect(`/${locale}`);
  const [config, stats] = await Promise.all([getAppPromoConfig(), counts()]);

  return (
    <div className="space-y-4 pb-12">
      <BackButton fallbackHref="/admin/settings" label="Einstellungen" />
      <h1 className="text-2xl font-bold text-ink">App</h1>
      <AppPromoSettings initial={config} />

      <div className="overflow-hidden rounded-[18px] bg-white shadow-sm">
        <p className="px-4 pt-4 text-[15px] font-semibold text-ink">Letzte {DAYS} Tage</p>
        <table className="mt-2 w-full text-[13px]">
          <thead className="text-left text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Stelle</th>
              <th className="px-2 py-2 text-right font-medium">Gezeigt</th>
              <th className="px-2 py-2 text-right font-medium">Angetippt</th>
              <th className="px-2 py-2 text-right font-medium">Rate</th>
              <th className="px-4 py-2 font-medium">Kampagne</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/5">
            {COUNTED.map(({ p, label }) => {
              const s = stats[p] ?? { view: 0, click: 0 };
              const rate = s.view > 0 ? `${((s.click / s.view) * 100).toFixed(1).replace(".", ",")} %` : "–";
              return (
                <tr key={p}>
                  <td className="px-4 py-2 text-ink">{label}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{s.view || "–"}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{s.click || "–"}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{rate}</td>
                  <td className="px-4 py-2 font-mono text-[12px] text-muted">{appCampaign(p)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="px-4 pb-4 pt-2 text-[12px] leading-relaxed text-muted">
          Nur bei Apple (App Store Connect › Analysen › Kampagnen):{" "}
          <span className="font-mono">{APPLE_ONLY.join(", ")}</span>
        </p>
      </div>
    </div>
  );
}
