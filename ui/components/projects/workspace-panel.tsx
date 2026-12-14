"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";
import { apiError } from "@/components/api-error";

export function WorkspacePanel({ projectName }: { projectName: string }) {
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
