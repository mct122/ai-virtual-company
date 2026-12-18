"""
Task result and task log for staff runs (Claude Agent SDK path and local-model path).

Every run writes one Markdown log under logs/tasks/; a successful run inside a project is also
copied to that project's deliverables/ folder.
"""
import json
import os
import sys
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

sys.path.insert(0, os.path.dirname(__file__))
from roster import dept_label

LOG_BASE     = Path(__file__).parent / "logs" / "tasks"
PROJECTS_DIR = Path(__file__).parent.parent.parent / "projects"


@dataclass
class TaskResult:
    agent_key: str
    task_description: str
    full_text: str
    tool_calls: list[dict] = field(default_factory=list)
    is_error: bool = False
    total_cost_usd: float | None = None
    log_path: Path | None = None
    session_id: str | None = None
    changed_files: list[str] = field(default_factory=list)
    model: str | None = None            # set by the local path (the SDK path logs its model instead)
    usage: dict = field(default_factory=dict)  # local path: prompt/completion tokens, duration_s
    system_prompt: str | None = None    # local path: the exact system prompt sent


def save_log(agent_key: str, dept: str, task: str, text: str,
             tool_calls: list, is_error: bool,
             cost: float | None, task_id: str | None,
             project_name: str | None = None,
             changed_files: list[str] | None = None,
             model: str | None = None) -> Path:
    LOG_BASE.mkdir(parents=True, exist_ok=True)
    ts   = datetime.now().strftime("%Y%m%d_%H%M")
    name = f"{ts}_{agent_key}_task.md"
    path = LOG_BASE / name

    lines = [
        f"# Task log: {agent_key}",
        f"",
        f"| Field | Value |",
        f"|-------|-------|",
        f"| Date | {datetime.now().strftime('%Y-%m-%d %H:%M')} |",
        f"| Owner | {agent_key} ({dept_label(dept)}) |",
        f"| Task ID | {task_id or 'N/A'} |",
        f"| Status | {'❌ Error' if is_error else '✅ Done'} |",
        f"| Cost | {'$'+f'{cost:.4f}' if cost else 'N/A'} |",
        *([f"| Model | {model} |"] if model else []),
        f"",
        f"## Task",
        f"",
        task,
        f"",
        f"## Result",
        f"",
        text,
    ]
    if tool_calls:
        lines += ["", "## Tools used", ""]
        for tc in tool_calls:
            preview = json.dumps(tc["input"], ensure_ascii=False)[:100]
            lines.append(f"- `{tc['name']}` — `{preview}`")

    if changed_files:
        lines += ["", "## Changed files", ""]
        for f in changed_files:
            lines.append(f"- `{f}`")

    path.write_text("\n".join(lines), encoding="utf-8")

    # Also save it as a deliverable in the project's deliverables/ folder
    if project_name and not is_error:
        proj_deliverables = PROJECTS_DIR / project_name / "deliverables"
        proj_deliverables.mkdir(parents=True, exist_ok=True)
        k_path = proj_deliverables / name
        k_path.write_text("\n".join(lines), encoding="utf-8")

    return path
