"use client";
import { useEffect, useState, useRef, useCallback } from "react";
import { useLang } from "@/lib/i18n";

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

function progressColor(pct: number) {
  if (pct === 100) return "bg-green-500";
  if (pct >= 50) return "bg-neon";
  return "bg-neutral-600";
}

function MarkdownPreview({ content }: { content: string }) {
  return (
    <div className="text-sm text-neutral-300 leading-relaxed space-y-1 font-mono">
      {content.split("\n").map((line, i) => {
        if (/^### /.test(line)) return <p key={i} className="text-neon font-bold mt-4">{line.replace(/^### /, "")}</p>;
        if (/^## /.test(line)) return <p key={i} className="text-white font-bold text-base mt-5">{line.replace(/^## /, "")}</p>;
        if (/^# /.test(line)) return <p key={i} className="text-white font-bold text-lg mt-4">{line.replace(/^# /, "")}</p>;
        if (/^- \[x\]/.test(line)) return <p key={i} className="text-green-500 line-through">{line.replace(/^- \[x\] /, "✓ ")}</p>;
        if (/^- \[ \]/.test(line)) return <p key={i} className="text-neutral-400">{line.replace(/^- \[ \] /, "○ ")}</p>;
        if (/^- /.test(line)) return <p key={i} className="text-neutral-300">{line.replace(/^- /, "• ")}</p>;
        if (/^\|/.test(line)) return <p key={i} className="text-neutral-500 text-xs">{line}</p>;
        if (line.trim() === "") return <div key={i} className="h-2" />;
        return <p key={i} className="text-neutral-300">{line}</p>;
      })}
    </div>
  );
}

const DEPT_COLORS: Record<string, string> = {
  秘書: "text-neon", PM: "text-neon", 開発: "text-cyan-400",
  インフラ: "text-orange-400", リサーチ: "text-green-400", マーケ: "text-pink-400",
  データ分析: "text-yellow-400", 経理: "text-emerald-400", 法務: "text-red-400",
  個人サポート: "text-teal-400", QA: "text-neon",
};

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
        <div className="absolute bottom-full left-0 mb-2 w-52 bg-neutral-800 border border-neutral-700 rounded-xl shadow-xl overflow-hidden z-10">
          {suggestions.map((s, i) => (
            <button key={s.key} onMouseDown={e => { e.preventDefault(); insertMention(s); }}
              className={`w-full text-left flex items-center gap-2 px-3 py-2 text-sm ${i === sugIdx ? "bg-neon text-ink" : "text-neutral-200 hover:bg-neutral-700"}`}>
              <span>{s.emoji}</span>
              <span className="font-medium">{s.key === "all" ? tr("all（全員）", "all (everyone)") : pick(s, "full_name")}</span>
              {s.department && <span className="text-xs opacity-60 ml-auto">{dept(s.department)}</span>}
            </button>
          ))}
        </div>
      )}
      <textarea ref={ref} value={value} onChange={handleChange} onKeyDown={handleKey}
        placeholder={placeholder} rows={2}
        className="w-full bg-neutral-800 border border-neutral-700 text-white text-sm rounded-xl px-4 py-2.5 placeholder-neutral-600 focus:outline-none focus:border-neon resize-none"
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
    fetch(`/api/projects/${encodeURIComponent(projectName)}/chat`).then(r => r.json()).then(setMessages);
  }, [projectName]);

  useEffect(() => { load(); const t = setInterval(load, POLL_MS); return () => clearInterval(t); }, [load]);
  useEffect(() => { fetch("/api/roster").then(r => r.json()).then(setAgents); }, []);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  async function send(mentions: string[]) {
    if (!input.trim() || sending) return;
    setSending(true);
    await fetch(`/api/projects/${encodeURIComponent(projectName)}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: input.trim(), mentions }),
    });
    setInput(""); setSending(false); load();
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-auto p-4 space-y-4">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <p className="text-4xl mb-3">💬</p>
            <p className="text-neutral-500 text-sm">{tr("プロジェクトへの指示を入力してください", "Enter instructions for the project")}</p>
            <p className="text-neutral-700 text-xs mt-1">{tr("@名前 でメンション、@all で全員に通知 / 社員が返信します", "@name to mention, @all to notify everyone / employees will reply")}</p>
          </div>
        ) : messages.map(msg => (
          <div key={msg.id} className={`flex flex-col gap-1 ${msg.role === "ceo" ? "items-end" : "items-start"}`}>
            {msg.role === "agent" && (
              <p className={`text-xs font-medium ml-1 ${DEPT_COLORS[msg.department || ""] || "text-neutral-400"}`}>
                {msg.agent}{tr("（", " (")}{dept(msg.department)}{tr("）", ")")}
              </p>
            )}
            <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${
              msg.role === "ceo" ? "bg-neon text-ink rounded-tr-sm" : "bg-neutral-800 text-neutral-200 rounded-tl-sm"
            }`}>
              {msg.mentions && msg.mentions.length > 0 && (
                <p className="text-xs opacity-70 mb-1">
                  {msg.mentions.map(m => `@${m}`).join(" ")}
                </p>
              )}
              <p className="text-sm leading-relaxed whitespace-pre-wrap">{pick(msg, "content")}</p>
            </div>
            <p className="text-neutral-700 text-xs px-1">
              {msg.role === "ceo" ? "CEO" : msg.agent} · {new Date(msg.createdAt).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
            </p>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-neutral-800 p-4">
        <div className="flex gap-2 items-end">
          <MentionInput value={input} onChange={setInput} onSubmit={send} agents={agents}
            placeholder={tr("@名前 でメンション、@all で全員 / Enter で送信", "@name to mention, @all for everyone / Enter to send")} />
          <button onClick={() => send([...[...input.matchAll(/@(\S+)/g)].map(m => m[1])])}
            disabled={sending || !input.trim()}
            className="bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink px-4 py-2.5 rounded-xl text-sm font-medium transition-colors flex-shrink-0">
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
    fetch("/api/workspace").then(r => r.json()).then(setWorkspace);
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
      setError(data.error ?? tr("エラーが発生しました", "Something went wrong"));
    }
    setSaving(false);
  }

  async function remove() {
    await fetch(`/api/workspace?projectId=${encodeURIComponent(projectName)}`, { method: "DELETE" });
    setWorkspace(prev => { const n = { ...prev }; delete n[projectName]; return n; });
  }

  return (
    <div className="p-6 overflow-auto h-full">
      <h3 className="text-white font-semibold mb-1">{tr("外部ワークスペース", "External workspace")}</h3>
      <p className="text-neutral-500 text-xs mb-4">{tr("ローカルのプロジェクトフォルダを登録すると、エージェントがファイル一覧を参照できます。", "Register a local project folder so agents can see its file list.")}</p>

      {current ? (
        <div className="bg-neutral-900 border border-neutral-700 rounded-xl p-4 mb-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-neutral-500 mb-1">{tr("登録済みパス", "Registered path")}</p>
              <p className="text-green-400 text-sm font-mono break-all">{current}</p>
            </div>
            <button onClick={remove} className="text-neutral-600 hover:text-red-400 text-xs flex-shrink-0 mt-1 transition-colors">
              {tr("解除", "Remove")}
            </button>
          </div>
        </div>
      ) : (
        <p className="text-neutral-600 text-sm mb-4">{tr("未登録", "Not registered")}</p>
      )}

      <div className="flex gap-2">
        <input
          value={input}
          onChange={e => { setInput(e.target.value); setError(""); }}
          onKeyDown={e => e.key === "Enter" && save()}
          placeholder="/path/to/your/project"
          className="flex-1 bg-neutral-800 border border-neutral-700 text-white text-sm rounded-xl px-4 py-2.5 placeholder-neutral-600 focus:outline-none focus:border-neon font-mono"
        />
        <button
          onClick={save}
          disabled={saving || !input.trim()}
          className="bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink px-4 py-2.5 rounded-xl text-sm font-medium transition-colors flex-shrink-0"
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
  const [tab, setTab] = useState<Tab>("tasks");
  const [selectedFile, setSelectedFile] = useState<FileItem | null>(null);

  useEffect(() => {
    function load() {
      fetch("/api/projects").then(r => r.json()).then((data: Project[]) => {
        setProjects(data);
        setLoading(false);
        // 選択中プロジェクトを最新データで同期（ポーリング時のリセット防止）
        setSelected(prev => prev ? (data.find(p => p.name === prev.name) ?? prev) : null);
      });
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

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Project list */}
      <div className="w-64 flex-shrink-0 border-r border-neutral-800 flex flex-col">
        <div className="p-5 border-b border-neutral-800">
          <h2 className="text-lg font-bold text-white">{tr("プロジェクト", "Projects")}</h2>
          <p className="text-neutral-500 text-sm mt-0.5">{tr(`${projects.length}件`, `${projects.length} ${projects.length === 1 ? "project" : "projects"}`)}</p>
        </div>
        <div className="flex-1 overflow-auto">
          {loading ? (
            <p className="text-neutral-600 text-sm p-5">{tr("読み込み中...", "Loading...")}</p>
          ) : (
            projects.map(proj => {
              const pct = proj.totalTasks > 0 ? Math.round((proj.doneTasks / proj.totalTasks) * 100) : 0;
              return (
                <button
                  key={proj.name}
                  onClick={() => selectProject(proj)}
                  className={`w-full text-left px-4 py-4 border-b border-neutral-800/50 hover:bg-neutral-800/40 transition-colors ${
                    selected?.name === proj.name ? "bg-neutral-800/60" : ""
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <span>{PROJECT_ICONS[proj.name] || "📁"}</span>
                    <span className="text-white text-sm font-semibold">{pick(proj, "name")}</span>
                    {proj.deliverables.length > 0 && (
                      <span className="ml-auto text-xs bg-neon/10 text-neon px-1.5 py-0.5 rounded-full">
                        {proj.deliverables.length}
                      </span>
                    )}
                  </div>
                  {proj.totalTasks > 0 && (
                    <div>
                      <div className="h-1 bg-neutral-800 rounded-full overflow-hidden mt-2">
                        <div className={`h-full rounded-full ${progressColor(pct)}`} style={{ width: `${pct}%` }} />
                      </div>
                      <p className="text-neutral-600 text-xs mt-1">{tr(`${proj.doneTasks}/${proj.totalTasks} 完了`, `${proj.doneTasks}/${proj.totalTasks} done`)}</p>
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Detail */}
      {selected ? (
        <div className="flex flex-1 overflow-hidden">
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-6 py-4 border-b border-neutral-800 flex-shrink-0">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{PROJECT_ICONS[selected.name] || "📁"}</span>
                <div>
                  <h2 className="text-xl font-bold text-white">{pick(selected, "name")}</h2>
                  {selected.brief && <p className="text-neutral-500 text-sm">{pick(selected, "brief")}</p>}
                </div>
              </div>
              {selected.totalTasks > 0 && (
                <div className="mt-3">
                  <div className="flex justify-between text-xs text-neutral-500 mb-1">
                    <span>{tr("進捗", "Progress")}</span>
                    <span>{selected.doneTasks}/{selected.totalTasks}</span>
                  </div>
                  <div className="h-1.5 bg-neutral-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${progressColor(Math.round(selected.doneTasks / selected.totalTasks * 100))}`}
                      style={{ width: `${Math.round(selected.doneTasks / selected.totalTasks * 100)}%` }}
                    />
                  </div>
                </div>
              )}
              <div className="flex gap-1 mt-4">
                {tabs.map(t => (
                  <button
                    key={t.key}
                    onClick={() => { setTab(t.key); setSelectedFile(null); }}
                    className={`text-sm px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
                      tab === t.key ? "bg-neon text-ink" : "text-neutral-400 hover:text-white hover:bg-neutral-800"
                    }`}
                  >
                    {t.label}
                    {t.count !== undefined && t.count > 0 && (
                      <span className={`text-xs px-1.5 py-0.5 rounded-full ${tab === t.key ? "bg-neon" : "bg-neutral-700 text-neutral-500"}`}>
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
                      <p className="text-neutral-600 text-sm">{tr("tasks.md が見つかりません", "tasks.md not found")}</p>
                    ) : selected.tasks.map((task, i) => (
                      <div key={i} className={`flex items-start gap-3 rounded-xl px-4 py-3 border ${
                        task.done ? "border-green-900/30 bg-green-950/10" : "border-neutral-800 bg-neutral-900"
                      }`}>
                        <span className={`text-sm flex-shrink-0 mt-0.5 ${task.done ? "text-green-500" : "text-neutral-600"}`}>
                          {task.done ? "✓" : "○"}
                        </span>
                        <span className={`text-sm ${task.done ? "text-neutral-500 line-through" : "text-neutral-200"}`}>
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
                      <p className="text-4xl mb-3">📭</p>
                      <p className="text-neutral-600">{tr("成果物はまだありません", "No deliverables yet")}</p>
                      <p className="text-neutral-700 text-sm mt-1">{tr("社員がタスクを実行すると deliverables/ に追加されます", "They appear in deliverables/ as employees complete tasks")}</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      {selected.deliverables.map(f => (
                        <button
                          key={f.name}
                          onClick={() => setSelectedFile(selectedFile?.name === f.name ? null : f)}
                          className={`text-left rounded-xl border p-4 transition-colors ${
                            selectedFile?.name === f.name ? "border-neon bg-neon/10" : "border-neutral-800 bg-neutral-900 hover:border-neutral-600"
                          }`}
                        >
                          <div className="flex items-center gap-2 mb-2">
                            <span className="text-lg">{f.name.endsWith(".md") ? "📄" : "📝"}</span>
                            <span className="text-white text-sm font-medium truncate">{f.name}</span>
                          </div>
                          <p className="text-neutral-500 text-xs line-clamp-2">{pick(f, "content").replace(/^#+\s*/gm, "").slice(0, 100)}</p>
                          <p className="text-neutral-700 text-xs mt-2">{new Date(f.updatedAt).toLocaleDateString(locale)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === "docs" && (
                <div className="p-6 overflow-auto h-full">
                  <div className="grid grid-cols-2 gap-3">
                    {selected.docs.length === 0 ? (
                      <p className="text-neutral-600 text-sm col-span-2">{tr("ドキュメントが見つかりません", "No documents found")}</p>
                    ) : selected.docs.map(f => (
                      <button
                        key={f.name}
                        onClick={() => setSelectedFile(selectedFile?.name === f.name ? null : f)}
                        className={`text-left rounded-xl border p-4 transition-colors ${
                          selectedFile?.name === f.name ? "border-neon bg-neon/10" : "border-neutral-800 bg-neutral-900 hover:border-neutral-600"
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-2">
                          <span className="text-lg">📋</span>
                          <span className="text-white text-sm font-medium">{f.name}</span>
                        </div>
                        <p className="text-neutral-500 text-xs line-clamp-2">{pick(f, "content").replace(/^#+\s*/gm, "").slice(0, 80)}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* File preview panel */}
          {selectedFile && tab !== "chat" && (
            <div className="w-96 flex-shrink-0 border-l border-neutral-800 flex flex-col">
              <div className="px-4 py-3 border-b border-neutral-800 flex items-center justify-between flex-shrink-0">
                <p className="text-white text-sm font-medium truncate">{selectedFile.name}</p>
                <button onClick={() => setSelectedFile(null)} className="text-neutral-600 hover:text-neutral-400 text-lg ml-2" aria-label={tr("閉じる", "Close")}>✕</button>
              </div>
              <div className="flex-1 overflow-auto p-4">
                <MarkdownPreview content={pick(selectedFile, "content")} />
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-neutral-600">{tr("プロジェクトを選択してください", "Select a project")}</p>
        </div>
      )}
    </div>
  );
}
