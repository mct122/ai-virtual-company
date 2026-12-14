import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";
import { isDemoMode } from "@/lib/demo";
import { readRosterSafe } from "@/lib/roster";
import { agentKeyOf, normalizeStatus, type AgentStatus, type AgentStatusMap } from "@/lib/agent-status";
import { isEnSibling } from "@/lib/en-sibling";

function readJson(file: string): unknown {
  try { return JSON.parse(fs.readFileSync(file, "utf-8")); } catch { return null; }
}

/** Demo: the fixed statuses in demo-data (company/agents/state/agent_status.json). */
function demoStatuses(): Record<string, AgentStatus> {
  const data = readJson(PATHS.agentStatus) as { statuses?: unknown } | null;
  const raw = data && typeof data.statuses === "object" && data.statuses && !Array.isArray(data.statuses)
    ? (data.statuses as Record<string, unknown>) : {};
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, normalizeStatus(v)]));
}

type Task = { owner?: unknown; status?: unknown };

/**
 * Local mode: derived from what the backend writes.
 * - working   = owns a task with status "in_progress" in company_state.json
 * - needs_you = filed an open escalation ("起票: Name" / "Filed by: Name" line) — wins over working
 */
function derivedStatuses(): Record<string, AgentStatus> {
  const out: Record<string, AgentStatus> = {};
  const state = readJson(PATHS.companyState) as { projects?: { tasks?: Task[] }[] } | null;
  for (const p of Array.isArray(state?.projects) ? state.projects : []) {
    for (const t of Array.isArray(p?.tasks) ? p.tasks : []) {
      if (t && t.status === "in_progress" && typeof t.owner === "string") out[agentKeyOf(t.owner)] = "working";
    }
  }
  for (const dir of [PATHS.escalationsUrgent, PATHS.escalationsNormal]) {
    let files: string[] = [];
    try { files = fs.readdirSync(dir).filter(f => f.endsWith(".txt") && !isEnSibling(f)); } catch { /* no folder */ }
    for (const f of files) {
      let text = "";
      try { text = fs.readFileSync(path.join(dir, f), "utf-8"); } catch { continue; }
      const m = text.match(/^(?:起票|Filed by)\s*[:：]\s*(.+)$/m); // i18n-ignore: matches stored escalation text
      if (m) out[agentKeyOf(m[1])] = "needs_you";
    }
  }
  return out;
}

/** GET /api/agent-status → { [agentKey]: "working" | "needs_you" | "idle" } for every roster agent. */
export async function GET() {
  const known = isDemoMode() ? demoStatuses() : derivedStatuses();
  const result: AgentStatusMap = {};
  for (const a of readRosterSafe()) result[a.key] = known[a.key] ?? "idle";
  return NextResponse.json(result);
}
