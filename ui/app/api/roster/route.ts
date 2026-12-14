import { NextResponse } from "next/server";
import fs from "fs";
import { PATHS } from "@/lib/paths";

const DEPT_EMOJI: Record<string, string> = {
  "マーケ": "📣", "リサーチ": "🔍", "PM": "📋",
  "データ分析": "📊", "開発": "💻", "秘書": "📅",
  "経理": "💰", "法務": "⚖️", "個人サポート": "🤝",
  "QA": "🔎", "インフラ": "🖥️",
};

// Job titles in roster.py full names ("Kai（インフラリード）") → English, for full_name_en.
const TITLE_EN: Record<string, string> = {
  "QAエンジニア": "QA Engineer", "QAリード": "QA Lead", "アシスタント": "Assistant",
  "アシスタントPM": "Assistant PM", "アナリスト": "Analyst", "インフラリード": "Infrastructure Lead",
  "コンシェルジュ": "Concierge", "コンテンツマーケター": "Content Marketer",
  "コンプライアンス担当": "Compliance Officer", "チーフ・オブ・スタッフ": "Chief of Staff",
  "デベロッパー": "Developer", "データアナリスト": "Data Analyst",
  "プロジェクトマネージャー": "Project Manager", "マーケティングリード": "Marketing Lead",
  "リサーチアシスタント": "Research Assistant", "リサーチリード": "Research Lead",
  "リスクアナリスト": "Risk Analyst", "リードデベロッパー": "Lead Developer",
  "法務リード": "Legal Lead", "経理アシスタント": "Finance Assistant", "経理リード": "Finance Lead",
};

/** "Kai（インフラリード）" → "Kai (Infrastructure Lead)"; unknown titles are kept as they are. */
function fullNameEn(fullName: string): string {
  const m = fullName.match(/^(.*?)（(.+)）$/);
  if (!m) return fullName;
  return `${m[1]} (${TITLE_EN[m[2]] ?? m[2]})`;
}

type AgentEntry = { key: string; full_name: string; full_name_en: string; department: string; emoji: string };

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
      agents.push({ key: keyMatch[1], full_name: fnMatch[1], full_name_en: fullNameEn(fnMatch[1]), department: dept, emoji: DEPT_EMOJI[dept] || "👤" });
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
