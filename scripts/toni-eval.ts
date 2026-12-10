// Prüfset für Toni: echte Fragen gegen die Web-Route /api/ai/chat eines LAUFENDEN Servers.
// Aufruf: npm run toni:eval -- --base=http://localhost:3007 --out=<datei.json> [--only=sg|spot] [--ids=a,b]
//
// Wozu: Vor und nach einer Änderung an Toni laufen dieselben Fragen (scripts/toni-eval/questions.json),
// damit Toni bei SalzGuide-Fragen besser und bei Spot-Fragen nicht schlechter wird (Plan 10.12.2026).
// KOSTET GELD: jede Frage ist ein echter Anthropic-Aufruf (rund 60 je Lauf).
//
// Ablauf: ein Wegwerf-Konto (Gratis), vor jeder Frage Tageszähler und Burst-Zähler des Kontos auf null
// (sonst ist nach 5 Fragen Schluss), nach jeder Frage die gemeinsame Grenze aller Toni-Fragen zurück (giveBackGlobal). Jede Frage startet einen neuen Chat. Am Ende wird das Konto gelöscht.
// Ausgabe: je Frage Antwort, Karten, Dauer und die automatischen Befunde (must/mustNot, Gedankenstrich,
// Pro-Hinweis in Spot-Antworten, nur zum Vergleichen: der eine beiläufige Pro-Satz ist gewollt). --out schreibt alles als JSON.
import { readFileSync, writeFileSync } from "node:fs";
import { createTempUser, deleteTempUser, serviceClient, setProfile, webCookieHeader } from "./lib/temp-user.ts";

type Question = { id: string; kind: "sg" | "spot"; locale: string; q: string; must: string[]; mustNot: string[] };
export type EvalRow = {
  id: string;
  kind: string;
  locale: string;
  q: string;
  status: number;
  ms: number;
  text: string;
  spots: number;
  events: number;
  app: string | null;
  findings: string[];
};

function arg(name: string): string | null {
  const p = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(p));
  return hit ? hit.slice(p.length) : null;
}
const base = (arg("base") ?? "").replace(/\/+$/, "");
const out = arg("out");
if (!base || !out) {
  console.error("Beispiel: npm run toni:eval -- --base=http://localhost:3007 --out=vorher.json");
  process.exit(2);
}
const only = arg("only");
const ids = arg("ids")?.split(",").filter(Boolean) ?? null;

const all = (JSON.parse(readFileSync(new URL("./toni-eval/questions.json", import.meta.url), "utf8")) as {
  questions: Question[];
}).questions;
const questions = all.filter((q) => (!only || q.kind === only) && (!ids || ids.includes(q.id)));

/**
 * Jede Frage zählt auch zur gemeinsamen Grenze ALLER Toni-Fragen (ai-chat-core.ts, aiGlobalCaps: 60 am Tag). Ein Lauf
 * mit rund 60 Fragen hätte Toni sonst für alle echten Nutzer pausiert (passiert am 10.12.2026). Darum zieht das Skript
 * jede eigene Frage sofort wieder ab, an beiden Zählern, mit Vergleich auf den gelesenen Stand (echte Fragen gleichzeitig
 * gehen nicht verloren).
 */
/** Wiener Tag, wie ai-chat-core.ts ihn zählt. VOR der Anfrage lesen: Über Mitternacht träfe es sonst den neuen Tag. */
function viennaDay(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Vienna" }).format(new Date());
}

async function giveBackGlobal(svc: ReturnType<typeof serviceClient>, day: string): Promise<void> {
  for (const subject of [`ai:global-day:${day}`, `ai:global-month:${day.slice(0, 7)}`]) {
    for (let tries = 0; tries < 5; tries++) {
      const { data } = await svc.from("rate_limits").select("count").eq("subject", subject).maybeSingle();
      const count = (data as { count?: number } | null)?.count;
      if (!count) break;
      const { data: done } = await svc
        .from("rate_limits")
        .update({ count: count - 1 })
        .eq("subject", subject)
        .eq("count", count)
        .select("count");
      if (done?.length) break;
    }
  }
}

