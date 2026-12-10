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

    // Wo der Browser die Kopfleiste selbst an der Scrollposition führt (Safari 26, Chrome),
    // ist hier nichts zu tun. Sonst rechnet dieser Hörer den Versatz nach.
    if (typeof CSS !== "undefined" && CSS.supports("animation-timeline: scroll()")) return;
    let raf = 0;
    const apply = () => {
      raf = 0;
      if (d.getAttribute("data-sg-appbar") !== "on") return;
      const y = Math.max(0, bar.offsetHeight - window.scrollY);
      d.style.setProperty("--sg-appbar-y", `${y}px`);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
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
          <p className="truncate text-[15px] font-semibold leading-tight tracking-[-0.01em] text-ink">
            {t("barTitle")}
          </p>
          {/* Zwei Fassungen, gewählt an derselben Grenze wie das übrige Layout: Am Handy reicht
              die Zeile neben Icon und Knopf nur für eine kurze Aussage (gemessen ab 375 px in
              allen Sprachen), am Computer steht der ganze Satz. Kein Messen im Browser, also
              kein Springen. */}
          <p className="truncate text-[13px] leading-tight text-muted max-md:mt-0.5 md:hidden">{t("barTextShort")}</p>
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
