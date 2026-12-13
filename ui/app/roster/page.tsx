"use client";
import { useEffect, useState } from "react";

type Agent = { key: string; full_name: string; department: string; emoji: string };
type Task = { id: string; description: string; owner: string; status: string; priority: string };
type Project = { id: string; name: string; tasks: Task[] };

const DEPT_ORDER = ["秘書", "PM", "開発", "インフラ", "リサーチ", "マーケ", "データ分析", "経理", "法務", "個人サポート", "QA"];
const STATUS_COLORS: Record<string, string> = {
  in_progress: "bg-indigo-900/50 text-indigo-300 border-indigo-700/50",
  pending:     "bg-gray-800 text-gray-500 border-gray-700",
  done:        "bg-green-900/40 text-green-500 border-green-800/40",
};
const STATUS_LABEL: Record<string, string> = {
  in_progress: "実行中",
  pending:     "待機中",
  done:        "完了",
};
const PRIORITY_DOT: Record<string, string> = {
  high:   "bg-red-500",
  medium: "bg-yellow-500",
  low:    "bg-gray-500",
};

export default function RosterPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [taskMap, setTaskMap] = useState<Record<string, Task & { projectName: string }>>({});
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      fetch("/api/roster").then(r => r.json()),
      fetch("/api/state").then(r => r.json()),
    ]).then(([agentData, stateData]) => {
      setAgents(agentData);

      // 社員名 → 最新タスクのマップを作成
      const map: Record<string, Task & { projectName: string }> = {};
      for (const proj of (stateData.projects || []) as Project[]) {
        for (const task of proj.tasks) {
          const existing = map[task.owner];
          // in_progress > pending > done の優先順位で上書き
          const priority = { in_progress: 2, pending: 1, done: 0 };
          const newP = priority[task.status as keyof typeof priority] ?? 0;
          const curP = existing ? (priority[existing.status as keyof typeof priority] ?? 0) : -1;
          if (newP > curP) {
            map[task.owner] = { ...task, projectName: proj.name };
          }
        }
      }
      setTaskMap(map);
      setLoading(false);
    });
  }, []);

  const filtered = agents.filter(a =>
    a.full_name.includes(search) || a.key.includes(search) || a.department.includes(search)
  );

  const byDept = DEPT_ORDER.reduce<Record<string, Agent[]>>((acc, dept) => {
    const list = filtered.filter(a => a.department === dept);
    if (list.length > 0) acc[dept] = list;
    return acc;
  }, {});
  filtered.forEach(a => {
    if (!DEPT_ORDER.includes(a.department)) {
      byDept[a.department] = [...(byDept[a.department] || []), a];
    }
  });

  const activeCount = Object.values(taskMap).filter(t => t.status === "in_progress").length;

  return (
    <div className="p-8 space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">社員名簿</h2>
          <p className="text-gray-500 text-sm mt-1">
            登録済みAI社員 {agents.length}名
            {activeCount > 0 && (
              <span className="ml-3 text-indigo-400">● {activeCount}名が実行中</span>
            )}
          </p>
        </div>
        <input
          type="text"
          placeholder="名前・部署で検索..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="bg-gray-900 border border-gray-700 text-white text-sm rounded-lg px-4 py-2 w-56 placeholder-gray-600 focus:outline-none focus:border-indigo-500"
        />
      </div>

      {loading ? (
        <p className="text-gray-600">読み込み中...</p>
      ) : (
        <div className="space-y-8">
          {Object.entries(byDept).map(([dept, deptAgents]) => (
            <section key={dept}>
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-widest mb-3 flex items-center gap-2">
                <span>{deptAgents[0]?.emoji}</span>
                {dept}部署
                <span className="text-gray-700">— {deptAgents.length}名</span>
              </h3>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                {deptAgents.map(agent => {
                  const task = taskMap[agent.key];
                  return (
                    <div
                      key={agent.key}
                      className={`bg-gray-900 border rounded-xl p-4 transition-colors ${
                        task?.status === "in_progress"
                          ? "border-indigo-700/60"
                          : "border-gray-800"
                      }`}
                    >
                      {/* 社員情報 */}
                      <div className="flex items-center gap-3 mb-3">
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center text-xl flex-shrink-0 ${
                          task?.status === "in_progress" ? "bg-indigo-900/50" : "bg-gray-800"
                        }`}>
                          {agent.emoji}
                        </div>
                        <div className="min-w-0">
                          <p className="text-white font-semibold text-sm truncate">{agent.full_name}</p>
                          <p className="text-gray-500 text-xs">{agent.key}</p>
                        </div>
                        {task?.status === "in_progress" && (
                          <span className="ml-auto w-2 h-2 rounded-full bg-indigo-400 animate-pulse flex-shrink-0" />
                        )}
                      </div>

                      {/* タスク表示 */}
                      {task ? (
                        <div className={`rounded-lg border px-3 py-2 ${STATUS_COLORS[task.status] || STATUS_COLORS.pending}`}>
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${PRIORITY_DOT[task.priority] || "bg-gray-500"}`} />
                            <span className="text-xs font-medium">{STATUS_LABEL[task.status] || task.status}</span>
                            <span className="text-xs opacity-60 ml-auto truncate">{task.projectName}</span>
                          </div>
                          <p className="text-xs opacity-80 line-clamp-2 leading-relaxed">{task.description}</p>
                        </div>
                      ) : (
                        <div className="rounded-lg border border-gray-800 px-3 py-2">
                          <p className="text-xs text-gray-600">タスクなし</p>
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
  );
}
