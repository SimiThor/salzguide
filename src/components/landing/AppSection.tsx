"use client";

import { useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import AppIcon from "@/components/app/AppIcon";
import AppStoreBadge from "@/components/app/AppStoreBadge";
import AppQrCard from "@/components/app/AppQrCard";
import { trackAppPromo } from "@/lib/app-promo";

// Ende der Startseite, gebaut wie das Ende-Bild der Launch-Videos: Steg am Fuschlsee, roter
// Schein, das Icon kippt aus der Tiefe nach vorn, Name, ein Satz, Badge. Ebene 1 der
// App-Werbung: hier geht es um die ganze App, nicht um eine Funktion.
// Apples Markenhinweis steht im Impressum, dort, wo Apple ihn verlangt („wherever legal
// information is provided"), nicht hier unter dem Badge.
// Am iPhone das Badge, am Computer der QR-Code, auf Android gar nichts (sg-app-promo).
// Fotos von Anton (Spot fuschlsee-steg), als feste Dateien in public/app/, damit die Seite
// vorberechnet bleibt und kein Bild-Kontingent kostet.
export default function AppSection() {
  const t = useTranslations("AppPromo");
  const locale = useLocale();
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && el.offsetParent !== null) {
          trackAppPromo("view", "home", locale);
          io.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [locale]);

  return (
    <section ref={ref} className="sg-app-promo md:mx-auto md:w-full md:max-w-[1200px] md:px-6">
      <div className="relative isolate overflow-hidden md:rounded-[22px]">
        <picture>
          <source media="(min-width: 768px)" srcSet="/app/steg-quer.webp" />
          <img
            src="/app/steg-hoch.webp"
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 -z-10 size-full object-cover"
          />
        </picture>
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(0,0,0,0.38),rgba(0,0,0,0.05)_35%,rgba(0,0,0,0.1)_60%,rgba(0,0,0,0.55))]" />

        <div className="flex min-h-[640px] flex-col items-center px-7 pb-12 pt-16 text-center md:min-h-[600px] md:pt-20">
          <h2 className="max-w-[14ch] text-balance text-[32px] font-bold leading-[1.08] tracking-[-0.02em] text-white [text-shadow:0_1px_10px_rgba(0,0,0,0.35)] md:max-w-none md:text-[44px]">
            {t("endTitle")}
          </h2>
          <div className="flex flex-1 flex-col items-center justify-center py-10">
            <AppIcon size={132} glow tilt />
            <p className="mt-6 text-[22px] font-bold tracking-[-0.01em] text-white">SalzGuide</p>
            <p className="mt-1 max-w-[30ch] text-balance text-[16px] text-white/90 [text-shadow:0_1px_6px_rgba(0,0,0,0.45)]">
              {t("endText")}
            </p>
            <AppStoreBadge placement="home" height={48} className="mt-7" />
            <AppQrCard placement="home" className="mt-8" />
          </div>
        </div>
      </div>
    </section>
  );
}
