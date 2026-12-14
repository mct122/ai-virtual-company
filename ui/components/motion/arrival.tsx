"use client";
import { useState, type ReactNode } from "react";
import { m } from "motion/react";
import { MOTION, trackArrivals, tween, type Arrivals } from "@/lib/motion";
import { useStill } from "./motion-provider";

const NONE: ReadonlySet<string> = new Set();

/**
 * Ids of the messages that arrived while the list was open (see trackArrivals).
 * `key` names the conversation; pass `ready=false` while the first load is still running.
 */
export function useArrivals(key: string, ids: readonly string[], ready = true): ReadonlySet<string> {
  const [state, setState] = useState<Arrivals | null>(null);
  const next = ready ? trackArrivals(state, key, ids) : state;
  // Adjusting state while rendering (React's documented pattern for "derive from previous props").
  if (next !== state) setState(next);
  return next && next.key === key ? next.fresh : NONE;
}

/** Wraps one chat message: a message that just arrived fades and slides up into place. */
export function Arrival({ fresh, children, testId = "message-arrival" }: { fresh: boolean; children: ReactNode; testId?: string }) {
  const still = useStill();
  const animate = fresh && !still;
  return (
    <m.div data-testid={testId} data-fresh={animate ? "true" : undefined}
      initial={animate ? { opacity: 0, y: MOTION.enterOffsetPx } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={tween(MOTION.enterMs, !animate)}>
      {children}
    </m.div>
  );
}
