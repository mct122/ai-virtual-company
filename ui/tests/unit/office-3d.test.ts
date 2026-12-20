import { describe, it, expect } from "vitest";
import {
  BUBBLE_MAX, EXEC_DOORS, HANDOFF_MS, WALK_END, WALK_START, bubbleFor, bubbleText, bubblesAt, deskPositions,
  easeInOut, liveSpeaker, planFlight, pmHasPlan, seatOf, walkProgress,
} from "@/lib/office-3d";
import { FINAL_SLOT, PARALLEL_SLOTS, STAGE_START, TOTAL_MS, deriveView } from "@/lib/replay";

const TEXTS = { agenda: "Agenda text", parallel: ["CTO says", "CMO says", "CFO says"], final: "The plan" };
const at = (t: number) => deriveView(t, TEXTS);

describe("layout", () => {
  it("UT-UI-250 puts desks on an ellipse around the board room, first at the front", () => {
    const d = deskPositions(4, 10, 5);
    expect(d).toHaveLength(4);
    expect(d[0]).toEqual({ x: 0, z: 5 });
    for (const p of d) expect((p.x / 10) ** 2 + (p.z / 5) ** 2).toBeCloseTo(1, 2);
    expect(deskPositions(0)).toEqual([]);
  });
  it("UT-UI-251 seats the four executives around the table and gives unknown roles a seat too", () => {
    expect(seatOf("CTO")).toEqual({ x: 3.4, z: 0 });
    expect(seatOf("COO").z).toBeCloseTo(-3.4);
    expect(seatOf("nobody")).toEqual(seatOf("CTO"));
    expect(Object.keys(EXEC_DOORS)).toEqual(["COO", "CTO", "CMO", "CFO"]);
  });
});

describe("walk", () => {
  it("UT-UI-252 walks in during the CEO stage and is seated before the agenda", () => {
    expect(walkProgress(0)).toBe(0);
    expect(walkProgress(WALK_START)).toBe(0);
    expect(walkProgress((WALK_START + WALK_END) / 2)).toBeCloseTo(0.5);
    expect(walkProgress(WALK_END)).toBe(1);
    expect(WALK_END).toBeLessThan(STAGE_START.agenda);
  });
  it("UT-UI-253 eases and clamps", () => {
    expect(easeInOut(-1)).toBe(0);
    expect(easeInOut(0.25)).toBeCloseTo(0.125);
    expect(easeInOut(0.75)).toBeCloseTo(0.875);
    expect(easeInOut(2)).toBe(1);
  });
});

describe("bubbles", () => {
  it("UT-UI-254 shortens long text at a word with an ellipsis, and keeps short text", () => {
    expect(bubbleText("  a\n b  ")).toBe("a b");
    const long = "word ".repeat(60);
    const out = bubbleText(long);
    expect(out.endsWith("…")).toBe(true);
    expect(Array.from(out).length).toBeLessThanOrEqual(BUBBLE_MAX + 1);
    expect(out.slice(0, -1).endsWith("word")).toBe(true);
  });
  it("UT-UI-255 cuts Japanese (no spaces) by code point, never splitting a character", () => {
    const ja = "あ".repeat(200) + "😀";
    expect(Array.from(bubbleText(ja, 10))).toHaveLength(11);
    expect(bubbleText("😀😀😀", 2)).toBe("😀😀…");
  });
  it("UT-UI-256 hides a waiting or non-current card, shows dots while thinking", () => {
    expect(bubbleFor({ phase: "waiting", text: "", progress: 0 }, true).visible).toBe(false);
    expect(bubbleFor({ phase: "done", text: "x", progress: 1 }, false).visible).toBe(false);
    expect(bubbleFor({ phase: "thinking", text: "", progress: 0 }, true)).toEqual({ visible: true, thinking: true, text: "" });
    expect(bubbleFor({ phase: "writing", text: "hel", progress: 0.3 }, true)).toEqual({ visible: true, thinking: false, text: "hel" });
  });
  it("UT-UI-257 follows the replay: COO agenda, then the three in parallel, then the COO plan that stays up", () => {
    expect(Object.values(bubblesAt(at(1000))).some(b => b.visible)).toBe(false);
    const agenda = bubblesAt(at(10000));
    expect(agenda.COO.visible).toBe(true);
    expect(agenda.CTO.visible).toBe(false);
    const parallel = bubblesAt(at(PARALLEL_SLOTS[2].done + 100));
    expect([parallel.CTO, parallel.CMO, parallel.CFO].map(b => b.text)).toEqual(TEXTS.parallel);
    expect(parallel.COO.visible).toBe(false);
    const end = bubblesAt(at(TOTAL_MS));
    expect(end.COO.text).toBe("The plan");
    expect(end.CTO.visible).toBe(false);
  });
  it("UT-UI-258 copes with fewer than three parallel answers", () => {
    const b = bubblesAt(deriveView(20000, { ...TEXTS, parallel: ["only one"] }));
    expect(b.CMO).toEqual({ visible: false, thinking: false, text: "" });
  });
});

describe("plan hand-off and live speaker", () => {
  it("UT-UI-259 flies the plan to the PM after the COO finishes", () => {
    expect(planFlight(FINAL_SLOT.done - 1)).toBeNull();
    expect(planFlight(FINAL_SLOT.done + HANDOFF_MS / 2)).toBeCloseTo(0.5);
    expect(planFlight(TOTAL_MS + 5000)).toBe(1);
    expect(pmHasPlan(FINAL_SLOT.done)).toBe(false);
    expect(pmHasPlan(TOTAL_MS)).toBe(true);
  });
  it("UT-UI-260 names who is speaking", () => {
    expect(liveSpeaker(at(1000))).toBeNull();
    expect(liveSpeaker(at(10000))).toBe("COO");
    expect(liveSpeaker(at(PARALLEL_SLOTS[0].write + 100))).toBe("CTO");
    expect(liveSpeaker(at(STAGE_START.parallel + 100))).toBeNull();
    expect(liveSpeaker(at(FINAL_SLOT.write + 100))).toBe("COO");
  });
});
