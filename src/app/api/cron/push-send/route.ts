import { guardCron, finishCron } from "@/lib/cron-guard";
import { reportPlanProblem, runSend } from "@/lib/push/run";

// Mitteilungen versenden (alle 10 Minuten von 8 bis 21 Uhr, Fahrplan in der Datenbank: Migration 0093, pg_cron). Holt fällige
// Mitteilungen paketweise mit Sperre (push_claim), schickt sie an Apple und hält fest, was geschah.
// Ruhezeit 21 bis 8 Uhr und veraltete Nachzügler regelt lib/push/run.ts › runSend.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request): Promise<Response> {
  const gate = await guardCron(req, "push-send");
  if (!gate.ok) return gate.response;

  // Eigener Fangkorb: Die Nachfrage darf den Versand nie aufhalten.
  await reportPlanProblem().catch(() => {});
  try {
    const r = await runSend();
    await finishCron("push-send", true, { ...r });
    return Response.json({ ok: true, ...r });
  } catch (e) {
    await finishCron("push-send", false, { fehler: (e as Error).message.slice(0, 300) });
    return Response.json({ ok: false }, { status: 500 });
  }
}
