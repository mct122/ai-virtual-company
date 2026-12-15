"use client";
import { useEffect, useState, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AlertCircle, Folder, Hash, Inbox, LayoutGrid, MessagesSquare, Play, Presentation, Users } from "lucide-react";
import { LanguageToggle } from "@/components/language-toggle";
import { DemoBadge } from "@/components/demo-banner";
import { Avatar } from "@/components/avatar";
import { useLang } from "@/lib/i18n";
import { apiError } from "@/components/api-error";
import { StatusLegend } from "@/components/agent-status";
import { statusOf } from "@/lib/agent-status";
import { NotificationBell } from "@/components/sidebar/notification-bell";
import { CreateChannelModal, CreateProjectModal } from "@/components/sidebar/create-modals";
import { DeleteChannelDialog, DeleteErrorToast } from "@/components/sidebar/delete-channel";
import { AddButton, SectionLabel, SidebarNavLink, SidebarSkeletonRow } from "@/components/sidebar/nav-items";
import { isChannelUnread, isDmUnread, safeDecode, sortAgentsByLatest, sortByLatest } from "@/components/sidebar/unread";
import { useCollapsedSections, useSidebarData } from "@/components/sidebar/use-sidebar-data";

// Placeholder rows per section while the channel list loads: the default workspace has two system
// channels (#general, #escalations) and one project, so a first visit does not shift at all.
const SKELETON_ROWS = { channels: 2, projects: 1 };
const skeletonRows = (n: number, key: string) =>
  Array.from({ length: n }, (_, i) => <SidebarSkeletonRow key={`${key}-${i}`} />);

const ICON = "w-4 h-4";
const CH_ICON: Record<string, React.ReactNode> = {
  general: <Hash className={ICON} aria-hidden="true" />,
  escalation: <AlertCircle className={ICON} aria-hidden="true" />,
  project: <Folder className={ICON} aria-hidden="true" />,
  custom: <Hash className={ICON} aria-hidden="true" />,
};

