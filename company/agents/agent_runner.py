"""
AI Virtual Company — Agent Runner
Gives each employee real tools through the Claude Agent SDK and runs a task.

Usage (through company.py):
  python -X utf8 company.py run Riley "Research three competing services and summarise them"
  python -X utf8 company.py run Alex "Look at the structure of sample-app/api and update the README"
  python -X utf8 company.py assign Casey P001-T04
"""
import sys, os, io, json

# Windows: hide the console window of the claude CLI that the SDK spawns
if sys.platform == "win32":
    import subprocess as _sp
    _CREATE_NO_WINDOW = 0x08000000
    _orig_popen = _sp.Popen.__init__
    def _hidden_popen(self, *a, **kw):
        kw["creationflags"] = kw.get("creationflags", 0) | _CREATE_NO_WINDOW
        _orig_popen(self, *a, **kw)
    _sp.Popen.__init__ = _hidden_popen
from datetime import datetime
from pathlib import Path
from dataclasses import dataclass, field

# Read GITHUB_TOKEN from .env
_env_file = Path(__file__).parent.parent.parent / ".env"
if _env_file.exists():
    for _line in _env_file.read_text(encoding="utf-8").splitlines():
        if _line.startswith("GITHUB_TOKEN="):
            os.environ.setdefault("GITHUB_TOKEN", _line.split("=", 1)[1].strip())

if sys.stdout.encoding != "utf-8":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

import anyio
import anyio.to_thread
from claude_agent_sdk import (
    query, ClaudeAgentOptions, HookMatcher,
    AssistantMessage, ResultMessage, SystemMessage,
)
from claude_agent_sdk.types import TextBlock, ToolUseBlock, ThinkingConfigAdaptive

sys.path.insert(0, os.path.dirname(__file__))
from roster import AGENTS, DEPT_EMOJI, dept_label
from context import build_agent_system
import finance_calc

# ─────────────────────────────
# Allowed tools per department (keys are the roster's department identifiers)
DEPT_TOOLS: dict[str, list[str]] = {
    "マーケ":      ["WebSearch", "WebFetch", "Read", "Write"],
    "リサーチ":    ["WebSearch", "WebFetch", "Read", "Write", "Glob", "Grep"],
    "PM":          ["Read", "Write", "Glob"],
    "データ分析":  ["Read", "Write", "Bash", "Glob", "Grep"],
    "開発":        ["Read", "Write", "Edit", "Bash", "Glob", "Grep"],
    "インフラ":    ["Read", "Write", "Edit", "Bash", "Glob", "Grep"],
    "秘書":        ["Read", "Write", "Glob"],
    "経理":        ["Read", "Write", "Bash", "Glob"],
    "法務":        ["WebSearch", "WebFetch", "Read", "Write"],
    "個人サポート":["WebSearch", "WebFetch", "Read", "Write", "Glob"],
    "QA":          ["Read", "Write", "Bash", "Glob", "Grep"],
}

# Model tier per department (Opus where judgement matters most, otherwise Sonnet/Haiku)
DEPT_MODEL: dict[str, str] = {
    "PM":          "claude-opus-4-6",   # project decisions, priorities
    "法務":        "claude-opus-4-6",   # contracts, legal risk
    "経理":        "claude-opus-4-6",   # financial decisions
    "開発":        "claude-sonnet-4-6", # implementation, debugging
    "QA":          "claude-sonnet-4-6", # test design
    "データ分析":  "claude-sonnet-4-6", # number crunching
    "リサーチ":    "claude-sonnet-4-6", # information gathering
    "マーケ":      "claude-sonnet-4-6", # content
    "秘書":        "claude-haiku-4-5",  # routine support
    "個人サポート":"claude-haiku-4-5",  # everyday errands
    "インフラ":    "claude-opus-4-6",   # infrastructure design, incidents
}
DEFAULT_MODEL = "claude-sonnet-4-6"

# Departments that get the GitHub MCP server
GITHUB_DEPTS: set[str] = {"開発", "インフラ", "QA", "リサーチ", "PM"}

