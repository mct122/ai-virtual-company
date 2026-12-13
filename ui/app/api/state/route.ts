import { NextResponse } from "next/server";
import fs from "fs";
import { PATHS } from "@/lib/paths";

export async function GET() {
  try {
    const raw = fs.readFileSync(PATHS.companyState, "utf-8");
    const data = JSON.parse(raw);
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ projects: [], escalations: [] });
  }
}
