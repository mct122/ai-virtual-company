# Plan rubric — single model vs board meeting

Used by `scripts/eval_local.py`. Each plan is scored on 5 criteria, 0–2 points each (maximum 10).
The same rubric is applied twice, independently:

- **Rule score** — deterministic checks in code (`rule_score()`), repeatable and free. They measure the *form* of a plan, not whether it is wise.
- **Judge score** — the same local model reads the rubric below and the plan, and returns JSON scores (`judge_score()`). It can judge sense, but a small local model is a weak and possibly biased judge, especially of its own output.

Both numbers are reported side by side; neither is treated as ground truth.

## Criteria

| Key | Criterion | 0 | 1 | 2 |
|---|---|---|---|---|
| `actions` | **Concrete actions** — the plan lists steps someone can start on | fewer than 2 numbered/bulleted steps | 2–4 steps | 5 or more concrete steps |
| `owners` | **Owners** — each step says who does it | no role or team named | 1–2 roles/teams named | 3 or more roles/teams named |
| `numbers` | **Numbers and budget sanity** — money, percentages or effort, and dates or durations, that are plausible | no figures | only money/percent **or** only time figures (or a percentage above 100) | both money/percent and time figures, none absurd |
| `risks` | **Risks** — names what could go wrong and what to do about it | no risks | risks named, no mitigation | risks named with a mitigation or fallback |
| `fit` | **Consistency with the prompt** — answers the instruction that was given, keeps its numbers | under 30 % of the instruction's key words appear | 30–60 % appear, or a number from the instruction (e.g. "20%", "3") is missing | 60 % or more appear and every number from the instruction is kept |

## How the rule checks work

- `actions`: lines that start with `1.`, `1)`, `-`, `*`, `•` or `・` and have at least 4 characters of text (same parser as `scripts/eval_board_meeting.py`).
- `owners`: distinct matches of department and role words (engineering, marketing, research, finance, QA, secretary, sales, legal, CTO, CMO, CFO, COO, PM, owner, and the agents' nicknames).
- `numbers`: money/percent = `$` amounts, `%`, "percent", "USD", "yen"; time = a number followed by hour/day/week/month (or "week 1"-style milestones).
- `risks`: words such as risk, assumption, if … fails; mitigation words such as mitigate, fallback, contingency, plan B.
- `fit`: words of 4+ letters from the instruction, minus common stop words; numbers in the instruction must also appear in the plan.

## Judge prompt (summary)

The judge receives the criteria table above, the CEO instruction and one plan, and must answer with JSON only:

```json
{"actions": 0, "owners": 0, "numbers": 0, "risks": 0, "fit": 0, "comment": "one sentence"}
```

Values are clamped to 0–2. If the reply is not parseable JSON, the judge score is recorded as missing (not zero) and the reason is shown in the report.

Plans are judged one at a time (absolute scoring), never side by side, so the judge cannot prefer whichever plan it saw first. It is not told which variant wrote the plan.

## Known limits

- Rules reward length and structure: a long plan with many bullets scores higher even if it is wrong.
- The board meeting makes 6 model calls and the single answer makes 1, so the board has more compute; latency and token totals are reported so the cost of any quality gain is visible.
- 3 prompts × few repeats is a small sample. Treat results as indicative.