# Departments with Adaptive Thinking (claude-opus-4-6 only).
# Limited to departments that need deep reasoning (Finance is left out on purpose).
DEPT_THINKING: set[str] = {"PM", "法務", "インフラ"}

# Thinking budget per department. ThinkingConfigAdaptive picks its own budget, so these
# values are currently only referenced as max_thinking_tokens (deprecated). They become
# budget_tokens if we ever switch to ThinkingConfigEnabled.
DEPT_THINKING_BUDGET: dict[str, int] = {
    "PM":       8000,
    "法務":     8000,
    "インフラ": 8000,
}
DEFAULT_THINKING_BUDGET = 4096

# Cost cap per department (circuit breaker)
DEPT_MAX_BUDGET: dict[str, float] = {
    "開発":        2.00,   # implementation runs tend to be long
    "リサーチ":    1.00,   # heavy on web search
    "QA":          1.00,
    "データ分析":  0.50,
    "マーケ":      0.50,
    "PM":          0.30,
    "法務":        0.30,
    "経理":        0.30,
    "秘書":        0.20,
    "個人サポート":0.20,
}
DEFAULT_MAX_BUDGET = 1.00

# ─────────────────────────────
# Opt-in free local model for one staff department, text only.
# STAFF_LOCAL_DEPTS=経理 (or "finance") sends that department's tasks to the OpenAI-compatible
# server in agents/llm_provider.py (Ollama by default: OLLAMA_BASE_URL / OLLAMA_MODEL /
# OLLAMA_TIMEOUT / OLLAMA_MAX_TOKENS) instead of the Claude Agent SDK. The local agent gets no
# tools: it cannot read, write or run anything, it only answers from the task text. Only the
# departments listed here may use it: their routine work (expense checks, cost summaries) needs
# no tools. Value: the department's rule folder under company/, added to the prompt.
LOCAL_TEXT_DEPTS: dict[str, str] = {
    "経理": "finance",
}
LOCAL_SYSTEM_EXTRA = (
    "[Important] You are running in text-only mode on a local model. You have no tools: you "
    "cannot open, read or write files, run code or search the web. Work only from the task text. "
    "Reply with the result as a Markdown summary. If information is missing, list what needs "
    "to be confirmed instead of guessing."
)
COMPANY_DIR    = Path(__file__).parent.parent


def local_depts() -> set[str]:
    """Departments switched to the local model by STAFF_LOCAL_DEPTS (comma-separated keys or folder names).

    Raises ValueError for a department that is not in LOCAL_TEXT_DEPTS, so a typo or a
    department that needs tools never silently runs somewhere else.
    """
    raw = os.environ.get("STAFF_LOCAL_DEPTS", "")
    by_folder = {folder: dept for dept, folder in LOCAL_TEXT_DEPTS.items()}
    found: set[str] = set()
    for item in (p.strip() for p in raw.split(",")):
        if not item:
            continue
        dept = item if item in LOCAL_TEXT_DEPTS else by_folder.get(item.lower())
        if dept is None:
            allowed = ", ".join(f"{d} ({f})" for d, f in LOCAL_TEXT_DEPTS.items())
            raise ValueError(f"STAFF_LOCAL_DEPTS: {item!r} cannot run on the local model; allowed: {allowed}")
        found.add(dept)
    return found


# Structured expense check on the local model ("the model judges, code calculates"): the model
# only returns a category per expense id as JSON; finance_calc does every sum and comparison.
EXPENSE_SYSTEM_EXTRA = (
    "[Important] You are running in text-only mode on a local model, as a classifier. You have no "
    "tools. Your only job is to choose a category for each expense; the system adds up the amounts "
    "and compares them with the budgets. Reply with only the JSON object the task asks for: no "
    "Markdown, no explanation, no numbers other than the expense ids."
)


