"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, Inbox } from "lucide-react";
import { useLang } from "@/lib/i18n";

type Escalation = { name: string; content: string; level: "urgent" | "normal"; createdAt: string };

function LevelChip({ level, large = false }: { level: Escalation["level"]; large?: boolean }) {
  const { tr } = useLang();
  const size = large ? "text-[11px] px-2.5 py-1" : "text-[10px] px-2 py-0.5";
  return level === "urgent" ? (
    <span className={`font-mono uppercase tracking-[0.08em] rounded border border-red-500 bg-red-500/15 text-red-400 ${size}`}>
      {tr("🚨 緊急", "🚨 Urgent")}
    </span>
  ) : (
    <span className={`font-mono uppercase tracking-[0.08em] rounded border border-line-strong text-dim ${size}`}>
      {tr("通常", "Normal")}
    </span>
  );
}

export default function EscalationsPage() {
  const { tr, pick, locale } = useLang();
  const [items, setItems] = useState<Escalation[]>([]);
  const [selected, setSelected] = useState<Escalation | null>(null);
  const [filter, setFilter] = useState<"all" | "urgent" | "normal">("all");
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/escalations").then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then(data => {
      setItems(Array.isArray(data) ? data : []);
      setLoading(false);
    }).catch(() => { setFailed(true); setLoading(false); });
  }, []);

  const filtered = filter === "all" ? items : items.filter(i => i.level === filter);
  const urgentCount = items.filter(i => i.level === "urgent").length;

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      <header className={`px-5 md:px-10 pt-6 md:pt-10 pb-6 md:pb-8 border-b border-line flex-shrink-0 ${selected ? "max-md:hidden" : ""}`}>
        <div className="max-w-6xl flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="label-mono text-xs text-neon mb-3">{tr("// 04 · エスカレーション", "// 04 · ESCALATIONS")}</p>
            <h1 className="page-title text-[36px] md:text-[52px] text-fg">{tr("エスカレーション", "Escalations")}</h1>
            <p className="text-dim mt-4">{tr("社員が CEO の判断を求めている案件", "Items where employees need a CEO decision")}</p>
            {urgentCount > 0 && (
              <p className="mt-4 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.08em] text-red-400">
                <AlertTriangle size={14} aria-hidden="true" />
                {tr(`緊急 ${urgentCount}件`, `${urgentCount} urgent`)}
              </p>
            )}
          </div>
          <div role="tablist" className="inline-flex p-1 gap-1 bg-panel border border-line rounded-[12px]">
            {(["all", "urgent", "normal"] as const).map(f => (
              <button
                key={f}
                role="tab"
                aria-selected={filter === f}
                onClick={() => setFilter(f)}
                className={`font-mono text-[11px] uppercase tracking-[0.08em] px-3 py-1.5 rounded-[8px] transition-colors ${
                  filter === f ? "bg-neon text-ink font-bold" : "text-dim hover:text-fg hover:bg-hover"
                }`}
              >
                {f === "all" ? tr("全て", "All") : f === "urgent" ? tr("🚨 緊急", "🚨 Urgent") : tr("通常", "Normal")}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* List (on mobile it gives way to the detail view once an item is selected) */}
        <div className={`w-full md:w-96 flex-shrink-0 md:border-r border-line overflow-auto p-4 space-y-3 ${selected ? "max-md:hidden" : ""}`}>
          {loading ? (
            <p role="status" className="label-mono text-xs text-dim p-2">{tr("読み込み中...", "Loading...")}</p>
          ) : failed ? (
            <p role="alert" className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{tr("エスカレーションを読み込めませんでした。", "Couldn't load escalations.")}</p>
          ) : filtered.length === 0 ? (
            <p className="text-dim text-sm p-2">{tr("エスカレーションはありません", "No escalations")}</p>
          ) : (
            filtered.map(item => (
              <button
                key={item.name}
                onClick={() => setSelected(item)}
                data-active={selected?.name === item.name ? "true" : undefined}
                className="card-glow w-full text-left bg-panel border border-line rounded-[14px] p-4"
              >
                <div className="flex items-center gap-2 mb-2">
                  <LevelChip level={item.level} />
                  <span className="font-mono text-[11px] text-dim ml-auto">
                    {new Date(item.createdAt).toLocaleDateString(locale)}
                  </span>
                </div>
                <p className="font-sans font-semibold text-fg text-sm truncate">{pick(item, "name")}</p>
                <p className="text-dim text-xs mt-1 line-clamp-2 leading-relaxed">{pick(item, "content")}</p>
              </button>
            ))
          )}
        </div>

        {/* Detail */}
        <div className={`flex-1 overflow-auto px-5 md:px-10 py-6 md:py-8 ${selected ? "" : "max-md:hidden"}`}>
          {selected ? (
            <div className="max-w-3xl">
              <button type="button" onClick={() => setSelected(null)} data-testid="mobile-back"
                className="md:hidden mb-4 inline-flex items-center gap-1.5 text-sm text-soft hover:text-neon transition-colors">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
                {tr("一覧に戻る", "Back to list")}
              </button>
              <div className="flex items-center gap-3 mb-5">
                <LevelChip level={selected.level} large />
                <span className="font-mono text-xs text-dim">
                  {new Date(selected.createdAt).toLocaleString(locale)}
                </span>
              </div>
              <h2 className="font-sans text-2xl md:text-3xl font-bold break-words tracking-[-0.03em] text-fg mb-6">{pick(selected, "name")}</h2>
              <div className="bg-panel border border-line rounded-[14px] p-6">
                <pre className="text-soft text-sm leading-relaxed whitespace-pre-wrap font-sans">{pick(selected, "content")}</pre>
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center gap-3">
              <Inbox size={32} className="text-dim" aria-hidden="true" />
              <p className="text-dim">{tr("エスカレーションを選択してください", "Select an escalation")}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
