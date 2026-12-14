import { NextResponse } from "next/server";
import { readRosterSafe } from "@/lib/roster";

// roster.py parsing and its cache live in lib/roster.ts (shared with /api/agent-status and /start).
export async function GET() {
  return NextResponse.json(readRosterSafe());
}