def build_local_system(agent_key: str, note: str = LOCAL_SYSTEM_EXTRA) -> str:
    """System prompt for the text-only local path: the usual staff prompt + department rules + a mode note."""
    dept = AGENTS[agent_key]["department"]
    rules_file = COMPANY_DIR / LOCAL_TEXT_DEPTS[dept] / "CLAUDE.md"
    rules = rules_file.read_text(encoding="utf-8").strip() if rules_file.exists() else ""
    extra = (f"[Your department's rules]\n{rules}\n\n" if rules else "") + note
    return build_agent_system(agent_key, extra=extra)


def _llm_provider():
    """agents/llm_provider.py from the repository root (imported lazily: the Claude path never needs it)."""
    root = str(Path(__file__).resolve().parent.parent.parent)
    if root not in sys.path:
        sys.path.append(root)
    from agents import llm_provider
    return llm_provider


async def _run_local(agent_key: str, task_description: str, task_id: str | None,
                     project_name: str | None) -> "TaskResult":
    """Run one task on the local model, text only (no tools, no file changes)."""
    lp = _llm_provider()
    dept = AGENTS[agent_key]["department"]
    system = build_local_system(agent_key)
    _, model, _ = lp.ollama_settings()
    print(f"\n  {DEPT_EMOJI.get(dept, '🏢')} {agent_key} ({dept_label(dept)}) on the local model {model}, text only")
    print(f"  📋 {task_description}\n")
    usage: dict = {}
    is_error = False
    try:
        res = await anyio.to_thread.run_sync(lambda: lp.ollama_chat(system, task_description))
        text, model = res.text, res.model
        usage = {"prompt_tokens": res.prompt_tokens, "completion_tokens": res.completion_tokens,
                 "duration_s": round(res.duration_s, 1)}
    except lp.LocalModelError as e:
        is_error, text = True, f"[Local model error: {e}]"
    print(text, flush=True)
    log_path = _save_log(agent_key, dept, task_description, text, [], is_error, None, task_id,
                         project_name, model=f"{model} (local, text only)")
    return TaskResult(agent_key=agent_key, task_description=task_description, full_text=text,
                      is_error=is_error, total_cost_usd=0.0, log_path=log_path,
                      model=model, usage=usage, system_prompt=system)


@dataclass
class ExpenseCheckResult:
    """Result of run_expense_check(): the code-computed report plus everything needed to audit it."""
    agent_key: str
    report: str                         # Markdown, produced by finance_calc.render_report (code only)
    calculation: dict                   # finance_calc.compute() output
    attempts: list                      # finance_calc.Attempt per model call (raw replies, errors, tokens)
    classification_ok: bool
    failure: str | None                 # why the classification failed, if it did
    note: str | None                    # the model's optional note, after finance_calc.clean_note
    note_dropped: str | None
    is_error: bool                      # the local server could not answer
    model: str
    usage: dict                         # summed prompt/completion tokens and model time over all attempts
    system_prompt: str
    user_prompt: str
    log_path: Path | None = None


