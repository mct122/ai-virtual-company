/**
 * Motion timings and helpers for the demo pages (board-meeting replay, channels, DMs).
 *
 * Rules, unit tested here and checked in the browser by the e2e suite:
 * - every UI transition (enter, hand-off, chip pop) ends within MAX_TRANSITION_MS, delay included;
 * - only opacity and transform move, so nothing shifts the layout;
 * - with prefers-reduced-motion (or before the motion features have loaded) the final state is
 *   shown at once: no duration, no delay.
 */

/** Upper bound for any UI transition, start to finish, in ms. */
export const MAX_TRANSITION_MS = 300;

export const MOTION = {
  /** A chat message or a typed replay answer fading / sliding in. */
  enterMs: 200,
  /** The COO's final-plan card arriving after the hand-off. */
  cardMs: 250,
  /** A hand-off chip (CTO / CMO / CFO) lighting up or popping in. */
  chipMs: 180,
  /** Delay between chips, capped so the last chip still ends within MAX_TRANSITION_MS. */
  chipStepMs: 40,
  chipMaxDelayMs: 120,
  /** Distance (px) an entering element travels. */
  enterOffsetPx: 8,
} as const;

/** Ease-out (fast start, gentle stop), as a cubic-bezier. */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export type Tween = { duration: number; delay: number; ease?: readonly [number, number, number, number] };

/** A tween for motion, in seconds. When `still` (reduced motion): no duration, no delay. */
export function tween(ms: number, still: boolean, delayMs = 0): Tween {
  if (still) return { duration: 0, delay: 0 };
  return { duration: ms / 1000, delay: delayMs / 1000, ease: EASE_OUT };
}

/** Delay before chip number `index` (0-based) appears, in ms. */
export function chipDelayMs(index: number, still: boolean): number {
  if (still) return 0;
  return Math.min(Math.max(0, index) * MOTION.chipStepMs, MOTION.chipMaxDelayMs);
}

/**
 * Which messages arrived after a list was first shown.
 * `seen` holds every id shown so far for `key` (a channel or DM); `fresh` the ids that were not there
 * the previous time. The first list for a key is the baseline: nothing in it is fresh, so a page
 * never animates the history it opens with — only messages that arrive while it is open.
 */
export type Arrivals = { key: string; seen: ReadonlySet<string>; fresh: ReadonlySet<string> };

const NONE: ReadonlySet<string> = new Set();

/** Next arrivals state, or `prev` itself (same object) when nothing changed. */
export function trackArrivals(prev: Arrivals | null, key: string, ids: readonly string[]): Arrivals {
  if (!prev || prev.key !== key) return { key, seen: new Set(ids), fresh: NONE };
  const added = ids.filter(id => !prev.seen.has(id));
  if (added.length === 0) return prev;
  return { key, seen: new Set([...prev.seen, ...added]), fresh: new Set(added) };
}

/** Hand-off chip state for one executive: still working, answer in, or passed on to the COO. */
export type HandoffState = "pending" | "ready" | "sent";

export function handoffState(cardDone: boolean, finalStarted: boolean): HandoffState {
  if (finalStarted) return "sent";
  return cardDone ? "ready" : "pending";
}
