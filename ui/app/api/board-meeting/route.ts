import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";
import { isDemoMode } from "@/lib/demo";

// Pre-written "Ask the board" answers (fictional), next to the sample transcript.
const scenariosFile = () => path.join(PATHS.board, "scenarios.json");
// Scenario ids are short lowercase slugs; anything else (paths, dots, encoded tricks) is rejected.
const SCENARIO_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

type Scenario = { id: string; label?: string; label_en?: string; [k: string]: unknown };
type ScenarioFile = { _note?: string; _note_en?: string; scenarios: Scenario[] };

function readScenarios(): ScenarioFile | null {
  try {
    const data = JSON.parse(fs.readFileSync(scenariosFile(), "utf-8")) as ScenarioFile;
    return Array.isArray(data?.scenarios) ? data : null;
  } catch {
    return null;
  }
}

/**
 * GET /api/board-meeting — the sample board meeting transcript (fictional, read-only), plus the
 *   list of pre-written "Ask the board" scenarios (`scenarios: [{ id, label, label_en }]`, empty
 *   when there are none) and whether the app runs in demo mode.
 * GET /api/board-meeting?scenario=<id> — one pre-written scenario in the same transcript shape
 *   (400 for a malformed id, 404 for an unknown one).
 */
export async function GET(req?: Request) {
  const id = req ? new URL(req.url).searchParams.get("scenario") : null;
  if (id !== null) {
    if (!SCENARIO_ID.test(id)) return NextResponse.json({ error: "invalid scenario id" }, { status: 400 });
    const file = readScenarios();
    const found = file?.scenarios.find(s => s.id === id);
    if (!file || !found) return NextResponse.json({ error: "scenario not found" }, { status: 404 });
    return NextResponse.json({ _note: file._note, _note_en: file._note_en, ...found });
  }
  try {
    const meeting = JSON.parse(fs.readFileSync(PATHS.boardMeeting, "utf-8"));
    const scenarios = (readScenarios()?.scenarios ?? [])
      .filter(s => typeof s.id === "string" && SCENARIO_ID.test(s.id))
      .map(({ id, label, label_en }) => ({ id, label, label_en }));
    return NextResponse.json({ ...meeting, scenarios, demo: isDemoMode() });
  } catch {
    return NextResponse.json({ error: "sample board meeting not found" }, { status: 404 });
  }
}
