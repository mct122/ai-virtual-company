"use client";
import { useLang } from "@/lib/i18n";
import { Avatar } from "@/components/avatar";
import type { Meeting } from "@/lib/replay";

/** The whole transcript as plain text, so nothing depends on watching the replay. */
export function FullTranscript({ meeting }: { meeting: Meeting }) {
  const { tr, pick } = useLang();
  return (
    <details data-testid="full-transcript" className="mt-10 border border-line rounded-[14px] bg-panel group">
      <summary className="cursor-pointer select-none px-5 py-4 label-mono text-xs text-fg font-bold">
        {tr("会議の全文", "Full transcript")}
      </summary>
      <div className="px-5 pb-5 space-y-5">
        <div>
          <p className="label-mono text-[11px] text-neon mb-1">{tr("CEO の指示", "CEO instruction")}</p>
          <p className="text-sm text-fg whitespace-pre-wrap break-words leading-relaxed">{pick(meeting, "instruction")}</p>
        </div>
        {meeting.steps.map((s, i) => (
          <div key={i} className="flex gap-3 min-w-0">
            <Avatar name={pick(s, "name")} size="sm" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-fg">
                {pick(s, "name")} <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim">· {pick(s, "phase")}</span>
              </p>
              <p className="text-sm text-soft whitespace-pre-wrap break-words leading-relaxed">{pick(s, "content")}</p>
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
