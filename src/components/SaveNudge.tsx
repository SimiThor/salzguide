"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import { usePathname } from "@/i18n/navigation";
import { isAppEmbedRoute } from "@/lib/routes";
import { trackProGate } from "@/lib/pro-gate-track";
import type { ToggleResult } from "@/lib/saved-actions";
import { useProGate } from "@/components/ProGate";

// Merken-Anstoß (Entdecken, Conversion; Anton 14.12.2026): Wer im selben Besuch den 2. Spot DERSELBEN Region merkt,
// sieht einmal eine kleine Karte „Tennengau: Noch 10 Geheimtipps warten.“ mit dem Knopf in das Pro-Fenster.
//
// WARUM SO LEISE: Kein Popup, kein Modal, kein Countdown. Eine Karte über der Tab-Leiste, die hereingleitet und mit ×
// geht. Das Merken selbst bekommt keinen Text (Rückmeldung ohne Text, der Knopf zeigt den Zustand); der Anstoß ist
// ein eigenes, einmaliges Angebot, nicht die Rückmeldung.
//
// WAS „DIESER BESUCH“ HEISST: sessionStorage, also dieser Tab bis zum Schliessen. Gezählt werden nur Spots, die hier
// gemerkt wurden (nicht die, die schon in der Merkliste lagen). Einmal gezeigt oder weggeklickt heisst: dieser Besuch
// nie wieder, für keine Region. Ein Spot zählt einmal; wer ihn wieder entmerkt, nimmt ihn aus der Zählung.
//
// WER ES NIE SIEHT: Pro, Spots ohne Region und Regionen ohne Geheimtipp in dieser Saison. Das entscheidet der Server
// (lib/save-nudge.ts, hängt an toggleSaved) und liefert dann gar keine Angaben; hier steht keine Pro-Regel. Gäste ohne
// Konto können im Web nicht merken (Login-Gate), sehen es also ebenfalls nie.
//
// WAS DER KNOPF ÖFFNET: das eine Pro-Fenster (ProGate), mit „🤫 <Region>“ und `von=region:<key>`. Kein zweites Fenster.

const STORE = "sg-save-nudge";
// Die Karte bleibt nach „×“ bis zum Ende der Fahrt sichtbar (Dauer der Transition), dann wird sie ausgehängt.
const SLIDE_MS = 320;

type Stored = {
  /** Region -> Slugs, die in diesem Besuch gemerkt wurden. */
  regions: Record<string, string[]>;
  /** Schon gezeigt (oder weggeklickt): in diesem Besuch nie wieder. */
  done: boolean;
};

function read(): Stored {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORE) ?? "null") as Partial<Stored> | null;
    if (raw && typeof raw === "object" && raw.regions && typeof raw.regions === "object") {
      return { regions: raw.regions, done: raw.done === true };
    }
  } catch {
    // Speicher gesperrt oder kaputt: wie ein neuer Besuch behandeln.
  }
  return { regions: {}, done: false };
}

function write(s: Stored) {
  try {
    sessionStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    // Privater Modus ohne Speicher: dann zählt nur dieser Seitenaufruf, und das ist in Ordnung.
  }
}

type Offer = { region: string; name: string; locked: number };

type SaveNudgeValue = {
  /** Nach jedem toggleSaved aufrufen. Zählt, zeigt und tut sonst nichts. */
  note: (slug: string, result: ToggleResult | null | undefined) => void;
  /** Die Sprache für toggleSaved, solange der Anstoß in diesem Besuch noch kommen kann; danach undefined, dann
   *  rechnet der Server beim Merken nichts mehr dazu (kein Profil-Lesen, keine Konfiguration). */
  localeFor: (locale: string) => string | undefined;
};

const Ctx = createContext<SaveNudgeValue | null>(null);

export function useSaveNudge(): SaveNudgeValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useSaveNudge muss innerhalb von <SaveNudgeProvider> genutzt werden");
  return ctx;
}

