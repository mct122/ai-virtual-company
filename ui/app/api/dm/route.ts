import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";

// Returns a summary of the last message time for every DM
export async function GET() {
  const result: Record<string, { lastMessageAt: string }> = {};
  try {
    const dmDir = PATHS.dm;
    if (!fs.existsSync(dmDir)) return NextResponse.json(result);
    const files = fs.readdirSync(dmDir).filter(f => f.endsWith(".json"));
    for (const file of files) {
      const agentKey = path.basename(file, ".json");
      try {
        const msgs = JSON.parse(fs.readFileSync(path.join(dmDir, file), "utf-8"));
        if (msgs.length > 0) {
          result[agentKey] = { lastMessageAt: msgs[msgs.length - 1].createdAt };
        }
      } catch { /* ok */ }
    }
  } catch { /* ok */ }
  return NextResponse.json(result);
}
