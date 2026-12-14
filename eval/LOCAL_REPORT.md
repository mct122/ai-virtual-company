# Local model evaluation — single answer vs board meeting

> Second run, with a 1,500-token output cap per call (`--max-tokens 1500`), same prompts, model and rubric. The first run used the default 700-token cap, at which every single answer and every COO final plan was cut short: see [LOCAL_REPORT-cap700.md](LOCAL_REPORT-cap700.md).

Date (UTC): 2026-12-14T13:19:22+00:00  
Mode: real run, local model  
Model: `qwen2.5:7b-instruct` via `http://localhost:11434/v1`  
Rubric: [docs/eval-rubric.md](../docs/eval-rubric.md) (5 criteria x 0-2, max 10)  
Judge: same local model

## Summary

| Variant | OK / runs | Rule score (mean /10) | Judge score (mean /10) | Latency (mean) | Tokens (mean, in + out) |
|---|---|---|---|---|---|
| single | 3 / 3 | 6.33 | 1.67 | 127.0 s | 861 |
| board | 3 / 3 | 8.33 | 2 | 1300.5 s | 13071 |

Rule score per criterion (mean, 0-2):

| Variant | actions | owners | numbers | risks | fit |
|---|---|---|---|---|---|
| single | 2 | 2 | 0.67 | 0 | 1.67 |
| board | 2 | 2 | 1 | 1.33 | 2 |

## Per prompt

| Prompt | Rep | Variant | Rule /10 | Judge /10 | Latency | Calls | Tokens in / out | Note |
|---|---|---|---|---|---|---|---|---|
| 0: Next month we want to start selling a re... | 0 | single | 6 | 1 | 153.93 s | 1 | 79 / 880 | Lacks concrete steps and clear ownership. |
| 0: Next month we want to start selling a re... | 0 | board | 9 | 2 | 1338.8 s | 6 | 7762 / 6016 | Lacks specific actions, owners, numbers, and risk mitigation strategies. |
| 1: We want to cut our monthly SaaS tool cos... | 0 | single | 7 | 2 | 131.4 s | 1 | 78 / 827 | Steps are provided but lack responsibility owners and specific numbers. |
| 1: We want to cut our monthly SaaS tool cos... | 0 | board | 7 | 2 | 1291.82 s | 6 | 7336 / 5758 | More concrete actions and clear ownership are needed. |
| 2: We want to propose adding an AI chatbot ... | 0 | single | 6 | 2 | 95.75 s | 1 | 77 / 642 | Lacks specific concrete steps and assigned roles for each task. |
| 2: We want to propose adding an AI chatbot ... | 0 | board | 9 | 2 | 1270.94 s | 6 | 6953 / 5389 | Lacks specific actions, owners, numbers, and risk mitigation strategies. |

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

Raw outputs (one JSON per run, plus summary.json): `eval/local/2026-12-14T131922Z/`
