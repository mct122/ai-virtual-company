"use client";
import { useEffect, useState, useRef, useCallback } from "react";
import { ClipboardList, FileText, Inbox, MessageSquare, NotebookPen, Send, X } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { Avatar } from "@/components/avatar";
import { apiError } from "@/components/api-error";

type Task = { text: string; text_en?: string; done: boolean };
type FileItem = { name: string; content: string; content_en?: string; updatedAt: string };
type ChatMessage = { id: string; role: "ceo" | "agent"; agent?: string; department?: string; content: string; content_en?: string; mentions?: string[]; createdAt: string };
type AgentItem = { key: string; full_name: string; department: string; emoji: string };
type Project = {
  name: string;
  name_en?: string;
  brief: string;
  brief_en?: string;
  tasks: Task[];
  totalTasks: number;
  doneTasks: number;
  deliverables: FileItem[];
  docs: FileItem[];
};

const PROJECT_ICONS: Record<string, string> = {
  "maple-bakery": "🥐",
};
type Tab = "tasks" | "chat" | "deliverables" | "docs" | "workspace";
const POLL_MS = 3_000; // ポーリング間隔（ms）

// Segmented tab button (active = solid lime)
function segClass(active: boolean) {
  return `font-mono text-[11px] uppercase tracking-[0.08em] px-3 py-1.5 rounded-[8px] transition-colors flex items-center gap-1.5 ${
    active ? "bg-neon text-ink font-semibold" : "text-dim hover:text-fg hover:bg-hover"
  }`;
}

