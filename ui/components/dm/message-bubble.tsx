"use client";
import { useState } from "react";
import { File as FileGeneric, FileImage, FileSpreadsheet, FileText, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { MsgContent } from "@/components/msg-content";
import { Avatar } from "@/components/avatar";
import { useLang } from "@/lib/i18n";
import { formatSize, formatTime } from "@/lib/chat-format";
import type { Agent, Attachment, DmMessage } from "./types";

export function FileIcon({ type, className = "w-4 h-4" }: { type: string; className?: string }) {
  const cls = `${className} shrink-0 text-neon`;
  if (type.startsWith("image/")) return <FileImage className={cls} aria-hidden="true" />;
  if (type === "application/pdf" || type.startsWith("text/")) return <FileText className={cls} aria-hidden="true" />;
  if (type.includes("spreadsheet") || type.includes("excel")) return <FileSpreadsheet className={cls} aria-hidden="true" />;
  if (type.includes("word") || type.includes("document")) return <FileText className={cls} aria-hidden="true" />;
  return <FileGeneric className={cls} aria-hidden="true" />;
}

function AttachmentView({ attachments }: { attachments?: Attachment[] }) {
  if (!attachments?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {attachments.map((att, i) => {
        if (att.type.startsWith("image/")) return (
          <a key={i} href={att.url} target="_blank" rel="noreferrer" className="block">
            <img src={att.url} alt={att.name}
              className="max-w-[280px] max-h-[200px] object-cover rounded-[14px] border border-line hover:border-neon transition-colors cursor-pointer" />
          </a>
        );
        return (
          <a key={i} href={att.url} target="_blank" rel="noreferrer"
            className="flex items-center gap-2.5 bg-panel border border-line rounded-[14px] px-3 py-2 card-glow max-w-[240px]">
            <FileIcon type={att.type} className="w-5 h-5" />
            <div className="min-w-0">
              <p className="text-fg text-xs truncate">{att.name}</p>
              <p className="text-dim font-mono text-[11px]">{formatSize(att.size)}</p>
            </div>
          </a>
        );
      })}
    </div>
  );
}

export function DmMessageBubble({ msg, agentInfo, agents, onEdit, onDelete, searchQuery }: {
  msg: DmMessage; agentInfo: Agent | null; agents: Agent[];
  onEdit: (msg: DmMessage) => void; onDelete: (id: string) => void;
  searchQuery: string;
}) {
  const { tr, pick, dept: deptLabel, locale } = useLang();
  const isCeo = msg.role === "ceo";
  const name = isCeo ? "CEO" : (msg.agent || pick(agentInfo, "full_name") || tr("エージェント", "Agent"));
  const dept = msg.department || agentInfo?.department;
  const [menuOpen, setMenuOpen] = useState(false);
  const [hovered, setHovered] = useState(false);

  return (
    <div className={`relative flex gap-3 pr-10 py-2 rounded-[10px] border-l-2 pl-3 transition-colors hover:bg-hover ${
      isCeo ? "border-neon" : "border-transparent"
    }`}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => { setHovered(false); setMenuOpen(false); }}>
      <Avatar name={name} highlight={isCeo} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-sm font-semibold text-fg">{name}</span>
          {dept && <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim">{deptLabel(dept)}</span>}
          <span className="font-mono text-[11px] text-dim">{formatTime(msg.createdAt, locale)}</span>
          {msg.editedAt && <span className="font-mono text-[11px] text-dim italic">{tr("（編集済み）", "(edited)")}</span>}
        </div>
        {msg.content && (
          <div className="mt-0.5 text-sm text-fg/90 leading-relaxed break-words">
            <MsgContent content={pick(msg, "content")} query={searchQuery} agents={agents} />
          </div>
        )}
        <AttachmentView attachments={msg.attachments} />
      </div>

      {hovered && isCeo && (
        <div className="absolute top-2 right-2">
          <button onClick={() => setMenuOpen(p => !p)}
            aria-label={tr("その他の操作", "More actions")} aria-haspopup="menu" aria-expanded={menuOpen}
            className="w-7 h-7 flex items-center justify-center rounded-[8px] text-dim hover:text-neon hover:bg-raised transition-colors">
            <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
          </button>
          {menuOpen && (
            <div className="absolute top-8 right-0 bg-raised border border-line rounded-[14px] shadow-2xl z-40 min-w-[140px] py-1">
              <button onClick={() => { onEdit(msg); setMenuOpen(false); }}
                className="w-full text-left px-3 py-1.5 text-sm text-soft hover:text-fg hover:bg-hover transition-colors flex items-center gap-2">
                <Pencil className="w-3.5 h-3.5 text-dim" aria-hidden="true" /> {tr("編集", "Edit")}
              </button>
              <button onClick={() => { onDelete(msg.id); setMenuOpen(false); }}
                className="w-full text-left px-3 py-1.5 text-sm text-red-400 hover:bg-hover transition-colors flex items-center gap-2">
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> {tr("削除", "Delete")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
