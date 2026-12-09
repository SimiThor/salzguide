import { guardCron, finishCron } from "@/lib/cron-guard";
import { logOps } from "@/lib/ops";
import { runPlan } from "@/lib/push/run";

// Mitteilungen planen (Fahrplan auf GitHub: .github/workflows/push-cron.yml, nicht vercel.json).
// Vormittags der Tipp für Gäste an ihren Reisetagen (8:30), nachmittags „morgen lohnt sich" (18:30). Welcher Lauf es ist, entscheidet die
// Wiener Uhrzeit (lib/push/run.ts › modeFor), damit die Sommerzeit nie eine Rolle spielt.
//
// Wiederholbar: Je Gerät und Tag gibt es höchstens eine Mitteilung (unique in der Datenbank). Ein
// zweiter Lauf eine Stunde später plant nur, was der erste nicht geschafft hat.
// Im Probebetrieb (PUSH_MODE nicht „live") werden Mitteilungen nur als „dry" aufgeschrieben.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request): Promise<Response> {
  const gate = await guardCron(req, "push-plan");
  if (!gate.ok) return gate.response;

  try {
    const r = await runPlan();
    if (!r.referenceTime) {
      await logOps("push_weather_missing", {
        message: "Keine Vorhersage von GeoSphere Austria, darum heute in diesem Lauf keine Mitteilungen geplant.",
        group: "push:weather",
        path: "/api/cron/push-plan",
        detail: { lauf: r.mode, tag: r.today },
      });
    }
    await finishCron("push-plan", true, { ...r });
    return Response.json({ ok: true, ...r });
  } catch (e) {
    await finishCron("push-plan", false, { fehler: (e as Error).message.slice(0, 300) });
    return Response.json({ ok: false }, { status: 500 });
  }
}