function MarkdownPreview({ content }: { content: string }) {
  return (
    <div className="text-sm text-soft leading-relaxed space-y-1 font-mono">
      {content.split("\n").map((line, i) => {
        if (/^### /.test(line)) return <p key={i} className="text-neon font-bold mt-4">{line.replace(/^### /, "")}</p>;
        if (/^## /.test(line)) return <p key={i} className="text-fg font-bold text-base mt-5">{line.replace(/^## /, "")}</p>;
        if (/^# /.test(line)) return <p key={i} className="text-fg font-bold text-lg mt-4">{line.replace(/^# /, "")}</p>;
        if (/^- \[x\]/.test(line)) return <p key={i} className="text-dim line-through">{line.replace(/^- \[x\] /, "✓ ")}</p>;
        if (/^- \[ \]/.test(line)) return <p key={i} className="text-soft">{line.replace(/^- \[ \] /, "○ ")}</p>;
        if (/^- /.test(line)) return <p key={i} className="text-soft">{line.replace(/^- /, "• ")}</p>;
        if (/^\|/.test(line)) return <p key={i} className="text-dim text-xs">{line}</p>;
        if (line.trim() === "") return <div key={i} className="h-2" />;
        return <p key={i} className="text-soft">{line}</p>;
      })}
    </div>
  );
}

function MentionInput({ value, onChange, onSubmit, agents, placeholder }: {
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

function ChatPanel({ projectName }: { projectName: string }) {
  const { tr, pick, dept, locale } = useLang();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [agents, setAgents] = useState<AgentItem[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    fetch(`/api/projects/${encodeURIComponent(projectName)}/chat`).then(r => r.json()).then(m => { if (Array.isArray(m)) setMessages(m); }).catch(() => { /* next poll retries */ });
  }, [projectName]);

  useEffect(() => { load(); const t = setInterval(load, POLL_MS); return () => clearInterval(t); }, [load]);
  useEffect(() => { fetch("/api/roster").then(r => r.json()).then(a => { if (Array.isArray(a)) setAgents(a); }).catch(() => {}); }, []);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  async function send(mentions: string[]) {
    if (!input.trim() || sending) return;
    setSending(true);
    const res = await fetch(`/api/projects/${encodeURIComponent(projectName)}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: input.trim(), mentions }),
    }).catch(() => null);
    // Keep the draft when the message was not accepted (e.g. the read-only demo).
    if (res?.ok) setInput("");
    setSending(false); load();
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-auto px-3 md:px-6 py-4 space-y-1">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <MessageSquare size={32} className="text-dim mb-3" aria-hidden="true" />
            <p className="text-soft text-sm">{tr("プロジェクトへの指示を入力してください", "Enter instructions for the project")}</p>
            <p className="text-dim text-xs mt-1">{tr("@名前 でメンション、@all で全員に通知 / 社員が返信します", "@name to mention, @all to notify everyone / employees will reply")}</p>
          </div>
        ) : messages.map(msg => (
          <div key={msg.id} className={`flex items-start gap-3 py-3 pr-2 border-l-2 pl-4 ${
            msg.role === "ceo" ? "border-neon" : "border-transparent"
          }`}>
            <Avatar name={msg.role === "ceo" ? "CEO" : msg.agent} highlight={msg.role === "ceo"} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="font-sans font-semibold text-sm text-fg">{msg.role === "ceo" ? "CEO" : msg.agent}</span>
                {msg.role === "agent" && (
                  <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim">
                    {tr("（", " (")}{dept(msg.department)}{tr("）", ")")}
                  </span>
                )}
                <span className="font-mono text-[11px] text-dim ml-auto">
                  {new Date(msg.createdAt).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
              {msg.mentions && msg.mentions.length > 0 && (
                <p className="font-mono text-xs text-neon mt-0.5">
                  {msg.mentions.map(m => `@${m}`).join(" ")}
                </p>
              )}
              <p className="text-sm text-soft leading-relaxed whitespace-pre-wrap mt-0.5">{pick(msg, "content")}</p>
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-line px-3 md:px-6 py-3 md:py-4">
        <div className="flex gap-2 items-end">
          <MentionInput value={input} onChange={setInput} onSubmit={send} agents={agents}
            placeholder={tr("@名前 でメンション、@all で全員 / Enter で送信", "@name to mention, @all for everyone / Enter to send")} />
          <button onClick={() => send([...[...input.matchAll(/@(\S+)/g)].map(m => m[1])])}
            disabled={sending || !input.trim()}
            className="bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink px-4 py-2.5 rounded-[14px] text-sm font-semibold transition-colors flex-shrink-0 flex items-center gap-1.5">
            <Send size={14} aria-hidden="true" />
            {sending ? "…" : tr("送信", "Send")}
          </button>
        </div>
      </div>
    </div>
  );
}

function WorkspacePanel({ projectName }: { projectName: string }) {
  const { tr } = useLang();
  const [workspace, setWorkspace] = useState<Record<string, string>>({});
  const [input, setInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/workspace").then(r => r.json()).then(w => { if (w && typeof w === "object" && !Array.isArray(w)) setWorkspace(w); }).catch(() => {});
  }, [projectName]);

  const current = workspace[projectName] ?? "";

  async function save() {
    if (!input.trim()) return;
    setSaving(true); setError("");
    const res = await fetch("/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: projectName, externalPath: input.trim() }),
    });
    const data = await res.json();
    if (data.ok) {
      setWorkspace(prev => ({ ...prev, [projectName]: data.externalPath }));
      setInput("");
    } else {
      setError(apiError(data, tr, tr("エラーが発生しました", "Something went wrong")));
    }
    setSaving(false);
  }

  async function remove() {
    const res = await fetch(`/api/workspace?projectId=${encodeURIComponent(projectName)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      // Don't pretend it was removed (e.g. refused by the read-only demo).
      const data = await res?.json().catch(() => null);
      setError(apiError(data, tr, tr("解除できませんでした", "Could not remove")));
      return;
    }
    setWorkspace(prev => { const n = { ...prev }; delete n[projectName]; return n; });
  }

  return (
    <div className="p-4 md:p-6 overflow-auto h-full max-w-3xl">
      <h3 className="font-sans text-fg font-semibold text-lg mb-1">{tr("外部ワークスペース", "External workspace")}</h3>
      <p className="text-dim text-sm mb-5">{tr("ローカルのプロジェクトフォルダを登録すると、エージェントがファイル一覧を参照できます。", "Register a local project folder so agents can see its file list.")}</p>

      {current ? (
        <div className="bg-panel border border-neon rounded-[14px] p-4 mb-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="label-mono text-[11px] text-dim mb-1">{tr("登録済みパス", "Registered path")}</p>
              <p className="text-neon text-sm font-mono break-all">{current}</p>
            </div>
            <button onClick={remove} className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim hover:text-red-400 flex-shrink-0 mt-1 transition-colors">
              {tr("解除", "Remove")}
            </button>
          </div>
        </div>
      ) : (
        <p className="label-mono text-xs text-dim mb-4">{tr("未登録", "Not registered")}</p>
      )}

      <div className="flex gap-2">
        <input
          value={input}
          onChange={e => { setInput(e.target.value); setError(""); }}
          onKeyDown={e => e.key === "Enter" && save()}
          placeholder="/path/to/your/project"
          aria-label={tr("ワークスペースのパス", "Workspace path")}
          className="flex-1 bg-panel border border-line text-fg text-sm rounded-[14px] px-4 py-2.5 placeholder:text-dim focus:outline-none focus-visible:outline-2 focus-visible:outline-neon focus:border-neon font-mono transition-colors"
        />
        <button
          onClick={save}
          disabled={saving || !input.trim()}
          className="bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink px-4 py-2.5 rounded-[14px] text-sm font-semibold transition-colors flex-shrink-0"
        >
          {saving ? "…" : current ? tr("更新", "Update") : tr("登録", "Register")}
        </button>
      </div>
      {error && <p className="text-red-400 text-xs mt-2">{error}</p>}
    </div>
  );
}

export default function ProjectsPage() {
  const { tr, pick, locale } = useLang();
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>("tasks");
  const [selectedFile, setSelectedFile] = useState<FileItem | null>(null);

  useEffect(() => {
    function load() {
      fetch("/api/projects").then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((raw: unknown) => {
        const data: Project[] = Array.isArray(raw) ? raw : [];
        setProjects(data);
        setFailed(false);
        setLoading(false);
        // 選択中プロジェクトを最新データで同期（ポーリング時のリセット防止）
        setSelected(prev => prev ? (data.find(p => p.name === prev.name) ?? prev) : null);
      }).catch(() => { setFailed(true); setLoading(false); });
    }
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, []);

  function selectProject(proj: Project) {
    setSelected(proj);
    setTab("tasks");
    setSelectedFile(null);
  }

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "tasks",       label: tr("タスク", "Tasks"), count: selected?.totalTasks },
    { key: "chat",        label: tr("チャット", "Chat") },
    { key: "deliverables",label: tr("成果物", "Deliverables"), count: selected?.deliverables.length },
    { key: "docs",        label: tr("ドキュメント", "Docs"), count: selected?.docs.length },
    { key: "workspace",   label: tr("パス", "Path") },
  ];

  const selectedPct = selected && selected.totalTasks > 0 ? Math.round(selected.doneTasks / selected.totalTasks * 100) : 0;

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      <header className={`px-5 md:px-10 pt-6 md:pt-10 pb-6 md:pb-8 border-b border-line flex-shrink-0 ${selected ? "max-md:hidden" : ""}`}>
        <p className="label-mono text-xs text-neon mb-3">{tr("// 02 · プロジェクト", "// 02 · PROJECTS")}</p>
        <h1 className="page-title text-[36px] md:text-[52px] text-fg">{tr("プロジェクト", "Projects")}</h1>
        <p className="text-dim mt-4">{tr(`${projects.length}件`, `${projects.length} ${projects.length === 1 ? "project" : "projects"}`)}</p>
      </header>

      <div className="flex flex-1 min-h-0 overflow-hidden">
      {/* Project list (on mobile it gives way to the detail view once a project is picked) */}
      <div className={`w-full md:w-72 flex-shrink-0 md:border-r border-line overflow-auto p-4 space-y-3 ${selected ? "max-md:hidden" : ""}`}>
          {loading ? (
            <p role="status" className="label-mono text-xs text-dim p-2">{tr("読み込み中...", "Loading...")}</p>
          ) : failed && projects.length === 0 ? (
            <p role="alert" className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{tr("プロジェクトを読み込めませんでした。自動で再試行します…", "Couldn't load projects. Retrying automatically…")}</p>
          ) : projects.length === 0 ? (
            <p className="text-dim text-sm p-2">{tr("プロジェクトはまだありません", "No projects yet")}</p>
          ) : (
            projects.map(proj => {
              const pct = proj.totalTasks > 0 ? Math.round((proj.doneTasks / proj.totalTasks) * 100) : 0;
              return (
                <button
                  key={proj.name}
                  onClick={() => selectProject(proj)}
                  data-active={selected?.name === proj.name ? "true" : undefined}
                  className="card-glow w-full text-left bg-panel border border-line rounded-[14px] p-4"
                >
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true">{PROJECT_ICONS[proj.name] || "📁"}</span>
                    <span className="font-sans text-fg text-sm font-semibold truncate">{pick(proj, "name")}</span>
                    {proj.deliverables.length > 0 && (
                      <span className="ml-auto bg-neon text-ink font-mono text-[10px] font-bold px-1.5 rounded">
                        {proj.deliverables.length}
                      </span>
                    )}
                  </div>
                  {proj.totalTasks > 0 && (
                    <div>
                      <div className="h-1 bg-line rounded-full overflow-hidden mt-3">
                        <div className="h-full rounded-full bg-neon" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim mt-1.5">{tr(`${proj.doneTasks}/${proj.totalTasks} 完了`, `${proj.doneTasks}/${proj.totalTasks} done`)}</p>
                    </div>
                  )}
                </button>
              );
            })
          )}
      </div>

      {/* Detail */}
      {selected ? (
        <div className="flex flex-1 min-w-0 overflow-hidden relative">
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-4 md:px-6 py-4 md:py-5 border-b border-line flex-shrink-0">
              <button type="button" onClick={() => setSelected(null)} data-testid="mobile-back"
                className="md:hidden mb-3 inline-flex items-center gap-1.5 text-sm text-soft hover:text-neon transition-colors">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
                {tr("プロジェクト一覧に戻る", "Back to projects")}
              </button>
              <div className="flex items-center gap-3">
                <span className="text-2xl" aria-hidden="true">{PROJECT_ICONS[selected.name] || "📁"}</span>
                <div className="min-w-0">
                  <h2 className="font-sans text-2xl font-bold tracking-[-0.03em] text-fg">{pick(selected, "name")}</h2>
                  {selected.brief && <p className="text-dim text-sm">{pick(selected, "brief")}</p>}
                </div>
              </div>
              {selected.totalTasks > 0 && (
                <div className="mt-4 max-w-2xl">
                  <div className="flex justify-between font-mono text-[11px] uppercase tracking-[0.08em] text-dim mb-1.5">
                    <span>{tr("進捗", "Progress")}</span>
                    <span className="text-neon">{selected.doneTasks}/{selected.totalTasks}</span>
                  </div>
                  <div className="h-1.5 bg-line rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full bg-neon"
                      style={{ width: `${selectedPct}%` }}
                    />
                  </div>
                </div>
              )}
              <div role="tablist" className="inline-flex max-w-full overflow-x-auto p-1 gap-1 mt-5 bg-panel border border-line rounded-[12px]">
                {tabs.map(t => (
                  <button
                    key={t.key}
                    role="tab"
                    aria-selected={tab === t.key}
                    onClick={() => { setTab(t.key); setSelectedFile(null); }}
                    className={segClass(tab === t.key)}
                  >
                    {t.label}
                    {t.count !== undefined && t.count > 0 && (
                      <span className={`text-[10px] px-1.5 rounded ${tab === t.key ? "bg-ink text-neon" : "bg-raised text-dim"}`}>
                        {t.count}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Tab content */}
            <div className={`flex-1 overflow-hidden ${tab === "chat" ? "" : "overflow-auto"}`}>
              {tab === "tasks" && (
                <div className="p-6 overflow-auto h-full">
                  <div className="space-y-2 max-w-2xl">
                    {selected.tasks.length === 0 ? (
                      <p className="text-dim text-sm">{tr("tasks.md が見つかりません", "tasks.md not found")}</p>
                    ) : selected.tasks.map((task, i) => (
                      <div key={i} className="card-glow flex items-start gap-3 rounded-[14px] px-4 py-3 border border-line bg-panel">
                        <span className={`font-mono text-[10px] uppercase tracking-[0.08em] rounded border px-1.5 py-px flex-shrink-0 mt-0.5 ${
                          task.done ? "bg-neon text-ink border-neon font-bold" : "border-line text-dim"
                        }`}>
                          {task.done ? tr("完了", "Done") : tr("未着手", "Pending")}
                        </span>
                        <span className={`text-sm ${task.done ? "text-dim line-through" : "text-fg"}`}>
                          {pick(task, "text")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tab === "chat" && <ChatPanel projectName={selected.name} />}

              {tab === "workspace" && <WorkspacePanel projectName={selected.name} />}

              {tab === "deliverables" && (
                <div className="p-6 overflow-auto h-full">
                  {selected.deliverables.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-64">
                      <Inbox size={32} className="text-dim mb-3" aria-hidden="true" />
                      <p className="text-soft">{tr("成果物はまだありません", "No deliverables yet")}</p>
                      <p className="text-dim text-sm mt-1">{tr("社員がタスクを実行すると deliverables/ に追加されます", "They appear in deliverables/ as employees complete tasks")}</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {selected.deliverables.map(f => (
                        <button
                          key={f.name}
                          onClick={() => setSelectedFile(selectedFile?.name === f.name ? null : f)}
                          data-active={selectedFile?.name === f.name ? "true" : undefined}
                          className="group card-glow text-left rounded-[14px] border border-line bg-panel p-4"
                        >
                          <div className="flex items-center gap-2 mb-2">
                            {f.name.endsWith(".md")
                              ? <FileText size={16} className="text-dim group-hover:text-neon shrink-0" aria-hidden="true" />
                              : <NotebookPen size={16} className="text-dim group-hover:text-neon shrink-0" aria-hidden="true" />}
                            <span className="font-sans text-fg text-sm font-semibold truncate">{f.name}</span>
                          </div>
                          <p className="text-dim text-xs line-clamp-2 leading-relaxed">{pick(f, "content").replace(/^#+\s*/gm, "").slice(0, 100)}</p>
                          <p className="font-mono text-[11px] text-dim mt-2">{new Date(f.updatedAt).toLocaleDateString(locale)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === "docs" && (
                <div className="p-6 overflow-auto h-full">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {selected.docs.length === 0 ? (
                      <p className="text-dim text-sm col-span-2">{tr("ドキュメントが見つかりません", "No documents found")}</p>
                    ) : selected.docs.map(f => (
                      <button
                        key={f.name}
                        onClick={() => setSelectedFile(selectedFile?.name === f.name ? null : f)}
                        data-active={selectedFile?.name === f.name ? "true" : undefined}
                        className="group card-glow text-left rounded-[14px] border border-line bg-panel p-4"
                      >
                        <div className="flex items-center gap-2 mb-2">
                          <ClipboardList size={16} className="text-dim group-hover:text-neon shrink-0" aria-hidden="true" />
                          <span className="font-sans text-fg text-sm font-semibold">{f.name}</span>
                        </div>
                        <p className="text-dim text-xs line-clamp-2 leading-relaxed">{pick(f, "content").replace(/^#+\s*/gm, "").slice(0, 80)}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* File preview panel */}
          {selectedFile && tab !== "chat" && (
            <div className="w-96 flex-shrink-0 border-l border-line bg-panel flex flex-col max-md:absolute max-md:inset-0 max-md:w-full max-md:z-20 max-md:border-l-0">
              <div className="px-4 py-3 border-b border-line flex items-center justify-between flex-shrink-0">
                <p className="font-mono text-xs text-fg truncate">{selectedFile.name}</p>
                <button onClick={() => setSelectedFile(null)} className="text-dim hover:text-neon ml-2 transition-colors" aria-label={tr("閉じる", "Close")}>
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 overflow-auto p-4">
                <MarkdownPreview content={pick(selectedFile, "content")} />
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center max-md:hidden">
          <p className="text-dim">{tr("プロジェクトを選択してください", "Select a project")}</p>
        </div>
      )}
      </div>
    </div>
  );
}
