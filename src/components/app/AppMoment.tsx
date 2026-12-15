"use client";

import { useEffect, useRef, type RefObject } from "react";
import { useLocale, useTranslations } from "next-intl";
import AppIcon from "./AppIcon";
import { APP_GET_PILL } from "./LaunchBar";
import {
  appStoreUrl,
  trackAppPromo,
  type AppMomentPlacement,
} from "@/lib/app-promo";

// Der Hinweis an einer einzelnen Stelle (Teil 2 des Plans „App auf der Webseite"): je Stelle
// EINE Botschaft, die sagt, was die App dort mehr kann, zum Beispiel unter der Wanderkarte
// „Diese Wanderung in der App · Navigation, auch ohne Netz". Nur versprechen, was die
// aktuelle App wirklich kann (lib/app-promo.ts, APP_MOMENT_PLACEMENTS).
//
// Sichtbar regelt allein CSS, gesetzt vom Startskript im <head> (lib/app-promo-boot.ts):
//   · sg-app-moment: Admin-Schalter „Hinweise bei Wanderungen und Co." (data-sg-moments)
//   · iPhone/iPad: Karte wie eine App-Store-Zeile mit „Laden", die ganze Karte führt in den
//     App Store. Kein Badge: Neben Icon und Text stand es als dritte Ebene darunter und die
//     Karte wirkte schief (Anton 10.12.2026); „Laden" ist derselbe Knopf wie in der Leiste.
//   · Computer: dieselbe Karte mit QR-Code statt Badge (führt über /iphone?c=qr)
//   · Android: nichts
// So bleibt die Seite vorberechnet und nichts springt nach dem Laden.
/** Zählt „gezeigt" erst, wenn das Element wirklich zu sehen ist: halb im Bild und nicht per CSS ausgeblendet
 *  (offsetParent ist dann null, etwa auf Android, bei Schalter aus oder in der Fassung eines anderen Geräts).
 *  Auch für Knöpfe außerhalb der Karte (Tour-Seite, TourView.tsx). */
export function useAppPromoView(ref: RefObject<HTMLElement | null>, placement: AppMomentPlacement) {
  const locale = useLocale();
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && el.offsetParent !== null) {
          trackAppPromo("view", placement, locale);
          io.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, placement, locale]);
}

export default function AppMoment({
  placement,
  textKey = placement,
  className = "",
}: {
  placement: AppMomentPlacement;
  /** Eigener Text unter AppPromo.moment.<textKey>, sonst der der Stelle (Toni: je Thema). */
  textKey?: string;
  className?: string;
}) {
  const t = useTranslations("AppPromo");
  const locale = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  useAppPromoView(ref, placement);

  const title = t(`moment.${textKey}.title`);
  const text = t(`moment.${textKey}.text`);
  const card =
    "grid items-center gap-x-3.5 rounded-[18px] bg-white p-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-20px_rgba(0,0,0,0.28)]";
  const words = (
    <div className="min-w-0">
      <p className="text-balance text-[15px] font-semibold leading-snug tracking-[-0.01em] text-ink">{title}</p>
      <p className="mt-0.5 text-balance text-[14px] leading-snug text-muted">{text}</p>
    </div>
  );

  return (
    <div ref={ref} className={`sg-app-promo sg-app-moment ${className}`}>
      {/* Wie eine Zeile im App Store und wie die Leiste oben: Icon, zwei Zeilen, rechts
          „Laden", alles auf einer Mittellinie. Die ganze Karte ist der Link (grosse
          Trefferfläche), der Knopf ist nur sein sichtbares Zeichen. */}
      <a
        href={appStoreUrl(placement)}
        onClick={() => trackAppPromo("click", placement, locale)}
        className={`sg-only-ios grid-cols-[auto_minmax(0,1fr)_auto] transition-transform active:scale-[0.98] ${card}`}
      >
        <AppIcon size={48} />
        {words}
        {/* Unter 360 px (Anzeigezoom am kleinen iPhone) bräche der Text sonst in vier Zeilen:
            Dort steht „Laden" unter dem Text, sonst rechts daneben. */}
        <span
          className={`${APP_GET_PILL} max-[359px]:col-start-2 max-[359px]:mt-3 max-[359px]:justify-self-start`}
        >
          {t("get")}
        </span>
      </a>
      <div className={`sg-only-desktop grid-cols-[auto_minmax(0,1fr)_auto] ${card}`}>
        <AppIcon size={52} />
        {words}
        {/* Schlichter Code ohne Icon in der Mitte: Das Icon steht schon links (Anton 10.12.2026). */}
        <div className="ml-2 size-[96px] shrink-0 rounded-[12px] border border-[#eee3d2] bg-white p-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element -- statisches SVG */}
          <img src="/app/qr-iphone.svg" alt={t("qrAlt")} className="block size-full" />
        </div>
      </div>
    </div>
  );
}
