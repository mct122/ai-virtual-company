"use client";
import { useEffect, useState } from "react";
import { ClipboardList, FileText, Inbox, NotebookPen, X } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { MarkdownPreview } from "@/components/projects/markdown-preview";
import { ChatPanel } from "@/components/projects/chat-panel";
import { WorkspacePanel } from "@/components/projects/workspace-panel";
import { POLL_MS, type FileItem, type Project } from "@/components/projects/types";

const PROJECT_ICONS: Record<string, string> = {
  "maple-bakery": "🥐",
};
type Tab = "tasks" | "chat" | "deliverables" | "docs" | "workspace";

// Segmented tab button (active = solid lime)
function segClass(active: boolean) {
  return `font-mono text-[11px] uppercase tracking-[0.08em] px-3 py-1.5 rounded-[8px] transition-colors flex items-center gap-1.5 ${
    active ? "bg-neon text-ink font-semibold" : "text-dim hover:text-fg hover:bg-hover"
  }`;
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
        // Sync the selected project with the latest data (prevents a reset on polling)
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
