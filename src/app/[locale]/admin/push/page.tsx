import { redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { getAdminUserId } from "@/lib/admin-guard";
import { createServiceClient } from "@/lib/supabase/service";
import { shiftDay, viennaDay } from "@/lib/vienna-day";

// Mitteilungen: was der Planer je Zieltag gemessen hat und was an die Geräte gegangen wäre.
// Gelesen wird mit der Service-Rolle (die Tabellen sind für alle anderen gesperrt). Darum prüft
// die Seite SELBST, ob ein Admin angemeldet ist, und verlässt sich nicht nur aufs Layout: Bei einer
// Navigation über RSC rendert Next nur das Seiten-Segment. Gezählt wird in der Datenbank
// (push_admin_summary), die Befunde seitenweise: Supabase liefert höchstens 1000 Zeilen je Abfrage. Keine Geräte-, Token- oder Nutzerkennungen auf dieser Seite.
// Fehlt eine Tabelle (Migration 0079 noch nicht eingespielt) oder scheitert die Abfrage,
// bleibt die Tabelle leer, die Seite stürzt nicht ab.
export const dynamic = "force-dynamic";

const DAYS = 14;
const PAGE = 1000;
/** Obergrenze der Befund-Zeilen (Spots × 4 Arten × 14 Tage). Darüber Hinweis statt still gekürzt. */
const MAX_COND_ROWS = 50_000;

const KIND_LABEL: Record<string, string> = {
  fog: "Nebel",
  clear: "Fernsicht",
  swim: "Baden",
  snow: "Neuschnee",
  trip: "Tipp",
};
const COND_ORDER = ["fog", "clear", "swim", "snow"];
const MSG_ORDER = ["fog", "clear", "swim", "snow", "trip"];
const STATUS_LABEL: Record<string, string> = {
  planned: "geplant",
  sending: "sendet",
  sent: "gesendet",
  failed: "fehlgeschlagen",
  skipped: "übersprungen",
  dry: "Probe",
};
const STATUS_ORDER = ["planned", "sending", "sent", "failed", "skipped", "dry"];

type CondRow = {
  target_date: string;
  kind: string;
  spot_id: string;
  met: boolean;
  data: Record<string, unknown> | null;
};
type MsgRow = {
  local_date: string;
  kind: string;
  status: string;
  title: string;
  body: string;
  n: number;
  opened: number;
};

const dayFmt = new Intl.DateTimeFormat("de-AT", {
  timeZone: "Europe/Vienna",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
});
const dayLabel = (d: string) => dayFmt.format(new Date(`${d}T12:00:00Z`));

// Schlüssel, die Verwaltung und nicht Messwert sind.
const HIDDEN_DATA = new Set(["grund", "lauf", "modell"]);

function compactData(data: Record<string, unknown> | null): string {
  if (!data) return "";
  return Object.entries(data)
    .filter(([k, v]) => !HIDDEN_DATA.has(k) && (typeof v === "number" || typeof v === "string"))
    .map(([k, v]) => `${k} ${typeof v === "number" ? Math.round(v * 10) / 10 : v}`)
    .join(" · ");
}

function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const a = m.get(k);
    if (a) a.push(r);
    else m.set(k, [r]);
  }
  return m;
}

async function load() {
  const empty = { conds: [] as CondRow[], msgs: [] as MsgRow[], titles: new Map<string, string>(), truncated: false, incomplete: false };
  try {
    const service = createServiceClient();
    const from = shiftDay(viennaDay(), -(DAYS - 1));
    const conds: CondRow[] = [];
    let truncated = false;
    let incomplete = false;
    for (let offset = 0; ; offset += PAGE) {
      const c = await service
        .from("push_conditions")
        .select("target_date, kind, spot_id, met, data")
        .gte("target_date", from)
        .order("target_date", { ascending: false })
        .order("kind")
        .order("spot_id")
        .range(offset, offset + PAGE - 1);
      if (c.error) return empty;
      const rows = (c.data ?? []) as CondRow[];
      conds.push(...rows);
      if (rows.length < PAGE) break;
      if (conds.length >= MAX_COND_ROWS) {
        truncated = true;
        break;
      }
    }
    // Auch das RPC-Ergebnis kappt Supabase bei 1000 Zeilen: seitenweise holen.
    const msgs: MsgRow[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const m = await service.rpc("push_admin_summary", { p_from: from }).range(offset, offset + PAGE - 1);
      if (m.error) {
        incomplete = true;
        break;
      }
      const rows = ((m.data ?? []) as MsgRow[]).map((r) => ({ ...r, n: Number(r.n), opened: Number(r.opened) }));
      msgs.push(...rows);
      if (rows.length < PAGE) break;
      if (msgs.length >= MAX_COND_ROWS) {
        truncated = true;
        break;
      }
    }
    const ids = [...new Set(conds.map((r) => r.spot_id))];
    const titles = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 200) {
      const t = await service
        .from("spot_translations")
        .select("spot_id, title")
        .eq("lang", "de")
        .in("spot_id", ids.slice(i, i + 200));
      if (!t.error)
        for (const r of (t.data ?? []) as { spot_id: string; title: string }[])
          titles.set(r.spot_id, r.title);
    }
    return { conds, msgs, titles, truncated, incomplete };
  } catch {
    return empty;
  }
}