export default function SaveNudgeProvider({ children }: { children: ReactNode }) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [shown, setShown] = useState(false); // Fahrt: false = unten geparkt, true = oben
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const locale = useLocale();
  const pathname = usePathname();

  const note = useCallback(
    (slug: string, result: ToggleResult | null | undefined) => {
      if (!result || typeof result.saved !== "boolean") return;
      const s = read();
      if (!result.saved) {
        // Entmerkt: raus aus der Zählung, damit „2. Spot“ immer zwei gemerkte meint.
        for (const key of Object.keys(s.regions)) s.regions[key] = s.regions[key].filter((x) => x !== slug);
        write(s);
        return;
      }
      const n = result.nudge;
      if (!n || s.done) return; // der Server schickt nichts für Pro, ohne Region oder ohne Geheimtipps
      const list = s.regions[n.region] ?? [];
      if (!list.includes(slug)) list.push(slug);
      s.regions[n.region] = list;
      if (list.length === 2) {
        s.done = true;
        write(s);
        setOffer({ region: n.region, name: n.name, locked: n.locked });
        trackProGate("save_nudge", locale);
      } else {
        write(s);
      }
    },
    [locale],
  );

  // Hereingleiten erst nach dem ersten Zeichnen im geparkten Zustand, sonst gäbe es nichts zu animieren.
  useEffect(() => {
    if (!offer) return;
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    return () => cancelAnimationFrame(id);
  }, [offer]);

  const dismiss = useCallback(() => {
    setShown(false);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOffer(null), SLIDE_MS);
  }, []);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  // Wie ein iOS-Hinweis: geht nach 10 s von selbst (ohne sichtbaren Countdown), damit sie nicht auf Dauer den
  // unteren Rand des Spot-Sheets oder den Chat verdeckt. Das X schliesst sofort.
  useEffect(() => {
    if (!shown) return;
    const id = setTimeout(dismiss, 10_000);
    return () => clearTimeout(id);
  }, [shown, dismiss]);

  // Seitenwechsel schliesst, wie beim Pro-Fenster: Die Karte gehört zum Moment des Merkens.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (offer) {
      setOffer(null);
      setShown(false);
    }
  }

  const localeFor = useCallback((l: string) => (read().done ? undefined : l), []);
  const value = useMemo(() => ({ note, localeFor }), [note, localeFor]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {/* In der App-Ansicht (iOS-WebView) gibt es keinen Weg zu einem Kauf (App-Store-Regel 3.1.1(a)), wie bei ProGate. */}
      {offer && !isAppEmbedRoute(pathname) && <NudgeCard offer={offer} shown={shown} onClose={dismiss} />}
    </Ctx.Provider>
  );
}

function NudgeCard({ offer, shown, onClose }: { offer: Offer; shown: boolean; onClose: () => void }) {
  const t = useTranslations("SaveNudge");
  const tPro = useTranslations("Pro");
  const tc = useTranslations("Common");
  const te = useTranslations("Explore");
  const gate = useProGate();
  const locale = useLocale();

  function open() {
    // Dasselbe Fenster wie auf den Regionsseiten (ExploreListPage): gleiche Beschriftung, gleicher Satz, `von` für /pro.
    gate.show({
      label: `🤫 ${offer.name}`,
      subtitle: te("gateHere", { count: offer.locked }),
      von: `region:${offer.region}`,
      from: "save_nudge_open",
    });
    onClose();
  }

  return (
    // role="status": wird ohne Fokusraub vorgelesen. z-58: über Tab-Leiste (50), Spot-Sheet und Toni-Knopf (55),
    // UNTER dem Abdunkeln (60) und allen BottomSheets (70): Öffnet das Pro-Fenster oder der Chat, liegt sie darunter.
    // Am PC links unten, rechts unten sitzt Toni.
    // Nur transform fährt (kein Deckkraft-Wechsel, Safari-Geister); geparkt liegt sie ganz unter dem Bildschirm.
    <div
      role="status"
      lang={locale}
      className={`pointer-events-none fixed inset-x-0 z-[58] flex justify-center px-3 transition-transform duration-[320ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none bottom-[calc(var(--sg-nav-h)+12px)] md:inset-x-auto md:left-6 md:bottom-6 md:px-0 ${
        shown ? "translate-y-0" : "translate-y-[calc(100%+var(--sg-nav-h)+24px)]"
      }`}
    >
      <div className="pointer-events-auto relative w-full max-w-[22rem] rounded-2xl bg-white p-4 shadow-[0_14px_40px_-12px_rgba(0,0,0,0.35),0_0_0_0.5px_rgba(0,0,0,0.06)] md:w-[22rem]">
        <div>
          {/* Nie abgeschnitten: bricht eine Sprache länger um, wächst die Karte (sie steht fix, nichts rutscht). Rechts
              Platz für das X, das oben rechts in der Ecke steht und die Zeile nicht höher macht. */}
          <p className="pr-8 text-[15px] font-semibold leading-snug text-ink [overflow-wrap:anywhere]">
            {t("line", { region: offer.name, key: offer.region, count: offer.locked })}
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label={tc("close")}
            className="sg-hit absolute right-3 top-3 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-black/5 text-muted transition active:scale-95"
          >
            <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M3 3l10 10M13 3L3 13" />
            </svg>
          </button>
        </div>
        <button
          type="button"
          onClick={open}
          className="sg-hit mt-3 cursor-pointer rounded-full bg-accent px-4 py-2 text-[14px] font-semibold text-white transition active:scale-[0.97]"
        >
          {tPro("cta")}
        </button>
      </div>
    </div>
  );
}
