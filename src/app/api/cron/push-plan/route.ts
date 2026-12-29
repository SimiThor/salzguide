import { guardCron, finishCron } from "@/lib/cron-guard";
import { loadPlanBeat, runPlan } from "@/lib/push/run";

// Mitteilungen planen (Fahrplan in der Datenbank: Migration 0093, pg_cron, nicht vercel.json).
// Vormittags der Tipp für Gäste an ihren Reisetagen (8:30), nachmittags „morgen lohnt sich" (18:30). Welcher Lauf es ist, entscheidet die
// Wiener Uhrzeit (lib/push/run.ts › modeFor), damit die Sommerzeit nie eine Rolle spielt.
//
// Wiederholbar: Je Gerät und Tag gibt es höchstens eine Mitteilung (unique in der Datenbank). Ein
// zweiter Lauf eine halbe Stunde später plant nur, was der erste nicht geschafft hat.
// Fehlt das Wetter, meldet dieser Lauf nichts: Der nächste holt es meist nach. Kam es in der ganzen
// Tageshälfte nicht, meldet das der Versand (push-send, lib/push/schedule-watch.ts).
// Im Probebetrieb (PUSH_MODE nicht „live") werden Mitteilungen nur als „dry" aufgeschrieben.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request): Promise<Response> {
  const gate = await guardCron(req, "push-plan");
  if (!gate.ok) return gate.response;

  // Wann zuletzt eine Vorhersage da war, bleibt im Lebenszeichen stehen, auch wenn dieser Lauf keine bekommt.
  let wetterUm = (await loadPlanBeat().catch(() => null))?.detail?.wetterUm ?? null;
  try {
    const r = await runPlan();
    if (r.referenceTime) wetterUm = new Date().toISOString();
    await finishCron("push-plan", true, { ...r, wetterUm });
    return Response.json({ ok: true, ...r });
  } catch (e) {
    await finishCron("push-plan", false, { fehler: (e as Error).message.slice(0, 300), wetterUm });
    return Response.json({ ok: false }, { status: 500 });
  }
}
