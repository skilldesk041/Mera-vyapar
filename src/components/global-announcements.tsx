"use client";

import { useEffect, useState } from "react";
import { loadPublicCatalog, type AnnouncementItem } from "@/lib/public-catalog-client";
import Link from "next/link";
import { Megaphone, Sparkles, X } from "lucide-react";

export function GlobalAnnouncements({ scope }: { scope: "public" | "app" }) {
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [dismissedTicker, setDismissedTicker] = useState(false);
  const [dismissedPopupId, setDismissedPopupId] = useState<string | null>(null);

  useEffect(() => {
    loadPublicCatalog()
      .then((json) => {
        if (json?.announcements) {
          setItems(json.announcements);
        }
      })
      .catch(() => {});
  }, []);

  const ticker = !dismissedTicker
    ? items.find((a) => a.placement === "ticker")
    : undefined;

  const popup = items.find((a) => {
    if (a.id === dismissedPopupId) return false;
    if (typeof window !== "undefined" && sessionStorage.getItem(`mv_ann_${a.id}`) === "1") {
      return false;
    }
    if (scope === "app") {
      return a.placement === "login_popup" || a.placement === "subscribe_popup";
    }
    return a.placement === "landing_popup" || a.placement === "subscribe_popup";
  });

  function closePopup(id: string) {
    setDismissedPopupId(id);
    if (typeof window !== "undefined") {
      sessionStorage.setItem(`mv_ann_${id}`, "1");
    }
  }

  return (
    <>
      {ticker && (
        <div
          className={`w-full px-4 py-2 text-xs font-medium flex items-center justify-center gap-3 ${
            ticker.type === "warning"
              ? "bg-amber-600 text-white"
              : "bg-[#171C31] text-white"
          }`}
        >
          <Megaphone className="h-3.5 w-3.5 shrink-0 text-[#93C5FD]" aria-hidden="true" />
          <span className="truncate">
            <strong className="font-bold mr-1.5">{ticker.title}:</strong>
            {ticker.message}
          </span>
          {ticker.cta_label && ticker.cta_href && (
            <Link
              href={ticker.cta_href}
              className="shrink-0 rounded-full bg-[#3978F6] px-3 py-0.5 text-[11px] font-bold text-white hover:bg-[#2563EB]"
            >
              {ticker.cta_label}
            </Link>
          )}
          <button
            type="button"
            aria-label="Dismiss announcement"
            onClick={() => setDismissedTicker(true)}
            className="ml-1 rounded p-0.5 text-white/75 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {popup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="relative w-full max-w-md rounded-3xl border border-[#DCE3F0] bg-white p-6 shadow-2xl">
            <button
              type="button"
              aria-label="Close offer popup"
              onClick={() => closePopup(popup.id)}
              className="absolute right-4 top-4 rounded-full p-1.5 text-[#667085] hover:bg-[#F7F8FA] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF1FF] px-3 py-1 text-xs font-semibold text-[#3978F6]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Special Announcement
            </span>
            <h3 className="mt-3 text-xl font-extrabold text-[#171C31]">
              {popup.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#68738A]">
              {popup.message}
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => closePopup(popup.id)}
                className="rounded-xl border border-[#DCE3F0] px-4 py-2 text-xs font-semibold text-[#475467] hover:bg-[#F7F9FF] cursor-pointer"
              >
                Maybe Later
              </button>
              {popup.cta_label && popup.cta_href && (
                <Link
                  href={popup.cta_href}
                  onClick={() => closePopup(popup.id)}
                  className="rounded-xl bg-[#3978F6] px-5 py-2 text-xs font-bold text-white hover:bg-[#2563EB]"
                >
                  {popup.cta_label}
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
