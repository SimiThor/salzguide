"use client";

import { useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import AppIcon from "./AppIcon";
import { APP_BAR_DISMISS_KEY, appStoreUrl, trackAppPromo } from "@/lib/app-promo";

// Die Launch-Leiste ganz oben, gebaut wie Apples eigenes App-Banner in Safari: × links, Icon,
// eine Zeile, Knopf rechts. Sie liegt im Seitenfluss, die fixen Kopfleisten rücken darunter
// (globals.css, APP-WERBUNG). Ob sie zu sehen ist, entscheidet das Startskript vor dem ersten
// Bild (lib/app-promo-boot.ts); gerendert wird sie immer, versteckt per CSS. Dadurch springt
// nichts, und die Seite bleibt vorberechnet.
//
// Am iPhone/iPad führt „Laden" in den App Store, am Computer „Aufs iPhone" auf /iphone mit
// QR-Code. Android sieht sie nie.
export default function LaunchBar() {
  const t = useTranslations("AppPromo");
  const locale = useLocale();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const d = document.documentElement;
    const bar = ref.current;
    if (!bar || d.getAttribute("data-sg-appbar") !== "on") return;
    trackAppPromo("view", "launch-bar", locale);

    // Versatz der Kopfleisten: so weit, wie die Leiste noch zu sehen ist. Immer hier, in jedem
    // Browser gleich. Die scroll-gesteuerte CSS-Animation dafür blieb in Safari 27 am Mac auf
    // halbem Weg stehen: Die Seite scrollte weiter, die Kopfleiste nicht, darüber ein leerer
    // Streifen und ein Stück Bild (Anton 10.12.2026). Beim Gummiband ganz oben (scrollY < 0)
    // wandert die Kopfleiste mit der Leiste nach unten, wie der Inhalt.
    let height = bar.offsetHeight;
    let last = Number.NaN;
    const apply = () => {
      if (d.getAttribute("data-sg-appbar") !== "on") return;
      const y = Math.max(0, height - window.scrollY);
      if (y === last) return;
      last = y;
      d.style.setProperty("--sg-appbar-y", `${y}px`);
    };
    // Höhe wechselt an der Breitengrenze (68/56 px) oder mit der Schrift: neu messen.
    const resize = new ResizeObserver(() => {
      height = bar.offsetHeight;
      apply();
    });
    resize.observe(bar);
    apply();
    window.addEventListener("scroll", apply, { passive: true });
    // Zurück aus dem Verlauf (bfcache) steht die Seite schon gescrollt da, ohne Scroll-Ereignis.
    window.addEventListener("pageshow", apply);
    return () => {
      resize.disconnect();
      window.removeEventListener("scroll", apply);
      window.removeEventListener("pageshow", apply);
      d.style.removeProperty("--sg-appbar-y");
    };
  }, [locale]);

  function dismiss() {
    try {
      localStorage.setItem(APP_BAR_DISMISS_KEY, String(Date.now()));
    } catch {
      // Privater Modus ohne Speicher: dann eben nur für diesen Besuch weg.
    }
    const d = document.documentElement;
    d.removeAttribute("data-sg-appbar");
    d.style.removeProperty("--sg-appbar-y");
  }

  return (
    <div
      ref={ref}
      id="sg-appbar"
      role="region"
      aria-label={t("barLabel")}
      className="sg-appbar sg-app-promo relative z-30 w-full shrink-0 border-b border-black/[0.06] bg-white/95"
    >
      <div className="mx-auto flex h-[var(--sg-appbar-h)] max-w-[1200px] items-center gap-2 pl-1 pr-3 md:gap-3 md:px-6">
        <button
          type="button"
          onClick={dismiss}
          aria-label={t("close")}
          className="sg-hit flex h-9 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#8e8e93] active:bg-black/5 md:order-last md:w-9"
        >
          <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden>
            <path d="M1 1l9 9M10 1l-9 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
        <AppIcon size={44} className="md:hidden" />
        <AppIcon size={34} className="hidden md:block" />
        <div className="min-w-0 flex-1 md:flex md:items-baseline md:gap-2">
          <p className="text-[15px] font-semibold leading-tight tracking-[-0.01em] text-ink max-[359px]:text-[14px] md:truncate">
            {t("barTitle")}
          </p>
          {/* Zwei Fassungen, gewählt an derselben Grenze wie das übrige Layout: Am Handy reicht
              die Zeile neben Icon und Knopf nur für eine kurze Aussage (gemessen ab 375 px in
              allen Sprachen), am Computer steht der ganze Satz. Kein Messen im Browser, also
              kein Springen. */}
          {/* Unter 360 px reicht die Zeile nicht für beides: dann nur der Titel, nie abgeschnitten (Anton 15.12.2026). */}
          <p className="text-[13px] leading-tight text-muted max-md:mt-0.5 max-[359px]:hidden md:hidden">{t("barTextShort")}</p>
          <p className="hidden truncate text-[13px] leading-tight text-muted md:block">{t("barText")}</p>
        </div>
        <a
          href={appStoreUrl("launch-bar")}
          onClick={() => trackAppPromo("click", "launch-bar", locale)}
          className={`sg-only-ios ${APP_GET_PILL}`}
        >
          {t("get")}
        </a>
        <Link
          href="/iphone"
          onClick={() => trackAppPromo("click", "launch-bar", locale)}
          className={`sg-only-desktop ${APP_GET_PILL}`}
        >
          {t("get")}
        </Link>
      </div>
    </div>
  );
}

/** Der rote „Laden"-Knopf, auch in den Hinweisen an Stellen (AppMoment.tsx). */
export const APP_GET_PILL =
  "inline-flex min-h-[34px] shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-accent px-3.5 md:px-4 " +
  "text-[15px] font-bold tracking-[-0.01em] text-white transition active:scale-[0.97] " +
  "shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_1px_2px_rgba(120,20,15,0.25)]";
