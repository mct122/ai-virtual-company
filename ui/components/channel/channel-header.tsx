"use client";
import { Folder, Globe, Hash, Pin, Search, Settings, Siren, Users, X } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { useLang } from "@/lib/i18n";
import type { Agent, Channel } from "./types";
import { CountFlow } from "@/components/motion/count-flow";

const CH_ICON: Record<string, typeof Hash> = { general: Globe, escalation: Siren, project: Folder, custom: Hash };

/** The icon for the channel type (# while the channel is still loading). */
export function ChannelGlyph({ channel, className }: { channel: Channel | null; className: string }) {
  const Icon = channel ? (CH_ICON[channel.type] || Hash) : Hash;
  return <Icon className={className} aria-hidden="true" />;
}

const iconBtn = (active: boolean) =>
  `relative w-8 h-8 flex items-center justify-center rounded-full border transition-colors ${
    active ? "bg-neon/10 text-neon-text border-neon" : "text-dim border-transparent hover:text-neon-text hover:bg-raised"
  }`;

export function ChannelHeader({ id, channel, agents, pinnedCount, membersOpen, pinsOpen, searchOpen, onToggleMembers, onTogglePins, onToggleSearch, onOpenSettings }: {
  id: string; channel: Channel | null; agents: Agent[]; pinnedCount: number;
  membersOpen: boolean; pinsOpen: boolean; searchOpen: boolean;
  onToggleMembers: () => void; onTogglePins: () => void; onToggleSearch: () => void; onOpenSettings: () => void;
}) {
  const { tr, pick } = useLang();
  const memberCount = channel?.members?.includes("all") ? tr("全員", "Everyone") : tr(`${channel?.members?.length ?? 0}名`, `${channel?.members?.length ?? 0} members`);

  return (
    <div className="flex-shrink-0 h-16 px-4 md:px-6 border-b border-line flex items-center gap-3">
      <span className="w-9 h-9 shrink-0 rounded-[14px] border border-line bg-panel flex items-center justify-center text-neon-text">
        <ChannelGlyph channel={channel} className="w-4 h-4" />
      </span>
      <div className="min-w-0">
        <h1 className="font-semibold text-fg text-xl leading-none truncate">{channel?.name ?? id}</h1>
        {/* The description line is always there (blank while loading or when there is none), so the
            title does not move when the channel arrives (layout shift). */}
        <p data-testid="channel-description" className="text-dim text-xs mt-1 truncate max-w-md min-h-4">{channel?.description ? pick(channel, "description") : "\u00a0"}</p>
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        {channel?.projectMembers && (
          <div className="hidden sm:flex -space-x-1 mr-1">
            {channel.projectMembers.slice(0, 5).map(k => {
              const a = agents.find(ag => ag.key === k);
              return a ? (
                <div key={k} title={pick(a, "full_name")} className="rounded-full ring-2 ring-ink">
                  <Avatar name={a.full_name} size="sm" />
                </div>
              ) : null;
            })}
          </div>
        )}
        <span className="hidden sm:inline tabular-nums text-xs text-dim mr-2">{memberCount}</span>

        {/* Members button (project channels only) */}
        {channel?.type === "project" && (
          <button onClick={onToggleMembers}
            title={tr("メンバー管理", "Manage members")}
            aria-label={channel.projectMembers?.length ? tr(`メンバー管理 ${channel.projectMembers.length}`, `Manage members ${channel.projectMembers.length}`) : tr("メンバー管理", "Manage members")}
            aria-expanded={membersOpen}
            className={iconBtn(membersOpen)}>
            <Users className="w-4 h-4" aria-hidden="true" />
            {channel.projectMembers && channel.projectMembers.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 bg-neon rounded-full tabular-nums text-[9px] text-ink font-bold flex items-center justify-center">
                {channel.projectMembers.length}
              </span>
            )}
          </button>
        )}

        {/* Pin button */}
        <button onClick={onTogglePins}
          title={tr("ピン留めメッセージ", "Pinned messages")}
          aria-label={pinnedCount ? tr(`ピン留めメッセージ ${pinnedCount}`, `Pinned messages ${pinnedCount}`) : tr("ピン留めメッセージ", "Pinned messages")}
          aria-expanded={pinsOpen}
          className={iconBtn(pinsOpen)}>
          <Pin className="w-4 h-4" aria-hidden="true" />
          {pinnedCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 bg-neon rounded-full tabular-nums text-[9px] text-ink font-bold flex items-center justify-center">
              {pinnedCount}
            </span>
          )}
        </button>

        {/* Search button */}
        <button onClick={onToggleSearch}
          title={tr("メッセージを検索", "Search messages")} aria-label={tr("メッセージを検索", "Search messages")}
          aria-expanded={searchOpen}
          className={iconBtn(searchOpen)}>
          <Search className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* Settings button (all but escalation) */}
        {channel?.type !== "general" && channel?.type !== "escalation" && (
          <button onClick={onOpenSettings}
            title={tr("チャンネル設定", "Channel settings")} aria-label={tr("チャンネル設定", "Channel settings")}
            className={iconBtn(false)}>
            <Settings className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

export function ChannelSearchBar({ inputRef, query, resultCount, onChange, onClose }: {
  inputRef: React.RefObject<HTMLInputElement | null>; query: string; resultCount: number;
  onChange: (q: string) => void; onClose: () => void;
}) {
  const { tr, lang } = useLang();
  return (
    <div className="flex-shrink-0 px-6 py-2.5 border-b border-line">
      <div className="flex items-center gap-2 bg-panel border border-neon rounded-[16px] px-3 py-1.5">
        <Search className="w-4 h-4 text-dim shrink-0" aria-hidden="true" />
        <input ref={inputRef} type="search" value={query} onChange={e => onChange(e.target.value)}
          aria-label={tr("メッセージを検索", "Search messages")}
          placeholder={tr("メッセージを検索…", "Search messages…")}
          className="flex-1 bg-transparent text-sm text-fg placeholder:text-dim focus:outline-none"
          onKeyDown={e => { if (e.key === "Escape") onClose(); }}
        />
        {query && (
          <span className="tabular-nums text-xs text-neon-text" aria-live="polite">
            <CountFlow value={resultCount} text={tr(`${resultCount}件`, `${resultCount} results`)}
              suffix={tr("件", " results")} locale={lang === "ja" ? "ja-JP" : "en-US"} />
          </span>
        )}
        {query && (
          <button onClick={() => onChange("")} aria-label={tr("検索をクリア", "Clear search")}
            className="w-6 h-6 flex items-center justify-center rounded-full text-dim hover:text-neon-text transition-colors">
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
