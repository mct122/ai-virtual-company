"use client";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Search, X } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { useLang } from "@/lib/i18n";
import { formatDate, isSameDay } from "@/lib/chat-format";
import { DmMessageBubble } from "@/components/dm/message-bubble";
import { DmConfirmModal, DmEditModal } from "@/components/dm/modals";
import { DmComposer } from "@/components/dm/dm-composer";
import { useDmAgent, useDmMessages } from "@/components/dm/use-dm-messages";
import type { DmMessage } from "@/components/dm/types";
import { Arrival, useArrivals } from "@/components/motion/arrival";

export default function DmPage() {
  const { employee: _rawEmployee } = useParams<{ employee: string }>();
  const employee = decodeURIComponent(_rawEmployee);
  const { tr, pick, dept, locale } = useLang();
  const { agentInfo, agents, agentMissing } = useDmAgent(employee);
  const { messages, initialLoading, loadMessages, bottomRef } = useDmMessages(employee);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [editMsg, setEditMsg] = useState<DmMessage | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) setTimeout(() => searchInputRef.current?.focus(), 50);
  }, [searchOpen]);

  async function confirmDelete(msgId: string) {
    try {
      await fetch(`/api/dm/${employee}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ msgId }),
      });
    } catch {
      // Treat a failed delete silently (close the modal and reload to show the latest state)
    }
    setDeleteConfirmId(null);
    loadMessages();
  }

  const displayMessages = searchQuery
    ? messages.filter(m => {
        const q = searchQuery.toLowerCase();
        return m.content.toLowerCase().includes(q) || pick(m, "content").toLowerCase().includes(q);
      })
    : messages;

  const displayName = pick(agentInfo, "full_name") || employee;
  // Messages that arrive while the DM is open slide in; the history it opens with does not.
  const fresh = useArrivals(employee, messages.map(m => m.id), !initialLoading);

  if (agentMissing) {
    return (
      <div className="h-full overflow-auto" data-testid="dm-not-found">
        <div className="max-w-3xl mx-auto px-5 md:px-10 py-16">
          <p className="label-mono text-xs text-neon mb-3">{tr("// 404 · ダイレクトメッセージ", "// 404 · DIRECT MESSAGE")}</p>
          <h1 className="page-title text-[36px] md:text-[52px] text-fg break-words">{tr("社員が見つかりません", "Employee not found")}</h1>
          <p className="text-soft mt-5">{tr(`「${employee}」という社員はいません。`, `There is no employee called "${employee}".`)}</p>
          <Link href="/roster" className="inline-block mt-8 bg-neon hover:bg-neon-hover text-ink font-semibold text-sm px-4 py-2 rounded-lg transition-colors">
            {tr("社員名簿を見る", "View the roster")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex-shrink-0 px-4 md:px-6 py-4 md:py-5 border-b border-line flex items-center gap-3 md:gap-4">
        <Avatar name={displayName} size="lg" />
        <div className="min-w-0">
          <h1 className="text-fg font-bold text-[28px] md:text-[32px] tracking-tight leading-none truncate">{displayName}</h1>
          {/* Always there (blank until the roster has loaded), so the header keeps its height (layout shift). */}
          <p data-testid="dm-department" className="label-mono text-[11px] text-dim mt-2 min-h-[1lh]">{agentInfo?.department ? dept(agentInfo.department) : "\u00a0"}</p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden sm:flex items-center gap-1.5 label-mono text-[11px] text-neon">
            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-neon animate-pulse" />
            {tr("オンライン", "Online")}
          </span>
          <button onClick={() => { setSearchOpen(p => !p); if (searchOpen) setSearchQuery(""); }}
            className={`w-8 h-8 flex items-center justify-center rounded-[10px] border transition-colors ${
              searchOpen ? "border-neon text-neon bg-hover" : "border-transparent text-dim hover:text-neon hover:bg-hover"
            }`}
            title={tr("メッセージを検索", "Search messages")} aria-label={tr("メッセージを検索", "Search messages")} aria-expanded={searchOpen}>
            <Search className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Search bar */}
      {searchOpen && (
        <div className="flex-shrink-0 px-6 py-3 border-b border-line">
          <div className="flex items-center gap-2 bg-panel border border-neon rounded-[14px] px-3 py-2">
            <Search className="w-4 h-4 text-dim" aria-hidden="true" />
            <input ref={searchInputRef} type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
              aria-label={tr("メッセージを検索", "Search messages")}
              placeholder={tr("メッセージを検索…", "Search messages…")}
              className="flex-1 bg-transparent text-sm text-fg placeholder:text-dim focus:outline-none"
              onKeyDown={e => { if (e.key === "Escape") { setSearchOpen(false); setSearchQuery(""); } }}
            />
            {searchQuery && <span className="bg-neon text-ink font-mono text-[11px] font-bold px-2 py-0.5 rounded-full">{tr(`${displayMessages.length}件`, `${displayMessages.length} results`)}</span>}
            {searchQuery && (
              <button onClick={() => setSearchQuery("")} className="text-dim hover:text-neon transition-colors" aria-label={tr("閉じる", "Close")}>
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-3 md:px-6 py-4 space-y-0.5">
        {initialLoading ? (
          <div className="space-y-5 pt-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="flex gap-3 pl-3">
                <div className="w-9 h-9 rounded-full bg-raised flex-shrink-0 animate-pulse" />
                <div className="space-y-2 flex-1 max-w-[60%]">
                  <div className="h-2.5 w-28 bg-raised rounded animate-pulse" />
                  <div className={`h-3 bg-raised rounded animate-pulse ${i % 2 === 0 ? "w-56" : "w-80"}`} />
                </div>
              </div>
            ))}
          </div>
        ) : displayMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-dim">
            {searchQuery
              ? <><Search className="w-10 h-10 text-neon mb-4" aria-hidden="true" /><p className="text-soft">{tr(`「${searchQuery}」に一致するメッセージはありません`, `No messages match "${searchQuery}"`)}</p></>
              : <><Avatar name={displayName} size="lg" className="mb-4" />
                  <p className="font-semibold text-fg">{tr(`${displayName} へのDM`, `DM with ${displayName}`)}</p>
                  <p className="text-sm mt-1 text-dim">{tr("メッセージを送って直接やり取りしましょう", "Send a message to start a direct conversation")}</p></>
            }
          </div>
        ) : (
          displayMessages.map((msg, i) => {
            const prev = displayMessages[i - 1];
            const showDate = !prev || !isSameDay(prev.createdAt, msg.createdAt);
            return (
              <div key={msg.id}>
                {showDate && (
                  <div className="flex items-center gap-3 my-5">
                    <div className="flex-1 h-px bg-line" />
                    <span className="label-mono text-[11px] text-dim">{formatDate(msg.createdAt, locale)}</span>
                    <div className="flex-1 h-px bg-line" />
                  </div>
                )}
                <Arrival fresh={fresh.has(msg.id)}>
                  <DmMessageBubble
                    msg={msg} agentInfo={agentInfo} agents={agents}
                    onEdit={setEditMsg} onDelete={setDeleteConfirmId}
                    searchQuery={searchQuery}
                  />
                </Arrival>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <DmComposer employee={employee} displayName={displayName} onSent={loadMessages} />

      {/* Edit modal */}
      {editMsg && (
        <DmEditModal msg={editMsg} employee={employee} onClose={() => setEditMsg(null)} onSaved={loadMessages} />
      )}

      {/* Delete confirmation modal */}
      {deleteConfirmId && (
        <DmConfirmModal
          message={tr("このメッセージを削除しますか？", "Delete this message?")}
          onConfirm={() => confirmDelete(deleteConfirmId)}
          onCancel={() => setDeleteConfirmId(null)}
        />
      )}
    </div>
  );
}
