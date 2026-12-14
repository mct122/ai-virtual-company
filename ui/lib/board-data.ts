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
/** Scenario ids are short lowercase slugs; anything else (paths, dots, encoded tricks) is rejected. */
export const SCENARIO_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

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
 * The sample board meeting transcript plus the "Ask the board" scenario list (`{ id, label,
 * label_en, recorded? }`) and whether the app runs in demo mode; null when the sample is missing.
 */
export function readSampleMeeting(): Record<string, unknown> | null {
  try {
    const meeting = JSON.parse(fs.readFileSync(PATHS.boardMeeting, "utf-8"));
    const scenarios = scenarioFiles().flatMap(f => f.scenarios)
      .filter(s => typeof s.id === "string" && SCENARIO_ID.test(s.id))
      .map(({ id, label, label_en, recorded }) => ({ id, label, label_en, ...(recorded ? { recorded: true } : {}) }));
    return { ...meeting, scenarios, demo: isDemoMode() };
  } catch {
    return null;
  }
}

/** One scenario (pre-written or recorded) in the transcript shape, with its file's note; null when unknown. */
export function readScenario(id: string): Record<string, unknown> | null {
  for (const file of scenarioFiles()) {
    const found = file.scenarios.find(s => s.id === id);
    // A scenario's own note (the recorded ones have one) wins over the file's.
    if (found) return { _note: file._note, _note_en: file._note_en, ...found };
  }
  return null;
}

/** One recorded staff task with the file's note; null when unknown or there is no recording. */
export function readStaffRun(id: string): Record<string, unknown> | null {
  let runs: { _note?: string; _note_en?: string; runs?: { id?: unknown }[] } | null = null;
  try { runs = JSON.parse(fs.readFileSync(staffRunsFile(), "utf-8")); } catch { runs = null; }
  const found = Array.isArray(runs?.runs) ? runs.runs.find(r => r.id === id) : undefined;
  return found ? { _note: runs?._note, _note_en: runs?._note_en, ...found } : null;
}
