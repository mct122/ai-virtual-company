import { describe, it, expect } from "vitest";
import {
  chipState, timedOutRoles,
  AGENDA_SLOT, FINAL_SLOT, PARALLEL_SLOTS, STAGES, STAGE_START, TOTAL_MS,
  busyParallel, cardAt, deriveView, initialState, nextStageStart, replayReducer, stageIndexAt, toScript, typed,
  type ReplayEvent, type ReplayState, type Step,
} from "@/lib/replay";

const step = (role: string, content = `${role} text`): Step => ({ role, name: role, phase: role, content });
const MEETING = { instruction: "x", steps: [step("COO", "agenda"), step("CTO"), step("CMO"), step("CFO"), step("COO", "final")] };
const TEXTS = { agenda: "abcdefghij", parallel: ["cto-text", "cmo-text", "cfo-text"], final: "final plan" };
const run = (s: ReplayState, ...events: ReplayEvent[]) => events.reduce(replayReducer, s);

describe("lib/replay — timeline", () => {
  it("UT-UI-140 the stages are CEO → agenda → parallel → final and the replay lasts 60 s", () => {
    expect(STAGES).toEqual(["ceo", "agenda", "parallel", "final"]);
    expect(TOTAL_MS).toBe(60000);
    const starts = STAGES.map(id => STAGE_START[id]);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    // Every card finishes inside its stage, before the next one starts.
    expect(AGENDA_SLOT.done).toBeLessThanOrEqual(STAGE_START.parallel);
    for (const s of PARALLEL_SLOTS) expect(s.done).toBeLessThanOrEqual(STAGE_START.final);
    expect(FINAL_SLOT.done).toBeLessThanOrEqual(TOTAL_MS);
    expect(stageIndexAt(0)).toBe(0);
    expect(stageIndexAt(STAGE_START.agenda)).toBe(1);
    expect(stageIndexAt(STAGE_START.parallel + 1)).toBe(2);
    expect(stageIndexAt(STAGE_START.final)).toBe(3);
    expect(stageIndexAt(TOTAL_MS)).toBe(4);
    expect(nextStageStart(0)).toBe(STAGE_START.agenda);
    expect(nextStageStart(STAGE_START.final)).toBe(TOTAL_MS);
  });

  it("UT-UI-141 toScript splits agenda / CTO·CMO·CFO / final and rejects other shapes", () => {
    const s = toScript(MEETING)!;
    expect(s.agenda.content).toBe("agenda");
    expect(s.parallel.map(p => p.role)).toEqual(["CTO", "CMO", "CFO"]);
    expect(s.final.content).toBe("final");
    expect(toScript(null)).toBeNull();
    expect(toScript({ steps: undefined as unknown as Step[] })).toBeNull();
    expect(toScript({ steps: [step("COO"), step("COO")] })).toBeNull();
    expect(toScript({ steps: [step("COO"), step("CTO")] })).toBeNull();
  });

  it("UT-UI-219 toScript: the plan is the agenda speaker's last step, so a later step (a recorded PM WBS) stays out of the replay", () => {
    const withWbs = { steps: [...MEETING.steps, step("PM", "wbs")] };
    const s = toScript(withWbs)!;
    expect(s.agenda.content).toBe("agenda");
    expect(s.final.content).toBe("final");
    // Without a second step by the agenda's speaker the last other step is still the plan.
    expect(toScript({ steps: [step("COO", "agenda"), step("CTO"), step("PM", "plan")] })!.final.content).toBe("plan");
  });

  it("UT-UI-142 typed() reveals a share of the text by code point and clamps the share", () => {
    expect(typed("abcd", 0)).toBe("");
    expect(typed("abcd", 0.5)).toBe("ab");
    expect(typed("abcd", 0.3)).toBe("ab");
    expect(typed("abcd", 2)).toBe("abcd");
    expect(typed("abcd", -1)).toBe("");
    expect(typed("😀😀", 0.5)).toBe("😀");
  });

  it("UT-UI-143 a card goes waiting → thinking → writing (partial text) → done", () => {
    const slot = { think: 100, write: 200, done: 300 };
    expect(cardAt(slot, "abcd", 50)).toEqual({ phase: "waiting", text: "", progress: 0 });
    expect(cardAt(slot, "abcd", 150)).toEqual({ phase: "thinking", text: "", progress: 0 });
    expect(cardAt(slot, "abcd", 250)).toEqual({ phase: "writing", text: "ab", progress: 0.5 });
    expect(cardAt(slot, "abcd", 300)).toEqual({ phase: "done", text: "abcd", progress: 1 });
  });

  it("UT-UI-144 the three parallel cards overlap: two or more are busy at once, staggered", () => {
    const starts = PARALLEL_SLOTS.map(s => s.write);
    expect(new Set(starts).size).toBe(3); // staggered
    // While the first one is writing, the others are thinking or writing too.
    const mid = (PARALLEL_SLOTS[0].write + PARALLEL_SLOTS[0].done) / 2;
    expect(busyParallel(mid)).toBe(3);
    const v = deriveView(PARALLEL_SLOTS[1].write + 100, TEXTS);
    expect(v.parallel.map(c => c.phase)).toEqual(["writing", "writing", "thinking"]);
    expect(busyParallel(STAGE_START.final)).toBe(0);
    expect(busyParallel(mid, 1)).toBe(1);
  });

  it("UT-UI-145 deriveView marks done / active / pending stages and shows everything at the end", () => {
    const a = deriveView(STAGE_START.parallel + 10, TEXTS);
    expect(a.stageIndex).toBe(2);
    expect(a.stages).toEqual({ ceo: "done", agenda: "done", parallel: "active", final: "pending" });
    expect(a.agenda).toMatchObject({ phase: "done", text: TEXTS.agenda });
    expect(a.final.phase).toBe("waiting");
    expect(a.finished).toBe(false);
    const end = deriveView(TOTAL_MS, TEXTS);
    expect(end.finished).toBe(true);
    expect(Object.values(end.stages)).toEqual(["done", "done", "done", "done"]);
    expect(end.parallel.map(c => c.text)).toEqual(TEXTS.parallel);
    expect(end.final).toMatchObject({ phase: "done", text: TEXTS.final });
    // More parallel texts than slots reuse the last slot instead of crashing.
    expect(deriveView(TOTAL_MS, { ...TEXTS, parallel: [...TEXTS.parallel, "extra"] }).parallel[3].text).toBe("extra");
  });
});

