import { appActGuard, appError, appFailure, appJson, appReadJson, appUserRateLimit } from "@/lib/app-api";
import { createServiceClient } from "@/lib/supabase/service";
import { parseMessageId } from "@/lib/push/device-input";

export const runtime = "nodejs";

// „Mitteilung geöffnet" (POST {id}). Dient der Selbstbremse (wer 3 in Folge nicht öffnet, bekommt
// nichts mehr, bis er die App öffnet) und der Auswertung im Probebetrieb. Nur für Mitteilungen an ein Gerät DIESES Nutzers;
// alles andere wird still ignoriert, damit die Route nicht verrät, ob es eine ID gibt.
export async function POST(req: Request) {
  const ctx = await appActGuard(req, { allowAnonymous: true });
  if (ctx instanceof Response) return ctx;
  try {
    if (!(await appUserRateLimit(ctx.userId, "push-opened", 3600, 60))) return appError("rate_limit", 429);
    const body = await appReadJson(req, 500);
    const id = body && parseMessageId(body);
    if (!id) return appError("invalid", 400);

    // Eine Anweisung in der Datenbank: prüft, dass die Mitteilung an ein Gerät dieses Nutzers ging,
    // setzt opened_at (nur beim ersten Mal) und löst die Selbstbremse des Geräts.
    const { error } = await createServiceClient().rpc("push_mark_opened", {
      p_user_id: ctx.userId,
      p_message_id: id,
    });
    if (error) throw new Error(`push_mark_opened: ${error.message}`);
    return appJson({ ok: true }, "no-store");
  } catch (e) {
    return appFailure(req, e);
  }
}
