/**
 * Board meeting replay: a pure, framework-free timeline.
 *
 * The replay is a function of one number, the elapsed time `t` (ms). A reducer moves `t`
 * (PLAY / PAUSE / TOGGLE / SKIP / SKIP_END / RESTART / TICK / SET_REDUCED) and `deriveView`
 * turns `t` plus the meeting text into what is on screen. React only owns the timer.
 *
 * Timeline at normal speed (TOTAL_MS = 60 s), independent of text length and language:
 *   0 – 4 s    CEO      the instruction is handed to the board
 *   4 – 16 s   Agenda   COO thinks, then types the agenda
 *   16 – 42 s  Parallel CTO, CMO and CFO think and type at the same time, staggered so they overlap
 *   42 – 60 s  Final    COO thinks, then types the merged plan
 * Typed text reveals a share of the characters proportional to the elapsed writing time.
 */

export type Step = { role: string; name: string; phase: string; content: string; [k: string]: string };
export type Meeting = { instruction: string; steps: Step[]; [k: string]: unknown };

export type ReplayScript = { agenda: Step; parallel: Step[]; final: Step };

export const STAGES = ["ceo", "agenda", "parallel", "final"] as const;
export type StageId = (typeof STAGES)[number];

/** Stage start times (ms). The replay ends at TOTAL_MS. */
export const STAGE_START: Record<StageId, number> = { ceo: 0, agenda: 4000, parallel: 16000, final: 42000 };
export const TOTAL_MS = 60000;

/** A card that thinks from `think` to `write`, then types until `done`. */
export type Slot = { think: number; write: number; done: number };

export const AGENDA_SLOT: Slot = { think: 4000, write: 6000, done: 15000 };
/** CTO, CMO, CFO: same start, different thinking time, so their typing overlaps. */
export const PARALLEL_SLOTS: Slot[] = [
  { think: 16000, write: 18500, done: 31000 },
  { think: 16000, write: 21000, done: 35000 },
  { think: 16000, write: 23500, done: 39500 },
];
export const FINAL_SLOT: Slot = { think: 42000, write: 44500, done: 58000 };

export const PARALLEL_ROLES = ["CTO", "CMO", "CFO"];

/**
 * Split a transcript into agenda → parallel opinions → final plan.
 * Parallel steps are the CTO / CMO / CFO ones; the agenda is the first other step, the plan the last
 * later step by the same speaker (the COO merges what it asked for), else the last other step. So a
 * step after the plan (e.g. a recorded meeting's PM work breakdown) stays out of the replay and is
 * shown in the full transcript only.
 * Returns null when the transcript does not have that shape.
 */
export function toScript(meeting: Pick<Meeting, "steps"> | null | undefined): ReplayScript | null {
  const steps = meeting?.steps;
  if (!Array.isArray(steps)) return null;
  const parallel = steps.filter(s => PARALLEL_ROLES.includes(s.role));
  const others = steps.filter(s => !PARALLEL_ROLES.includes(s.role));
  if (others.length < 2 || parallel.length === 0) return null;
  const later = others.slice(1);
  const final = [...later].reverse().find(s => s.role === others[0].role) ?? later[later.length - 1];
  return { agenda: others[0], parallel: parallel.slice(0, PARALLEL_SLOTS.length), final };
}

// ---- State machine ---------------------------------------------------------------------

export type Status = "idle" | "playing" | "paused" | "done";
export type ReplayState = { status: Status; t: number; reduced: boolean };
export type ReplayEvent =
  | { type: "PLAY" } | { type: "PAUSE" } | { type: "TOGGLE" }
  | { type: "SKIP" } | { type: "SKIP_END" } | { type: "RESTART" }
  | { type: "TICK"; dt: number }
  | { type: "SET_REDUCED"; reduced: boolean };

const FINISHED = (reduced: boolean): ReplayState => ({ status: "done", t: TOTAL_MS, reduced });

/** Initial state. With reduced motion the replay starts (and stays) finished. */
export function initialState({ reduced = false, autoplay = false } = {}): ReplayState {
  if (reduced) return FINISHED(true);
  return { status: autoplay ? "playing" : "idle", t: 0, reduced: false };
}

/** Start of the stage after the one `t` is in, or TOTAL_MS from the last stage. */
export function nextStageStart(t: number): number {
  for (const id of STAGES) if (STAGE_START[id] > t) return STAGE_START[id];
  return TOTAL_MS;
}

export function replayReducer(state: ReplayState, event: ReplayEvent): ReplayState {
  if (event.type === "SET_REDUCED") {
    if (event.reduced) return FINISHED(true);
    return state.reduced ? { ...state, reduced: false } : state;
  }
  // Reduced motion: every control shows the finished meeting, without animation.
  if (state.reduced) return state.status === "done" && state.t === TOTAL_MS ? state : FINISHED(true);
  switch (event.type) {
    case "PLAY":
      if (state.status === "done") return { ...state, status: "playing", t: 0 };
      return state.status === "playing" ? state : { ...state, status: "playing" };
    case "PAUSE":
      return state.status === "playing" ? { ...state, status: "paused" } : state;
    case "TOGGLE":
      return replayReducer(state, { type: state.status === "playing" ? "PAUSE" : "PLAY" });
    case "SKIP": {
      const t = nextStageStart(state.t);
      if (t >= TOTAL_MS) return FINISHED(false);
      // Skipping from idle starts the replay; a paused replay stays paused.
      return { ...state, t, status: state.status === "paused" ? "paused" : "playing" };
    }
    case "SKIP_END":
      return FINISHED(false);
    case "RESTART":
      return { ...state, status: "playing", t: 0 };
    case "TICK": {
      if (state.status !== "playing" || !(event.dt > 0)) return state;
      const t = state.t + event.dt;
      return t >= TOTAL_MS ? FINISHED(false) : { ...state, t };
    }
  }
}

