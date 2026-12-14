# Local model evaluation — single answer vs board meeting

> First run, default 700-token output cap per call. Every single answer and every COO final plan stopped at that cap, so both sides are cut short. Superseded by the 1,500-token run in [LOCAL_REPORT.md](LOCAL_REPORT.md); kept for the record.

Date (UTC): 2026-12-14T10:49:55+00:00  
Mode: real run, local model  
Model: `qwen2.5:7b-instruct` via `http://localhost:11434/v1`  
Rubric: [docs/eval-rubric.md](../docs/eval-rubric.md) (5 criteria x 0-2, max 10)  
Judge: same local model

## Summary

| Variant | OK / runs | Rule score (mean /10) | Judge score (mean /10) | Latency (mean) | Tokens (mean, in + out) |
|---|---|---|---|---|---|
| single | 3 / 3 | 6.67 | 2 | 150.2 s | 778 |
| board | 3 / 3 | 8 | 1.33 | 1146.0 s | 10773 |

Rule score per criterion (mean, 0-2):

| Variant | actions | owners | numbers | risks | fit |
|---|---|---|---|---|---|
| single | 2 | 2 | 0.67 | 0 | 2 |
| board | 2 | 2 | 1 | 1 | 2 |

## Per prompt

| Prompt | Rep | Variant | Rule /10 | Judge /10 | Latency | Calls | Tokens in / out | Note |
|---|---|---|---|---|---|---|---|---|
| 0: Next month we want to start selling a re... | 0 | single | 7 | 3 | 135.28 s | 1 | 79 / 700 | Lacks specific actions, clear owners, and numerical figures. |
| 0: Next month we want to start selling a re... | 0 | board | 8 | 1 | 1205.34 s | 6 | 6804 / 4200 | The plan lacks concrete actions, owners, numbers, and does not fully address the instruction. |
| 1: We want to cut our monthly SaaS tool cos... | 0 | single | 7 | 1 | 173.56 s | 1 | 78 / 700 | Too high-level with no concrete steps or responsible parties. |
| 1: We want to cut our monthly SaaS tool cos... | 0 | board | 9 | 2 | 1037.88 s | 6 | 6315 / 4040 | No specific actions are outlined for all stakeholders, and no roles are clearly assigned for all steps. |
| 2: We want to propose adding an AI chatbot ... | 0 | single | 6 | 2 | 141.88 s | 1 | 77 / 700 | Lacks specific steps and responsible roles. |
| 2: We want to propose adding an AI chatbot ... | 0 | board | 7 | 1 | 1194.78 s | 6 | 6777 / 4184 | Lacks specific action steps and responsible roles. |

## Method
- **single**: one call with a neutral planner system prompt, asked for the same plan the COO writes at the end of the board meeting.
- **board**: the real `agents/board_meeting.py` flow; the COO's merged `final_plan` is scored. The run includes the PM's WBS call, so latency and tokens cover 6 calls.
- Both use the same local model, so the difference comes from the structure, not the model.
- Rule and judge scores follow [docs/eval-rubric.md](../docs/eval-rubric.md). Judge calls are not counted in latency or tokens.

## Limitations
- Small sample (3 fictional prompts). Indicative only.
- Rule checks measure structure, not judgement; a small local judge scoring its own model's output is biased and noisy.
- Tokens are those reported by the server (`usage`); n/a if it did not report them.
- Latency depends on the machine (CPU vs GPU) and whether Ollama runs requests in parallel (`OLLAMA_NUM_PARALLEL`).

Raw outputs (one JSON per run, plus summary.json): `eval/local/2026-12-14T104955Z/`
