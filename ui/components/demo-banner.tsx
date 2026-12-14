"use client";
import { useLang } from "@/lib/i18n";

// Shown on every page when DEMO_MODE=true (the flag is read on the server and passed in).
export function DemoBanner({ enabled }: { enabled: boolean }) {
  const { tr } = useLang();
  if (!enabled) return null;
  return (
    <div className="bg-panel border-b border-line text-soft text-xs px-4 py-1.5 flex items-center gap-2">
      <span className="bg-neon text-ink font-mono font-bold text-[10px] px-1.5 rounded leading-4 shrink-0">DEMO</span>
      <span>{tr(
        "デモモード：データは読み取り専用で、AIエージェントは呼び出されません。社員と取引先はすべて架空です。",
        "Demo mode: data is read-only and AI agents are not called. All staff and clients are fictional.",
      )}</span>
    </div>
  );
}
