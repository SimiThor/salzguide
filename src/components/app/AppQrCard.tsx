"use client";

import { useTranslations } from "next-intl";
import AppStoreBadge from "./AppStoreBadge";
import type { AppPromoPlacement } from "@/lib/app-promo";

// Am Computer: QR-Code zum Scannen mit dem iPhone. Schlicht, ohne Icon in der Mitte: Neben dem
// grossen Icon darüber war es das zweite und wirkte überladen (Anton 10.12.2026). Der Code führt
// auf salzguide.com/iphone?c=qr (public/app/qr-iphone.svg), am iPhone geht es von dort direkt in
// den App Store mit der Kampagne „web-qr".
export default function AppQrCard({
  placement,
  className = "",
}: {
  placement: AppPromoPlacement;
  className?: string;
}) {
  const t = useTranslations("AppPromo");
  return (
    <div
      className={`sg-only-desktop flex items-center gap-5 rounded-[22px] bg-white p-[18px] text-left text-ink shadow-[0_10px_30px_-12px_rgba(0,0,0,0.35)] ${className}`}
    >
      <div className="size-[124px] shrink-0 rounded-[16px] border border-[#eee3d2] bg-white p-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- statisches SVG */}
        <img src="/app/qr-iphone.svg" alt={t("qrAlt")} className="block size-full" />
      </div>
      <div className="min-w-0">
        <p className="text-[17px] font-semibold tracking-[-0.01em]">{t("qrTitle")}</p>
        <p className="mt-1 text-[14px] text-muted">{t("qrText")}</p>
        <AppStoreBadge placement={placement} height={40} everywhere className="mt-3" />
      </div>
    </div>
  );
}
