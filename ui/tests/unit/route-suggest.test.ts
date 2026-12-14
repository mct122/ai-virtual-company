import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { suggestRoute } from "@/lib/route-suggest";

// The same examples tests/test_meeting_router.py checks, so the UI and Python copies of the rules agree.
type Case = { id: string; instruction: string; route: string; functions: string[]; signals: string[] };
const CASES: Case[] = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "..", "tests", "fixtures", "routing_cases.json"), "utf-8")).cases;

describe("suggestRoute", () => {
  it("UT-UI-224 every shared example (EN, JA, edge cases) gets the route, functions and signals Python gives it", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(15);
    for (const c of CASES) {
      const r = suggestRoute(c.instruction);
      expect({ id: c.id, route: r.route, functions: r.functions, signals: r.signals })
        .toEqual({ id: c.id, route: c.route, functions: c.functions, signals: c.signals });
      expect(r.reasons.length).toBeGreaterThan(0);
    }
  });

  it("UT-UI-225 the three eval prompts route board / single / board; reasons keep the found keywords", () => {
    const evalCases = ["eval-p0", "eval-p1", "eval-p2"].map(id => CASES.find(c => c.id === id)!);
    expect(evalCases.map(c => suggestRoute(c.instruction).route)).toEqual(["board", "single", "board"]);
    expect(suggestRoute(evalCases[1].instruction).reasons).toEqual([
      { kind: "functions", names: ["finance"] }, { kind: "signal", name: "money", words: ["costs"] }]);
  });

  it("UT-UI-226 edge cases: empty / null, whole words only, amounts, long text counted in code points", () => {
    expect(suggestRoute(null)).toEqual({ route: "single", reasons: [{ kind: "empty" }], functions: [], signals: [] });
    expect(suggestRoute("  ").reasons).toEqual([{ kind: "empty" }]);
    expect(suggestRoute("Please approach the situation.").reasons).toEqual([{ kind: "no-function" }]);
    expect(suggestRoute("Cut 15% from the hosting bill.").reasons[1]).toEqual({ kind: "signal", name: "money", words: ["15%"] });
    const long = "あ".repeat(199) + "😀";
    expect(suggestRoute(long).reasons).toEqual([{ kind: "no-function" }, { kind: "long", chars: 200 }]);
    expect(suggestRoute("あ".repeat(198) + "😀").signals).toEqual([]);
  });
});
