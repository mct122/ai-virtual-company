"use client";
import { useRef, useState } from "react";
import { useLang } from "@/lib/i18n";
import { Avatar } from "@/components/avatar";
import type { AgentItem } from "./types";

export function MentionInput({ value, onChange, onSubmit, agents, placeholder }: {
  value: string; onChange: (v: string) => void; onSubmit: (mentions: string[]) => void;
  agents: AgentItem[]; placeholder: string;
}) {
  const { tr, dept, pick } = useLang();
  const [suggestions, setSuggestions] = useState<AgentItem[]>([]);
  const [sugIdx, setSugIdx] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);

  function handleChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const v = e.target.value;
    onChange(v);
    const before = v.slice(0, e.target.selectionStart ?? v.length);
    const m = before.match(/@(\S*)$/);
    if (m) {
      const q = m[1].toLowerCase();
      const allOpt = { key: "all", full_name: tr("@all（全員）", "@all (everyone)"), emoji: "📢", department: "" } as AgentItem;
      const filtered = [
        ...("all".includes(q) || q === "" ? [allOpt] : []),
        ...agents.filter(a => a.key.toLowerCase().includes(q) || a.full_name.toLowerCase().includes(q)),
      ];
      setSuggestions(filtered); setSugIdx(0);
    } else { setSuggestions([]); }
  }

  function insertMention(a: AgentItem) {
    const ta = ref.current; if (!ta) return;
    const pos = ta.selectionStart ?? value.length;
    const before = value.slice(0, pos);
    const atPos = before.lastIndexOf("@");
    const newVal = before.slice(0, atPos) + `@${a.key} ` + value.slice(pos);
    onChange(newVal); setSuggestions([]);
    setTimeout(() => { ta.focus(); const p = atPos + a.key.length + 2; ta.setSelectionRange(p, p); }, 0);
  }

  function extractMentions(text: string) {
    return [...text.matchAll(/@(\S+)/g)].map(m => m[1]).filter(Boolean);
  }

  function handleKey(e: React.KeyboardEvent) {
    if (suggestions.length > 0) {
      if (e.key === "ArrowDown") { e.preventDefault(); setSugIdx(i => Math.min(i + 1, suggestions.length - 1)); return; }
      if (e.key === "ArrowUp")   { e.preventDefault(); setSugIdx(i => Math.max(i - 1, 0)); return; }
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); insertMention(suggestions[sugIdx]); return; }
      if (e.key === "Escape") { setSuggestions([]); return; }
    }
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSubmit(extractMentions(value)); }
  }

  return (
    <div className="relative flex-1">
      {suggestions.length > 0 && (
        <div className="absolute bottom-full left-0 mb-2 w-64 bg-raised border border-line-strong rounded-[14px] shadow-xl overflow-hidden z-10">
          {suggestions.map((s, i) => (
            <button key={s.key} onMouseDown={e => { e.preventDefault(); insertMention(s); }}
              className={`w-full text-left flex items-center gap-2 px-3 py-2 text-sm ${i === sugIdx ? "bg-neon text-ink" : "text-fg hover:bg-hover"}`}>
              <Avatar name={s.key === "all" ? "all" : pick(s, "full_name")} size="sm" />
              <span className="font-medium">{s.key === "all" ? tr("all（全員）", "all (everyone)") : pick(s, "full_name")}</span>
              {s.department && <span className="font-mono text-[10px] uppercase ml-auto opacity-80">{dept(s.department)}</span>}
            </button>
          ))}
        </div>
      )}
      <textarea ref={ref} value={value} onChange={handleChange} onKeyDown={handleKey}
        placeholder={placeholder} aria-label={placeholder} data-testid="message-input" rows={2}
        className="w-full bg-panel border border-line text-fg text-sm rounded-[14px] px-4 py-2.5 placeholder:text-dim focus:outline-none focus-visible:outline-2 focus-visible:outline-neon focus:border-neon resize-none transition-colors"
      />
    </div>
  );
}
