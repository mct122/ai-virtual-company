"use client";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowDown } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { ChannelHeader, ChannelSearchBar } from "@/components/channel/channel-header";
import { ChannelMessages } from "@/components/channel/message-list";
import { ChatInput } from "@/components/channel/chat-input";
import { ChannelSettingsModal, ConfirmModal, EditModal } from "@/components/channel/modals";
import { MembersPanel, PinsPanel } from "@/components/channel/side-panels";
import { postJson, useChannelData, useChannelMessages } from "@/components/channel/use-channel-data";
import type { Attachment, Message } from "@/components/channel/types";

export default function ChannelPage() {
  const { id } = useParams<{ id: string }>();
  const { tr } = useLang();
  const { channel, setChannel, agents, pinnedIds, bookmarkedIds, channelMissing, toggleBookmark, togglePin, forgetPin } = useChannelData(id);
  const { messages, initialLoading, loadFailed, loadMessages, bottomRef } = useChannelMessages(id);
  const [sending, setSending] = useState(false);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [pinsOpen, setPinsOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [editMsg, setEditMsg] = useState<Message | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Search toggle
  useEffect(() => {
    if (searchOpen) setTimeout(() => searchInputRef.current?.focus(), 50);
  }, [searchOpen]);

  function handleScroll() {
    const el = scrollAreaRef.current;
    if (!el) return;
    setShowScrollBtn(el.scrollHeight - el.scrollTop - el.clientHeight > 200);
  }

  async function send(content: string, mentions: string[], attachments: Attachment[]) {
    setSending(true);
    const res = await postJson(`/api/channels/${id}/messages`, "POST", { content, mentions, attachments });
    setSending(false);
    loadMessages();
    return !!res?.ok;
  }

  async function confirmDelete(msgId: string) {
    const res = await postJson(`/api/channels/${id}/messages`, "DELETE", { msgId });
    setDeleteConfirmId(null);
    loadMessages();
    if (res?.ok) forgetPin(msgId);
  }

  // Search filter
  const displayMessages = searchQuery
    ? messages.filter(m => m.content.toLowerCase().includes(searchQuery.toLowerCase()) || m.author.toLowerCase().includes(searchQuery.toLowerCase()))
    : messages;

  if (channelMissing) {
    return (
      <div className="h-full overflow-auto" data-testid="channel-not-found">
        <div className="max-w-3xl mx-auto px-5 md:px-10 py-16">
          <p className="label-mono text-xs text-neon mb-3">{tr("// 404 · チャンネル", "// 404 · CHANNEL")}</p>
          <h1 className="page-title text-[36px] md:text-[52px] text-fg break-words">{tr("チャンネルが見つかりません", "Channel not found")}</h1>
          <p className="text-soft mt-5">{tr(`「#${id}」というチャンネルはありません。`, `There is no channel called "#${id}".`)}</p>
          <Link href="/channels/general" className="inline-block mt-8 bg-neon hover:bg-neon-hover text-ink font-semibold text-sm px-4 py-2 rounded-lg transition-colors">
            {tr("#general に戻る", "Back to #general")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full relative">
      <ChannelHeader
        id={id} channel={channel} agents={agents} pinnedCount={pinnedIds.length}
        membersOpen={membersOpen} pinsOpen={pinsOpen} searchOpen={searchOpen}
        onToggleMembers={() => { setMembersOpen(p => !p); if (pinsOpen) setPinsOpen(false); }}
        onTogglePins={() => { setPinsOpen(p => !p); if (membersOpen) setMembersOpen(false); }}
        onToggleSearch={() => { setSearchOpen(p => !p); if (searchOpen) setSearchQuery(""); }}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Search bar */}
      {searchOpen && (
        <ChannelSearchBar
          inputRef={searchInputRef} query={searchQuery} resultCount={displayMessages.length}
          onChange={setSearchQuery}
          onClose={() => { setSearchOpen(false); setSearchQuery(""); }}
        />
      )}

      {loadFailed && (
        <p role="alert" data-testid="load-error" className="flex-shrink-0 mx-4 mt-3 text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
          {tr("メッセージを読み込めませんでした。自動で再試行します…", "Couldn't load messages. Retrying automatically…")}
        </p>
      )}

      {/* Messages */}
      <div ref={scrollAreaRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-4 py-4">
        <ChannelMessages
          id={id} channel={channel} agents={agents} loading={initialLoading}
          messages={displayMessages} searchQuery={searchQuery}
          pinnedIds={pinnedIds} bookmarkedIds={bookmarkedIds}
          onReload={loadMessages} onEdit={setEditMsg} onDelete={setDeleteConfirmId}
          onPin={togglePin} onBookmark={toggleBookmark}
        />
        <div ref={bottomRef} />
      </div>

      {/* Jump to bottom */}
      {showScrollBtn && !pinsOpen && (
        <button onClick={() => bottomRef.current?.scrollIntoView({ behavior: "smooth" })} aria-label={tr("最新メッセージへ移動", "Jump to latest")}
          className="absolute bottom-28 right-8 w-10 h-10 bg-neon hover:bg-neon-hover rounded-full shadow-[0_0_24px_rgba(198,255,0,0.35)] flex items-center justify-center text-ink transition-all z-10">
          <ArrowDown className="w-4 h-4" strokeWidth={2.5} aria-hidden="true" />
        </button>
      )}

      {/* Input */}
      <div className="flex-shrink-0 px-3 md:px-6 py-3 md:py-4 border-t border-line">
        <ChatInput
          agents={agents}
          onSubmit={send}
          disabled={sending}
          channelMembers={channel?.projectMembers ?? (channel?.members?.includes("all") ? undefined : channel?.members)}
        />
        {sending && <p className="label-mono text-dim text-[11px] mt-2 text-center">{tr("送信中... エージェントが対応します", "Sending… the agents will respond")}</p>}
      </div>

      {/* Members panel */}
      {membersOpen && channel?.type === "project" && (
        <MembersPanel
          channelId={id}
          agents={agents}
          projectMembers={channel.projectMembers ?? []}
          onClose={() => setMembersOpen(false)}
          onUpdate={newMembers => setChannel(prev => prev ? { ...prev, projectMembers: newMembers } : prev)}
        />
      )}

      {/* Pins panel */}
      {pinsOpen && (
        <PinsPanel
          pinnedIds={pinnedIds}
          messages={messages}
          onClose={() => setPinsOpen(false)}
          onUnpin={id_ => togglePin(id_, true)}
        />
      )}

      {/* Edit modal */}
      {editMsg && (
        <EditModal
          msg={editMsg}
          channelId={id}
          onClose={() => setEditMsg(null)}
          onSaved={loadMessages}
        />
      )}

      {/* Channel settings modal */}
      {settingsOpen && channel && (
        <ChannelSettingsModal
          channel={channel}
          onClose={() => setSettingsOpen(false)}
          onSaved={updated => setChannel(updated)}
        />
      )}

      {/* Delete confirmation modal */}
      {deleteConfirmId && (
        <ConfirmModal
          message={tr("このメッセージを削除しますか？", "Delete this message?")}
          onConfirm={() => confirmDelete(deleteConfirmId)}
          onCancel={() => setDeleteConfirmId(null)}
        />
      )}
    </div>
  );
}
