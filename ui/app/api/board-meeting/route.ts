import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";
import { isDemoMode } from "@/lib/demo";

// Pre-written "Ask the board" answers (fictional), next to the sample transcript, and board meetings
// recorded from real model runs (unedited; built into the demo data by scripts/build_demo_data.py).
const scenariosFile = () => path.join(PATHS.board, "scenarios.json");
const recordedFile = () => path.join(PATHS.board, "recorded.json");
// Staff tasks recorded from real local-model runs (eval/local-staff/), shown under the replay.
const staffRunsFile = () => path.join(PATHS.board, "staff-runs.json");
// Scenario ids are short lowercase slugs; anything else (paths, dots, encoded tricks) is rejected.
const SCENARIO_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

type Scenario = { id: string; label?: string; label_en?: string; recorded?: unknown; [k: string]: unknown };
type ScenarioFile = { _note?: string; _note_en?: string; scenarios: Scenario[] };

function readScenarios(file: string): ScenarioFile | null {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf-8")) as ScenarioFile;
    return Array.isArray(data?.scenarios) ? data : null;
  } catch {
    return null;
  }
}

/** Both files, pre-written first; a missing or corrupt file counts as empty. */
const scenarioFiles = () => [readScenarios(scenariosFile()), readScenarios(recordedFile())].filter((f): f is ScenarioFile => !!f);

/**
 * GET /api/board-meeting — the sample board meeting transcript (fictional, read-only), plus the
 *   list of "Ask the board" scenarios (`scenarios: [{ id, label, label_en, recorded? }]`: the
 *   pre-written ones, then any recorded from a real run with `recorded: true`; empty when there are
 *   none) and whether the app runs in demo mode.
 * GET /api/board-meeting?scenario=<id> — one scenario (pre-written or recorded) in the same transcript shape
 *   (400 for a malformed id, 404 for an unknown one).
 * GET /api/board-meeting?staff=<id> — one staff task recorded from a real local-model run (e.g.
 *   `finance-expense-check`: the model's raw reply and the code-computed report), with the file's note
 *   (400 for a malformed id, 404 for an unknown one or when there is no recording).
 */
export async function GET(req?: Request) {
  const params = req ? new URL(req.url).searchParams : null;
  const staff = params?.get("staff") ?? null;
  if (staff !== null) {
    if (!SCENARIO_ID.test(staff)) return NextResponse.json({ error: "invalid staff run id" }, { status: 400 });
    let runs: { _note?: string; _note_en?: string; runs?: { id?: unknown }[] } | null = null;
    try { runs = JSON.parse(fs.readFileSync(staffRunsFile(), "utf-8")); } catch { runs = null; }
    const found = Array.isArray(runs?.runs) ? runs.runs.find(r => r.id === staff) : undefined;
    if (!found) return NextResponse.json({ error: "staff run not found" }, { status: 404 });
    return NextResponse.json({ _note: runs?._note, _note_en: runs?._note_en, ...found });
  }
  const id = params?.get("scenario") ?? null;
  if (id !== null) {
    if (!SCENARIO_ID.test(id)) return NextResponse.json({ error: "invalid scenario id" }, { status: 400 });
    for (const file of scenarioFiles()) {
      const found = file.scenarios.find(s => s.id === id);
      // A scenario's own note (the recorded ones have one) wins over the file's.
      if (found) return NextResponse.json({ _note: file._note, _note_en: file._note_en, ...found });
    }
    return NextResponse.json({ error: "scenario not found" }, { status: 404 });
  }
  try {
    const meeting = JSON.parse(fs.readFileSync(PATHS.boardMeeting, "utf-8"));
    const scenarios = scenarioFiles().flatMap(f => f.scenarios)
      .filter(s => typeof s.id === "string" && SCENARIO_ID.test(s.id))
      .map(({ id, label, label_en, recorded }) => ({ id, label, label_en, ...(recorded ? { recorded: true } : {}) }));
    return NextResponse.json({ ...meeting, scenarios, demo: isDemoMode() });
  } catch {
    return NextResponse.json({ error: "sample board meeting not found" }, { status: 404 });
  }
}
