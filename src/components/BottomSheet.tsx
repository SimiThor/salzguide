"use client";

import {
  animate,
  AnimatePresence,
  motion,
  useDragControls,
  useMotionValue,
  type PanInfo,
} from "framer-motion";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import SheetGrabber, { SHEET_HANDLE_CLASS } from "./SheetGrabber";
import { useBodyDrag } from "./useBodyDrag";
import { useSheetHandle } from "./useSheetHandle";
import { useKeyboard, useViewportHeight } from "@/lib/viewport";
import { useSheetTop } from "@/lib/sheet-metrics";
import { SHEET_SPRING } from "@/lib/motion";

// iOS-2026 Overlay (docs/02 §8), responsiv:
// - Mobile: ziehbares Bottom-Sheet mit Detents (Halb/Voll), Grabber, Spring.
// - Desktop: zentriertes Modal (Scale+Fade), Esc/Klick-außen schließt — wie macOS.
//
// Optionale Slots:
// - header: ersetzt den einfachen Titel (z. B. Avatar + Name + Aktionen).
// - footer: FIXIERTER Bereich am unteren Rand AUSSERHALB des Scrollbereichs
//   (deckendes bg-cream inkl. Safe-Area) -> z. B. Chat-Eingabe; nichts scheint
//   darunter durch.
// Die eine Sheet-Feder (lib/motion.ts), in Web und App gleich.
const SPRING = SHEET_SPRING;

// Die Ebenen-Leiter, an EINER Stelle. Backdrop und Fläche stehen immer als Paar da: Der
// Backdrop muss direkt unter der eigenen Fläche liegen, sonst dimmt er das falsche.
const LAYERS = {
  // Normales Sheet über der Seite.
  base: { backdrop: "z-[60]", sheet: "z-[70]" },
  // Über einem anderen BottomSheet (z.B. das Login-Gate über dem offenen KI-Chat).
  // Ohne das teilen sich beide z-[70] und der Backdrop (z-[60]) bleibt UNTER dem Sheet
  // darunter: Der dimmt dann nur die Seite, nicht das Sheet – zwei cremefarbene Flächen
  // liegen ununterscheidbar aufeinander.
  elevated: { backdrop: "z-[75]", sheet: "z-[78]" },
  // Über allem, was die Seite selbst aufmacht – auch über dem Burger-Menü (z-[70]).
  // Der Sprachwähler steckt IM Burger-Menü und muss darüber aufgehen. Nur die Lightbox
  // (z-[100]) liegt noch höher.
  top: { backdrop: "z-[80]", sheet: "z-[90]" },
} as const;

// Luft über einem Sheet, das von der Tastatur zusammengedrückt wird. Ohne sie klebte der
// Kopf am oberen Rand und das Sheet sähe aus wie eine Vollbild-Seite statt wie ein Sheet.
const KEYBOARD_TOP_GAP = 24;

type BottomSheetProps = {
  open: boolean;
  onClose: () => void;
  // Mobile: aufsteigend, letzter = Voll. Jede Stufe ist entweder ein ANTEIL der
  // Bildschirmhöhe (≤ 1) oder eine Höhe in PIXELN (> 1) – siehe `steps` weiter unten.
  //
  // `1` heisst „ganz auf": 100 % des Bildschirms, was der Deckel --sg-sheet-top
  // zwangsläufig einholt. So hören alle Sheets, die bis nach oben gehen, an derselben
  // Linie auf, statt dass jede Aufrufstelle ihre eigene Zahl nennt (0,9 / 0,92 / 0,94).
  detents?: number[];
  initialDetent?: number;
  // Von aussen angeforderte Stufe. Wirkt als SIGNAL: nur wenn sich der Wert ändert, springt
  // das Sheet dorthin (danach kann der Nutzer frei ziehen). Z.B. Story: bei Foto-/Clip-Auswahl
  // automatisch auf Voll, im Auswahl-Zustand wieder auf Peek. Nur Mobile.
  snapIndex?: number;
  title?: string;
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  // "floating" = wie auf der Startseite: KEIN abdunkelnder/unscharfer Backdrop,
  //   die Karte bleibt scharf & bedienbar; Desktop schwebt als Karte im Kartenbereich.
  // "modal" (Default) = klassisches zentriertes Modal mit Backdrop (z. B. Demo).
  variant?: "modal" | "floating";
  // Auf welcher Ebene das Sheet liegt – siehe LAYERS oben. Standard ist "base"; höher
  // nur, wenn das Sheet über einem anderen aufgehen muss.
  layer?: keyof typeof LAYERS;
};

