"use client";
import { useState } from "react";
import { Ellipsis, Pencil, Pin, PinOff, Star, Trash2 } from "lucide-react";
import { MsgContent } from "@/components/msg-content";
import { Avatar } from "@/components/avatar";
import { useLang } from "@/lib/i18n";
import { formatTime } from "@/lib/chat-format";
import { AttachmentView } from "./attachment-view";
import { ReactionBar } from "./reaction-bar";
import type { Agent, Message } from "./types";

export function MessageBubble({ msg, channelId, agents, onReactionUpdate, onEdit, onDelete, onPin, isPinned, isBookmarked, onBookmark, searchQuery }: {
  msg: Message; channelId: string; agents: Agent[]; onReactionUpdate: () => void;
  onEdit: (msg: Message) => void; onDelete: (msgId: string) => void;
  onPin: (msgId: string, pinned: boolean) => void; isPinned: boolean;
  isBookmarked: boolean; onBookmark: (msgId: string) => void;
  searchQuery: string;
}) {
  const { tr, pick, dept, locale } = useLang();
  const isCeo = msg.role === "ceo";
  const [hovered, setHovered] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className={`relative flex gap-3 py-2 pr-12 border-l-2 pl-3 transition-colors hover:bg-hover group ${
      isCeo ? "border-neon" : "border-transparent"
    }`}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => { setHovered(false); setMenuOpen(false); }}>
      <Avatar name={isCeo ? "CEO" : msg.author} highlight={isCeo} className="mt-0.5" />
      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
        <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
          <span className="font-sans font-semibold text-fg text-sm">{isCeo ? "CEO" : msg.author}</span>
          {msg.department && <span className="tabular-nums text-xs text-dim">{dept(msg.department)}</span>}
          <span className="tabular-nums text-xs text-dim">{formatTime(msg.createdAt, locale)}</span>
          {msg.editedAt && <span className="tabular-nums text-xs text-dim italic">{tr("（編集済み）", "(edited)")}</span>}
          {isPinned && <Pin className="w-3 h-3 text-neon-text self-center" aria-hidden="true" />}
          {isBookmarked && <Star className="w-3 h-3 text-neon-text fill-neon self-center" aria-hidden="true" />}
        </div>
        {msg.content && (
          <div className="text-sm text-fg/90 leading-relaxed">
            <MsgContent content={pick(msg, "content")} query={searchQuery} agents={agents} />
          </div>
        )}
        <AttachmentView attachments={msg.attachments} />
        <ReactionBar reactions={msg.reactions} msgId={msg.id} channelId={channelId} onUpdate={onReactionUpdate} />
      </div>

      {/* Action menu */}
      {hovered && (
        <div className="absolute top-1.5 right-2">
          <button onClick={() => setMenuOpen(p => !p)} aria-label={tr("メッセージの操作", "Message actions")}
            className={`w-7 h-7 flex items-center justify-center rounded-full border transition-colors opacity-0 group-hover:opacity-100 focus-visible:opacity-100 ${
              menuOpen ? "bg-neon/10 border-neon text-neon-text" : "bg-panel border-line text-dim hover:text-neon-text hover:border-neon"
            }`}>
            <Ellipsis className="w-4 h-4" aria-hidden="true" />
          </button>
          {menuOpen && (
            <div className="absolute top-8 right-0 bg-panel border border-line rounded-[16px] shadow-2xl shadow-black/15 z-40 min-w-[180px] py-1.5">
              <button onClick={() => { onPin(msg.id, isPinned); setMenuOpen(false); }}
                className="w-full text-left px-3 py-1.5 text-sm text-soft hover:bg-neon/10 hover:text-neon-text transition-colors flex items-center gap-2.5">
                {isPinned ? <PinOff className="w-4 h-4" aria-hidden="true" /> : <Pin className="w-4 h-4" aria-hidden="true" />}
                {isPinned ? tr("ピン解除", "Unpin") : tr("ピン留め", "Pin")}
              </button>
              <button onClick={() => { onBookmark(msg.id); setMenuOpen(false); }}
                className="w-full text-left px-3 py-1.5 text-sm text-soft hover:bg-neon/10 hover:text-neon-text transition-colors flex items-center gap-2.5">
                <Star className={`w-4 h-4 ${isBookmarked ? "fill-neon text-neon-text" : ""}`} aria-hidden="true" />
                {isBookmarked ? tr("ブックマーク解除", "Remove bookmark") : tr("ブックマーク", "Bookmark")}
              </button>
              {isCeo && (
                <>
                  <button onClick={() => { onEdit(msg); setMenuOpen(false); }}
                    className="w-full text-left px-3 py-1.5 text-sm text-soft hover:bg-neon/10 hover:text-neon-text transition-colors flex items-center gap-2.5">
                    <Pencil className="w-4 h-4" aria-hidden="true" /> {tr("編集", "Edit")}
                  </button>
                  <div className="my-1 h-px bg-line" />
                  <button onClick={() => { onDelete(msg.id); setMenuOpen(false); }}
                    className="w-full text-left px-3 py-1.5 text-sm text-red-700 hover:bg-red-500/10 transition-colors flex items-center gap-2.5">
                    <Trash2 className="w-4 h-4" aria-hidden="true" /> {tr("削除", "Delete")}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