export function CompanySidebar({ demo = false }: { demo?: boolean }) {
  const { tr, pick } = useLang();
  const router = useRouter();
  const pathname = usePathname();
  const { channels, setChannels, channelsLoaded, agents, dmSummary, statuses, openEscalations } = useSidebarData(pathname);
  const { collapsed, toggleSection } = useCollapsedSections();
  const [showCreate, setShowCreate] = useState(false);
  const [showCreateProject, setShowCreateProject] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  // Mobile (< md): the sidebar is an off-canvas drawer opened from the top bar.
  // Remember the path it was opened on, so navigating closes it without an effect.
  const [navOpenOn, setNavOpenOn] = useState<string | null>(null);
  const navToggleRef = useRef<HTMLButtonElement>(null);
  const navCloseRef = useRef<HTMLButtonElement>(null);
  const navOpen = navOpenOn === pathname;
  const setNavOpen = (open: boolean) => setNavOpenOn(open ? pathname : null);

  useEffect(() => {
    if (!navOpen) return;
    navCloseRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { setNavOpenOn(null); navToggleRef.current?.focus(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  const currentPath = safeDecode(pathname);
  const systemChannels = channels.filter(c => c.type === "general" || c.type === "escalation");
  const projectChannels = sortByLatest(channels.filter(c => c.type === "project"));
  const customChannels  = sortByLatest(channels.filter(c => c.type === "custom"));
  const sortedAgents    = sortAgentsByLatest(agents, dmSummary);
  const needsYou        = agents.filter(a => statusOf(statuses, a.key) === "needs_you").length;

  function deleteChannel(id: string, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setDeleteConfirmId(id);
    setDeleteError("");
  }

  async function confirmDeleteChannel(id: string) {
    const res = await fetch(`/api/channels/${id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({ ok: false, error: tr("通信エラー", "Network error") }));
    if (data.ok) {
      setDeleteConfirmId(null);
      setChannels(c => c.filter(ch => ch.id !== id));
      if (safeDecode(pathname) === `/channels/${id}`) router.push("/channels/general");
    } else {
      // On failure, keep the modal open and show the error as a toast
      setDeleteConfirmId(null);
      setDeleteError(apiError(data, tr, tr("削除できませんでした", "Could not delete")));
    }
  }

  // Escalation links are red with a count only while there are open escalations; neutral otherwise.
  const escalationAlert = openEscalations > 0 ? {
    danger: true,
    count: { n: openEscalations, label: tr(`未対応のエスカレーション ${openEscalations} 件`, `${openEscalations} open escalation${openEscalations === 1 ? "" : "s"}`) },
  } : {};

  function navLink(item: {
    href: string; icon: React.ReactNode; label: string; danger?: boolean; count?: { n: number; label: string };
    unread?: boolean; deletable?: string; status?: unknown;
  }) {
    return <SidebarNavLink key={item.href} {...item} active={currentPath === item.href} onDelete={deleteChannel} />;
  }

  function sectionLabel(label: string, sectionKey: string, action?: React.ReactNode) {
    return <SectionLabel label={label} sectionKey={sectionKey} action={action} collapsed={!!collapsed[sectionKey]} onToggle={toggleSection} />;
  }

  return (
    <>
      {/* Mobile top bar (hidden from md up) */}
      <div className="md:hidden flex items-center gap-3 px-3 h-12 border-b border-line bg-rail flex-shrink-0">
        <button ref={navToggleRef} type="button" onClick={() => setNavOpen(true)} data-testid="nav-toggle"
          aria-label={tr("メニューを開く", "Open menu")} aria-expanded={navOpen} aria-controls="app-sidebar"
          className="w-9 h-9 flex items-center justify-center rounded-full border border-line text-soft hover:text-neon-text hover:border-neon transition-colors">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <div className="w-7 h-7 rounded-[9px] bg-neon flex items-center justify-center text-xs font-bold text-ink">VC</div>
        <p className="text-fg font-semibold text-sm">AI Virtual Company</p>
        <DemoBadge enabled={demo} className="ml-auto" />
      </div>

      {/* Backdrop for the mobile drawer */}
      {navOpen && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" aria-hidden="true" onClick={() => setNavOpen(false)} />
      )}

      <aside id="app-sidebar" aria-label={tr("サイドバー", "Sidebar")} data-open={navOpen ? "true" : "false"}
        className={`w-60 bg-rail flex flex-col border-r border-line flex-shrink-0
          max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:w-72 max-md:max-w-[85vw] max-md:transition-transform max-md:duration-200
          md:min-h-screen ${navOpen ? "max-md:translate-x-0" : "max-md:-translate-x-full max-md:invisible"}`}>
        {/* Header */}
        <div className="px-4 py-4 border-b border-line">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[11px] bg-neon flex items-center justify-center text-sm font-bold text-ink shadow-[0_0_16px_rgba(91,95,199,0.18)]">VC</div>
            <div className="min-w-0 flex-1">
              <p className="text-fg font-semibold text-sm leading-none truncate">AI Virtual Company</p>
            </div>
            <button ref={navCloseRef} type="button" onClick={() => { setNavOpen(false); navToggleRef.current?.focus(); }}
              aria-label={tr("メニューを閉じる", "Close menu")} data-testid="nav-close"
              className="md:hidden w-8 h-8 flex items-center justify-center rounded-full text-dim hover:text-neon-text hover:bg-hover text-lg leading-none transition-colors">×</button>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <LanguageToggle />
            <DemoBadge enabled={demo} className="max-md:hidden" />
          </div>
        </div>

        {/* Nav */}
        <nav aria-label={tr("チャンネルとダイレクトメッセージ", "Channels and direct messages")} className="flex-1 overflow-auto py-2">
          {/* Entry point for first-time visitors */}
          {navLink({ href: "/start", icon: <Play className={ICON} aria-hidden="true" />, label: tr("ここから始める", "Start here") })}
          {/* System channels */}
          {sectionLabel(tr("チャンネル", "Channels"), "channels", <AddButton label={tr("チャンネルを作成", "Create channel")} onClick={() => setShowCreate(true)} />)}
          {!collapsed["channels"] && !channelsLoaded && skeletonRows(SKELETON_ROWS.channels, "ch")}
          {!collapsed["channels"] && systemChannels.map(ch => navLink({
            href: `/channels/${ch.id}`, icon: CH_ICON[ch.type], label: ch.name,
            ...(ch.type === "escalation" ? escalationAlert : {}), unread: isChannelUnread(ch, pathname),
          }))}
          {!collapsed["channels"] && navLink({ href: "/board-meeting", icon: <Presentation className={ICON} aria-hidden="true" />, label: "board-meeting" })}

          {/* Project channels - newest first */}
          {sectionLabel(tr("プロジェクト", "Projects"), "projects", <AddButton label={tr("プロジェクトを作成", "Create project")} onClick={() => setShowCreateProject(true)} />)}
          {!collapsed["projects"] && !channelsLoaded && skeletonRows(SKELETON_ROWS.projects, "pr")}
          {!collapsed["projects"] && projectChannels.map(ch => navLink({
            href: `/channels/${ch.id}`, icon: CH_ICON.project, label: pick(ch, "name"), unread: isChannelUnread(ch, pathname), deletable: ch.id,
          }))}

          {/* Custom channels - newest first */}
          {customChannels.length > 0 && (
            <>
              {sectionLabel(tr("カスタム", "Custom"), "custom")}
              {!collapsed["custom"] && customChannels.map(ch => navLink({
                href: `/channels/${ch.id}`, icon: CH_ICON.custom, label: ch.name, unread: isChannelUnread(ch, pathname), deletable: ch.id,
              }))}
            </>
          )}

          {/* Company pages (otherwise only reachable by typing the URL) */}
          {sectionLabel(tr("ワークスペース", "Workspace"), "workspace")}
          {!collapsed["workspace"] && [
            { href: "/roster", icon: <Users className={ICON} aria-hidden="true" />, label: tr("社員名簿", "Roster") },
            { href: "/projects", icon: <LayoutGrid className={ICON} aria-hidden="true" />, label: tr("プロジェクト", "Projects") },
            { href: "/escalations", icon: CH_ICON.escalation, label: tr("エスカレーション", "Escalations"), ...escalationAlert },
            { href: "/inbox", icon: <Inbox className={ICON} aria-hidden="true" />, label: tr("受信箱", "Inbox") },
            { href: "/chat", icon: <MessagesSquare className={ICON} aria-hidden="true" />, label: tr("チャット", "Chat") },
          ].map(item => navLink(item))}

          {/* Team (DMs) with status lights - newest first */}
          {sectionLabel(agents.length ? tr(`チーム · ${agents.length}エージェント`, `Team · ${agents.length} agents`) : tr("チーム", "Team"), "dms",
            collapsed["dms"] && needsYou > 0
              ? <span data-testid="team-needs-you" className="pill bg-amber/15 text-warn">{tr(`${needsYou}人が確認待ち`, `${needsYou} need${needsYou === 1 ? "s" : ""} you`)}</span>
              : undefined)}
          {!collapsed["dms"] && <StatusLegend />}
          {!collapsed["dms"] && sortedAgents.map(a => navLink({
            href: `/dm/${a.key}`, icon: <Avatar name={pick(a, "full_name")} size="sm" />, label: pick(a, "full_name"),
            unread: isDmUnread(a.key, dmSummary, pathname), status: statusOf(statuses, a.key),
          }))}
        </nav>

        {/* CEO info */}
        <div className="px-4 py-3 border-t border-line flex items-center gap-2">
          <Avatar name="CEO" size="sm" highlight />
          <div className="flex-1 min-w-0">
            <p className="text-fg text-sm font-semibold leading-tight">CEO</p>
            <p className="text-dim text-xs leading-tight mt-0.5">{tr("あなた", "You")}</p>
          </div>
          <NotificationBell />
        </div>
      </aside>

      {showCreate && (
        <CreateChannelModal
          agents={agents}
          onClose={() => setShowCreate(false)}
          onCreated={ch => { setChannels(c => [...c, ch]); setShowCreate(false); }}
        />
      )}
      {showCreateProject && (
        <CreateProjectModal
          onClose={() => setShowCreateProject(false)}
          onCreated={ch => {
            setChannels(c => [...c, ch]);
            setShowCreateProject(false);
            router.push(`/channels/${ch.id}`);
          }}
        />
      )}

      {deleteConfirmId && (
        <DeleteChannelDialog
          channelId={deleteConfirmId}
          onCancel={() => setDeleteConfirmId(null)}
          onConfirm={() => confirmDeleteChannel(deleteConfirmId)}
        />
      )}

      {deleteError && <DeleteErrorToast message={deleteError} onClose={() => setDeleteError("")} />}
    </>
  );
}
