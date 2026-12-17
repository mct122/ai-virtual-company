"""
Text-only local-model path for staff tasks (opt-in, STAFF_LOCAL_DEPTS).

The local agent gets no tools: it only answers from the task text. This module also holds the
Finance expense check, where the model labels each expense and finance_calc does the arithmetic.
agent_runner re-exports the public names, so callers keep importing them from there.
"""
import os
import sys
from dataclasses import dataclass
from pathlib import Path

import anyio
import anyio.to_thread

sys.path.insert(0, os.path.dirname(__file__))
from roster import AGENTS, DEPT_EMOJI, dept_label, find_agent
from context import build_agent_system
from task_log import TaskResult, save_log
import finance_calc

COMPANY_DIR = Path(__file__).parent.parent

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


async def run_local(agent_key: str, task_description: str, task_id: str | None,
                     project_name: str | None) -> TaskResult:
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
    log_path = save_log(agent_key, dept, task_description, text, [], is_error, None, task_id,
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
    resolved = find_agent(agent_key)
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
    log_path = save_log(resolved, dept, user, report, [], is_error, None, task_id, project_name,
                         model=f"{model} (local, classification only; figures by code)")
    return ExpenseCheckResult(agent_key=resolved, report=report, calculation=calc, attempts=cls.attempts,
                              classification_ok=cls.ok, failure=cls.failure, note=note, note_dropped=dropped,
                              is_error=is_error, model=model, usage=usage, system_prompt=system,
                              user_prompt=user, log_path=log_path)