function CloseButton({ onClose }: { onClose: () => void }) {
  const tc = useTranslations("Common");
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label={tc("close")}
      className="cursor-pointer flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/5 text-muted transition-colors hover:bg-black/10"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}

export default function BottomSheet({
  open,
  onClose,
  detents = [0.55, 0.92],
  initialDetent = 0,
  snapIndex,
  title,
  header,
  footer,
  children,
  variant = "modal",
  layer = "base",
}: BottomSheetProps) {
  const floating = variant === "floating";
  const { backdrop: zBackdrop, sheet: zSheet } = LAYERS[layer];
  const vh = useViewportHeight();
  // Die gemeinsame Obergrenze für die Höhe (globals.css, --sg-sheet-top).
  const topLine = useSheetTop();
  // Die Tastatur ist das einzige, was weniger Platz lässt als svh – siehe useKeyboard.
  // Beide Zahlen sind 0, solange keine offen ist: dann ändert sich hier gar nichts.
  const kb = useKeyboard();
  const [isDesktop, setIsDesktop] = useState(false);
  const y = useMotionValue(2000); // Mobile-Sheet: startet off-screen
  const dragControls = useDragControls();
  // Voll ausgefahren = oberster Detent. Steuert, ob der Body scrollt UND ob Runterziehen
  // am oberen Rand das Sheet mitnimmt, statt zurückzufedern (siehe useBodyDrag).
  const [atFull, setAtFull] = useState(initialDetent >= detents.length - 1);
  // Beim Öffnen fährt das Sheet auf initialDetent -> Stufe zurücksetzen. Als abgeleiteter
  // State beim Prop-Wechsel (nicht im Effect), wie React es für "State an geänderte Prop
  // anpassen" empfiehlt – vermeidet eine zweite Render-Runde.
  const [wasOpen, setWasOpen] = useState(open);
  // Geschlossen und unten angekommen: unsichtbar. Das Sheet bleibt im Baum (das Login-Gate
  // hängt an jeder Seite), wartet aber nicht mehr sichtbar unter der Kante. Vorher schien
  // es am iPhone durch die durchscheinende Tastatur (11.12.2026, 👋 des Login-Gates unter
  // der Eingabeleiste), und beim Überziehen der Seite konnte seine Kante auftauchen.
  const [parked, setParked] = useState(!open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setAtFull(initialDetent >= detents.length - 1);
      setParked(false);
    }
  }
  const bodyRef = useRef<HTMLDivElement>(null);
  const bodyDrag = useBodyDrag(dragControls, bodyRef, atFull);
  // Aktuelle Stufe – nur fürs Tippen auf den Balken nötig, deshalb ein Ref und kein State.
  const idxRef = useRef(initialDetent);
  // Der Kopf zieht, tippt aber nicht: Ein Tipp auf Titel oder Avatar soll nichts bewegen.
  const headerHandle = useSheetHandle(dragControls);

  const base = vh || 800;
  // Stufen dürfen als ANTEIL (≤ 1) oder in PIXELN (> 1) angegeben werden.
  //
  // WARUM ES BEIDES GIBT: Ein Anteil ist richtig für Sheets, deren Inhalt mitwächst – eine
  // Liste, ein Chat, eine Karte darunter, die man noch sehen will. Für ein Sheet mit einer
  // FESTEN Menge Inhalt ist er falsch: Dieselben 0,46 sind am iPhone SE 307 px und am
  // Pro Max 429 px. Entweder steht der Inhalt unten heraus (und beim Kauf-Sheet der
  // Navigation hing genau deshalb der Kauf-Knopf unter der Kante), oder es bleibt oben
  // eine leere Fläche. In Pixeln angegeben ist die Stufe auf jedem Gerät so hoch, wie der
  // Inhalt es braucht.
  //
  // Der Deckel ist kein Schönheitswert: Auf einem kleinen Bildschirm darf das Sheet nicht
  // die ganze Seite werden. Passt der Inhalt dann nicht, scrollt der Körper – bei einem
  // einzelnen Detent ist er ohnehin „voll" und damit scrollbar.
  const steps = detents.map((d) => (d > 1 ? Math.min(0.94, d / base) : d));
  const full = steps[steps.length - 1];
  // Drei Deckel auf derselben Höhe, in dieser Reihenfolge:
  //
  //  1. Die oberste Stufe selbst (base * full) – was das Sheet haben WILL.
  //  2. Die gemeinsame Linie oben (--sg-sheet-top): Höher fährt kein Sheet, egal welche
  //     Stufe es hat. Darüber sitzt das schwebende Chrome der Karten-Seiten; klebte das
  //     Sheet daran, sah es auf jeder Seite anders aus (globals.css erklärt die Zahl).
  //     0 heisst „noch nicht gelesen" (Server, erster Render) und deckelt deshalb nicht.
  //  3. Die Tastatur. Ohne sie ändert sich hier NICHTS: Das Sheet ist ein Anteil von svh,
  //     und svh ist die kleinste Höhe, die der Bildschirm annehmen kann. Fährt sie aus,
  //     ist der sichtbare Streifen zum ersten Mal kleiner – sonst behielte das Sheet
  //     seine 92% und stünde oben aus dem Bild heraus, die Eingabezeile hinter der
  //     Tastatur.
  const sheetH = Math.min(
    base * full,
    topLine > 0 ? Math.max(0, base - topLine) : Infinity,
    kb.visible ? Math.max(0, kb.visible - KEYBOARD_TOP_GAP) : Infinity,
  );
  const closedY = sheetH;
  // Der sichtbare Streifen auf Stufe d ist d * base – DAS ist die Stufe, und daran ändert
  // ein Deckel nichts. Nur die oberste Stufe wird vom Deckel eingeholt, dort ist
  // sheetH < full * base und y wird 0.
  //
  // Vorher stand hier `(full - d) * base`, was dasselbe ist, solange sheetH = full * base
  // gilt. Mit Deckel wäre es falsch herum gerechnet: Jede tiefere Stufe wäre um den
  // gedeckelten Betrag mitgewandert.
  const snapY = (d: number) => Math.max(0, Math.min(sheetH - d * base, closedY));

  // Desktop/Mobile erkennen. Die Viewport-Höhe kommt aus useViewportHeight() und darf
  // NICHT an diesem resize hängen: iOS feuert resize bei jedem Leisten-Zug, `vh` steht
  // aber unten in den Deps des Öffnen-Effekts – ein offenes Sheet wäre dadurch mitten
  // im Lesen auf seine Ausgangsstufe zurückgefahren, sobald man scrollt.
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => {
      setIsDesktop(mq.matches);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  // Mobile-Sheet öffnen/schließen animieren
  useEffect(() => {
    if (isDesktop || !vh) return;
    if (open) idxRef.current = initialDetent;
    const target = open ? snapY(steps[initialDetent]) : closedY;
    // Vor der ersten Messung steht y auf dem Platzhalter 2000. Ein Sheet, das gleich offen erscheint, liefe von dort
    // erst ein gutes Stück unsichtbar, bevor man etwas sieht (wie die Spot-Karte, 16.12.2026). Darum an der Unterkante starten.
    if (y.get() > closedY) y.jump(closedY);
    // `live` schützt vor einem späten Fertig-Signal: Beim Öffnen hält das Aufräumen die Schließ-Animation an, und
    // deren onComplete kam danach noch und parkte das gerade aufgehende Sheet (unsichtbar, nur der verschwommene
    // Hintergrund blieb; live gemessen 15.12.2026 auf /events am Handy).
    let live = true;
    const controls = animate(y, target, {
      ...SPRING,
      onComplete: () => {
        if (live && !open) setParked(true);
      },
    });
    return () => {
      live = false;
      controls.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, vh, isDesktop]);

  // Esc-zum-Schließen (+ Scroll-Lock nur im Modal-Modus; im Floating-Modus soll die
  // Karte dahinter scharf & bedienbar bleiben – genau wie auf der Startseite).
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    if (!floating) document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      if (!floating) document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, floating]);

  // Klemmt oben und unten, damit Tippen auf dem obersten Detent einfach stehen bleibt,
  // statt zuzuklappen.
  const clampDetent = (i: number) => Math.max(0, Math.min(steps.length - 1, i));

  // Eine Stufe ansteuern – aus einer Geste heraus (Ziehen, Tippen auf den Balken).
  const snapToIndex = (i: number) => {
    const c = clampDetent(i);
    idxRef.current = c;
    setAtFull(c === steps.length - 1);
    animate(y, snapY(steps[c]), SPRING);
  };

  // Angeforderte Stufe von aussen: wirkt nur bei WERT-Änderung (nicht beim ersten Mount und
  // nicht bei jedem Render), damit der Nutzer danach frei ziehen kann. Öffnen selbst erledigt
  // der Öffnen-Effekt über initialDetent.
  //
  // Der VERGLEICH steht im Render und nicht in einem Effekt: „State an eine geänderte Prop
  // anpassen" ist genau der Fall, für den React das empfiehlt – dieselbe Form wie beim
  // Öffnen weiter oben. Aus einem Effekt heraus wäre es eine zweite Render-Runde, und in
  // der ersten stünde der Körper noch mit dem alten `atFull` da: einen Frame lang scrollend,
  // obwohl das Sheet gerade auf Peek zurückfährt.
  //
  // Die BEWEGUNG bleibt trotzdem im Effekt darunter. Ein Render muss frei von
  // Seiteneffekten sein, und `animate()` ist einer; hier wird nur das Ziel gemerkt.
  const [lastSnap, setLastSnap] = useState(snapIndex);
  const [snapTarget, setSnapTarget] = useState<number | null>(null);
  if (snapIndex !== lastSnap) {
    setLastSnap(snapIndex);
    // Nur, wenn die Stufe gerade überhaupt erreichbar ist: Am Desktop gibt es keine Stufen,
    // ohne gemessene Höhe wäre das Ziel geraten, und ein geschlossenes Sheet bekommt sein
    // Ziel beim Öffnen (initialDetent).
    const target =
      snapIndex != null && !isDesktop && vh && open ? clampDetent(snapIndex) : null;
    if (target != null) setAtFull(target === steps.length - 1);
    setSnapTarget(target);
  }
  useEffect(() => {
    if (snapTarget == null) return;
    idxRef.current = snapTarget;
    animate(y, snapY(steps[snapTarget]), SPRING);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapTarget]);

  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo,
  ) => {
    void _event;
    const current = y.get();
    const points = steps.map((d) => snapY(d));
    const lowest = Math.max(...points);
    if (current > lowest + 90 || info.velocity.y > 850) {
      onClose();
      return;
    }
    let best = 0;
    for (let i = 1; i < points.length; i++) {
      if (Math.abs(points[i] - current) < Math.abs(points[best] - current)) best = i;
    }
    snapToIndex(best);
  };

  // Gemeinsame Desktop-Innenstruktur (Header-Zeile, Scroll-Body, fixer Footer).
  const desktopInner = (
    <>
      <div
        className={`flex items-center justify-between gap-3 px-5 pt-5 ${
          header ? "border-b border-black/[0.06] pb-3.5" : ""
        }`}
      >
        <div className="min-w-0 flex-1">
          {header ?? <h2 className="text-lg font-semibold text-ink">{title}</h2>}
        </div>
        <CloseButton onClose={onClose} />
      </div>
      <div className={`flex-1 overflow-y-auto px-5 pt-4 ${footer ? "pb-3" : "pb-6"}`}>
        {children}
      </div>
      {footer && (
        <div className="shrink-0 border-t border-black/[0.06] bg-cream px-5 pb-5 pt-3">
          {footer}
        </div>
      )}
    </>
  );

  return (
    <>
      {/* Backdrop nur im Modal-Modus – im Floating-Modus bleibt die Karte scharf.
          min-h-[100lvh] NICHT entfernen: Ein fixes Element MIT backdrop-filter spannt sich in
          Chromium über inset-0 (top+bottom:0) nicht zuverlässig auf die volle Viewport-Höhe auf
          (auf hohen Seiten fehlten unten ~32px -> scharfer Streifen). Die explizite
          Mindesthöhe erzwingt die volle Abdeckung; lvh ist eine native Einheit (kein CSS-Var). */}
      {!floating && (
        <div
          onClick={onClose}
          aria-hidden={!open}
          className={`cursor-pointer fixed inset-0 ${zBackdrop} min-h-[100lvh] bg-black/30 backdrop-blur-sm transition-opacity duration-300 ${
            open ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        />
      )}

      {isDesktop && floating ? (
        // ---- Desktop (floating): schwebende Karte im Kartenbereich, kein Backdrop ----
        <AnimatePresence>
          {open && (
            <div
              // Tastatur (Tablet): dieselbe Regel wie am Handy – über ihr bleiben, nicht
              // dahinter. bottom-6 = 24px, die kommen oben drauf.
              style={{ bottom: kb.inset ? kb.inset + 24 : undefined }}
              className="pointer-events-none fixed inset-x-0 bottom-6 z-[55] px-4 md:left-[var(--sg-panel-water)] md:right-0"
            >
              <motion.div
                role="dialog"
                aria-modal={false}
                initial={{ opacity: 0, scale: 0.97, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: 8 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                className="pointer-events-auto mx-auto flex max-h-[70svh] w-full max-w-sm flex-col overflow-hidden rounded-[22px] bg-cream shadow-[0_18px_50px_-12px_rgba(0,0,0,0.4)]"
              >
                {desktopInner}
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      ) : isDesktop ? (
        // ---- Desktop: zentriertes Modal ----
        <AnimatePresence>
          {open && (
            <div
              // Tastatur (Tablet): Der freie Platz wird kleiner, also wird auch die Mitte
              // eine andere. p-4 = 16px, die bleiben zusätzlich stehen.
              style={{ paddingBottom: kb.inset ? kb.inset + 16 : undefined }}
              className={`pointer-events-none fixed inset-0 ${zSheet} flex items-center justify-center p-4`}
            >
              <motion.div
                role="dialog"
                aria-modal="true"
                initial={{ opacity: 0, scale: 0.96, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: 6 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                style={{
                  maxHeight: kb.visible
                    ? Math.max(0, kb.visible - 2 * KEYBOARD_TOP_GAP)
                    : undefined,
                }}
                className="pointer-events-auto flex max-h-[85svh] w-full max-w-lg flex-col overflow-hidden rounded-[22px] bg-cream shadow-2xl"
              >
                {desktopInner}
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      ) : (
        // ---- Mobile: ziehbares Bottom-Sheet ----
        <motion.div
          data-sg="bottom-sheet"
          // bottom statt der Klasse bottom-0, sobald die Tastatur offen ist: Ein fixiertes
          // Element hängt am Dokument-Viewport, und der reicht unter der Tastatur weiter.
          // Ohne diesen Abstand steht das Sheet dahinter.
          // Geschlossen hebt die Tastatur nichts an: Sonst säße die Oberkante direkt über
          // ihr statt unter dem Bildschirmrand.
          style={{
            y,
            height: sheetH,
            bottom: open ? kb.inset : undefined,
          }}
          drag="y"
          dragListener={false}
          dragControls={dragControls}
          dragConstraints={{ top: 0, bottom: closedY }}
          // Nach unten federt es (das gehört zum Zumachen), nach oben NICHT: Über der
          // obersten Stufe gibt es nichts mehr zu zeigen. Ein iOS-Sheet dehnt sich dort
          // auch nicht – es würde nur oben an den Rand stoßen und unten den Hintergrund
          // durchblitzen lassen, weil darunter keine Fläche mehr kommt.
          dragElastic={{ top: 0, bottom: 0.1 }}
          onDragEnd={handleDragEnd}
          // Unsichtbar NUR, solange es zu ist: `!open && parked`. Allein `parked` reichte nicht. Am Handy blieb es
          // beim Öffnen stehen, und jedes Sheet ging unsichtbar auf, nur der verschwommene Hintergrund kam (live
          // gemessen 15.12.2026 auf /events: Das Zurücksetzen beim Öffnen ging gegen ein spätes "geparkt" verloren).
          // Über die Klasse statt über `style`, weil Framer die Stil-Werte eines motion.div selbst schreibt.
          className={`fixed inset-x-0 bottom-0 ${zSheet} mx-auto flex w-full max-w-lg flex-col overflow-hidden rounded-t-[22px] bg-cream shadow-2xl ${
            open ? "" : "pointer-events-none"
          } ${!open && parked ? "invisible" : ""}`}
        >
          {/* Der GANZE Kopf zieht, nicht nur der Balken: Balken, Titel, Avatar und die
              freie Fläche daneben. Der Balken allein ist rund 22px hoch – den trifft man
              am Handy nicht zuverlässig, und sobald der Inhalt gescrollt ist, gibt
              useBodyDrag das Ziehen bewusst ans Scrollen ab. Dann wäre er die einzige
              Stelle zum Zumachen. Knöpfe im Kopf bleiben ausgenommen (useSheetHandle). */}
          <div className="shrink-0">
            <SheetGrabber
              dragControls={dragControls}
              onTap={() => snapToIndex(idxRef.current + 1)}
              className="pb-1 pt-3"
            />
            {header ? (
              <div
                {...headerHandle}
                className={`${SHEET_HANDLE_CLASS} cursor-grab border-b border-black/[0.06] px-5 pb-3 pt-1 active:cursor-grabbing`}
              >
                {header}
              </div>
            ) : (
              title && (
                <h2
                  {...headerHandle}
                  className={`${SHEET_HANDLE_CLASS} cursor-grab px-5 pb-2 pt-1 text-center text-lg font-semibold text-ink active:cursor-grabbing`}
                >
                  {title}
                </h2>
              )
            )}
          </div>
          <div
            ref={bodyRef}
            {...bodyDrag}
            style={{ touchAction: atFull ? "auto" : "pan-x" }}
            className={`flex-1 overscroll-contain px-5 pt-4 ${
              atFull ? "overflow-y-auto" : "overflow-y-hidden"
            } ${footer ? "pb-2" : "pb-[calc(env(safe-area-inset-bottom)+1.5rem)]"}`}
          >
            {children}
          </div>
          {footer && (
            <div className="shrink-0 border-t border-black/[0.06] bg-cream px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
              {footer}
            </div>
          )}
        </motion.div>
      )}
    </>
  );
}
