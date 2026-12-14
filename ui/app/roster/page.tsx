"use client";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { Avatar } from "@/components/avatar";

type Agent = { key: string; full_name: string; department: string; emoji: string };
type Task = { id: string; description: string; owner: string; status: string; priority: string };
type Project = { id: string; name: string; name_en?: string; tasks: Task[] };

const DEPT_ORDER = ["秘書", "PM", "開発", "インフラ", "リサーチ", "マーケ", "データ分析", "経理", "法務", "個人サポート", "QA"]; // i18n-ignore
const STATUS_COLORS: Record<string, string> = {
  in_progress: "border-neon text-neon",
  pending:     "border-line text-dim",
  done:        "bg-neon text-ink border-neon",
};
const PRIORITY_DOT: Record<string, string> = {
  high:   "bg-red-500",
  medium: "bg-neon",
  low:    "bg-line-strong",
};

type OwnedTask = Task & { projectName: string; projectName_en?: string };

export default function RosterPage() {
  const { tr, pick, dept } = useLang();
  const STATUS_LABEL: Record<string, string> = {
    in_progress: tr("実行中", "Running"),
    pending:     tr("待機中", "Pending"),
    done:        tr("完了", "Done"),
  };
  const [agents, setAgents] = useState<Agent[]>([]);
  const [taskMap, setTaskMap] = useState<Record<string, OwnedTask>>({});
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch("/api/roster").then(r => r.json()),
      fetch("/api/state").then(r => r.json()),
    ]).then(([agentData, stateData]) => {
      setAgents(Array.isArray(agentData) ? agentData : []);

      // Build a map of employee name to latest task
      const map: Record<string, OwnedTask> = {};
      for (const proj of (stateData.projects || []) as Project[]) {
        for (const task of proj.tasks) {
          const existing = map[task.owner];
          // Overwrite by priority: in_progress > pending > done
          const priority = { in_progress: 2, pending: 1, done: 0 };
          const newP = priority[task.status as keyof typeof priority] ?? 0;
          const curP = existing ? (priority[existing.status as keyof typeof priority] ?? 0) : -1;
          if (newP > curP) {
            map[task.owner] = { ...task, projectName: proj.name, projectName_en: proj.name_en };
          }
        }
      }
      setTaskMap(map);
      setLoading(false);
    }).catch(() => { setFailed(true); setLoading(false); });
  }, []);

  const filtered = agents.filter(a =>
    a.full_name.includes(search) || a.key.includes(search) || a.department.includes(search) || dept(a.department).toLowerCase().includes(search.toLowerCase())
  );

  const byDept = DEPT_ORDER.reduce<Record<string, Agent[]>>((acc, d) => {
    const list = filtered.filter(a => a.department === d);
    if (list.length > 0) acc[d] = list;
    return acc;
  }, {});
  filtered.forEach(a => {
    if (!DEPT_ORDER.includes(a.department)) {
      byDept[a.department] = [...(byDept[a.department] || []), a];
    }
  });

  const activeCount = Object.values(taskMap).filter(t => t.status === "in_progress").length;

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-6xl mx-auto px-5 md:px-10 py-8 md:py-10 space-y-10">
        <header className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="label-mono text-xs text-neon mb-3">{tr("// 03 · 名簿", "// 03 · ROSTER")}</p>
            <h1 className="page-title text-[36px] md:text-[52px] text-fg">{tr("社員名簿", "Roster")}</h1>
            <p className="text-dim mt-4">
              {tr(`登録済みAI社員 ${agents.length}名`, `${agents.length} AI employees registered`)}
              {activeCount > 0 && (
                <span className="ml-3 font-mono text-xs uppercase tracking-[0.08em] text-neon">● {tr(`${activeCount}名が実行中`, `${activeCount} running`)}</span>
              )}
            </p>
          </div>
          <label className="relative block w-full sm:w-auto">
            <span className="sr-only">{tr("名前・部署で検索...", "Search by name or department...")}</span>
            <Search size={16} aria-hidden="true" className="absolute left-3.5 top-1/2 -translate-y-1/2 text-dim pointer-events-none" />
            <input
              type="text"
              placeholder={tr("名前・部署で検索...", "Search by name or department...")}
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="bg-panel border border-line text-fg text-sm rounded-[14px] pl-10 pr-4 py-2.5 w-full sm:w-72 placeholder:text-dim focus:outline-none focus-visible:outline-2 focus-visible:outline-neon focus:border-neon transition-colors"
            />
          </label>
        </header>

        {loading ? (
          <p role="status" className="label-mono text-xs text-dim">{tr("読み込み中...", "Loading...")}</p>
        ) : failed ? (
          <p role="alert" className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-4 py-3">{tr("社員名簿を読み込めませんでした。再読み込みしてください。", "Couldn't load the roster. Please reload the page.")}</p>
        ) : Object.keys(byDept).length === 0 ? (
          <p className="text-dim text-sm" data-testid="empty-state">{search ? tr(`「${search}」に一致する社員はいません`, `No employees match "${search}"`) : tr("社員がまだ登録されていません", "No employees registered yet")}</p>
        ) : (
          <div className="space-y-10">
            {Object.entries(byDept).map(([d, deptAgents]) => (
              <section key={d}>
                <h2 className="label-mono text-xs text-dim mb-4 flex items-center gap-2">
                  {tr(`${d}部署`, `${dept(d)}`)}
                  <span className="bg-neon text-ink font-mono text-[10px] font-bold px-1.5 rounded">{tr(`${deptAgents.length}名`, `${deptAgents.length}`)}</span>
                  <span className="flex-1 h-px bg-line ml-2" aria-hidden="true" />
                </h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {deptAgents.map(agent => {
                    const task = taskMap[agent.key];
                    const running = task?.status === "in_progress";
                    return (
                      <div
                        key={agent.key}
                        data-active={running ? "true" : undefined}
                        className="card-glow bg-panel border border-line rounded-[14px] p-5"
                      >
                        {/* Employee info */}
                        <div className="flex items-center gap-3 mb-4">
                          <Avatar name={pick(agent, "full_name")} highlight={running} />
                          <div className="min-w-0">
                            <p className="font-sans font-semibold text-fg text-sm truncate">{pick(agent, "full_name")}</p>
                            <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim truncate">{agent.key} · {dept(agent.department)}</p>
                          </div>
                          <span
                            className={`ml-auto w-2 h-2 rounded-full flex-shrink-0 ${running ? "bg-neon animate-pulse shadow-[0_0_8px_rgba(198,255,0,0.8)]" : "bg-line-strong"}`}
                            aria-hidden="true"
                          />
                        </div>

                        {/* Task display */}
                        {task ? (
                          <div className="rounded-[10px] border border-line bg-raised px-3 py-2.5">
                            <div className="flex items-center gap-2 mb-1.5">
                              <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${PRIORITY_DOT[task.priority] || "bg-line-strong"}`} aria-hidden="true" />
                              <span className={`font-mono text-[10px] uppercase tracking-[0.08em] border rounded px-1.5 py-px ${STATUS_COLORS[task.status] || STATUS_COLORS.pending}`}>{STATUS_LABEL[task.status] || task.status}</span>
                              <span className="font-mono text-[10px] text-dim ml-auto truncate">{pick(task, "projectName")}</span>
                            </div>
                            <p className="text-xs text-soft line-clamp-2 leading-relaxed">{pick(task, "description")}</p>
                          </div>
                        ) : (
                          <div className="rounded-[10px] border border-dashed border-line px-3 py-2.5">
                            <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim">{tr("タスクなし", "No task")}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
