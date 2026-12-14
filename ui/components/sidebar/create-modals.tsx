"use client";
import { useState } from "react";
import { Avatar } from "@/components/avatar";
import { useLang } from "@/lib/i18n";
import { apiError } from "@/components/api-error";
import { useEscape } from "@/components/use-escape";
import type { SidebarAgent, SidebarChannel } from "./types";

export function CreateChannelModal({ agents, onClose, onCreated }: {
  agents: SidebarAgent[];
  onClose: () => void;
  onCreated: (ch: SidebarChannel) => void;
}) {
  useEscape(onClose);
  const { tr, dept, pick } = useLang();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [members, setMembers] = useState<string[]>(["all"]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function toggleMember(key: string) {
    if (key === "all") { setMembers(["all"]); return; }
    setMembers(prev => {
      const next = prev.filter(m => m !== "all");
      return next.includes(key) ? next.filter(m => m !== key) : [...next, key];
    });
  }

  async function create() {
    if (!name.trim()) return;
    if (name.trim().length > 50) { setError(tr("チャンネル名は50文字以内にしてください", "Channel name must be 50 characters or fewer")); return; }
    setError("");
    setLoading(true);
    const res = await fetch("/api/channels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), description: desc.trim(), members }),
    });
    const data = await res.json().catch(() => ({ ok: false }));
    if (data.ok) onCreated(data.channel);
    else setError(apiError(data, tr, tr("エラーが発生しました", "Something went wrong")));
    setLoading(false);
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="create-channel-title">
      <div className="bg-panel border border-line rounded-[14px] w-96 max-w-[92vw] p-6 shadow-2xl shadow-black" onClick={e => e.stopPropagation()}>
        <h2 id="create-channel-title" className="text-fg font-bold text-lg tracking-tight mb-5">{tr("チャンネルを作成", "Create channel")}</h2>
        <div className="space-y-4">
          <div>
            <label htmlFor="new-channel-name" className="label-mono text-dim text-[10px] mb-1.5 block">{tr("チャンネル名", "Channel name")}</label>
            <input id="new-channel-name" autoFocus value={name} onChange={e => { setName(e.target.value); setError(""); }}
              onKeyDown={e => e.key === "Enter" && create()}
              placeholder={tr("例: marketing-2026", "e.g. marketing-2026")}
              className={`w-full bg-ink border text-fg placeholder:text-dim text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-neon transition-colors ${error ? "border-red-500/70" : "border-line"}`} />
          </div>
          <div>
            <label htmlFor="new-channel-desc" className="label-mono text-dim text-[10px] mb-1.5 block">{tr("説明（任意）", "Description (optional)")}</label>
            <input id="new-channel-desc" value={desc} onChange={e => setDesc(e.target.value)}
              placeholder={tr("このチャンネルの目的", "What is this channel for?")}
              className="w-full bg-ink border border-line text-fg placeholder:text-dim text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-neon transition-colors" />
          </div>
          <div>
            <label className="label-mono text-dim text-[10px] mb-2 block">{tr("メンバー", "Members")}</label>
            <div className="space-y-1 max-h-40 overflow-auto">
              <button onClick={() => toggleMember("all")}
                className={`w-full text-left flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm transition-colors ${members.includes("all") ? "bg-neon/10 text-neon border-neon" : "border-transparent text-soft hover:bg-hover hover:text-fg"}`}>
                <span className="w-7 text-center font-mono font-bold text-neon">@</span><span>{tr("全員（@all）", "Everyone (@all)")}</span>
              </button>
              {agents.map(a => (
                <button key={a.key} onClick={() => toggleMember(a.key)}
                  className={`w-full text-left flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm transition-colors ${members.includes(a.key) ? "bg-neon/10 text-neon border-neon" : "border-transparent text-soft hover:bg-hover hover:text-fg"}`}>
                  <Avatar name={pick(a, "full_name")} size="sm" /><span className="truncate">{pick(a, "full_name")}</span>
                  <span className="font-mono text-[10px] text-dim ml-auto shrink-0">{dept(a.department)}</span>
                </button>
              ))}
            </div>
          </div>
          {error && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button onClick={create} disabled={loading || !name.trim()}
              className="flex-1 bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink text-sm py-2 rounded-lg transition-colors font-semibold">
              {loading ? tr("作成中...", "Creating...") : tr("作成", "Create")}
            </button>
            <button onClick={onClose} className="px-4 text-dim hover:text-fg text-sm py-2 rounded-lg hover:bg-hover transition-colors">
              {tr("キャンセル", "Cancel")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CreateProjectModal({ onClose, onCreated }: {
  onClose: () => void;
  onCreated: (ch: SidebarChannel) => void;
}) {
  useEscape(onClose);
  const { tr } = useLang();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function create() {
    if (!name.trim()) return;
    if (name.trim().length > 50) { setError(tr("プロジェクト名は50文字以内にしてください", "Project name must be 50 characters or fewer")); return; }
    setError("");
    setLoading(true);
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), description: desc.trim() }),
    });
    const data = await res.json().catch(() => ({ ok: false }));
    if (data.ok) onCreated(data.channel);
    else setError(apiError(data, tr, tr("エラーが発生しました", "Something went wrong")));
    setLoading(false);
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="create-project-title">
      <div className="bg-panel border border-line rounded-[14px] w-96 max-w-[92vw] p-6 shadow-2xl shadow-black" onClick={e => e.stopPropagation()}>
        <h2 id="create-project-title" className="text-fg font-bold text-lg tracking-tight mb-1">{tr("新しいプロジェクト", "New project")}</h2>
        <p className="text-dim text-xs mb-5">{tr("プロジェクトを作成すると、AIエージェントが自動でアサインされます。", "AI agents are assigned automatically when you create a project.")}</p>
        <div className="space-y-4">
          <div>
            <label htmlFor="new-project-name" className="label-mono text-dim text-[10px] mb-1.5 block">{tr("プロジェクト名", "Project name")}</label>
            <input id="new-project-name" autoFocus value={name} onChange={e => { setName(e.target.value); setError(""); }}
              onKeyDown={e => e.key === "Enter" && create()}
              placeholder={tr("例: ECサイトリニューアル", "e.g. E-commerce site redesign")}
              className={`w-full bg-ink border text-fg placeholder:text-dim text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-neon transition-colors ${error ? "border-red-500/70" : "border-line"}`} />
          </div>
          <div>
            <label htmlFor="new-project-desc" className="label-mono text-dim text-[10px] mb-1.5 block">{tr("概要（任意）", "Summary (optional)")}</label>
            <textarea id="new-project-desc" value={desc} onChange={e => setDesc(e.target.value)}
              placeholder={tr("プロジェクトの目的・背景を簡単に...", "Briefly describe the goal and background...")}
              rows={3}
              className="w-full bg-ink border border-line text-fg placeholder:text-dim text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-neon transition-colors resize-none" />
          </div>
          {error && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button onClick={create} disabled={loading || !name.trim()}
              className="flex-1 bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink text-sm py-2 rounded-lg transition-colors font-semibold">
              {loading ? tr("作成中...", "Creating...") : tr("プロジェクトを作成", "Create project")}
            </button>
            <button onClick={onClose} className="px-4 text-dim hover:text-fg text-sm py-2 rounded-lg hover:bg-hover transition-colors">
              {tr("キャンセル", "Cancel")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
