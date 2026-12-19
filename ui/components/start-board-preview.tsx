"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { Arrival } from "@/components/motion/arrival";
import { useReducedMotion } from "@/components/board-replay/use-reduced-motion";
import type { BoardPreview } from "@/lib/board-data";
import { useLang } from "@/lib/i18n";

/** Pause before the first message and between messages (ms). Each message's own fade is MOTION.enterMs. */
export const PREVIEW_FIRST_MS = 500;
export const PREVIEW_STEP_MS = 900;

/**
 * Board-meeting preview next to the start page's headline: the CEO's instruction, then each
 * executive's first line arriving one by one, taken from the sample transcript. Every row is rendered
 * from the start (hidden until its turn), so the card never changes height. With reduced motion all
 * rows show at once. Decorative copy of the replay: the card's link leads to the full meeting.
 */
export function StartBoardPreview({ preview, href }: { preview: BoardPreview; href: string }) {
  const { tr, pick } = useLang();
  const reduced = useReducedMotion();
  const total = preview.lines.length;
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (reduced) { setShown(total); return; }
    setShown(0);
    let n = 0;
    let timer = setTimeout(function next() {
      n += 1;
      setShown(n);
      if (n < total) timer = setTimeout(next, PREVIEW_STEP_MS);
    }, PREVIEW_FIRST_MS);
    return () => clearTimeout(timer);
  }, [reduced, total]);

  const done = shown >= total;
  return (
    <aside data-testid="start-board-preview" data-shown={shown} aria-label={tr("役員会議のプレビュー", "Board meeting preview")}
      className="bg-panel border border-line rounded-[22px] p-4 md:p-5 shadow-[0_24px_60px_-28px_rgba(91,95,199,0.45)] min-w-0">
      <div className="flex items-center justify-between gap-3 mb-3">
        <p className="text-fg font-semibold text-sm">{tr("役員会議・リプレイ", "Board meeting · replay")}</p>
        <span className="pill bg-neon/10 text-neon-text inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full bg-neon ${done ? "" : "motion-safe:animate-pulse"}`} />
          {done ? tr("決定", "Decided") : tr("進行中", "Live")}
        </span>
      </div>
      <p data-testid="preview-instruction" className="text-xs text-dim bg-raised rounded-xl px-3 py-2 mb-2">
        <span className="font-semibold text-soft">CEO: </span>{pick(preview, "instruction")}
      </p>
      <ol className="space-y-1">
        {preview.lines.map((l, i) => {
          const visible = i < shown;
          const final = i === total - 1;
          const row = (
            <div className={`flex gap-2.5 rounded-xl px-2.5 py-2 ${final ? "bg-neon/5 border border-dashed border-neon/40" : ""}`}>
              <Avatar name={pick(l, "name")} size="sm" highlight={final} />
              <div className="min-w-0">
                <p className="text-xs"><span className="font-semibold text-fg">{l.role}</span> <span className="text-dim">{pick(l, "phase")}</span></p>
                <p className="text-[13px] text-soft leading-snug break-words">{pick(l, "line")}</p>
              </div>
            </div>
          );
          // A hidden row keeps its space; it mounts inside Arrival on its turn, so it fades in once.
          return (
            <li key={i} data-testid="preview-line" data-visible={visible ? "true" : undefined} aria-hidden={!visible}>
              {visible ? <Arrival fresh={!reduced} testId="preview-arrival">{row}</Arrival> : <div className="invisible">{row}</div>}
            </li>
          );
        })}
      </ol>
      <Link href={href} data-testid="preview-link"
        className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-neon-text hover:underline">
        {tr("会議を最後まで見る", "Watch the full meeting")}
        <ArrowRight aria-hidden="true" className="w-4 h-4" />
      </Link>
    </aside>
  );
}
