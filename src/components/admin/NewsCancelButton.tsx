"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cancelNewsAction } from "@/lib/push-news-actions";
import { BTN_DANGER_SM } from "@/lib/ui";

// Geplante Neuigkeit absagen (Admin › Mitteilungen). Zweimal tippen: einmal „Absagen", dann „Sicher?".
export default function NewsCancelButton({ id }: { id: string }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="flex shrink-0 flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending}
        className={BTN_DANGER_SM}
        onClick={() => {
          if (!armed) return setArmed(true);
          start(async () => {
            const r = await cancelNewsAction(id).catch(() => ({ ok: false as const, error: "Ging nicht." }));
            if (!r.ok) setErr(r.error);
            router.refresh();
          });
        }}
      >
        {armed ? "Sicher absagen?" : "Absagen"}
      </button>
      {err && <span className="text-[12px] text-accent">{err}</span>}
    </span>
  );
}
