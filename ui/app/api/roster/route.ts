import { NextResponse } from "next/server";
import fs from "fs";
import { PATHS } from "@/lib/paths";

const DEPT_EMOJI: Record<string, string> = {
  "マーケ": "📣", "リサーチ": "🔍", "PM": "📋",
  "データ分析": "📊", "開発": "💻", "秘書": "📅",
  "経理": "💰", "法務": "⚖️", "個人サポート": "🤝",
  "QA": "🔎", "インフラ": "🖥️",
};

type AgentEntry = { key: string; full_name: string; department: string; emoji: string };

// roster.py のパース結果をキャッシュ（roster変更時は1分後に自動リフレッシュ）
let cache: { data: AgentEntry[]; mtime: number; ts: number } | null = null;
const CACHE_TTL_MS = 60_000;

function parseRoster(): AgentEntry[] {
  const raw = fs.readFileSync(PATHS.roster, "utf-8");
  const agents: AgentEntry[] = [];
  const fullNameRegex = /"full_name":\s*"([^"]+)"/;
  const deptRegex = /"department":\s*"([^"]+)"/;
  const blocks = raw.split(/(?="[^"]+": \{)/);
  for (const block of blocks) {
    const keyMatch = block.match(/^"([^"]+)":/);
    const fnMatch = block.match(fullNameRegex);
    const deptMatch = block.match(deptRegex);
    if (keyMatch && fnMatch && deptMatch) {
      const dept = deptMatch[1];
      agents.push({ key: keyMatch[1], full_name: fnMatch[1], department: dept, emoji: DEPT_EMOJI[dept] || "👤" });
    }
  }
  return agents;
}

export async function GET() {
  try {
    const mtime = fs.statSync(PATHS.roster).mtimeMs;
    const now = Date.now();
    if (cache && cache.mtime === mtime && now - cache.ts < CACHE_TTL_MS) {
      return NextResponse.json(cache.data);
    }
    const data = parseRoster();
    cache = { data, mtime, ts: now };
    return NextResponse.json(data);
  } catch {
    return NextResponse.json([]);
  }
}
