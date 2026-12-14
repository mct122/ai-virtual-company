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

  useEffect(() => {
    fetch("/api/escalations").then(r => r.json()).then(data => {
      setItems(data);
      setLoading(false);
    });
  }, []);

  const filtered = filter === "all" ? items : items.filter(i => i.level === filter);
  const urgentCount = items.filter(i => i.level === "urgent").length;

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <header className="px-10 pt-10 pb-8 border-b border-line flex-shrink-0">
        <div className="max-w-6xl flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="label-mono text-xs text-neon mb-3">{tr("// 04 · エスカレーション", "// 04 · ESCALATIONS")}</p>
            <h1 className="page-title text-[52px] text-fg">{tr("エスカレーション", "Escalations")}</h1>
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

      <div className="flex flex-1 overflow-hidden">
        {/* List */}
        <div className="w-96 flex-shrink-0 border-r border-line overflow-auto p-4 space-y-3">
          {loading ? (
            <p className="label-mono text-xs text-dim p-2">{tr("読み込み中...", "Loading...")}</p>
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
        <div className="flex-1 overflow-auto px-10 py-8">
          {selected ? (
            <div className="max-w-3xl">
              <div className="flex items-center gap-3 mb-5">
                <LevelChip level={selected.level} large />
                <span className="font-mono text-xs text-dim">
                  {new Date(selected.createdAt).toLocaleString(locale)}
                </span>
              </div>
              <h2 className="font-sans text-3xl font-bold tracking-[-0.03em] text-fg mb-6">{pick(selected, "name")}</h2>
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