export default async function AdminPushPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  if (!(await getAdminUserId())) redirect(`/${locale}/profil`);
  const { conds, msgs, titles, truncated, incomplete } = await load();

  const condDays = [...groupBy(conds, (r) => r.target_date)].sort((a, b) =>
    a[0] < b[0] ? 1 : -1,
  );
  const msgDays = [...groupBy(msgs, (r) => r.local_date)].sort((a, b) =>
    a[0] < b[0] ? 1 : -1,
  );

  return (
    <div className="space-y-6 pb-12">
      <h1 className="text-2xl font-bold text-ink">Admin · Mitteilungen</h1>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-ink">Bedingungen</h2>
        {truncated && <p className="text-sm text-muted">Nur die neuesten {MAX_COND_ROWS} Befunde.</p>}
        {incomplete && <p className="text-sm text-muted">Mitteilungen nur teilweise geladen.</p>}
        {condDays.length === 0 && <p className="text-sm text-muted">Noch keine Daten.</p>}
        {condDays.map(([day, rows]) => {
          const byKind = groupBy(rows, (r) => r.kind);
          return (
            <div key={day} className="space-y-3 rounded-[16px] bg-white p-4 shadow-sm">
              <h3 className="text-[15px] font-bold text-ink">{dayLabel(day)}</h3>
              {COND_ORDER.filter((k) => byKind.has(k)).map((k) => (
                <div key={k}>
                  <div className="mb-1 text-[13px] font-semibold text-muted">{KIND_LABEL[k]}</div>
                  <ul className="divide-y divide-black/5">
                    {byKind
                      .get(k)!
                      .sort((a, b) => Number(b.met) - Number(a.met))
                      .map((r) => {
                        const grund =
                          !r.met && r.data && typeof r.data.grund === "string" ? r.data.grund : "";
                        return (
                          <li key={r.spot_id} className="flex items-start gap-2 py-1.5 text-sm">
                            <span
                              className={`w-4 shrink-0 font-bold ${r.met ? "text-green-700" : "text-muted"}`}
                              aria-label={r.met ? "erfüllt" : "nicht erfüllt"}
                            >
                              {r.met ? "✓" : "✗"}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="font-semibold text-ink">
                                {titles.get(r.spot_id) ?? "Spot"}
                              </span>
                              <span className="block text-[13px] text-muted">
                                {[compactData(r.data), grund].filter(Boolean).join(" · ")}
                              </span>
                            </span>
                          </li>
                        );
                      })}
                  </ul>
                </div>
              ))}
            </div>
          );
        })}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-ink">Gesendet</h2>
        {msgDays.length === 0 && <p className="text-sm text-muted">Noch keine Daten.</p>}
        {msgDays.map(([day, rows]) => {
          const sum = (list: MsgRow[]) => list.reduce((a, r) => a + r.n, 0);
          const counts = groupBy(rows, (r) => `${r.kind}|${r.status}`);
          const kinds = MSG_ORDER.filter((k) => rows.some((r) => r.kind === k));
          const opened = rows.reduce((a, r) => a + r.opened, 0);
          const texts = [
            ...groupBy(rows, (r) => `${r.title}\u0000${r.body}`).values(),
          ].sort((a, b) => sum(b) - sum(a));
          return (
            <div key={day} className="space-y-3 rounded-[16px] bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[15px] font-bold text-ink">{dayLabel(day)}</h3>
                <span className="text-[13px] text-muted">
                  {sum(rows)} gesamt · {opened} geöffnet
                </span>
              </div>
              <ul className="space-y-1 text-sm">
                {kinds.map((k) => (
                  <li key={k} className="flex flex-wrap gap-x-3">
                    <span className="font-semibold text-ink">{KIND_LABEL[k]}</span>
                    <span className="text-muted">
                      {STATUS_ORDER.filter((s) => counts.has(`${k}|${s}`))
                        .map((s) => `${sum(counts.get(`${k}|${s}`)!)} ${STATUS_LABEL[s]}`)
                        .join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
              <ul className="divide-y divide-black/5">
                {texts.map((g) => (
                  <li key={`${g[0].title}\u0000${g[0].body}`} className="flex gap-3 py-2 text-sm">
                    <span className="w-8 shrink-0 text-right font-bold text-ink">{sum(g)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-ink">{g[0].title}</span>
                      <span className="block text-muted">{g[0].body}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>
    </div>
  );
}
