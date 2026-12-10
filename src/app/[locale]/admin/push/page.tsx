import Image from "next/image";
import Link from "next/link";
import NewsCancelButton from "@/components/admin/NewsCancelButton";
import PushTestButton from "@/components/admin/PushTestButton";
import { redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { getAdminUserId } from "@/lib/admin-guard";
import { createServiceClient } from "@/lib/supabase/service";
import { shiftDay, viennaDay } from "@/lib/vienna-day";
import { pushLive } from "@/lib/push/run";
import { SEND_TIME } from "@/lib/push/timing";
import { STATUS_ACCENT, STATUS_GOOD, STATUS_NEUTRAL } from "@/lib/ui";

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
  trip: "Reise-Tipp",
  news: "Neuigkeit",
};
const KIND_EMOJI: Record<string, string> = { fog: "🌫️", clear: "🏔️", swim: "🏊", snow: "❄️", trip: "📍", news: "📣" };
const COND_ORDER = ["fog", "clear", "swim", "snow"];
const STATUS_LABEL: Record<string, string> = {
  planned: "geplant",
  sending: "sendet",
  sent: "gesendet",
  failed: "fehlgeschlagen",
  skipped: "übersprungen",
  dry: "Probe",
};
/** Was bei einem Nein der Grund war, in Worten. Unbekannte Codes erscheinen roh (neuer Grund im Planer). */
const REASON_LABEL: Record<string, string> = {
  saison: "nicht in der Saison",
  kein_tal: "keine Wetterdaten",
  keine_daten: "keine Wetterdaten",
  tal_sonnig: "in Salzburg sonnig",
  tal_nicht_grau: "in Salzburg nicht grau genug",
  spot_zu_wenig_sonne: "oben zu wenig Sonne",
  keine_inversion: "oben nicht wärmer",
  zu_wenig_sonne: "zu wenig Sonne",
  zu_bewoelkt: "zu bewölkt",
  zu_feucht: "zu dunstig",
  kein_regen_vorher: "vorher kein Regen",
  keine_wassertemperatur: "keine Wassertemperatur",
  wasser_zu_kalt: "Wasser zu kalt",
  luft_zu_kalt: "zu kalt",
  zu_wenig_schnee: "zu wenig Neuschnee",
};
/** Messwerte in Worten, für die Werte aus KEY_DATA. */
const DATA_LABEL: Record<string, (v: number) => string> = {
  talSonneH: (v) => `Salzburg ${fmt(v)} h Sonne`,
  spotSonneH: (v) => `oben ${fmt(v)} h Sonne`,
  abStunde: (v) => `Sonne ab ${fmt(v)} Uhr`,
  sonneH: (v) => `${fmt(v)} h Sonne`,
  wolken: (v) => `${fmt(v)} % Wolken`,
  feuchte: (v) => `${fmt(v)} % Feuchte`,
  wasserC: (v) => `Wasser ${fmt(v)} °C`,
  luftMaxC: (v) => `Luft bis ${fmt(v)} °C`,
  neuschneeMm: (v) => `${fmt(v)} mm Neuschnee`,
};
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
type Beat = { job: string; last_run_at: string | null; ok: boolean | null };

const fmt = (v: number) => (Math.round(v * 10) / 10).toLocaleString("de-AT");

