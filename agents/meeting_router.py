"""Rule-based suggestion: does a CEO instruction need the board meeting, or is one direct answer enough?

The rules follow the local evaluation (eval/LOCAL_REPORT.md, n = 3): the board meeting scored higher
on the rule checks but took about 10x the time and 15x the tokens. So the board is suggested when an
instruction spans several functions, or names one and carries several high-stakes signals (money,
risk, client, launch, a long instruction); otherwise one direct answer.

Pure and deterministic: keyword lists in English and Japanese, no model call. It only suggests; the
caller always runs what the user chose. The keyword lists and thresholds live in
ui/lib/route-rules.json, shared with the UI's copy of these rules (ui/lib/route-suggest.ts); both are
checked against the same examples (tests/fixtures/routing_cases.json).
"""
import json
import re
from pathlib import Path

RULES_FILE = Path(__file__).resolve().parent.parent / "ui" / "lib" / "route-rules.json"
RULES: dict = json.loads(RULES_FILE.read_text(encoding="utf-8"))
MONEY_AMOUNT = re.compile(RULES["money_amount"], re.ASCII)  # ASCII digits, as in JavaScript


def _hits(text: str, groups: dict[str, dict[str, list[str]]]) -> dict[str, list[str]]:
    """Group name -> the keywords of that group found in the text, in list order.

    English keywords match as whole words (case-insensitive); Japanese ones as substrings.
    """
    low = text.lower()
    found: dict[str, list[str]] = {}
    for name, kw in groups.items():
        words = [w for w in kw["en"] if re.search(r"(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])", low)]
        words += [w for w in kw["ja"] if w in text]
        if words:
            found[name] = words
    return found


def suggest_route(instruction: str) -> dict:
    """Classify a CEO instruction as "board" or "single".

    Returns {"route", "reasons", "functions", "signals"}. Rules, in order:
    - empty -> single;
    - board_functions (2) or more functions mentioned -> board;
    - at least one function and board_signals (2) or more signals -> board;
    - otherwise single.
    """
    text = (instruction or "").strip()
    if not text:
        return {"route": "single", "reasons": ["empty instruction"], "functions": [], "signals": []}
    functions = _hits(text, RULES["functions"])
    signals = _hits(text, RULES["signals"])
    amount = MONEY_AMOUNT.search(text)
    if amount and "money" not in signals:
        signals["money"] = [amount.group(0)]
    func_names = [f for f in RULES["functions"] if f in functions]
    signal_names = [s for s in RULES["signals"] if s in signals]
    if len(text) >= RULES["long_chars"]:
        signal_names.append("long")

    reasons = [f"mentions {len(func_names)} function(s): {', '.join(func_names)}" if func_names
               else "no department or function named"]
    for s in signal_names:
        reasons.append(f"long instruction ({len(text)} characters)" if s == "long" else f"{s}: {', '.join(signals[s])}")

    board = len(func_names) >= RULES["board_functions"] or (
        len(func_names) >= 1 and len(signal_names) >= RULES["board_signals"])
    return {"route": "board" if board else "single", "reasons": reasons,
            "functions": func_names, "signals": signal_names}


def describe(suggestion: dict) -> str:
    """One line for the CLI, e.g. 'Suggested: board meeting — mentions 2 function(s): ...'."""
    label = "board meeting" if suggestion["route"] == "board" else "single answer"
    return f"Suggested: {label} — {'; '.join(suggestion['reasons'])}"
