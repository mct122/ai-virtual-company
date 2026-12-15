"use client";
import Link from "next/link";
import { useLang } from "@/lib/i18n";
import { StatusDot } from "@/components/agent-status";

// Module-level components (stable types): a component declared during render would remount the
// links on every poll and drop keyboard focus.

export function SidebarNavLink({ href, icon, label, active, danger, count, unread, deletable, status, onDelete }: {
  href: string; icon: React.ReactNode; label: string; active: boolean; danger?: boolean; unread?: boolean;
  /** Open items: a red count badge (with an accessible name) when above zero, nothing otherwise. */
  count?: { n: number; label: string };
  deletable?: string; status?: unknown; onDelete?: (id: string, e: React.MouseEvent) => void;
}) {
  const { tr } = useLang();
  return (
    <div className="group relative mx-2">
      <Link href={href} aria-current={active ? "page" : undefined}
        className={`flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-[10px] text-sm transition-colors ${
        active ? "bg-neon/10 text-neon-text font-medium"
        : danger ? "text-red-700 hover:bg-hover hover:text-red-600"
        : unread ? "text-fg font-semibold hover:bg-hover"
        : "text-soft hover:bg-hover hover:text-fg"
      }`}>
        <span className={`w-7 flex justify-center text-xs shrink-0 ${
          active ? "text-neon-text" : danger ? "text-red-700" : "text-dim"
        }`}>{icon}</span>
        <span className="truncate flex-1">{label}</span>
        {/* Status light on the avatar's corner (after the name in reading order). */}
        {status !== undefined && (
          <StatusDot status={status} className="absolute left-[1.825rem] top-[1.45rem] ring-2 ring-rail" />
        )}
        {count && count.n > 0 && (
          <span data-testid="nav-count"
            className="min-w-5 h-5 px-1.5 rounded-full bg-red-700 text-white text-xs font-semibold tabular-nums leading-none flex items-center justify-center flex-shrink-0">
            <span aria-hidden="true">{count.n}</span>
            <span className="sr-only">{count.label}</span>
          </span>
        )}
        {unread && (
          <span className="w-1.5 h-1.5 rounded-full bg-neon flex-shrink-0 shadow-[0_0_6px_rgba(91,95,199,0.5)]" role="img" aria-label={tr("未読", "Unread")} />
        )}
      </Link>
      {deletable && (
        <button
          onClick={(e) => onDelete?.(deletable, e)}
          className="absolute right-1 top-1/2 -translate-y-1/2 hidden group-hover:flex group-focus-within:flex items-center justify-center w-5 h-5 rounded-full text-dim hover:text-red-700 hover:bg-red-500/10 text-xs transition-colors"
          title={tr("削除", "Delete")} aria-label={tr("削除", "Delete")}
        >×</button>
      )}
    </div>
  );
}

/**
 * A placeholder row with exactly the height of a SidebarNavLink (28 px: py-1 + one line of text-sm),
 * shown while the channel list loads so the sections below it stay where they are.
 */
export function SidebarSkeletonRow() {
  return (
    <div data-testid="sidebar-skeleton" aria-hidden="true" className="mx-2 h-7 flex items-center gap-2 pl-1.5 pr-3">
      <span className="w-7 flex justify-center shrink-0"><span className="w-2.5 h-2.5 rounded-sm bg-raised" /></span>
      <span className="h-2.5 w-24 rounded-full bg-raised animate-pulse motion-reduce:animate-none" />
    </div>
  );
}

export function SectionLabel({ label, action, sectionKey, collapsed, onToggle }: {
  label: string; action?: React.ReactNode; sectionKey?: string; collapsed: boolean; onToggle: (key: string) => void;
}) {
  const isCollapsed = sectionKey ? collapsed : false;
  return (
    <div className="flex items-center justify-between px-4 pt-5 pb-1 group/section">
      <button
        onClick={() => sectionKey && onToggle(sectionKey)}
        aria-expanded={sectionKey ? !isCollapsed : undefined}
        className={`flex items-center gap-1 text-dim text-xs font-medium ${sectionKey ? "hover:text-fg transition-colors cursor-pointer" : "cursor-default"}`}
      >
        {sectionKey && (
          <span aria-hidden="true" className="text-xs transition-transform duration-150" style={{ display: "inline-block", transform: isCollapsed ? "rotate(-90deg)" : "rotate(0deg)" }}>▾</span>
        )}
        {label}
      </button>
      {action}
    </div>
  );
}

export function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button onClick={onClick}
      className="w-5 h-5 flex items-center justify-center rounded-full text-dim hover:text-neon-text hover:bg-hover text-sm leading-none transition-colors" title={label} aria-label={label}>+</button>
  );
}
