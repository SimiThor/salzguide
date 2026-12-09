import { guardCron, finishCron } from "@/lib/cron-guard";
import { runSend } from "@/lib/push/run";

// Mitteilungen versenden (alle 10 Minuten in den beiden Sendefenstern, Fahrplan auf GitHub: .github/workflows/push-cron.yml). Holt fällige
// Mitteilungen paketweise mit Sperre (push_claim), schickt sie an Apple und hält fest, was geschah.
// Ruhezeit 21 bis 8 Uhr und veraltete Nachzügler regelt lib/push/run.ts › runSend.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request): Promise<Response> {
  const gate = await guardCron(req, "push-send");
  if (!gate.ok) return gate.response;

  try {
    const r = await runSend();
    await finishCron("push-send", true, { ...r });
    return Response.json({ ok: true, ...r });
  } catch (e) {
    await finishCron("push-send", false, { fehler: (e as Error).message.slice(0, 300) });
    return Response.json({ ok: false }, { status: 500 });
  }
}
