"use client";
import { useLang } from "@/lib/i18n";

// Shown on every page when DEMO_MODE=true (the flag is read on the server and passed in).
export function DemoBanner({ enabled }: { enabled: boolean }) {
  const { tr } = useLang();
  if (!enabled) return null;
  return (
    <div className="bg-amber-500/15 border-b border-amber-500/40 text-amber-200 text-xs px-4 py-1.5">
      {tr(
        "デモモード：データは読み取り専用で、AIエージェントは呼び出されません。社員と取引先はすべて架空です。",
        "Demo mode: data is read-only and AI agents are not called. All staff and clients are fictional.",
      )}
    </div>
  );
}
