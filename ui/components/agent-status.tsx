"use client";
import { useLang } from "@/lib/i18n";
import { AGENT_STATUSES, normalizeStatus, type AgentStatus } from "@/lib/agent-status";

const DOT_CLASS: Record<AgentStatus, string> = {
  working: "bg-neon shadow-[0_0_6px_rgba(91,95,199,0.5)]",
  needs_you: "bg-amber shadow-[0_0_6px_rgba(232,162,0,0.5)]",
  idle: "bg-line-strong",
};

/** Localized name of a status (also the dot's accessible name). */
export function useStatusLabel() {
  const { tr } = useLang();
  return (status: AgentStatus) => status === "working" ? tr("作業中", "Working")
    : status === "needs_you" ? tr("あなたの判断待ち", "Needs you")
    : tr("待機中", "Idle");
}

/** A status light. Not colour alone: it has role="img" and a spoken label. Unknown values → idle. */
export function StatusDot({ status, className = "" }: { status: unknown; className?: string }) {
  const label = useStatusLabel();
  const s = normalizeStatus(status);
  return (
    <span role="img" aria-label={label(s)} title={label(s)} data-status={s}
      className={`inline-block w-2 h-2 rounded-full shrink-0 ${DOT_CLASS[s]} ${className}`} />
  );
}

/** Small key under the team heading: ● Working ● Needs you ● Idle. */
export function StatusLegend() {
  const label = useStatusLabel();
  return (
    <ul data-testid="status-legend" className="flex flex-wrap gap-x-3 gap-y-1 px-4 pb-1.5 text-xs text-dim">
      {AGENT_STATUSES.map(s => (
        <li key={s} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`inline-block w-2 h-2 rounded-full ${DOT_CLASS[s]}`} />
          {label(s)}
        </li>
      ))}
    </ul>
  );
}
