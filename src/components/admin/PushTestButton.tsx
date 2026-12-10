"use client";

import { useState, useTransition } from "react";
import { sendPushTest, type PushTestResult } from "@/lib/push-actions";
import { BTN_SECONDARY_SM } from "@/lib/ui";

// Testmitteilung an die eigenen Geräte (lib/push-actions.ts). Eine Zeile, Ergebnis darunter.

const ERROR_TEXT: Record<Exclude<PushTestResult, { ok: true }>["error"], string> = {
  auth: "Nicht mehr angemeldet.",
  no_key: "Der Apple-Schlüssel fehlt auf dem Server.",
  no_device: "Kein Gerät mit deinem Konto. In der App mit diesem Konto anmelden und Mitteilungen erlauben.",
  rate_limit: "Höchstens 5 Tests in 10 Minuten.",
  failed: "Hat nicht geklappt. Bitte noch einmal.",
};

/** Apples Antwort je Gerät in Worten (Arten aus SendOutcome in lib/push/apns.ts). */
function problemText(p: string): string {
  const [kind, reason] = p.split(":");
  if (kind === "unregistered") return "App auf einem Gerät gelöscht";
  if (kind === "bad_token") return `Apple kennt ein Gerät nicht (${reason})`;
  if (kind === "fatal") return `Apple lehnt den Schlüssel ab (${reason})`;
  if (kind === "retry" || kind === "unclear") return "Apple nicht erreicht";
  return `Apple lehnt ab (${reason})`;
}

function resultText(r: PushTestResult): { text: string; bad: boolean } {
  if (!r.ok) return { text: ERROR_TEXT[r.error], bad: true };
  const parts = [];
  if (r.sent > 0) parts.push(`An ${r.sent === 1 ? "1 Gerät" : `${r.sent} Geräte`} geschickt.`);
  parts.push(...r.problems.map(problemText));
  return { text: parts.join(" · "), bad: r.sent === 0 };
}

export default function PushTestButton() {
  const [result, setResult] = useState<PushTestResult | null>(null);
  const [pending, start] = useTransition();
  const shown = result && resultText(result);

  return (
    <div className="rounded-[22px] bg-white px-4 py-3 shadow-sm ring-1 ring-black/[0.04]">
      <div className="flex items-center gap-3">
        <span className="flex-1 text-[16px] text-ink">Test an meine Geräte</span>
        <button
          type="button"
          disabled={pending}
          className={`${BTN_SECONDARY_SM} disabled:opacity-50`}
          onClick={() =>
            start(async () => {
              setResult(null);
              setResult(await sendPushTest().catch((): PushTestResult => ({ ok: false, error: "failed" })));
            })
          }
        >
          {pending ? "Sendet …" : "Senden"}
        </button>
      </div>
      {shown && (
        <p role="status" className={`mt-1.5 text-[13px] ${shown.bad ? "text-accent" : "text-muted"}`}>
          {shown.text}
        </p>
      )}
    </div>
  );
}
