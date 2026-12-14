import path from "path";
import { execSync } from "child_process";

// Root directory of AI Virtual Company (one level above ui/)
// Override with COMPANY_ROOT if the UI is started from another directory.
// In demo mode (DEMO_MODE=true) the UI reads the bundled fictional data in ui/demo-data/.
export const ROOT = process.env.DEMO_MODE === "true"
  ? path.resolve(process.cwd(), "demo-data")
  : process.env.COMPANY_ROOT
    ? path.resolve(process.env.COMPANY_ROOT)
    : path.resolve(process.cwd(), "..");

// Path to the Python executable (a full path that launches reliably without shell:true)
function resolvePython(): string {
  // Explicit override (e.g. a virtualenv): PYTHON_PATH=/path/to/python
  if (process.env.PYTHON_PATH) return process.env.PYTHON_PATH;
  const finder = process.platform === "win32" ? "where python" : "command -v python3 || command -v python";
  try {
    const result = execSync(finder, { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    const first = result.toString().trim().split(/\r?\n/)[0].trim();
    if (first) return first;
  } catch { /* fallback */ }
  return "python";
}
export const PYTHON = process.env.DEMO_MODE === "true" ? "python" : resolvePython();

export const PATHS = {
  inbox: path.join(ROOT, "inbox"),
  inboxProcessed: path.join(ROOT, "inbox", "processed"),
  board: path.join(ROOT, "board"),
  escalationsUrgent: path.join(ROOT, "escalations", "urgent"),
  escalationsNormal: path.join(ROOT, "escalations", "normal"),
  companyState: path.join(ROOT, "company", "agents", "state", "company_state.json"),
  // Demo only: fixed status lights for the sidebar (local mode derives them from the state files).
  agentStatus: path.join(ROOT, "company", "agents", "state", "agent_status.json"),
  roster: path.join(ROOT, "company", "agents", "roster.py"),
  projects: path.join(ROOT, "projects"),
  dm: path.join(ROOT, "company", "agents", "dm"),
  channels: path.join(ROOT, "channels"),
  workspace: path.join(ROOT, "workspace.json"),
  boardMeeting: path.join(ROOT, "board", "sample_board_meeting.json"),
};
