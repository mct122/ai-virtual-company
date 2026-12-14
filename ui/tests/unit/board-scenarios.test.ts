// The pre-written "Ask the board" answers in demo data: every scenario has the replay's shape
// (agenda → CTO / CMO / CFO → final plan) and every visible field in Japanese and English.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { toScript, type Step } from "@/lib/replay";

const JA = /[぀-ヿ㐀-鿿！-｠]/;
const read = (f: string) => JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "demo-data/board", f), "utf-8"));
const FILE = read("scenarios.json");
const SAMPLE = read("sample_board_meeting.json");

function expectBilingual(obj: Record<string, unknown>, field: string, where: string) {
  const ja = obj[field], en = obj[`${field}_en`];
  expect(typeof ja === "string" && ja.trim() && JA.test(ja), `${where}.${field} (ja)`).toBeTruthy();
  expect(typeof en === "string" && en.trim() && !JA.test(en), `${where}.${field}_en`).toBeTruthy();
}

describe("demo-data/board/scenarios.json", () => {
  it("UT-UI-162 has the three chips with unique slug ids and a bilingual note", () => {
    const ids = FILE.scenarios.map((s: { id: string }) => s.id);
    expect(ids).toEqual(["hire-designer", "cut-costs", "vancouver"]);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/);
    expectBilingual(FILE, "_note", "file");
    expect(FILE._note_en).toMatch(/fictional/i);
  });

  it("UT-UI-163 every scenario has label / instruction and agenda, CTO, CMO, CFO, final steps in JA + EN", () => {
    for (const s of FILE.scenarios) {
      expectBilingual(s, "label", s.id);
      expectBilingual(s, "instruction", s.id);
      expect(s.steps.map((x: Step) => x.role), s.id).toEqual(["COO", "CTO", "CMO", "CFO", "COO"]);
      s.steps.forEach((step: Step, i: number) => {
        for (const f of ["name", "phase", "content"]) expectBilingual(step, f, `${s.id}.steps[${i}]`);
      });
      const script = toScript(s)!;
      expect(script.parallel).toHaveLength(3);
      expect(script.final.phase).toBe(SAMPLE.steps[4].phase);
      // Short enough to type within the replay's writing slots.
      for (const step of s.steps) expect(step.content_en.length, s.id).toBeLessThan(600);
    }
  });

  it("UT-UI-164 the sample meeting (default scenario) also fits the replay", () => {
    const script = toScript(SAMPLE)!;
    expect(script.agenda.role).toBe("COO");
    expect(script.parallel.map(s => s.role)).toEqual(["CTO", "CMO", "CFO"]);
    expect(script.final.phase_en).toBe("Final decision");
  });
});
