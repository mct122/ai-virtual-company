"use client";
import { Search } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { formatDate, isSameDay } from "@/lib/chat-format";
import { ChannelGlyph } from "./channel-header";
import { MessageBubble } from "./message-bubble";
import { Arrival, useArrivals } from "@/components/motion/arrival";
import type { Agent, Channel, Message } from "./types";

function MessageSkeleton() {
  return (
    <div className="space-y-5 pt-4 px-3">
      {[...Array(4)].map((_, i) => (
        <div key={i} className="flex gap-3">
          <div className="w-9 h-9 rounded-full bg-raised border border-line flex-shrink-0 animate-pulse" />
          <div className="flex-1 space-y-2 pt-1">
            <div className="h-2.5 w-28 bg-raised rounded-sm animate-pulse" />
            <div className={`h-3 bg-raised rounded-sm animate-pulse ${i % 2 === 0 ? "w-2/3" : "w-1/2"}`} />
            <div className={`h-3 bg-raised rounded-sm animate-pulse ${i % 2 === 0 ? "w-1/3" : "w-2/5"}`} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Skeleton, empty state or the day-grouped message list of a channel. */
export function ChannelMessages({ id, channel, agents, loading, messages, searchQuery, pinnedIds, bookmarkedIds, onReload, onEdit, onDelete, onPin, onBookmark }: {
  id: string; channel: Channel | null; agents: Agent[]; loading: boolean; messages: Message[]; searchQuery: string;
  pinnedIds: string[]; bookmarkedIds: string[];
  onReload: () => void; onEdit: (msg: Message) => void; onDelete: (msgId: string) => void;
  onPin: (msgId: string, pinned: boolean) => void; onBookmark: (msgId: string) => void;
}) {
  const { tr, pick, locale } = useLang();
  // Messages that arrive while the channel is open slide in; the history it opens with does not.
  const fresh = useArrivals(id, messages.map(m => m.id), !loading);

  if (loading) return <MessageSkeleton />;

  if (messages.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center text-dim">
        {searchQuery
          ? <><Search className="w-10 h-10 mb-4 text-dim" aria-hidden="true" /><p className="text-soft">{tr(`「${searchQuery}」に一致するメッセージはありません`, `No messages match "${searchQuery}"`)}</p></>
          : <><span className="w-16 h-16 mb-5 rounded-[14px] border border-line bg-panel flex items-center justify-center text-neon shadow-[0_0_32px_rgba(198,255,0,0.15)]">
                <ChannelGlyph channel={channel} className="w-7 h-7" />
              </span>
              <p className="font-sans font-bold tracking-tight text-fg text-2xl">{tr(`# ${channel?.name ?? id} へようこそ`, `Welcome to # ${channel?.name ?? id}`)}</p>
              <p className="text-sm mt-2 text-dim">{pick(channel, "description") || tr("メッセージを送って会話を始めましょう", "Send a message to start the conversation")}</p></>
        }
      </div>
    );
  }

  return (
    <>
      {messages.map((msg, i) => {
        const prev = messages[i - 1];
        const showDate = !prev || !isSameDay(prev.createdAt, msg.createdAt);
        return (
          <div key={msg.id}>
            {showDate && (
              <div className="flex items-center gap-3 my-5 px-3">
                <div className="flex-1 h-px bg-line" />
                <span className="label-mono text-dim text-[11px] px-2">{formatDate(msg.createdAt, locale)}</span>
                <div className="flex-1 h-px bg-line" />
              </div>
            )}
            <Arrival fresh={fresh.has(msg.id)}>
              <MessageBubble
                msg={msg} channelId={id} agents={agents}
                onReactionUpdate={onReload}
                onEdit={onEdit}
                onDelete={onDelete}
                onPin={onPin}
                isPinned={pinnedIds.includes(msg.id)}
                isBookmarked={bookmarkedIds.includes(msg.id)}
                onBookmark={onBookmark}
                searchQuery={searchQuery}
              />
            </Arrival>
          </div>
        );
      })}
    </>
  );
}
