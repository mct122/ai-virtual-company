"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";

export function NotificationBell() {
  const { tr } = useLang();
  const [permission, setPermission] = useState<NotificationPermission>("default");

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setPermission(Notification.permission);
    }
  }, []);

  async function requestPermission() {
    if (!("Notification" in window)) return;
    const p = await Notification.requestPermission();
    setPermission(p);
  }

  if (permission === "granted") return null;

  return (
    <button
      onClick={requestPermission}
      title={permission === "denied" ? tr("通知がブロックされています（ブラウザ設定から変更してください）", "Notifications are blocked (change this in your browser settings)") : tr("通知を有効にする", "Enable notifications")}
      className={`w-7 h-7 flex items-center justify-center rounded-full border transition-colors ${
        permission === "denied"
          ? "text-dim border-line cursor-not-allowed"
          : "text-dim border-line hover:text-neon-text hover:border-neon"
      }`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
    </button>
  );
}
