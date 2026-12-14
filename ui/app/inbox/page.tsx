"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";

type InboxItem = { name: string; name_en?: string; content: string; content_en?: string; type: string; createdAt: string };

const TYPE_COLORS: Record<string, string> = {
  urgent: "bg-red-900/50 text-red-400 border-red-800/50",
  policy: "bg-neon/10 text-neon border-blue-800/50",
  task: "bg-neutral-800 text-neutral-400 border-neutral-700",
};

export default function InboxPage() {
  const { tr, pick, locale } = useLang();
  const TYPE_LABELS: Record<string, string> = {
    urgent: tr("緊急", "Urgent"),
    policy: tr("方針", "Policy"),
    task: tr("タスク", "Task"),
  };
  const [items, setItems] = useState<InboxItem[]>([]);
  const [selected, setSelected] = useState<InboxItem | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);

  // New message form
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ type: "task", title: "", content: "" });
  const [submitting, setSubmitting] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [dispatchLog, setDispatchLog] = useState<string | null>(null);

  useEffect(() => {
    function load() {
      fetch("/api/inbox").then(r => r.json()).then(data => {
        setItems(data);
        setLoading(false);
      });
    }
    load();
    const t = setInterval(load, 5_000);
    return () => clearInterval(t);
  }, []);

  const filtered = filter === "all" ? items : items.filter(i => i.type === filter);

  async function runDispatch() {
    setDispatching(true);
    setDispatchLog(null);
    try {
      const res = await fetch("/api/dispatch", { method: "POST" });
      const data = await res.json();
      setDispatchLog(data.output || data.error || tr("完了", "Done"));
      // 実行後に受信箱を更新
      const updated = await fetch("/api/inbox").then(r => r.json());
      setItems(updated);
    } catch (e) {
      setDispatchLog(String(e));
    }
    setDispatching(false);
  }

  async function submit() {
    if (!form.content.trim()) return;
    setSubmitting(true);
    await fetch("/api/inbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const updated = await fetch("/api/inbox").then(r => r.json());
    setItems(updated);
    setForm({ type: "task", title: "", content: "" });
    setShowForm(false);
    setSubmitting(false);
  }

  return (
    <div className="flex h-screen overflow-hidden">
      {/* List */}
      <div className="w-80 flex-shrink-0 border-r border-neutral-800 flex flex-col">
        <div className="p-5 border-b border-neutral-800">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold text-white">{tr("受信箱", "Inbox")}</h2>
            <div className="flex gap-2">
              <button
                onClick={runDispatch}
                disabled={dispatching}
                title={tr("社員にタスクを振り分けて実行", "Assign tasks to employees and run them")}
                className="text-xs bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white px-3 py-1.5 rounded-lg transition-colors"
              >
                {dispatching ? tr("実行中…", "Running…") : tr("▶ 実行", "▶ Run")}
              </button>
              <button
                onClick={() => setShowForm(!showForm)}
                className="text-xs bg-neon hover:bg-neon-hover text-ink px-3 py-1.5 rounded-lg transition-colors"
              >
                {tr("＋ 新規", "+ New")}
              </button>
            </div>
          </div>
          {/* Filter tabs */}
          <div className="flex gap-1">
            {["all", "urgent", "policy", "task"].map(t => (
              <button
                key={t}
                onClick={() => setFilter(t)}
                className={`text-xs px-2.5 py-1 rounded-md transition-colors ${
                  filter === t ? "bg-neon text-ink" : "text-neutral-500 hover:text-white hover:bg-neutral-800"
                }`}
              >
                {t === "all" ? tr("全て", "All") : TYPE_LABELS[t]}
              </button>
            ))}
          </div>
        </div>

        {/* New message form */}
        {showForm && (
          <div className="p-4 border-b border-neutral-800 space-y-3 bg-neutral-900/50">
            <select
              value={form.type}
              onChange={e => setForm(f => ({ ...f, type: e.target.value }))}
              className="w-full bg-neutral-800 text-white text-sm rounded-lg px-3 py-2 border border-neutral-700"
            >
              <option value="task">{TYPE_LABELS.task}</option>
              <option value="policy">{TYPE_LABELS.policy}</option>
              <option value="urgent">{TYPE_LABELS.urgent}</option>
            </select>
            <input
              placeholder={tr("タイトル（省略可）", "Title (optional)")}
              value={form.title}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
              className="w-full bg-neutral-800 text-white text-sm rounded-lg px-3 py-2 border border-neutral-700 placeholder-neutral-600"
            />
            <textarea
              placeholder={tr("内容を入力...", "Write your message...")}
              value={form.content}
              onChange={e => setForm(f => ({ ...f, content: e.target.value }))}
              rows={4}
              className="w-full bg-neutral-800 text-white text-sm rounded-lg px-3 py-2 border border-neutral-700 placeholder-neutral-600 resize-none"
            />
            <div className="flex gap-2">
              <button
                onClick={submit}
                disabled={submitting}
                className="flex-1 bg-neon hover:bg-neon-hover disabled:opacity-50 text-ink text-sm py-1.5 rounded-lg transition-colors"
              >
                {submitting ? tr("送信中...", "Sending...") : tr("送信", "Send")}
              </button>
              <button
                onClick={() => setShowForm(false)}
                className="text-neutral-500 text-sm px-3 py-1.5 rounded-lg hover:bg-neutral-800 transition-colors"
              >
                {tr("キャンセル", "Cancel")}
              </button>
            </div>
          </div>
        )}

        {/* Dispatch log */}
        {dispatchLog && (
          <div className="mx-3 mb-3 bg-neutral-950 border border-emerald-900/50 rounded-lg p-3">
            <div className="flex items-center justify-between mb-1">
              <p className="text-xs text-emerald-400 font-semibold">{tr("実行ログ", "Run log")}</p>
              <button onClick={() => setDispatchLog(null)} className="text-neutral-600 hover:text-neutral-400 text-xs" aria-label={tr("閉じる", "Close")}>✕</button>
            </div>
            <pre className="text-xs text-neutral-400 whitespace-pre-wrap max-h-40 overflow-auto">{dispatchLog}</pre>
          </div>
        )}

        {/* Items */}
        <div className="flex-1 overflow-auto">
          {loading ? (
            <p className="text-neutral-600 text-sm p-5">{tr("読み込み中...", "Loading...")}</p>
          ) : filtered.length === 0 ? (
            <p className="text-neutral-600 text-sm p-5">{tr("メッセージはありません", "No messages")}</p>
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
                  <span className={`text-xs px-2 py-0.5 rounded-full border ${TYPE_COLORS[item.type]}`}>
                    {TYPE_LABELS[item.type]}
                  </span>
                  <span className="text-neutral-600 text-xs ml-auto">
                    {new Date(item.createdAt).toLocaleDateString(locale)}
                  </span>
                </div>
                <p className="text-white text-sm font-medium truncate">{pick(item, "name")}</p>
                <p className="text-neutral-500 text-xs mt-0.5 line-clamp-1">{pick(item, "content")}</p>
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
              <span className={`text-sm px-3 py-1 rounded-full border ${TYPE_COLORS[selected.type]}`}>
                {TYPE_LABELS[selected.type]}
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
            <p className="text-neutral-600">{tr("メッセージを選択してください", "Select a message")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