function findings(q: Question, text: string): string[] {
  const f: string[] = [];
  for (const m of q.must) if (!new RegExp(m, "i").test(text)) f.push(`fehlt: /${m}/`);
  for (const m of q.mustNot) if (new RegExp(m, "i").test(text)) f.push(`verboten: /${m}/`);
  if (/[—–]/.test(text.replace(/\d\s*[–-]\s*\d/g, ""))) f.push("Gedankenstrich");
  if (/ohne Limit|unbegrenzt|unlimited/i.test(text)) f.push("ohne Limit");
  // Geheimtipps stehen seit 10.12.2026 als Beschreibung im Satz („🤫 ein Wasserfall bei Golling“), nie als nacktes Wort.
  if (/🤫\s*(Geheimtipp|Secret spot|secret tip)\b/i.test(text)) f.push("Geheimtipp-Platzhalter");
  // Spot-Fragen: SalzGuide-Werbung (Pro, App) gehört nicht hinein. Ein Geheimtipp-Link ist erlaubt.
  if (q.kind === "spot" && /\bPro\b/.test(text.replace(/\[🤫[^\]]*\]\([^)]*\)/g, ""))) f.push("Pro erwähnt");
  return f;
}

const svc = serviceClient();
const user = await createTempUser();
const rows: EvalRow[] = [];
try {
  // Admin-Rolle: zählt nicht in Analytics und KI-Auswertungen (route.ts, isOperator). Pro bleibt aus (is_pro), Toni
  // antwortet also wie für ein Gratis-Konto.
  await setProfile(user.id, { role: "admin" });
  const cookie = await webCookieHeader(user.session);
  const subject = `u:${user.id}`;
  for (const [i, q] of questions.entries()) {
    await svc.from("ai_usage").delete().eq("subject", subject);
    await svc.from("ai_burst").delete().eq("subject", subject);
    const day = viennaDay();
    const t0 = Date.now();
    const res = await fetch(`${base}/api/ai/chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie,
        origin: base,
        // Kein Android: sonst bleibt die App-Karte immer aus.
        "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
      },
      body: JSON.stringify({ messages: [{ role: "user", content: q.q }], locale: q.locale }),
    });
    const ms = Date.now() - t0;
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      text?: string;
      cards?: { spots?: unknown[]; events?: unknown[]; app?: string };
    };
    // Gezählt hat der Server nur, was ALLE Sperren passiert hat: Antwort da (200) oder Claude danach gescheitert
    // (502 "ai"). Bei 400/402/403/413/429/503 kam nichts an den gemeinsamen Zähler, also nichts zurückgeben.
    if (res.ok || (res.status === 502 && body.error === "ai")) await giveBackGlobal(svc, day);
    const text = body.text ?? "";
    const row: EvalRow = {
      id: q.id,
      kind: q.kind,
      locale: q.locale,
      q: q.q,
      status: res.status,
      ms,
      text,
      spots: body.cards?.spots?.length ?? 0,
      events: body.cards?.events?.length ?? 0,
      app: body.cards?.app ?? null,
      findings: res.ok ? findings(q, text) : [`HTTP ${res.status}`],
    };
    rows.push(row);
    console.log(
      `${String(i + 1).padStart(2)}/${questions.length} ${q.id.padEnd(16)} ${res.status} ${String(ms).padStart(6)} ms  ${row.findings.length ? `✗ ${row.findings.join("; ")}` : "ok"}`,
    );
  }
} finally {
  const gone = await deleteTempUser(user.id);
  if (!gone) console.error(`\n!!! ALARM: Wegwerf-Konto ${user.email} mit ADMIN-Rolle konnte nicht gelöscht werden. Sofort von Hand löschen (Supabase › Authentication). !!!\n`);
}
writeFileSync(out, JSON.stringify(rows, null, 2));
const bad = rows.filter((r) => r.findings.length).length;
console.log(`\n${rows.length} Fragen, ${bad} mit Befund. Ergebnis: ${out}`);
