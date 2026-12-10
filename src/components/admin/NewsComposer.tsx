"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, useTransition } from "react";
import AiButton from "@/components/admin/AiButton";
import { sendPushTest } from "@/lib/push-actions";
import {
  draftNewsAction,
  newsReachAction,
  scheduleNewsAction,
  translateNewsAction,
  type NewsAudience,
  type NewsTarget,
} from "@/lib/push-news-actions";
import { NEWS_HARD as HARD, NEWS_SOFT as SOFT } from "@/lib/push/news-config";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/lib/ui";

// Neuigkeit schreiben (docs/43): Anlass eintippen, KI-Vorschlag, prüfen, übersetzen, testen, senden.
// Grenzen hier nur als Anzeige; durchgesetzt werden sie in lib/push-news-actions.ts.

export type NewsOption = { id: string; label: string };
type Text = { title: string; body: string };

const GROUP =
  "overflow-hidden rounded-[22px] bg-white shadow-sm ring-1 ring-black/[0.04]";
const ROW = "flex items-center gap-3 px-4 py-3";
const DIVIDER = "border-t border-black/[0.06]";
const INPUT =
  "w-full bg-transparent text-[16px] text-ink placeholder:text-muted/60 focus:outline-none";

const LANG_NAME: Record<string, string> = {
  en: "Englisch",
  it: "Italienisch",
  fr: "Französisch",
  es: "Spanisch",
  nl: "Niederländisch",
  pl: "Polnisch",
  cs: "Tschechisch",
  sk: "Slowakisch",
  hu: "Ungarisch",
  zh: "Chinesisch",
  ja: "Japanisch",
  ko: "Koreanisch",
  pt: "Portugiesisch",
  ar: "Arabisch",
  ru: "Russisch",
  tr: "Türkisch",
};

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div
      className="flex flex-1 rounded-[10px] bg-black/[0.05] p-0.5"
      role="radiogroup"
    >
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={`flex-1 cursor-pointer whitespace-nowrap rounded-[8px] px-2 py-1.5 text-[13px] font-medium transition ${
            value === v ? "bg-white text-ink shadow-sm" : "text-muted"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Counter({ n, soft, hard }: { n: number; soft: number; hard: number }) {
  const cls =
    n > hard
      ? "text-accent font-semibold"
      : n > soft
        ? "text-amber-700"
        : "text-muted/70";
  return (
    <span className={`shrink-0 text-[12px] tabular-nums ${cls}`}>
      {n}/{soft}
    </span>
  );
}

function Preview({ text }: { text: Text }) {
  return (
    <div className="flex items-start gap-3 rounded-[22px] bg-white/80 p-3.5 shadow-sm ring-1 ring-black/[0.04] backdrop-blur">
      <Image
        src="/apple-icon.png"
        alt=""
        width={38}
        height={38}
        className="size-[38px] shrink-0 rounded-[9px]"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[15px] font-semibold text-ink">
            {text.title || "Titel"}
          </span>
          <span className="shrink-0 text-[12px] text-muted">jetzt</span>
        </div>
        <p className="line-clamp-4 text-[14px] leading-snug text-ink/80">
          {text.body || "Text"}
        </p>
      </div>
    </div>
  );
}

export default function NewsComposer({
  events,
  spots,
  backHref,
  canSchedule,
}: {
  events: NewsOption[];
  spots: NewsOption[];
  backHref: string;
  /** Planen erst mit verlässlichem Zeitplan (lib/push/news-config.ts). */
  canSchedule: boolean;
}) {
  const [source, setSource] = useState("");
  const [targetKind, setTargetKind] = useState<"none" | "event" | "spot">(
    "none",
  );
  const [targetId, setTargetId] = useState("");
  const [audience, setAudience] = useState<NewsAudience>("all");
  const [timing, setTiming] = useState<"now" | "later">("now");
  const [later, setLater] = useState("");
  const [de, setDe] = useState<Text>({ title: "", body: "" });
  const [translated, setTranslated] = useState<{
    for: string;
    texts: Record<string, Text>;
    failed: string[];
  } | null>(null);
  const [reachFor, setReachFor] = useState<{
    key: string;
    reach: number;
    paused: number;
    busy: number;
  } | null>(null);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState<
    "draft" | "translate" | "test" | "reach" | "send" | null
  >(null);
  const [, start] = useTransition();

  const target: NewsTarget =
    targetKind !== "none" && targetId
      ? { kind: targetKind, id: targetId }
      : null;
  const sendAt =
    timing === "later" && later ? new Date(later).toISOString() : null;
  const deKey = JSON.stringify(de);
  const translationFresh = translated?.for === deKey;
  const deOk =
    !!de.title.trim() &&
    !!de.body.trim() &&
    de.title.length <= HARD.title &&
    de.body.length <= HARD.body;
  const ready =
    deOk &&
    translationFresh &&
    (timing === "now" || !!later) &&
    (targetKind === "none" || !!targetId);
  // Die Rückfrage gilt nur für genau das, was sie zeigte: Jede Änderung an Text, Übersetzung, Ziel, Zielgruppe
  // oder Zeit nimmt sie zurück. Sonst ginge nach „An 120 Geräte senden?" ein geänderter Titel mit alten
  // Übersetzungen hinaus.
  const sendKey = JSON.stringify([
    deKey,
    translated?.for ?? null,
    target,
    audience,
    timing,
    later,
  ]);
  const reach = reachFor?.key === sendKey ? reachFor : null;
  const setReach = (
    r: { reach: number; paused: number; busy: number } | null,
  ) => setReachFor(r && { key: sendKey, ...r });

  function run<T>(
    what: NonNullable<typeof busy>,
    fn: () => Promise<T>,
    then: (r: T) => void,
  ) {
    setNote(null);
    setBusy(what);
    start(async () => {
      try {
        then(await fn());
      } catch {
        setNote({ text: "Hat nicht geklappt. Bitte noch einmal.", bad: true });
      } finally {
        setBusy(null);
      }
    });
  }

  const draft = () =>
    run(
      "draft",
      () => draftNewsAction({ source, target, sendAt }),
      (r) => {
        if (!r.ok) return setNote({ text: r.error, bad: true });
        setDe(r.text);
        setReach(null);
      },
    );

  const translate = () =>
    run(
      "translate",
      () => translateNewsAction(de),
      (r) => {
        if (!r.ok) return setNote({ text: r.error, bad: true });
        setTranslated({ for: deKey, texts: r.texts, failed: r.failed });
      },
    );

  const test = () =>
    run(
      "test",
      () => sendPushTest(de),
      (r) => {
        if (!r.ok)
          return setNote({
            text:
              r.error === "no_device"
                ? "Kein Gerät mit deinem Konto."
                : "Test ging nicht.",
            bad: true,
          });
        setNote({
          text:
            r.sent > 0
              ? "Test an deine Geräte geschickt."
              : "Apple hat den Test abgelehnt.",
          bad: r.sent === 0,
        });
      },
    );

  const askReach = () =>
    run(
      "reach",
      () => newsReachAction({ audience, sendAt }),
      (r) => {
        if (!r.ok) return setNote({ text: r.error, bad: true });
        setReach(r);
      },
    );

  const send = () =>
    ready &&
    run(
      "send",
      () =>
        scheduleNewsAction({
          source,
          texts: { de, ...(translationFresh ? translated.texts : {}) },
          audience,
          target,
          sendAt,
        }),
      (r) => {
        if (!r.ok) return setNote({ text: r.error, bad: true });
        if (!r.live)
          return setDone(
            "Probebetrieb: nichts verschickt (PUSH_MODE ist nicht live).",
          );
        setDone(
          r.planned === null
            ? `Geplant für ${new Date(sendAt!).toLocaleString("de-AT", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.`
            : `An ${r.planned === 1 ? "1 Gerät" : `${r.planned} Geräte`} verschickt.`,
        );
      },
    );

  if (done) {
    return (
      <div className="space-y-4">
        <Preview text={de} />
        <p className="px-4 text-[17px] font-semibold text-ink">{done}</p>
        <Link href={backHref} className={`${BTN_SECONDARY} inline-block`}>
          Zurück zu den Mitteilungen
        </Link>
      </div>
    );
  }

  const options = targetKind === "event" ? events : spots;

  return (
    <div className="space-y-7">
      {/* 1. Anlass und Rahmen */}
      <section className="space-y-2">
        <h2 className="px-4 text-[20px] font-bold tracking-tight text-ink">
          Worum geht&apos;s?
        </h2>
        <div className={GROUP}>
          <div className="px-4 py-3">
            <textarea
              value={source}
              onChange={(e) => setSource(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="z. B. Krampuslauf in Bischofshofen am Samstag, 18 Uhr"
              className={`${INPUT} resize-none leading-snug`}
            />
          </div>
          <div className={`${DIVIDER} ${ROW}`}>
            <span className="w-16 shrink-0 text-[15px] text-ink">Öffnet</span>
            <Segmented
              value={targetKind}
              options={[
                ["none", "App"],
                ["event", "Event"],
                ["spot", "Spot"],
              ]}
              onChange={(v) => {
                setTargetKind(v);
                setTargetId("");
              }}
            />
          </div>
          {targetKind !== "none" && (
            <div className={`${DIVIDER} px-4 py-2.5`}>
              <select
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                aria-label={targetKind === "event" ? "Event" : "Spot"}
                className="w-full cursor-pointer bg-transparent py-1 text-[15px] text-ink focus:outline-none"
              >
                <option value="">
                  {targetKind === "event"
                    ? "Event wählen"
                    : "Freien Spot wählen"}
                </option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className={`${DIVIDER} ${ROW}`}>
            <span className="w-16 shrink-0 text-[15px] text-ink">An</span>
            <Segmented
              value={audience}
              options={[
                ["all", "Alle"],
                ["guests", "Gäste hier"],
                ["locals", "Salzburger"],
              ]}
              onChange={(v) => {
                setAudience(v);
                setReach(null);
              }}
            />
          </div>
          {canSchedule && (
            <div className={`${DIVIDER} ${ROW}`}>
              <span className="w-16 shrink-0 text-[15px] text-ink">Wann</span>
              <Segmented
                value={timing}
                options={[
                  ["now", "Sofort"],
                  ["later", "Später"],
                ]}
                onChange={(v) => {
                  setTiming(v);
                  setReach(null);
                }}
              />
            </div>
          )}
          {canSchedule && timing === "later" && (
            <div className={`${DIVIDER} px-4 py-2.5`}>
              <input
                type="datetime-local"
                value={later}
                onChange={(e) => {
                  setLater(e.target.value);
                  setReach(null);
                }}
                aria-label="Sendezeit"
                className="w-full bg-transparent py-1 text-[15px] text-ink focus:outline-none"
              />
            </div>
          )}
        </div>
        <div className="px-1 pt-1">
          <AiButton
            loading={busy === "draft"}
            loadingLabel="Schreibt"
            onClick={draft}
            disabled={
              source.trim().length < 3 ||
              busy !== null ||
              (targetKind !== "none" && !targetId)
            }
            className={BTN_PRIMARY}
          >
            {de.title ? "Neu vorschlagen" : "Vorschlag"}
          </AiButton>
        </div>
      </section>

      {/* 2. Mitteilung prüfen */}
      {(de.title || de.body) && (
        <section className="space-y-2">
          <h2 className="px-4 text-[20px] font-bold tracking-tight text-ink">
            Mitteilung
          </h2>
          <Preview text={de} />
          <div className={GROUP}>
            <div className={ROW}>
              <input
                value={de.title}
                onChange={(e) => setDe({ ...de, title: e.target.value })}
                aria-label="Titel"
                className={`${INPUT} font-semibold`}
              />
              <Counter
                n={de.title.length}
                soft={SOFT.title}
                hard={HARD.title}
              />
            </div>
            <div className={`${DIVIDER} flex items-start gap-3 px-4 py-3`}>
              <textarea
                value={de.body}
                onChange={(e) => setDe({ ...de, body: e.target.value })}
                aria-label="Text"
                rows={3}
                className={`${INPUT} resize-none leading-snug`}
              />
              <Counter n={de.body.length} soft={SOFT.body} hard={HARD.body} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 px-1 pt-1">
            <AiButton
              loading={busy === "translate"}
              loadingLabel="Übersetzt"
              onClick={translate}
              disabled={!deOk || busy !== null || translationFresh}
              className={BTN_SECONDARY}
            >
              {translationFresh ? "Übersetzt" : "In alle Sprachen"}
            </AiButton>
            <button
              type="button"
              onClick={test}
              disabled={!deOk || busy !== null}
              className={BTN_SECONDARY}
            >
              {busy === "test" ? "Sendet …" : "Test an mich"}
            </button>
          </div>

          {translated && translationFresh && (
            <details className={`${GROUP} group`}>
              <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[15px] text-ink [&::-webkit-details-marker]:hidden">
                <span>
                  {Object.keys(translated.texts).length} Sprachen
                  {translated.failed.length > 0 && (
                    <span className="ml-1.5 text-accent">
                      · {translated.failed.length} fehlen, bekommen Englisch
                    </span>
                  )}
                </span>
                <span
                  className="text-muted transition-transform group-open:rotate-90"
                  aria-hidden="true"
                >
                  ›
                </span>
              </summary>
              <ul>
                {Object.entries(translated.texts).map(([lang, t]) => (
                  <li key={lang} className={`${DIVIDER} px-4 py-2.5`}>
                    <p className="text-[12px] text-muted">
                      {LANG_NAME[lang] ?? lang}
                    </p>
                    <p className="text-[14px] font-semibold text-ink">
                      {t.title}
                    </p>
                    <p className="text-[14px] leading-snug text-ink/80">
                      {t.body}
                    </p>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {/* 3. Senden */}
      {(de.title || de.body) && (
        <section className="space-y-3">
          {!reach ? (
            <button
              type="button"
              onClick={askReach}
              disabled={!ready || busy !== null}
              className={`${BTN_PRIMARY} w-full`}
            >
              {timing === "now" ? "Senden …" : "Planen …"}
            </button>
          ) : (
            <div className={`${GROUP} p-4`}>
              <p className="text-[17px] font-semibold text-ink">
                {reach.reach === 0
                  ? "Gerade bekäme sie niemand."
                  : `An ${reach.reach === 1 ? "1 Gerät" : `${reach.reach} Geräte`} ${timing === "now" ? "senden" : "planen"}?`}
              </p>
              {(reach.paused > 0 || reach.busy > 0) && (
                <p className="mt-1 text-[13px] text-muted">
                  {[
                    reach.paused > 0 &&
                      `${reach.paused} hatten in den letzten 14 Tagen schon eine`,
                    reach.busy > 0 &&
                      `${reach.busy} bekommen an dem Tag schon einen Tipp`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setReach(null)}
                  className={`${BTN_SECONDARY} flex-1`}
                >
                  Abbrechen
                </button>
                <button
                  type="button"
                  onClick={send}
                  disabled={
                    !ready ||
                    busy !== null ||
                    (timing === "now" && reach.reach === 0)
                  }
                  className={`${BTN_PRIMARY} flex-1`}
                >
                  {busy === "send"
                    ? "…"
                    : timing === "now"
                      ? "Senden"
                      : "Planen"}
                </button>
              </div>
            </div>
          )}
          {!translationFresh && deOk && (
            <p className="px-4 text-[13px] text-muted">
              Vor dem Senden in alle Sprachen übersetzen.
            </p>
          )}
        </section>
      )}

      {note && (
        <p
          role="status"
          className={`px-4 text-[14px] ${note.bad ? "text-accent" : "text-muted"}`}
        >
          {note.text}
        </p>
      )}
    </div>
  );
}