describe("lib/replay — state machine", () => {
  it("UT-UI-146 starts idle, or playing with autoplay; PLAY / PAUSE / TOGGLE switch status", () => {
    const idle = initialState();
    expect(idle).toEqual({ status: "idle", t: 0, reduced: false });
    expect(initialState({ autoplay: true }).status).toBe("playing");
    const playing = replayReducer(idle, { type: "PLAY" });
    expect(playing.status).toBe("playing");
    expect(replayReducer(playing, { type: "PLAY" })).toBe(playing);
    const paused = replayReducer(playing, { type: "PAUSE" });
    expect(paused.status).toBe("paused");
    expect(replayReducer(paused, { type: "PAUSE" })).toBe(paused);
    expect(run(paused, { type: "TOGGLE" }).status).toBe("playing");
    expect(run(playing, { type: "TOGGLE" }).status).toBe("paused");
  });

  it("UT-UI-147 TICK advances time only while playing, ignores bad dt and ends in done", () => {
    const playing = initialState({ autoplay: true });
    expect(run(playing, { type: "TICK", dt: 500 }).t).toBe(500);
    expect(run(playing, { type: "TICK", dt: 0 })).toBe(playing);
    expect(run(playing, { type: "TICK", dt: -5 })).toBe(playing);
    expect(run(playing, { type: "TICK", dt: Number.NaN })).toBe(playing);
    const paused = run(playing, { type: "TICK", dt: 500 }, { type: "PAUSE" }, { type: "TICK", dt: 5000 });
    expect(paused).toEqual({ status: "paused", t: 500, reduced: false });
    expect(run(initialState(), { type: "TICK", dt: 500 }).t).toBe(0);
    const end = run(playing, { type: "TICK", dt: TOTAL_MS + 1 });
    expect(end).toEqual({ status: "done", t: TOTAL_MS, reduced: false });
    expect(run(end, { type: "TICK", dt: 100 })).toBe(end);
  });

  it("UT-UI-148 SKIP jumps to the next stage (starting from idle, keeping pause) and finally to the end", () => {
    let s = run(initialState(), { type: "SKIP" });
    expect(s).toMatchObject({ status: "playing", t: STAGE_START.agenda });
    s = run(s, { type: "PAUSE" }, { type: "SKIP" });
    expect(s).toMatchObject({ status: "paused", t: STAGE_START.parallel });
    s = run(s, { type: "SKIP" });
    expect(s.t).toBe(STAGE_START.final);
    s = run(s, { type: "SKIP" });
    expect(s).toEqual({ status: "done", t: TOTAL_MS, reduced: false });
    expect(run(s, { type: "SKIP" })).toEqual(s);
    expect(run(initialState(), { type: "SKIP_END" })).toEqual({ status: "done", t: TOTAL_MS, reduced: false });
  });

  it("UT-UI-149 RESTART and PLAY after the end replay from 0", () => {
    const end = run(initialState(), { type: "SKIP_END" });
    expect(run(end, { type: "RESTART" })).toEqual({ status: "playing", t: 0, reduced: false });
    expect(run(end, { type: "PLAY" })).toEqual({ status: "playing", t: 0, reduced: false });
    const mid = run(initialState({ autoplay: true }), { type: "TICK", dt: 20000 }, { type: "PAUSE" }, { type: "RESTART" });
    expect(mid).toEqual({ status: "playing", t: 0, reduced: false });
  });

  it("UT-UI-150 reduced motion: starts finished and every event keeps the finished state", () => {
    const r = initialState({ reduced: true, autoplay: true });
    expect(r).toEqual({ status: "done", t: TOTAL_MS, reduced: true });
    for (const e of [{ type: "PLAY" }, { type: "RESTART" }, { type: "SKIP" }, { type: "TOGGLE" }, { type: "TICK", dt: 50 }] as ReplayEvent[]) {
      expect(replayReducer(r, e)).toBe(r);
    }
    // Turning reduced motion on mid-play jumps to the end; turning it off keeps the end until Restart.
    const mid = run(initialState({ autoplay: true }), { type: "TICK", dt: 1000 });
    const on = run(mid, { type: "SET_REDUCED", reduced: true });
    expect(on).toEqual(r);
    expect(run({ ...r, t: 5, status: "paused" }, { type: "PLAY" })).toEqual(r);
    const off = run(on, { type: "SET_REDUCED", reduced: false });
    expect(off).toEqual({ status: "done", t: TOTAL_MS, reduced: false });
    expect(run(mid, { type: "SET_REDUCED", reduced: false })).toBe(mid);
    expect(run(off, { type: "RESTART" }).t).toBe(0);
  });
});