def run_expense_check(agent_key: str, expenses: list[dict], budgets: dict[str, int],
                      task_id: str | None = None, project_name: str | None = None,
                      rules: str | None = None) -> ExpenseCheckResult:
    """Monthly expense check on the local model: the model labels each expense, code does the arithmetic.

    expenses: [{"id": int, "description": str, "amount": int (yen, negative for a refund)}, optional
    "vendor"]; budgets: {category: yen}. `rules`: optional category rules added to the prompt.
    The agent's department must be switched to the local model with STAFF_LOCAL_DEPTS. Invalid
    JSON or a schema error is sent back once; omitted, duplicated or unknown labels and a failed
    classification end up under "uncategorized", so the totals always add up to the input total.
    """
    resolved = _resolve_agent(agent_key)
    if resolved is None:
        raise ValueError(f"Employee '{agent_key}' not found or ambiguous.")
    dept = AGENTS[resolved]["department"]
    if dept not in local_depts():
        raise ValueError(f"{resolved} ({dept_label(dept)}) is not on the local model; set STAFF_LOCAL_DEPTS first")
    lp = _llm_provider()
    system = build_local_system(resolved, note=EXPENSE_SYSTEM_EXTRA)
    user = finance_calc.classification_prompt(expenses, list(budgets), rules=rules)
    _, model, _ = lp.ollama_settings()
    print(f"\n  {DEPT_EMOJI.get(dept, '🏢')} {resolved} ({dept_label(dept)}) expense check on the local model {model}")

    attempts_seen: list = []

    def chat(system_, user_, history=None):
        res = lp.ollama_chat(system_, user_, history=history)
        attempts_seen.append(res)
        return res

    is_error = False
    try:
        cls = finance_calc.classify(chat, system, user)
    except lp.LocalModelError as e:
        is_error = True
        cls = finance_calc.Classification(assignments=None, note=None, attempts=[
            finance_calc.Attempt(reply="", error=f"Local model error: {e}")])
    if attempts_seen:
        model = attempts_seen[-1].model
    calc = finance_calc.compute(expenses, budgets, cls.assignments)
    note, dropped = finance_calc.clean_note(cls.note)
    report = finance_calc.render_report(calc, note=note, failure=cls.failure)
    print(report, flush=True)
    usage = {
        "calls": len(attempts_seen),
        "prompt_tokens": sum(a.prompt_tokens or 0 for a in attempts_seen),
        "completion_tokens": sum(a.completion_tokens or 0 for a in attempts_seen),
        "duration_s": round(sum(a.duration_s for a in attempts_seen), 1),
    }
    log_path = _save_log(resolved, dept, user, report, [], is_error, None, task_id, project_name,
                         model=f"{model} (local, classification only; figures by code)")
    return ExpenseCheckResult(agent_key=resolved, report=report, calculation=calc, attempts=cls.attempts,
                              classification_ok=cls.ok, failure=cls.failure, note=note, note_dropped=dropped,
                              is_error=is_error, model=model, usage=usage, system_prompt=system,
                              user_prompt=user, log_path=log_path)


DEFAULT_CWD    = str(Path(__file__).parent.parent.parent / "projects")
DEFAULT_TURNS  = 30
LOG_BASE       = Path(__file__).parent / "logs" / "tasks"
PROJECTS_DIR   = Path(__file__).parent.parent.parent / "projects"

# ─────────────────────────────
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

# ─────────────────────────────
def _resolve_agent(name: str) -> str | None:
    """Resolve an employee name: exact match first, then a unique partial match."""
    if name in AGENTS:
        return name
    matches = [k for k in AGENTS if name in k]
    return matches[0] if len(matches) == 1 else None

