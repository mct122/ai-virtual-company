# CLAUDE.md — working on this repository

Instructions for agents that change the code, tests or docs of AI Virtual Company.

- **Company rules for the agents themselves** (departments, phases, escalation, decision authority) are in [`company/CLAUDE.md`](company/CLAUDE.md), with one `CLAUDE.md` + `SKILL.md` per department under `company/<dept>/`. Read them when you work inside `company/` or change agent behaviour.
- **Before you call a change done**, meet [DEFINITION_OF_DONE.md](DEFINITION_OF_DONE.md).
- How the parts fit together: [README.md, "Architecture: harness design"](README.md#architecture-harness-design).

## Architecture map

| Path | What it is |
|---|---|
| `main.py` | CLI entry for the board meeting (`python main.py`) |
| `agents/board_meeting.py` | COO agenda -> CTO / CMO / CFO in parallel (`anyio`) -> COO plan -> PM WBS; optional execution phase |
| `agents/meeting_router.py` | Rule-based suggestion (board meeting or single answer, with reasons) for a CEO instruction; rules in `ui/lib/route-rules.json`, shared with `ui/lib/route-suggest.ts` |
| `agents/llm_provider.py` | Model switch for the board meeting: Claude (default) or Ollama (`LLM_PROVIDER=ollama`), standard library only; also used by the staff local path below |
| `agents/personas.py`, `personas_ja.py` | Executive personas, EN and JA |
| `company/agents/company.py` | CLI for the staff company: `status`, `new`, `meeting`, `escalate`, `chat`, `run`, `assign`, `dispatch`, `scan`, `proactive`, `pdca` |
| `company/agents/config.py` | Model, folder constants, API key loading, inbox metadata markers (`MARK_*`) |
| `company/agents/storage.py` | Atomic JSON writes, state, task stack, per-agent log, heartbeat |
| `company/agents/routing.py` | Agent lookup, channel membership, PM assignment prompt, message classification |
| `company/agents/llm.py` | Small Anthropic helpers (`ask_json`, `stream_text`, `call_agent`) |
| `company/agents/messaging.py` | Attachments, channel / DM / project replies, `@mention` chains, project context |
| `company/agents/learning.py` | Feedback, CEO preferences, project notes, task lessons, reflection |
| `company/agents/escalation.py` | Escalation files, question lists, out-of-scope delegation, deadlock guard, notifications |
| `company/agents/meetings.py` | Staff meetings, new project, escalation ladder |
| `company/agents/projects.py` | Project kickoff, status, scan, `run` / `assign` |
| `company/agents/autonomy.py` | Proactive posts and PDCA reviews |
| `company/agents/dispatch.py` | Reads the inboxes, picks the assignee, runs the work, checks the reply |
| `company/agents/agent_runner.py` | Claude Agent SDK runner: `DEPT_TOOLS`, `DEPT_MODEL`, `DEPT_MAX_BUDGET`, Checker mode; re-exports the local-model names below |
| `company/agents/local_runner.py` | Opt-in text-only local-model path for `LOCAL_TEXT_DEPTS` (`STAFF_LOCAL_DEPTS`); `run_expense_check` |
| `company/agents/task_log.py` | `TaskResult` and the task log writer (`logs/tasks/`, project `deliverables/`) |
| `company/agents/finance_calc.py` | Finance expense check on the local model: schema check and one retry for the model's JSON categories (optional `confidence` "high"/"low" per entry), then totals (refunds are negative amounts), budget status (over = strictly greater), overruns, uncategorized items, the "needs review" flags (`review_flags`: within ±5% of budget, uncategorized, low confidence) and the report, all in code (`agent_runner.run_expense_check`) |
| `company/agents/context.py` | Builds each staff agent's system prompt (persona, `CORE_VALUES`, roster, feedback, reflection, CEO memory) |
| `company/agents/roster.py`, `roster_ja.py`, `lang.py` | The 21 staff (the only source of truth for who exists), JA prompts, `COMPANY_LANG` |
| `company/agents/rtm.py` | Requirements traceability matrix per project |
| `ui/` | Next.js UI. API routes in `ui/app/api/`, i18n in `ui/lib/i18n.tsx` and `ui/lib/i18n-core.ts`, demo data in `ui/demo-data/` |
| `scripts/` | `seed_demo.py`, `build_demo_data.py`, `eval_board_meeting.py`, `eval_local.py`, `run_local_staff.py`, `eval_finance_sets.py` (Finance expense check over `eval/finance-sets/`: 8 tuning sets in `sets.json`, 4 holdout sets in `holdout-sets.json`; rules and review flags in `docs/finance-eval-rules.md`; `--rescore` re-scores a recording without a model call) |
| `tests/` | pytest suite; `fakes.py` (fake Anthropic client), `conftest.py` (`ws` temp workspace) |
| `ja/` | Japanese originals of the rule files and docs, same paths as the English ones |

Department keys (`開発`, `インフラ`, `PM`, `QA`, `経理`, `法務`, `秘書`, `マーケ`, `リサーチ`, `データ分析`, `個人サポート`), inbox markers such as `【チャンネル: …】` and the escalation field labels are identifiers or file formats shared with the UI. Do not translate or rename them.

## Commands

Python (repository root, Python 3.12):

```bash
pip install -r requirements.txt pytest pytest-cov
python -X utf8 -m pytest -q --cov=agents --cov=company/agents --cov=scripts --cov-fail-under=95
pip install ruff==0.16.9 && ruff check .       # settings in pyproject.toml
pip install pip-audit && pip-audit -r requirements.txt
python scripts/build_demo_data.py            # after changing sample_data/, projects/maple-bakery/ or the roster
python scripts/eval_board_meeting.py --dry-run
python scripts/eval_local.py --dry-run
```

UI (`cd ui`, Node 24 in CI):

```bash
npm ci
npm run lint
npx tsc --noEmit -p .
npm run test:coverage                        # Vitest unit + API integration, with thresholds
npm run test:i18n                            # every UI string has JA and EN
npm run build
DEMO_MODE=true npm run build                 # browser tests run against the demo build
npm run test:demo
npm run test:e2e                             # Google Chrome
npm run test:a11y
npm run test:security
npm run test:visual                          # Windows baselines; skipped on Linux
```

On Windows PowerShell set variables first: `$env:DEMO_MODE="true"; npm run build`.

## Conventions

**Never call a paid API in tests.**
- Python tests use `FakeAnthropic` from `tests/fakes.py` and the `ws` fixture from `tests/conftest.py`, which points every runtime folder into `tmp_path` and fails the test if the real client is created.
- Board-meeting tests patch `call_agent` or the SDK `query`; local-model tests use a fake OpenAI-compatible server.
- The real evaluations (`eval_board_meeting.py` without `--dry-run`) bill an API key. Run them only when asked.

**English and Japanese.**
- UI text: `const { tr } = useLang()` and `tr("日本語", "English")`. Never show Japanese without an English version; `npm run test:i18n` fails on it. A line that only compares against stored Japanese data can be marked `i18n-ignore`.
- Demo data: English versions go in `*_en` fields and `*.en.md` siblings, which the UI shows in English mode.
- Backend: English is the default. `COMPANY_LANG=ja` switches personas to `roster_ja.py` / `personas_ja.py`. Change both when you change a persona.
- Docs: update `README.md` and `README.ja.md` together. Rule files have Japanese originals under `ja/` at the same path.

**Demo data.**
- `ui/demo-data/` is generated. Do not edit it by hand. Change `sample_data/`, `projects/maple-bakery/` or `company/agents/roster.py`, then run `python scripts/build_demo_data.py`. `tests/test_demo_data.py` fails when it is stale.
- All people, clients and numbers in sample data are fictional. Never add real names, e-mail addresses, financial or client data.

**Runtime state.**
- Read folder paths through `config.NAME` at call time (tests patch `config`). Do not copy them into module constants.
- Write JSON with `storage.write_json` / `atomic_write`.
- Runtime folders (`channels/`, `inbox/`, `escalations/`, `board/`, `memory/`, `company/agents/state/`, logs) are git-ignored. Never commit them.

**Secrets.** Keys come from the environment or `.env` (git-ignored). Never print, log or commit a key. `.env.example` holds placeholders only.

**Agent permissions.** Staff agents run with `permission_mode="bypassPermissions"`. When you add a tool, a department or a budget, keep `DEPT_TOOLS` least-privilege, keep a `DEPT_MAX_BUDGET` entry, and update `company/CLAUDE.md` ("Agent scaling rules").

**Docs and numbers.**
- Report only numbers produced by a run in this repo.
- When the test count changes, update `docs/testing/TEST_REPORT.md`, `TEST_REPORT.ja.md` and the counts in both READMEs.

## Git

- Work on a branch and open a pull request into `main`. Do not push to `main` directly.
- Small, focused commits with a clear message (what changed and why).
- CI (`.github/workflows/ci.yml`) must be green before merge. See [DEFINITION_OF_DONE.md](DEFINITION_OF_DONE.md).
