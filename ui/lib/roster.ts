import fs from "fs";
import { PATHS } from "@/lib/paths";

// Staff roster: parsed from company/agents/roster.py (ui/demo-data/... in demo mode).
// Shared by GET /api/roster, GET /api/agent-status and the server-rendered start page.

const DEPT_EMOJI: Record<string, string> = {
  "マーケ": "📣", "リサーチ": "🔍", "PM": "📋", // i18n-ignore: roster data
  "データ分析": "📊", "開発": "💻", "秘書": "📅", // i18n-ignore: roster data
  "経理": "💰", "法務": "⚖️", "個人サポート": "🤝", // i18n-ignore: roster data
  "QA": "🔎", "インフラ": "🖥️", // i18n-ignore: roster data
};

// Job titles in roster.py full names ("Kai（インフラリード）") → English, for full_name_en.
const TITLE_EN: Record<string, string> = {
  "QAエンジニア": "QA Engineer", "QAリード": "QA Lead", "アシスタント": "Assistant", // i18n-ignore: roster data
  "アシスタントPM": "Assistant PM", "アナリスト": "Analyst", "インフラリード": "Infrastructure Lead", // i18n-ignore: roster data
  "コンシェルジュ": "Concierge", "コンテンツマーケター": "Content Marketer", // i18n-ignore: roster data
  "コンプライアンス担当": "Compliance Officer", "チーフ・オブ・スタッフ": "Chief of Staff", // i18n-ignore: roster data
  "デベロッパー": "Developer", "データアナリスト": "Data Analyst", // i18n-ignore: roster data
  "プロジェクトマネージャー": "Project Manager", "マーケティングリード": "Marketing Lead", // i18n-ignore: roster data
  "リサーチアシスタント": "Research Assistant", "リサーチリード": "Research Lead", // i18n-ignore: roster data
  "リスクアナリスト": "Risk Analyst", "リードデベロッパー": "Lead Developer", // i18n-ignore: roster data
  "法務リード": "Legal Lead", "経理アシスタント": "Finance Assistant", "経理リード": "Finance Lead", // i18n-ignore: roster data
};

/** "Kai（インフラリード）" → "Kai (Infrastructure Lead)"; unknown titles are kept as they are. */
function fullNameEn(fullName: string): string {
  const m = fullName.match(/^(.*?)（(.+)）$/); // i18n-ignore: roster data
  if (!m) return fullName;
  return `${m[1]} (${TITLE_EN[m[2]] ?? m[2]})`;
}

export type AgentEntry = { key: string; full_name: string; full_name_en: string; department: string; emoji: string };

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

// Cache the parsed roster.py result (refreshes automatically after 1 minute when the roster changes)
let cache: { data: AgentEntry[]; mtime: number; ts: number } | null = null;
const CACHE_TTL_MS = 60_000;

/** The parsed roster (cached for a minute per file version). Throws when roster.py is missing. */
export function readRoster(): AgentEntry[] {
  const mtime = fs.statSync(PATHS.roster).mtimeMs;
  const now = Date.now();
  if (cache && cache.mtime === mtime && now - cache.ts < CACHE_TTL_MS) return cache.data;
  const data = parseRoster();
  cache = { data, mtime, ts: now };
  return data;
}

/** Like readRoster, but an empty list instead of an error (missing / unreadable roster). */
export function readRosterSafe(): AgentEntry[] {
  try { return readRoster(); } catch { return []; }
}
