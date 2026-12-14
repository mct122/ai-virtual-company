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

  // Both recordings: the main run (1,500-token cap) first, then the first run (700-token cap).
  const RECORDINGS: [string, string, number][] = [
    ["recorded-saas-costs", "eval/local/2026-12-14T131922Z/p1-r0-board.json", 1500],
    ["recorded-saas-costs-cap700", "eval/local/2026-12-14T104955Z/p1-r0-board.json", 700],
  ];

  it.each(RECORDINGS)("UT-UI-220 the recorded meeting %s is the real run's text, verbatim, with the run's own numbers", (id, source, cap) => {
    const REC = read("recorded.json");
    expect(REC.scenarios.map((s: { id: string }) => s.id)).toEqual(RECORDINGS.map(r => r[0]));
    const s = REC.scenarios.find((x: { id: string }) => x.id === id);
    expect(s.recorded.source).toBe(source);
    const run = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "..", s.recorded.source), "utf-8"));
    const keys = ["coo_opening", "cto_opinion", "cmo_opinion", "cfo_opinion", "final_plan", "wbs"];
    expect(s.steps.map((x: Step) => x.role)).toEqual(["COO", "CTO", "CMO", "CFO", "COO", "PM"]);
    s.steps.forEach((x: Step, i: number) => {
      expect(x.content_en).toBe(run.outputs[keys[i]]);
      expect(x.content).toBe(run.outputs[keys[i]]); // not translated
      for (const f of ["name", "phase"]) expectBilingual(x, f, `${s.id}.steps[${i}]`);
    });
    expect(s.instruction_en).toBe(run.instruction);
    expectBilingual(s, "label", s.id);
    expectBilingual(s.recorded, "cap_note", `${s.id}.recorded`);
    expect(s._note_en).toBe("Recorded from a real run on qwen2.5:7b-instruct (local, 2026-12-14) — unedited.");
    expect(s.recorded).toMatchObject({
      model: run.model, latency_s: run.latency_s, calls: run.calls,
      prompt_tokens: run.prompt_tokens, completion_tokens: run.completion_tokens, max_tokens: cap,
    });
    const script = toScript(s)!;
    expect(script.final.content_en).toBe(run.outputs.final_plan);
    expect(script.parallel.map(p => p.role)).toEqual(["CTO", "CMO", "CFO"]);
  });

  it("UT-UI-229 the main recording is the 1,500-token run (21 min 32 s, 13,094 tokens); the 700-token one says some answers are cut off", () => {
    const [main, first] = read("recorded.json").scenarios;
    expect(main.label_en).toBe("Cut SaaS costs by 20% (recorded · qwen2.5 7B)");
    expect([main.recorded.latency_s, main.recorded.prompt_tokens + main.recorded.completion_tokens]).toEqual([1291.82, 13094]);
    expect(main.recorded.cap_note_en).toBe("Each answer was capped at 1,500 tokens; the COO's final plan finished within it.");
    expect(first.label_en).toBe("Cut SaaS costs by 20% (first run · 700-token cap)");
    expect(first.recorded.cap_note_en).toBe("First run, 700-token cap — some answers cut off.");
    expect([first.recorded.latency_s, first.recorded.prompt_tokens + first.recorded.completion_tokens]).toEqual([1037.88, 10355]);
  });
});