describe("lib/replay — auto-scroll targets", async () => {
  const { scrollTargetForStage, isTopVisible, SCROLL_KEYS } = await import("@/lib/replay");
  it("UT-UI-165 scrolls to the executive cards on entering the parallel stage and to the final plan on entering the last stage", () => {
    expect(scrollTargetForStage(1, 2)).toBe("parallel");
    expect(scrollTargetForStage(2, 3)).toBe("final");
    expect(scrollTargetForStage(0, 3)).toBe("final"); // skipped ahead
    expect(scrollTargetForStage(0, 1)).toBeNull();
    expect(scrollTargetForStage(3, 4)).toBeNull(); // finished: stay
    expect(scrollTargetForStage(3, 0)).toBeNull(); // restart never scrolls
    expect(scrollTargetForStage(2, 2)).toBeNull();
  });
  it("UT-UI-166 treats an element whose top is in the upper 60 % of the viewport as visible; page-scroll keys count as manual scrolling", () => {
    expect(isTopVisible({ top: 100 }, 800)).toBe(true);
    expect(isTopVisible({ top: 480 }, 800)).toBe(true);
    expect(isTopVisible({ top: 700 }, 800)).toBe(false);
    expect(isTopVisible({ top: -50 }, 800)).toBe(false);
    for (const k of ["PageDown", "ArrowDown", " ", "End"]) expect(SCROLL_KEYS.has(k)).toBe(true);
    expect(SCROLL_KEYS.has("Tab")).toBe(false);
  });
});

describe("lib/replay — executive status chip", () => {
  it("UT-UI-289 reads the timed_out list as lowercase roles and ignores anything else", () => {
    expect([...timedOutRoles(["cfo", "CTO", 3, null])]).toEqual(["cfo", "cto"]);
    expect(timedOutRoles(undefined).size).toBe(0);
    expect(timedOutRoles("cfo").size).toBe(0);
  });

  it("UT-UI-290 shows no_answer only once a timed-out executive's card is done", () => {
    const late = timedOutRoles(["cfo"]);
    expect(chipState("done", "CFO", late)).toBe("no_answer");
    expect(chipState("writing", "CFO", late)).toBe("writing");
    expect(chipState("waiting", "CFO", late)).toBe("waiting");
    expect(chipState("done", "CTO", late)).toBe("done");
    expect(chipState("done", "CFO", new Set())).toBe("done");
  });
});