// ---- Derived view ----------------------------------------------------------------------

export type CardPhase = "waiting" | "thinking" | "writing" | "done";
export type CardView = { phase: CardPhase; text: string; progress: number };
export type StageStatus = "pending" | "active" | "done";

export type ReplayView = {
  /** 0..3 = the active stage; 4 = finished. */
  stageIndex: number;
  stages: Record<StageId, StageStatus>;
  agenda: CardView;
  parallel: CardView[];
  final: CardView;
  finished: boolean;
};

/** Index of the stage `t` falls in (4 once the replay is over). */
export function stageIndexAt(t: number): number {
  if (t >= TOTAL_MS) return STAGES.length;
  let idx = 0;
  STAGES.forEach((id, i) => { if (t >= STAGE_START[id]) idx = i; });
  return idx;
}

/** First `share` (0..1) of the text, by code point, so surrogate pairs are never split. */
export function typed(text: string, share: number): string {
  const chars = Array.from(text);
  const n = Math.ceil(chars.length * Math.min(1, Math.max(0, share)));
  return chars.slice(0, n).join("");
}

export function cardAt(slot: Slot, text: string, t: number): CardView {
  if (t < slot.think) return { phase: "waiting", text: "", progress: 0 };
  if (t < slot.write) return { phase: "thinking", text: "", progress: 0 };
  if (t < slot.done) {
    const progress = (t - slot.write) / (slot.done - slot.write);
    return { phase: "writing", text: typed(text, progress), progress };
  }
  return { phase: "done", text, progress: 1 };
}

/** The chip on one executive card. "no_answer" replaces "done" for an executive that ran out of time. */
export type ChipState = CardPhase | "no_answer";

/**
 * Executives that ran out of time, from a transcript's `timed_out` list (written by the board
 * meeting as lowercase keys, e.g. ["cfo"]). Anything that is not a list of strings counts as none.
 */
export function timedOutRoles(value: unknown): Set<string> {
  if (!Array.isArray(value)) return new Set();
  return new Set(value.filter((v): v is string => typeof v === "string").map(v => v.toLowerCase()));
}

/** What the chip on an executive card says: its phase, or "no_answer" once a timed-out card is done. */
export function chipState(phase: CardPhase, role: string, timedOut: Set<string>): ChipState {
  return phase === "done" && timedOut.has(role.toLowerCase()) ? "no_answer" : phase;
}

/** What the screen shows at time `t` for the given texts (already in the visitor's language). */
export function deriveView(
  t: number,
  texts: { agenda: string; parallel: string[]; final: string },
): ReplayView {
  const stageIndex = stageIndexAt(t);
  const stages = Object.fromEntries(STAGES.map((id, i) => [
    id, i < stageIndex ? "done" : i === stageIndex ? "active" : "pending",
  ])) as Record<StageId, StageStatus>;
  return {
    stageIndex,
    stages,
    agenda: cardAt(AGENDA_SLOT, texts.agenda, t),
    parallel: texts.parallel.map((text, i) => cardAt(PARALLEL_SLOTS[i] ?? PARALLEL_SLOTS[PARALLEL_SLOTS.length - 1], text, t)),
    final: cardAt(FINAL_SLOT, texts.final, t),
    finished: stageIndex === STAGES.length,
  };
}

/** How many parallel cards are thinking or writing at `t` (≥ 2 means they visibly overlap). */
export function busyParallel(t: number, count = PARALLEL_SLOTS.length): number {
  return PARALLEL_SLOTS.slice(0, count).filter(s => t >= s.think && t < s.done).length;
}

// ---------------------------------------------------------------------------
// Auto-scroll: which part of the page to bring into view when the stage changes.
// Pure so it can be unit-tested; the component decides whether scrolling is allowed.

export type ScrollTarget = "parallel" | "final";

/**
 * When the replay moves into the parallel stage, the three executive cards should come into
 * view; when the final plan starts, the final plan box. Moving backwards (restart) or staying in
 * the same stage never scrolls.
 */
export function scrollTargetForStage(prevStage: number, nextStage: number): ScrollTarget | null {
  if (nextStage <= prevStage) return null;
  const parallel = STAGES.indexOf("parallel");
  const final = STAGES.indexOf("final");
  if (nextStage === final) return "final";
  if (nextStage === parallel) return "parallel";
  return null;
}

/** True when the top of an element is already comfortably on screen (upper 60 % of the viewport). */
export function isTopVisible(rect: { top: number }, viewportHeight: number): boolean {
  return rect.top >= 0 && rect.top <= viewportHeight * 0.6;
}

/** Keys that scroll the page; pressing one counts as the user taking over scrolling. */
export const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
