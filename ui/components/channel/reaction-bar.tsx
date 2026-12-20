"use client";
import { useEffect, useRef, useState } from "react";
import { SmilePlus } from "lucide-react";
import { useLang } from "@/lib/i18n";
import type { Reaction } from "./types";
import { CountFlow } from "@/components/motion/count-flow";

const REACTION_EMOJIS = [
  "👍", "❤️", "🎉", "😂", "😮", "🙏", "🔥", "✅",
  "👏", "💯", "🚀", "😊", "🤔", "😎", "💪", "⭐",
  "🙌", "😅", "🤝", "👀",
];

export function ReactionBar({ reactions, msgId, channelId, onUpdate }: {
  reactions?: Reaction[]; msgId: string; channelId: string; onUpdate: () => void;
}) {
  const { tr, lang } = useLang();
  const [showPicker, setShowPicker] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showPicker) return;
    function handleClickOutside(e: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setShowPicker(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showPicker]);

  async function toggle(emoji: string) {
    await fetch(`/api/channels/${channelId}/react`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ msgId, emoji, user: "ceo" }),
    });
    onUpdate();
    setShowPicker(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-1 mt-1.5 relative">
      {reactions?.map(r => (
        <button key={r.emoji} onClick={() => toggle(r.emoji)}
          className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border transition-colors ${
            r.users.includes("ceo")
              ? "bg-neon/10 border-neon text-neon-text"
              : "bg-panel border-line text-soft hover:border-neon"
          }`}>
          <span>{r.emoji}</span>
          {r.users.length > 1 && <span className="tabular-nums text-xs">
            <CountFlow value={r.users.length} text={String(r.users.length)} locale={lang === "ja" ? "ja-JP" : "en-US"} />
          </span>}
        </button>
      ))}
      <div className="relative" ref={pickerRef}>
        <button onClick={() => setShowPicker(p => !p)} title={tr("リアクションを追加", "Add reaction")} aria-label={tr("リアクションを追加", "Add reaction")}
          className={`w-6 h-6 flex items-center justify-center rounded-full transition-colors ${
            showPicker ? "text-neon-text bg-neon/10" : "text-dim hover:text-neon-text hover:bg-raised"
          }`}>
          <SmilePlus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        {showPicker && (
          <div className="absolute bottom-full mb-1 left-0 bg-panel border border-line rounded-[16px] p-2 shadow-2xl shadow-black/15 z-30 grid grid-cols-5 gap-0.5 w-44">
            {REACTION_EMOJIS.map(e => (
              <button key={e} onClick={() => toggle(e)}
                className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-neon/10 text-base transition-colors">
                {e}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
