import { NextResponse } from "next/server";
import { SCENARIO_ID, readSampleMeeting, readScenario, readStaffRun } from "@/lib/board-data";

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
    const found = readStaffRun(staff);
    return found ? NextResponse.json(found) : NextResponse.json({ error: "staff run not found" }, { status: 404 });
  }
  const id = params?.get("scenario") ?? null;
  if (id !== null) {
    if (!SCENARIO_ID.test(id)) return NextResponse.json({ error: "invalid scenario id" }, { status: 400 });
    const found = readScenario(id);
    return found ? NextResponse.json(found) : NextResponse.json({ error: "scenario not found" }, { status: 404 });
  }
  const sample = readSampleMeeting();
  return sample ? NextResponse.json(sample) : NextResponse.json({ error: "sample board meeting not found" }, { status: 404 });
}