# ─────────────────────────────
async def _run(agent_key: str, task_description: str,
               cwd: str, max_turns: int, task_id: str | None,
               project_name: str | None = None) -> TaskResult:

    agent  = AGENTS[agent_key]
    dept   = agent["department"]
    if dept in local_depts():
        return await _run_local(agent_key, task_description, task_id, project_name)
    tools  = DEPT_TOOLS.get(dept, ["Read", "Write"])
    emoji  = DEPT_EMOJI.get(dept, "🏢")
    model  = DEPT_MODEL.get(dept, DEFAULT_MODEL)
    budget = DEPT_MAX_BUDGET.get(dept, DEFAULT_MAX_BUDGET)

    # Keep the character, but tell the agent to actually do the work
    extra = (
        "[Important] You are now doing real work with tools. "
        "Use the tools actively and produce concrete deliverables. "
        "When you are done, report the results as a Markdown summary."
    )
    system = build_agent_system(agent_key, extra=extra)

    # GitHub MCP (listed departments only, and only when a token is set)
    mcp_servers = {}
    github_token = os.environ.get("GITHUB_TOKEN", "")
    if dept in GITHUB_DEPTS and github_token:
        mcp_servers["github"] = {
            "command": "npx",
            "args": ["-y", "@modelcontextprotocol/server-github"],
            "env": {"GITHUB_PERSONAL_ACCESS_TOKEN": github_token},
        }

    # Adaptive Thinking: only for listed departments on the Opus model.
    # ThinkingConfigAdaptive = {"type": "adaptive"}: the model decides how much to think.
    # Adaptive mode needs no budget_tokens, so max_thinking_tokens (deprecated) is not passed.
    thinking_config: ThinkingConfigAdaptive | None = None
    if dept in DEPT_THINKING and model == "claude-opus-4-6":
        thinking_config = ThinkingConfigAdaptive(type="adaptive")

    options = ClaudeAgentOptions(
        tools=tools,
        system_prompt=system,
        permission_mode="bypassPermissions",
        cwd=cwd,
        max_turns=max_turns,
        model=model,
        max_budget_usd=budget,
        mcp_servers=mcp_servers if mcp_servers else None,
        thinking=thinking_config,
    )

    full_text    = ""
    tool_calls   = []
    changed_files: list[str] = []
    is_error     = False
    total_cost   = None
    session_id   = None

    # PostToolUse hook: track files changed by Write/Edit.
    # Note: the Bash tool has no file_path in tool_input, so it cannot be tracked here;
    #       Bash activity is visible in the printed ToolUseBlock log instead.
    async def _track_file_change(input_data, tool_use_id, context):
        ti = input_data.get("tool_input", {})
        fp = ti.get("file_path") or ti.get("path") or ti.get("new_path") or ""
        if fp and fp not in changed_files:
            changed_files.append(fp)
        return {}

    options.hooks = {
        "PostToolUse": [HookMatcher(matcher="Write|Edit", hooks=[_track_file_change])]
    }

    print(f"\n{'='*60}")
    print(f"  {emoji} {agent_key} ({dept_label(dept)}) running a task")
    print(f"{'='*60}")
    print(f"  📋 {task_description}")
    print(f"  🤖 Model: {model}  💰 Budget cap: ${budget:.2f}")
    print(f"  🛠  Tools: {', '.join(tools)}")
    print(f"{'─'*60}\n")

    # When called from inside Claude Code, temporarily remove the CLAUDECODE variable
    # so the Agent SDK does not refuse to start a nested session.
    _cc_env = os.environ.pop("CLAUDECODE", None)
    try:
        async for message in query(prompt=task_description, options=options):
            if isinstance(message, AssistantMessage):
                for block in message.content:
                    if isinstance(block, TextBlock):
                        print(block.text, end="", flush=True)
                        full_text += block.text
                    elif isinstance(block, ToolUseBlock):
                        tool_calls.append({"name": block.name, "input": block.input})
                        # One line per tool call
                        input_preview = str(block.input)[:80].replace("\n", " ")
                        print(f"\n\n  🔧 [{block.name}] {input_preview}\n", flush=True)

            elif isinstance(message, ResultMessage):
                is_error   = message.is_error
                total_cost = message.total_cost_usd
                session_id = getattr(message, "session_id", None)
                if message.is_error:
                    print(f"\n[Error: {message.result}]", flush=True)
                if total_cost is not None:
                    print(f"\n\n  💰 Cost: ${total_cost:.4f}", flush=True)

    except Exception as e:
        is_error = True
        full_text += f"\n\n[Run error: {type(e).__name__}: {e}]"
        print(f"\n[Run error: {e}]", flush=True)
    finally:
        # Restore CLAUDECODE
        if _cc_env is not None:
            os.environ["CLAUDECODE"] = _cc_env

    # Save the log
    log_path = _save_log(agent_key, dept, task_description, full_text,
                         tool_calls, is_error, total_cost, task_id, project_name,
                         changed_files=changed_files)

    print(f"\n{'─'*60}")
    print(f"  ✅ Done  log: logs/tasks/{log_path.name}")
    print(f"{'='*60}\n")

    return TaskResult(
        agent_key=agent_key,
        task_description=task_description,
        full_text=full_text,
        tool_calls=tool_calls,
        is_error=is_error,
        total_cost_usd=total_cost,
        log_path=log_path,
        session_id=session_id,
        changed_files=changed_files,
    )

