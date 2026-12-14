"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";

type Escalation = { name: string; content: string; level: "urgent" | "normal"; createdAt: string };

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
    <div className="flex h-screen overflow-hidden">
      {/* List */}
      <div className="w-80 flex-shrink-0 border-r border-neutral-800 flex flex-col">
        <div className="p-5 border-b border-neutral-800">
          <h2 className="text-lg font-bold text-white mb-1">{tr("エスカレーション", "Escalations")}</h2>
          {urgentCount > 0 && (
            <p className="text-red-400 text-xs mb-3">🚨 {tr(`緊急 ${urgentCount}件`, `${urgentCount} urgent`)}</p>
          )}
          <div className="flex gap-1">
            {(["all", "urgent", "normal"] as const).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`text-xs px-2.5 py-1 rounded-md transition-colors ${
                  filter === f ? "bg-neon text-ink" : "text-neutral-500 hover:text-white hover:bg-neutral-800"
                }`}
              >
                {f === "all" ? tr("全て", "All") : f === "urgent" ? tr("🚨 緊急", "🚨 Urgent") : tr("通常", "Normal")}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          {loading ? (
            <p className="text-neutral-600 text-sm p-5">{tr("読み込み中...", "Loading...")}</p>
          ) : filtered.length === 0 ? (
            <p className="text-neutral-600 text-sm p-5">{tr("エスカレーションはありません", "No escalations")}</p>
          ) : (
            filtered.map(item => (
              <button
                key={item.name}
                onClick={() => setSelected(item)}
                className={`w-full text-left px-4 py-3.5 border-b border-neutral-800/50 hover:bg-neutral-800/40 transition-colors ${
                  selected?.name === item.name ? "bg-neutral-800/60" : ""
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <span className={`text-xs px-2 py-0.5 rounded-full border ${
                    item.level === "urgent"
                      ? "bg-red-900/50 text-red-400 border-red-800/50"
                      : "bg-neutral-800 text-neutral-400 border-neutral-700"
                  }`}>
                    {item.level === "urgent" ? tr("🚨 緊急", "🚨 Urgent") : tr("通常", "Normal")}
                  </span>
                  <span className="text-neutral-600 text-xs ml-auto">
                    {new Date(item.createdAt).toLocaleDateString(locale)}
                  </span>
                </div>
                <p className="text-white text-sm font-medium truncate">{pick(item, "name")}</p>
                <p className="text-neutral-500 text-xs mt-0.5 line-clamp-2">{pick(item, "content")}</p>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Detail */}
      <div className="flex-1 overflow-auto p-8">
        {selected ? (
          <div>
            <div className="flex items-center gap-3 mb-6">
              <span className={`text-sm px-3 py-1 rounded-full border ${
                selected.level === "urgent"
                  ? "bg-red-900/50 text-red-400 border-red-800/50"
                  : "bg-neutral-800 text-neutral-400 border-neutral-700"
              }`}>
                {selected.level === "urgent" ? tr("🚨 緊急", "🚨 Urgent") : tr("通常", "Normal")}
              </span>
              <span className="text-neutral-500 text-sm">
                {new Date(selected.createdAt).toLocaleString(locale)}
              </span>
            </div>
            <h2 className="text-xl font-bold text-white mb-4">{pick(selected, "name")}</h2>
            <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-6">
              <pre className="text-neutral-300 text-sm leading-relaxed whitespace-pre-wrap font-sans">{pick(selected, "content")}</pre>
            </div>
          </div>
        ) : (
          <div className="h-full flex items-center justify-center">
            <p className="text-neutral-600">{tr("エスカレーションを選択してください", "Select an escalation")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