const dayFmt = new Intl.DateTimeFormat("de-AT", {
  timeZone: "Europe/Vienna",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
});
const timeFmt = new Intl.DateTimeFormat("de-AT", { timeZone: "Europe/Vienna", hour: "2-digit", minute: "2-digit" });
const dateTimeFmt = new Intl.DateTimeFormat("de-AT", {
  timeZone: "Europe/Vienna",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const dayLabel = (d: string) => dayFmt.format(new Date(`${d}T12:00:00Z`));

function relDay(d: string, today: string): string {
  if (d === today) return "heute";
  if (d === shiftDay(today, 1)) return "morgen";
  if (d === shiftDay(today, -1)) return "gestern";
  return dayLabel(d);
}

/** Je Art nur die Werte, an denen die Entscheidung hängt, in dieser Reihenfolge. */
const KEY_DATA: Record<string, string[]> = {
  fog: ["spotSonneH", "talSonneH", "abStunde"],
  clear: ["sonneH", "wolken", "feuchte"],
  swim: ["wasserC", "luftMaxC"],
  snow: ["neuschneeMm", "sonneH"],
};

function measured(kind: string, data: Record<string, unknown> | null): string {
  if (!data) return "";
  return (KEY_DATA[kind] ?? [])
    .filter((k) => typeof data[k] === "number" && Number.isFinite(data[k]))
    .map((k) => DATA_LABEL[k](data[k] as number))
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

/** Geräte und letzte Läufe. Scheitert eine Abfrage, fehlt nur diese Angabe. */
type NewsRow = {
  id: string;
  status: "scheduled" | "sent" | "canceled";
  audience: "all" | "guests" | "locals";
  send_at: string;
  title: string;
  body: string;
  devices_planned: number | null;
  sent: number;
  opened: number;
};

async function loadStatus(): Promise<{ devices: number | null; newsDevices: number | null; beats: Beat[]; news: NewsRow[]; now: number }> {
  const now = Date.now();
  try {
    const service = createServiceClient();
    const [d, nd, b, n] = await Promise.all([
      service.from("push_devices").select("id", { count: "exact", head: true }).is("disabled_at", null),
      service.from("push_devices").select("id", { count: "exact", head: true }).is("disabled_at", null).eq("wants_news", true),
      service.from("ops_heartbeats").select("job, last_run_at, ok").in("job", ["push-plan", "push-send"]),
      service.rpc("push_news_list", { p_limit: 10 }),
    ]);
    return {
      devices: d.error ? null : (d.count ?? 0),
      newsDevices: nd.error ? null : (nd.count ?? 0),
      beats: b.error ? [] : ((b.data ?? []) as Beat[]),
      news: n.error ? [] : ((n.data ?? []) as NewsRow[]),
      now,
    };
  } catch {
    return { devices: null, newsDevices: null, beats: [], news: [], now };
  }
}

const AUDIENCE_LABEL: Record<NewsRow["audience"], string> = { all: "Alle", guests: "Gäste hier", locals: "Salzburger" };

/** Neuigkeiten: geplante mit Absagen, gesendete mit Zahlen. Geplant und über 2 h fällig = Zeitplan ausgefallen. */
function NewsList({ news, now, locale, devices }: { news: NewsRow[]; now: number; locale: string; devices: number | null }) {
  return (
    <section>
      <SectionTitle right={devices === null ? undefined : `${devices} ${devices === 1 ? "Gerät" : "Geräte"} mit Schalter`}>
        Neuigkeiten
      </SectionTitle>
      <div className={GROUP}>
        <Link href={`/${locale}/admin/push/neu`} className={`${SUMMARY} text-accent`}>
          <KindIcon kind="news" />
          <span className="flex-1 text-[16px] font-medium">Neuigkeit schreiben</span>
          <Chevron />
        </Link>
        {news.map((n) => {
          const at = new Date(n.send_at);
          const overdue = n.status === "scheduled" && now - at.getTime() > 2 * 3_600_000;
          const line =
            n.status === "canceled"
              ? "abgesagt"
              : n.status === "scheduled"
                ? `${overdue ? "überfällig" : "geplant"} · ${dateTimeFmt.format(at)} · ${AUDIENCE_LABEL[n.audience]}`
                : `${dateTimeFmt.format(at)} · an ${n.sent} · ${n.opened} geöffnet`;
          return (
            <div key={n.id} className="flex items-start gap-3 border-t border-black/[0.06] px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className={`text-[15px] font-semibold ${n.status === "canceled" ? "text-muted line-through" : "text-ink"}`}>{n.title}</p>
                <p className="text-[14px] leading-snug text-ink/75">{n.body}</p>
                <p className={`mt-1 text-[12px] tabular-nums ${overdue ? "font-semibold text-accent" : "text-muted"}`}>{line}</p>
              </div>
              {n.status === "scheduled" && <NewsCancelButton id={n.id} />}
            </div>
          );
        })}
      </div>
    </section>
  );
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

const KIND_TINT: Record<string, string> = {
  fog: "bg-slate-500/12",
  clear: "bg-sky-500/12",
  swim: "bg-cyan-500/12",
  snow: "bg-blue-400/12",
  trip: "bg-accent/10",
  news: "bg-amber-500/12",
};

const GROUP = "overflow-hidden rounded-[22px] bg-white shadow-sm ring-1 ring-black/[0.04]";
const SUMMARY =
  "flex cursor-pointer list-none items-center gap-3 px-4 py-3 select-none active:bg-black/[0.03] [&::-webkit-details-marker]:hidden";

function KindIcon({ kind, size = "size-[30px] text-[16px]" }: { kind: string; size?: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-[8px] ${size} ${KIND_TINT[kind] ?? "bg-black/5"}`} aria-hidden="true">
      {KIND_EMOJI[kind] ?? "🔔"}
    </span>
  );
}

function Chevron() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4 shrink-0 text-black/25 transition-transform duration-300 group-open:rotate-90">
      <path d="M7.5 4.5 13 10l-5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-4 pb-2">
      <h2 className="text-[20px] font-bold tracking-tight text-ink">{children}</h2>
      {right && <span className="text-[13px] tabular-nums text-muted">{right}</span>}
    </div>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="min-w-0 px-1 text-center">
      <p className="text-[28px] font-bold leading-none tracking-tight tabular-nums text-ink">{value}</p>
      <p className="mt-1.5 text-[12px] text-muted">{label}</p>
    </div>
  );
}

/** Der eine Satz oben: Was kommt als Nächstes? */
function headline(day: string | undefined, rows: CondRow[], today: string, titles: Map<string, string>): string {
  if (!day) return "Noch keine Messung";
  const when = relDay(day, today);
  const When = when.charAt(0).toUpperCase() + when.slice(1);
  const hits = rows.filter((r) => r.met);
  if (hits.length === 0) return `${When} kein Tipp`;
  const first = hits.sort((a, b) => COND_ORDER.indexOf(a.kind) - COND_ORDER.indexOf(b.kind))[0];
  const more = hits.length - 1;
  return `${When}: ${KIND_LABEL[first.kind]} am ${titles.get(first.spot_id) ?? "Spot"}${more > 0 ? ` und ${more} weitere` : ""}`;
}

function KindRows({ rows, titles }: { rows: CondRow[]; titles: Map<string, string> }) {
  const byKind = groupBy(rows, (r) => r.kind);
  return (
    <div className={GROUP}>
      {COND_ORDER.filter((k) => byKind.has(k)).map((k, i) => {
        const list = byKind.get(k)!.sort(
          (a, b) => Number(b.met) - Number(a.met) || (titles.get(a.spot_id) ?? "").localeCompare(titles.get(b.spot_id) ?? "", "de"),
        );
        const met = list.filter((r) => r.met).length;
        return (
          <details key={k} className={`group ${i > 0 ? "border-t border-black/[0.06]" : ""}`}>
            <summary className={SUMMARY}>
              <KindIcon kind={k} />
              <span className="flex flex-1 items-center gap-3 py-0.5">
                <span className="flex-1 text-[16px] text-ink">{KIND_LABEL[k]}</span>
                {met > 0 ? (
                  <span className={STATUS_GOOD}>{met === 1 ? "1 passt" : `${met} passen`}</span>
                ) : (
                  <span className="text-[15px] tabular-nums text-muted">{list.length} Spots</span>
                )}
              </span>
              <Chevron />
            </summary>
            <ul className="pb-2">
              {list.map((r) => {
                const grund = typeof r.data?.grund === "string" ? r.data.grund : "";
                return (
                  <li key={r.spot_id} className="ml-[58px] border-t border-black/[0.06] py-2.5 pr-4">
                    <p className="text-[15px] text-ink">{titles.get(r.spot_id) ?? "Spot"}</p>
                    <p className="mt-0.5 text-[13px] leading-snug tabular-nums text-muted">
                      <span className={r.met ? "font-semibold text-emerald-700" : undefined}>
                        {r.met ? "passt" : (REASON_LABEL[grund] ?? grund)}
                      </span>
                      {measured(r.kind, r.data) && <span className="text-muted/75"> · {measured(r.kind, r.data)}</span>}
                    </p>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </div>
  );
}

/** Verlauf als Raster: je Art eine Zeile, je Tag ein Punkt. Voll = ein Spot passte, Ring = geprüft, nichts passte. */
function History({ days, today }: { days: [string, CondRow[]][]; today: string }) {
  const kinds = COND_ORDER.filter((k) => days.some(([, rows]) => rows.some((r) => r.kind === k)));
  const cols = [...days].reverse();
  return (
    <div className={`${GROUP} overflow-x-auto px-4 py-4`}>
      <table className="w-full border-separate border-spacing-y-2.5">
        <thead>
          <tr>
            <th className="w-8" />
            {cols.map(([d]) => (
              <th key={d} className={`text-center text-[11px] font-medium ${d === shiftDay(today, 1) ? "text-ink" : "text-muted"}`}>
                {dayFmt.formatToParts(new Date(`${d}T12:00:00Z`)).find((p) => p.type === "day")?.value}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {kinds.map((k) => (
            <tr key={k}>
              <td>
                <KindIcon kind={k} size="size-6 text-[13px]" />
              </td>
              {cols.map(([d, rows]) => {
                const of = rows.filter((r) => r.kind === k);
                const hit = of.some((r) => r.met);
                return (
                  <td key={d} className="text-center">
                    {of.length === 0 ? (
                      <span className="inline-block size-2.5" />
                    ) : (
                      <span
                        className={`inline-block size-2.5 rounded-full ${hit ? "bg-emerald-600" : "ring-[1.5px] ring-inset ring-black/15"}`}
                        title={`${KIND_LABEL[k]} ${dayLabel(d)}: ${hit ? "Tipp" : "kein Tipp"}`}
                      />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SentDay({ day, rows, today }: { day: string; rows: MsgRow[]; today: string }) {
  const sum = (list: MsgRow[], st?: string) => list.reduce((a, r) => a + (!st || r.status === st ? r.n : 0), 0);
  const opened = rows.reduce((a, r) => a + r.opened, 0);
  const problems = ["failed", "skipped", "planned", "sending", "dry"].filter((st) => sum(rows, st) > 0);
  const texts = [...groupBy(rows, (r) => `${r.kind}\u0000${r.title}\u0000${r.body}`).values()].sort((a, b) => sum(b) - sum(a));
  const when = relDay(day, today);
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pb-2">
        <h3 className="text-[15px] font-semibold text-ink">
          {when.charAt(0).toUpperCase() + when.slice(1)}
          {when !== dayLabel(day) && <span className="ml-1.5 font-normal text-muted">{dayLabel(day)}</span>}
        </h3>
        <span className="flex items-center gap-1.5 text-[13px] tabular-nums text-muted">
          {problems.map((st) => (
            <span key={st} className={st === "failed" ? STATUS_ACCENT : STATUS_NEUTRAL}>
              {sum(rows, st)} {STATUS_LABEL[st]}
            </span>
          ))}
          {sum(rows, "sent")} gesendet · {opened} geöffnet
        </span>
      </div>
      <ul className="space-y-2">
        {texts.map((g) => (
          <li
            key={`${g[0].kind}\u0000${g[0].title}\u0000${g[0].body}`}
            className="flex items-start gap-3 rounded-[22px] bg-white/80 p-3.5 shadow-sm ring-1 ring-black/[0.04] backdrop-blur"
          >
            <Image src="/apple-icon.png" alt="" width={38} height={38} className="size-[38px] shrink-0 rounded-[9px]" />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold leading-snug text-ink">{g[0].title}</p>
              <p className="text-[14px] leading-snug text-ink/80">{g[0].body}</p>
              <p className="mt-1.5 text-[12px] tabular-nums text-muted">
                {sum(g, "sent") === 0
                  ? "nicht gesendet"
                  : `an ${sum(g, "sent") === 1 ? "1 Gerät" : `${sum(g, "sent")} Geräte`} · ${g.reduce((a, r) => a + r.opened, 0)} geöffnet`}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function beatText(b: Beat | undefined, label: string, today: string, now: number): { text: string; late: boolean } {
  if (!b?.last_run_at) return { text: `${label} noch nie`, late: true };
  const at = new Date(b.last_run_at);
  const late = b.ok === false || now - at.getTime() > 26 * 3_600_000;
  const day = viennaDay(at);
  return { text: `${label} ${day === today ? "" : `${relDay(day, today)} `}${timeFmt.format(at)}`, late };
}

export default async function AdminPushPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  if (!(await getAdminUserId())) redirect(`/${locale}/profil`);
  const [{ conds, msgs, titles, truncated, incomplete }, status] = await Promise.all([load(), loadStatus()]);
  const now = status.now;
  const today = viennaDay(new Date(now));
  const live = pushLive();

  // Arten ausserhalb ihrer Monate (Baden im Dezember) sind kein Befund, nur Rauschen.
  const relevant = conds.filter((r) => r.met || r.data?.grund !== "saison");
  const condDays = [...groupBy(relevant, (r) => r.target_date)].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  const msgDays = [...groupBy(msgs, (r) => r.local_date)].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  const sentTotal = msgs.reduce((a, r) => a + (r.status === "sent" ? r.n : 0), 0);
  const openedTotal = msgs.reduce((a, r) => a + r.opened, 0);
  const plan = beatText(status.beats.find((b) => b.job === "push-plan"), "Planung", today, now);
  const send = beatText(status.beats.find((b) => b.job === "push-send"), "Versand", today, now);
  const [nextDay, nextRows] = condDays[0] ?? [undefined, []];

  return (
    <div className="space-y-8 pb-12">
      <h1 className="text-2xl font-bold text-ink">Admin · Mitteilungen</h1>

      <div className={`${GROUP} p-5`}>
        <div className="flex items-center justify-between gap-3">
          <span className={`inline-flex items-center gap-1.5 text-[13px] font-semibold ${live ? "text-emerald-700" : "text-muted"}`}>
            <span className={`size-2 rounded-full ${live ? "bg-emerald-600" : "bg-muted/50"}`} />
            {live ? "Live" : "Probebetrieb"}
          </span>
        </div>
        <p className="mt-4 text-[26px] font-bold leading-tight tracking-tight text-ink">
          {headline(nextDay, nextRows, today, titles)}
        </p>
        {nextDay && (
          <p className="mt-1 text-[14px] text-muted">
            {dayLabel(nextDay)}, Versand am Vorabend um {SEND_TIME.evening.hour}:{String(SEND_TIME.evening.minute).padStart(2, "0")}
          </p>
        )}
        <div className="mt-5 grid grid-cols-3 divide-x divide-black/[0.06] border-t border-black/[0.06] pt-4">
          <Stat value={status.devices === null ? "–" : String(status.devices)} label="Geräte" />
          <Stat value={String(sentTotal)} label="gesendet" />
          <Stat value={sentTotal > 0 ? `${Math.round((openedTotal / sentTotal) * 100)} %` : "–"} label="geöffnet" />
        </div>
        <p className="mt-4 flex flex-wrap justify-center gap-x-1.5 text-[12px] text-muted">
          {[plan, send].map((b, i) => (
            <span key={i} className="contents">
              {i > 0 && <span aria-hidden="true">·</span>}
              <span className={b.late ? STATUS_ACCENT : undefined}>{b.text}</span>
            </span>
          ))}
        </p>
      </div>

      <PushTestButton />

      <NewsList news={status.news} now={now} locale={locale} devices={status.newsDevices} />

      {nextDay && (
        <section>
          <SectionTitle>Wetter für {relDay(nextDay, today)}</SectionTitle>
          <KindRows rows={nextRows} titles={titles} />
        </section>
      )}

      {condDays.length > 1 && (
        <section>
          <SectionTitle right={`${condDays.length} Tage`}>Verlauf</SectionTitle>
          <History days={condDays} today={today} />
          {truncated && <p className="px-4 pt-2 text-[12px] text-muted">Nur die neuesten {MAX_COND_ROWS} Befunde.</p>}
        </section>
      )}

      <section className="space-y-5">
        <SectionTitle right={`letzte ${DAYS} Tage`}>Versand</SectionTitle>
        {incomplete && <p className="-mt-3 px-4 text-[12px] text-muted">Nur teilweise geladen.</p>}
        {msgDays.length === 0 && <p className="-mt-3 px-4 text-[15px] text-muted">Noch nichts verschickt.</p>}
        {msgDays.map(([day, rows]) => (
          <SentDay key={day} day={day} rows={rows} today={today} />
        ))}
      </section>
    </div>
  );
}