# ─────────────────────────────
def _save_log(agent_key: str, dept: str, task: str, text: str,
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

# ─────────────────────────────
# Public interface (sync wrappers)
def run_agent_task(agent_key: str, task_description: str,
                   cwd: str = DEFAULT_CWD,
                   max_turns: int = DEFAULT_TURNS,
                   task_id: str | None = None,
                   project_name: str | None = None) -> TaskResult:
    """
    Have an employee run a task (sync wrapper).

    Args:
        agent_key:        employee name (exact or partial match)
        task_description: what to do
        cwd:              working directory (default: the projects folder)
        max_turns:        maximum number of turns
        task_id:          task ID from the company state (optional)
    """
    resolved = _resolve_agent(agent_key)
    if resolved is None:
        matches = [k for k in AGENTS if agent_key in k]
        if not matches:
            raise ValueError(
                f"Employee '{agent_key}' not found.\n"
                f"Staff: {', '.join(AGENTS.keys())}"
            )
        raise ValueError(
            f"'{agent_key}' matches several employees: {', '.join(matches)}\n"
            "Please use the full name."
        )

    return anyio.run(_run, resolved, task_description, cwd, max_turns, task_id, project_name)


# ─────────────────────────────
# Checker mode (Maker/Checker separation)

# Prefix that marks a Checker task
CHECKER_PREFIX = "[CHECKER]"

# System prompt addition for the Checker agent
CHECKER_SYSTEM_SUFFIX = """
## You are now working as the Checker (verification agent)

[The Checker's only job]
Compare the given upstream spec with the Maker's deliverable and report the differences.

[Not allowed]
- Fixing or improving code or designs yourself
- Praising anything that is not in the spec as "good implementation"
- Any comment other than the differences

[Report format (always use exactly this)]
---
## Checker report

### ✅ Matches the spec
- [spec item]: [how the deliverable implements it]

### ❌ Mismatches (must fix)
- [what the spec says] -> [what the deliverable does] <- this differs

### ⚠️ Not in the spec (possibly added without approval)
- [things in the deliverable that the spec does not mention]

### ❓ In the spec but not implemented
- [spec item]: not implemented

### Verdict
- Send back (one or more ❌) / Approve (zero ❌ and zero ❓)
---
"""


async def _run_checker(maker_agent_key: str, spec_path: str, artifact_path: str,
                       task_id: str | None = None) -> TaskResult:
    """
    Run an agent in Checker mode.
    A QA agent acts as the Checker; with no QA staff, the Maker checks its own work.

    Args:
        maker_agent_key: agent key of the Maker under review
        spec_path:       path of the upstream spec (e.g. requirements.md, api_spec.md)
        artifact_path:   path of the Maker's deliverable
        task_id:         related task ID (optional)
    """
    # Use a QA agent as the Checker
    checker_key: str | None = None
    for key, agent in AGENTS.items():
        if agent["department"] == "QA":
            checker_key = key
            break
    # No QA staff: fall back to the Maker itself
    if checker_key is None:
        checker_key = maker_agent_key

    task_description = f"""
{CHECKER_PREFIX} Compare the deliverable below with the spec and write a Checker report.

[Spec]
{spec_path}

[Maker's deliverable]
{artifact_path}

The Maker is {maker_agent_key}.
Read both files and report the differences.
"""
    return await _run(checker_key, task_description,
                      cwd=DEFAULT_CWD, max_turns=10,
                      task_id=task_id, project_name=None)


def run_checker_task(maker_agent_key: str, spec_path: str, artifact_path: str,
                     task_id: str | None = None) -> TaskResult:
    """
    Sync wrapper for a Checker (verification agent) task.
    The PM (Morgan) calls this after a Maker has produced a deliverable.

    Args:
        maker_agent_key: agent key of the Maker under review
        spec_path:       path of the upstream spec
        artifact_path:   path of the Maker's deliverable
        task_id:         related task ID (optional)

    Returns:
        TaskResult: the run result, including the Checker report
    """
    return anyio.run(_run_checker, maker_agent_key, spec_path, artifact_path, task_id)
