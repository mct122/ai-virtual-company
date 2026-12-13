import { NextResponse } from "next/server";
import fs from "fs";
import { PATHS } from "@/lib/paths";

// GET /api/board-meeting — the sample board meeting transcript (fictional, read-only)
export async function GET() {
  try {
    return NextResponse.json(JSON.parse(fs.readFileSync(PATHS.boardMeeting, "utf-8")));
  } catch {
    return NextResponse.json({ error: "sample board meeting not found" }, { status: 404 });
  }
}
