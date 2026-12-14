"use client";
import { useState } from "react";
import { X } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { useLang } from "@/lib/i18n";
import { useEscape } from "@/components/use-escape";
import { formatTime } from "@/lib/chat-format";
import type { Agent, Message } from "./types";

// Pins panel
export function PinsPanel({ pinnedIds, messages, onClose, onUnpin }: {
  pinnedIds: string[]; messages: Message[]; onClose: () => void; onUnpin: (id: string) => void;
}) {
  useEscape(onClose);
  const { tr, pick, locale } = useLang();
  const pinned = pinnedIds.map(id => messages.find(m => m.id === id)).filter(Boolean) as Message[];
  return (
    <div role="complementary" aria-label={tr("ピン留めメッセージ", "Pinned messages")} className="absolute top-16 bottom-0 right-0 w-80 max-sm:w-full bg-panel border-l border-line shadow-2xl shadow-black/60 z-30 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-line">
        <h3 className="text-fg font-semibold text-sm tracking-tight">{tr("📌 ピン留めメッセージ", "📌 Pinned messages")}</h3>
        <button onClick={onClose} aria-label={tr("閉じる", "Close")} className="w-7 h-7 flex items-center justify-center rounded-lg text-dim hover:text-neon transition-colors">
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {pinned.length === 0
          ? <p className="label-mono text-dim text-[11px] text-center mt-8">{tr("ピン留めはありません", "No pinned messages")}</p>
          : pinned.map(msg => (
            <div key={msg.id} className="bg-raised border border-line rounded-[14px] p-3 group hover:border-line-strong transition-colors">
              <div className="flex items-center gap-2 mb-1.5">
                <Avatar name={msg.role === "ceo" ? "CEO" : msg.author} size="sm" highlight={msg.role === "ceo"} />
                <span className="font-sans font-semibold text-fg text-xs truncate">{msg.role === "ceo" ? "CEO" : msg.author}</span>
                <span className="font-mono text-[11px] text-dim ml-auto shrink-0">{formatTime(msg.createdAt, locale)}</span>
              </div>
              <p className="text-fg/90 text-xs leading-relaxed whitespace-pre-wrap break-words line-clamp-4">{pick(msg, "content")}</p>
              <button onClick={() => onUnpin(msg.id)}
                className="mt-2 text-xs text-dim hover:text-red-400 transition-colors opacity-0 group-hover:opacity-100 focus-visible:opacity-100">
                {tr("📌 解除", "📌 Unpin")}
              </button>
            </div>
          ))
        }
      </div>
    </div>
  );
}

// Members panel
export function MembersPanel({ channelId, agents, projectMembers, onClose, onUpdate }: {
  channelId: string; agents: Agent[]; projectMembers: string[];
  onClose: () => void; onUpdate: (m: string[]) => void;
}) {
  useEscape(onClose);
  const { tr, dept, pick } = useLang();
  const [members, setMembers] = useState<string[]>(projectMembers);

  async function add(key: string) {
    if (members.includes(key)) return;
    const prev = members;
    const next = [...members, key];
    setMembers(next);
    const res = await fetch(`/api/projects/${channelId}/members`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    }).catch(() => null);
    // Roll back the optimistic update when the server refused it (e.g. the read-only demo).
    if (!res?.ok) { setMembers(prev); return; }
    onUpdate(next);
  }

  async function remove(key: string) {
    const prev = members;
    const next = members.filter(m => m !== key);
    setMembers(next);
    const res = await fetch(`/api/projects/${channelId}/members`, {
      method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    }).catch(() => null);
    if (!res?.ok) { setMembers(prev); return; }
    onUpdate(next);
  }

  const available = agents.filter(a => !members.includes(a.key));

  return (
    <div role="complementary" aria-label={tr("プロジェクトメンバー", "Project members")} className="absolute top-16 bottom-0 right-0 w-72 max-sm:w-full bg-panel border-l border-line shadow-2xl shadow-black/60 z-30 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-line">
        <h3 className="text-fg font-semibold text-sm tracking-tight">{tr("👥 プロジェクトメンバー", "👥 Project members")}</h3>
        <button onClick={onClose} aria-label={tr("閉じる", "Close")} className="w-7 h-7 flex items-center justify-center rounded-lg text-dim hover:text-neon transition-colors">
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        <p className="label-mono text-dim text-[11px] mb-3">{tr(`アサイン済み (${members.length}名)`, `Assigned (${members.length})`)}</p>
        <div className="space-y-1.5 mb-6">
          {members.length === 0 && <p className="text-dim text-xs">{tr("メンバーなし", "No members")}</p>}
          {members.map(k => {
            const a = agents.find(ag => ag.key === k);
            return a ? (
              <div key={k} className="flex items-center gap-2.5 bg-raised border border-line rounded-[14px] px-3 py-2 group">
                <Avatar name={a.full_name} size="sm" />
                <div className="flex-1 min-w-0">
                  <p className="text-fg text-xs font-semibold truncate">{pick(a, "full_name")}</p>
                  <p className="font-mono text-[11px] text-dim uppercase">{dept(a.department)}</p>
                </div>
                <button onClick={() => remove(k)}
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-red-400 hover:text-red-300 text-xs transition-all">
                  {tr("外す", "Remove")}
                </button>
              </div>
            ) : null;
          })}
        </div>

        <p className="label-mono text-dim text-[11px] mb-3">{tr("追加できるメンバー", "Available members")}</p>
        <div className="space-y-1">
          {available.map(a => (
            <button key={a.key} onClick={() => add(a.key)}
              className="w-full flex items-center gap-2.5 border border-transparent hover:border-line hover:bg-hover rounded-[14px] px-3 py-2 transition-colors group">
              <Avatar name={a.full_name} size="sm" />
              <div className="flex-1 min-w-0 text-left">
                <p className="text-soft text-xs font-medium truncate">{pick(a, "full_name")}</p>
                <p className="font-mono text-[11px] text-dim uppercase">{dept(a.department)}</p>
              </div>
              <span className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 text-neon text-xs font-semibold transition-all">{tr("追加", "Add")}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
