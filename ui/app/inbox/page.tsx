"use client";
import { useEffect, useState } from "react";
import { Inbox, X } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { apiError } from "@/components/api-error";

type InboxItem = { name: string; name_en?: string; content: string; content_en?: string; type: string; createdAt: string };

const TYPE_COLORS: Record<string, string> = {
  urgent: "bg-neon text-ink border-neon",
  policy: "bg-transparent text-neon border-neon/60",
  task: "bg-raised text-soft border-line-strong",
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
  const [failed, setFailed] = useState(false);

  // New message form
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ type: "task", title: "", content: "" });
  const [submitting, setSubmitting] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [dispatchLog, setDispatchLog] = useState<string | null>(null);

  useEffect(() => {
    function load() {
      fetch("/api/inbox").then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then(data => {
        setItems(Array.isArray(data) ? data : []);
        setFailed(false);
        setLoading(false);
      }).catch(() => { setFailed(true); setLoading(false); });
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
      setDispatchLog(data.output || apiError(data, tr, tr("完了", "Done")));
      // Refresh the inbox after running
      const updated = await fetch("/api/inbox").then(r => r.json()).catch(() => null);
      if (Array.isArray(updated)) setItems(updated);
    } catch (e) {
      setDispatchLog(String(e));
    }
    setDispatching(false);
  }

  async function submit() {
    if (!form.content.trim()) return;
    setSubmitting(true);
    const res = await fetch("/api/inbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const updated = await fetch("/api/inbox").then(r => r.json()).catch(() => null);
    if (Array.isArray(updated)) setItems(updated);
    setSubmitting(false);
    // A refused write (read-only demo, validation error) keeps the draft so nothing typed is lost.
    if (!res.ok) return;
    setForm({ type: "task", title: "", content: "" });
    setShowForm(false);
  }

  const fieldCls = "w-full bg-ink text-fg text-sm rounded-[14px] px-3 py-2 border border-line placeholder:text-dim focus:outline-none focus:border-neon transition-colors";

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden">
      {/* List (on mobile it gives way to the detail view once an item is selected) */}
      <div className={`w-full md:w-80 flex-shrink-0 md:border-r border-line flex flex-col min-h-0 ${selected ? "max-md:hidden" : ""}`}>
        <div className="px-5 pt-6 pb-4 border-b border-line">
          <div className="flex items-start justify-between gap-2 mb-5">
            <h1 className="page-title text-[40px] font-bold tracking-tight text-fg">{tr("受信箱", "Inbox")}</h1>
            {!loading && (
              <span className="mt-1 bg-neon text-ink font-mono text-[11px] font-bold px-2 py-0.5 rounded-full">{items.length}</span>
            )}
          </div>
          <div className="flex gap-2 mb-4">
            <button
              onClick={runDispatch}
              disabled={dispatching}
              title={tr("社員にタスクを振り分けて実行", "Assign tasks to employees and run them")}
              className="flex-1 text-xs font-semibold border border-neon text-neon hover:bg-neon hover:text-ink disabled:opacity-50 px-3 py-2 rounded-[10px] transition-colors"
            >
              {dispatching ? tr("実行中…", "Running…") : tr("▶ 実行", "▶ Run")}
            </button>
            <button
              onClick={() => setShowForm(!showForm)}
              aria-expanded={showForm}
              className="flex-1 text-xs font-semibold bg-neon hover:bg-neon-hover text-ink px-3 py-2 rounded-[10px] transition-colors"
            >
              {tr("＋ 新規", "+ New")}
            </button>
          </div>
          {/* Filter tabs */}
          <div className="flex gap-1 p-1 bg-panel border border-line rounded-[12px]">
            {["all", "urgent", "policy", "task"].map(t => (
              <button
                key={t}
                onClick={() => setFilter(t)}
                aria-pressed={filter === t}
                className={`flex-1 text-xs px-2 py-1.5 rounded-[8px] transition-colors ${
                  filter === t ? "bg-neon text-ink font-semibold" : "text-dim hover:text-fg hover:bg-hover"
                }`}
              >
                {t === "all" ? tr("全て", "All") : TYPE_LABELS[t]}
              </button>
            ))}
          </div>
        </div>

        {/* New message form */}
        {showForm && (
          <div className="p-4 border-b border-line space-y-3 bg-panel">
            <select
              aria-label={tr("種類", "Type")}
              value={form.type}
              onChange={e => setForm(f => ({ ...f, type: e.target.value }))}
              className={fieldCls}
            >
              <option value="task">{TYPE_LABELS.task}</option>
              <option value="policy">{TYPE_LABELS.policy}</option>
              <option value="urgent">{TYPE_LABELS.urgent}</option>
            </select>
            <input
              aria-label={tr("タイトル（省略可）", "Title (optional)")}
              placeholder={tr("タイトル（省略可）", "Title (optional)")}
              value={form.title}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
              className={fieldCls}
            />
            <textarea
              aria-label={tr("内容", "Message")} data-testid="inbox-content"
              placeholder={tr("内容を入力...", "Write your message...")}
              value={form.content}
              onChange={e => setForm(f => ({ ...f, content: e.target.value }))}
              rows={4}
              className={`${fieldCls} leading-relaxed resize-none`}
            />
            <div className="flex gap-2">
              <button
                onClick={submit}
                disabled={submitting || !form.content.trim()}
                data-testid="inbox-submit"
                className="flex-1 bg-neon hover:bg-neon-hover disabled:opacity-50 text-ink text-sm font-semibold py-2 rounded-[10px] transition-colors"
              >
                {submitting ? tr("送信中...", "Sending...") : tr("送信", "Send")}
              </button>
              <button
                onClick={() => setShowForm(false)}
                className="text-dim hover:text-fg text-sm px-3 py-2 rounded-[10px] hover:bg-hover transition-colors"
              >
                {tr("キャンセル", "Cancel")}
              </button>
            </div>
          </div>
        )}

        {/* Dispatch log */}
        {dispatchLog && (
          <div className="mx-3 mt-3 bg-panel border border-line rounded-[14px] p-3">
            <div className="flex items-center justify-between mb-2">
              <p className="label-mono text-[11px] text-neon">{tr("実行ログ", "Run log")}</p>
              <button onClick={() => setDispatchLog(null)} className="text-dim hover:text-neon transition-colors" aria-label={tr("閉じる", "Close")}>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            <pre className="text-[11px] font-mono text-soft whitespace-pre-wrap max-h-40 overflow-auto">{dispatchLog}</pre>
          </div>
        )}

        {/* Items */}
        <div className="flex-1 overflow-auto p-3 space-y-2">
          {loading ? (
            <p role="status" className="label-mono text-[11px] text-dim p-2">{tr("読み込み中...", "Loading...")}</p>
          ) : failed && items.length === 0 ? (
            <p role="alert" className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{tr("受信箱を読み込めませんでした。自動で再試行します…", "Couldn't load the inbox. Retrying automatically…")}</p>
          ) : filtered.length === 0 ? (
            <p className="text-dim text-sm p-2">{tr("メッセージはありません", "No messages")}</p>
          ) : (
            filtered.map(item => (
              <button
                key={item.name}
                onClick={() => setSelected(item)}
                data-active={selected?.name === item.name ? "true" : undefined}
                className="w-full text-left px-4 py-3 bg-panel border border-line rounded-[14px] card-glow"
              >
                <div className="flex items-center gap-2 mb-1.5">
                  <span className={`font-mono text-[10px] uppercase tracking-[0.08em] px-2 py-0.5 rounded-full border ${TYPE_COLORS[item.type]}`}>
                    {TYPE_LABELS[item.type]}
                  </span>
                  <span className="font-mono text-[11px] text-dim ml-auto">
                    {new Date(item.createdAt).toLocaleDateString(locale)}
                  </span>
                </div>
                <p className="text-fg text-sm font-semibold truncate">{pick(item, "name")}</p>
                <p className="text-dim text-xs mt-0.5 line-clamp-1">{pick(item, "content")}</p>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Detail */}
      <div className={`flex-1 overflow-auto p-5 md:p-8 ${selected ? "" : "max-md:hidden"}`}>
        {selected ? (
          <div className="max-w-3xl">
            <button type="button" onClick={() => setSelected(null)} data-testid="mobile-back"
              className="md:hidden mb-4 inline-flex items-center gap-1.5 text-sm text-soft hover:text-neon transition-colors">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
              {tr("一覧に戻る", "Back to list")}
            </button>
            <div className="flex items-center gap-3 mb-5">
              <span className={`font-mono text-[11px] uppercase tracking-[0.08em] px-3 py-1 rounded-full border ${TYPE_COLORS[selected.type]}`}>
                {TYPE_LABELS[selected.type]}
              </span>
              <span className="font-mono text-[11px] text-dim">
                {new Date(selected.createdAt).toLocaleString(locale)}
              </span>
            </div>
            <h2 className="text-2xl md:text-[32px] font-bold tracking-tight leading-tight text-fg mb-6 break-words">{pick(selected, "name")}</h2>
            <div className="bg-panel border border-line rounded-[14px] p-6">
              <pre className="text-fg/90 text-sm leading-relaxed whitespace-pre-wrap font-sans">{pick(selected, "content")}</pre>
            </div>
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center">
            <Inbox className="w-12 h-12 text-neon mb-4" aria-hidden="true" />
            <p className="text-dim">{tr("メッセージを選択してください", "Select a message")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
