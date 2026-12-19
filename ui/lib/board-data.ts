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

/** One line of the start page's board-meeting preview (Japanese original + English). */
export type PreviewLine = { role: string; name: string; name_en: string; phase: string; phase_en: string; line: string; line_en: string };
export type BoardPreview = { instruction: string; instruction_en: string; lines: PreviewLine[] };

/** Longest preview line, in characters; longer lines are cut at a word (or character) boundary. */
export const PREVIEW_MAX_CHARS = 96;

/** First non-empty line of a message, without list markers, cut to PREVIEW_MAX_CHARS with an ellipsis. */
export function firstLine(text: unknown, max = PREVIEW_MAX_CHARS): string {
  const line = String(text ?? "").split("\n").map(s => s.replace(/^\s*(?:[-・•]|\d+\.)\s*/, "").trim()).find(Boolean) ?? "";
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:、。]+$/, "")}…`;
}

/**
 * The sample board meeting cut down for the start page: the CEO's instruction and the first line of
 * each executive's message, in order. Null when the sample is missing or has no steps.
 */
export function readBoardPreview(): BoardPreview | null {
  try {
    const m = JSON.parse(fs.readFileSync(PATHS.boardMeeting, "utf-8")) as Record<string, unknown>;
    const steps = Array.isArray(m.steps) ? (m.steps as Record<string, unknown>[]) : [];
    const lines = steps.filter(s => typeof s?.role === "string").map(s => ({
      role: String(s.role),
      name: String(s.name ?? s.role), name_en: String(s.name_en ?? s.name ?? s.role),
      phase: String(s.phase ?? ""), phase_en: String(s.phase_en ?? s.phase ?? ""),
      line: firstLine(s.content), line_en: firstLine(s.content_en ?? s.content),
    }));
    if (!lines.length) return null;
    return { instruction: firstLine(m.instruction), instruction_en: firstLine(m.instruction_en ?? m.instruction), lines };
  } catch {
    return null;
  }
}
