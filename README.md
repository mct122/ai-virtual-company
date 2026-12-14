# AI Virtual Company

[![CI](https://github.com/mct122/ai-virtual-company/actions/workflows/ci.yml/badge.svg)](https://github.com/mct122/ai-virtual-company/actions/workflows/ci.yml)
![Tests](https://img.shields.io/badge/tests-825%20passing-brightgreen)
![Coverage](https://img.shields.io/badge/coverage-98%25%20(Python)-brightgreen)
![Python](https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

**A multi-agent "virtual company" built on Claude: one CEO prompt is debated by AI executives, turned into a plan, and handed to 21 AI staff across 11 departments.**

[日本語版 README はこちら](README.ja.md)

**Live demo:** https://ai-virtual-company-kappa.vercel.app (demo mode: fictional data, read-only, no AI calls)

![Project channel: the CEO asks a question, the PM agent structures it and delegates](docs/images/channel.png)

---

## The problem

A solo founder doing client work needs a whole team: someone to plan, research, build, test, track money and check contracts. Hiring that team is not an option, and a single chat assistant forgets context, agrees too easily and never pushes back.

This project gives one person a small company of AI agents that **argue with each other before they act**, follow written department rules, and stop to ask a human before anything risky.

## How it works

1. **The CEO (a human) gives one instruction** — from the CLI (`python main.py`) or from the Slack-style web UI.
2. **Board meeting:** the COO agent sets the agenda, then the **CTO, CMO and CFO agents give their views in parallel** (`anyio` task group), and the COO merges them into one plan.
3. **Dispatch:** chat messages and `@mentions` become task files in an inbox. The **PM agent** reads each task and routes it to the right staff member, limited to the members of that channel.
4. **Execution:** each staff agent runs through the **Claude Agent SDK** with tools, model and cost cap set by its department (e.g. Research gets web search; Finance gets no edit rights).
5. **Department rules as code:** every department has a `CLAUDE.md` (rules) and `SKILL.md` (playbooks) under `company/`, so the same rules apply whether work is done by the agents or by Claude Code in the terminal.
6. **Human in the loop:** production changes, client messages and spending need CEO approval; escalations go PM → Chief of Staff → CEO.

```mermaid
flowchart TD
    CEO([CEO - human]) -->|instruction| UI[Next.js chat UI<br/>channels / DMs / projects]
    CEO -->|python main.py| BOARD

    subgraph BOARD[Board meeting - agents/]
        COO1[COO: set agenda] --> CTO[CTO]
        COO1 --> CMO[CMO]
        COO1 --> CFO[CFO]
        CTO --> COO2[COO: one plan]
        CMO --> COO2
        CFO --> COO2
    end

    UI -->|message + @mentions| INBOX[(inbox/ task files)]
    INBOX --> PM[PM agent: route & split<br/>company/agents/company.py]
    PM --> RUN[agent_runner.py<br/>Claude Agent SDK]

    subgraph DEPTS[Departments - company/*/CLAUDE.md + SKILL.md]
        DEV[Engineering]
        RES[Research]
        QA[QA]
        FIN[Finance]
        LEG[Legal]
        MORE[... 6 more]
    end

    RUN --> DEPTS
    DEPTS -->|replies| CH[(channels/ JSON)]
    CH -->|SSE| UI
    DEPTS -->|needs approval| ESC[escalations/] --> CEO
```

## Screenshots

| Start here | Board meeting replay (CTO, CMO, CFO writing in parallel) |
|---|---|
| ![Start here](docs/images/start.png) | ![Board meeting replay](docs/images/board-replay.png) |

| Project channel | Board meeting (sample) | Staff roster |
|---|---|---|
| ![Channel](docs/images/channel.png) | ![Board meeting](docs/images/board-meeting.png) | ![Roster](docs/images/roster.png) |

Screenshots were taken in **demo mode** (fictional data, no API key, no Python process).

## Quick start

Requirements: Python 3.11+, Node.js 20+.

```bash
git clone https://github.com/mct122/ai-virtual-company.git
cd ai-virtual-company

# Python side
pip install -r requirements.txt
cp .env.example .env            # add ANTHROPIC_API_KEY to run real agents

# Demo data (fictional client "Maple Bakery")
python scripts/seed_demo.py

# Web UI
cd ui
npm ci
npm run dev                     # http://localhost:3000
```

Run a board meeting from the terminal:

```bash
python main.py
# CEO > We want to win five new small-business clients this month. Give me a plan.
```

Other commands (`company/agents/company.py`): `status`, `dispatch`, `meeting`, `escalate`, `run <agent> "<task>"`, `pdca`.

The UI, the roster and the sample data work without an API key; only agent replies need one.

### Japanese / English switch

The UI has an **EN / 日本語** switch at the top of the sidebar. English is the default; the choice is saved in `localStorage` and `<html lang>` follows it. Agents still work in Japanese, so the demo data carries English versions (`*_en` fields and `*.en.md` files) that the UI shows in English mode.

| English | 日本語 |
|---|---|
| ![Project channel in English](docs/images/lang-en-channels-maple-bakery.png) | ![Project channel in Japanese](docs/images/lang-ja-channels-maple-bakery.png) |

Tests: `npm run test:i18n` parses every UI file and fails if Japanese text is shown without an English version; `npm run test:e2e` opens every demo page in Google Chrome, checks that English mode shows no Japanese, switches to 日本語, reloads, and checks the choice is kept. Both run in CI.

### Demo mode (Vercel)

`DEMO_MODE=true` runs the UI on its own: API routes read the read-only fictional data in `ui/demo-data/`, a pre-written sample board meeting is shown at `/board-meeting`, and every write or agent action returns `403` with a "demo mode" notice. No Python, no API key, no external calls.

```bash
cd ui
DEMO_MODE=true npm run build && DEMO_MODE=true npm start
```

To deploy on Vercel: import the repo, set **Root Directory = `ui`**, add the environment variable `DEMO_MODE=true`, and deploy. Regenerate the demo data after changing the sample data or roster with `python scripts/build_demo_data.py` (a test fails if it is stale).

## Cost

About **$0.05–0.20 per board meeting** in API tokens. Staff tasks have a per-department **circuit breaker** (`DEPT_MAX_BUDGET` in `agent_runner.py`): from $0.20 for routine admin up to $2.00 for a coding task, after which the run stops.

## Case study

**Problem.** A solo developer doing client work needs planning, research, engineering, QA, finance and legal review, but one chat assistant forgets context, agrees too easily and cannot be held to written rules.

**Approach.** Model the work as a small company. A CEO instruction goes to a board meeting where executive agents argue first, then a PM agent routes work to 21 staff agents in 11 departments. Each department is defined in plain Markdown (`CLAUDE.md` rules, `SKILL.md` playbooks) and runs with its own tools, model and cost cap.

**Key decisions and why.**
- **Parallel executives, one merger.** CTO, CMO and CFO answer the same agenda at the same time, so no one anchors on the first opinion; the COO then has to reconcile real disagreement. A test checks the three calls really run concurrently.
- **Department rules as files, not code.** The same `CLAUDE.md` / `SKILL.md` files drive the agents and Claude Code in the terminal, and a non-developer can change the rules.
- **Mock the model in tests.** All tests replace the Claude call, so CI runs in seconds and never spends money; the logic around the model (routing, membership, gates, traceability) is what gets tested.
- **Demo mode instead of a hosted backend.** The public demo is the real UI on frozen fictional data, so it is safe to share and costs nothing to run.
- **Human in the loop by default.** Production changes, client messages and spending stop and escalate to the CEO.

**Results (verifiable from this repo).**
- 21 agents in 11 departments, plus 4 board executives and a PM.
- 825 automated tests across unit, integration, system/E2E, visual, accessibility and security levels, all run in CI ([test report](docs/testing/TEST_REPORT.md)).
- Python line coverage 98% (was 21%), UI 91%; 0 serious accessibility issues; Lighthouse 93–100.
- Parallel executives cut the board meeting's critical path from 6 sequential model calls to 4 (agenda → 3 opinions at once → plan → WBS). With each call mocked at 0.2 s, the three opinions finish in about 0.2 s instead of 0.6 s (checked by a test).
- Board meeting cost: about $0.05–0.20 per meeting in API tokens. This is an estimate from the original project notes, not a measurement in this repo.
- CI runs every suite on every push without an API key.

<!-- TODO(owner): the live evaluation (scripts/eval_board_meeting.py) has not been run yet because it bills an API key. If you run it, add its success rate, latency, cost per meeting and plan consistency here from eval/REPORT.md. -->
<!-- TODO(owner): real-world usage, e.g. how many weeks/months you used it, how many tasks it handled, time saved per week. Do not estimate; only add numbers you actually measured. -->

## Key design decisions and trade-offs

| Decision | Why | Trade-off |
|---|---|---|
| Executives give views **in parallel**, then one agent merges | Independent opinions before anyone anchors on the first answer; faster | More tokens than a single call |
| **Files as the message bus** (inbox `.txt`, channel JSON) | Easy to inspect, replay and debug; no extra services | No locking beyond atomic writes; one machine only |
| **Per-department tools, model and budget** | Least privilege; expensive models only where judgement matters | More configuration to keep in sync |
| **Channel membership limits who can reply** | Stops agents @mentioning each other in endless loops | Less "free" collaboration |
| **Maker / Checker split** (QA agent checks against the spec) | Catches agents that "guess" instead of asking | Extra round trip per task |
| Rules in `CLAUDE.md` / `SKILL.md` per department | Same rules for agents and for Claude Code; editable by non-developers | Prompts get long; needs review when rules grow |

## Quality: tests and CI

**825 automated tests, 0 failures**, at every level. The model is always replaced by a fake, so **tests never call the paid API**. Details: [test plan](docs/testing/TEST_PLAN.md) · [test report](docs/testing/TEST_REPORT.md).

| Level | What | Tool | Count |
|---|---|---|---|
| Unit | Python logic (routing, prompts, state, scheduler, memory, RTM…); UI components, i18n, hooks | pytest · Vitest + Testing Library | 149 + 169 |
| Integration | Board meeting with a fake model (parallel, error, timeout, bad output); dispatch end to end; every API route in demo and local mode (validation, path traversal) | pytest · Vitest | 52 + 137 |
| Earlier suites | Board meeting, routing, membership, inbox formats, RTM, memory, evaluation metrics | pytest | 209 |
| System / E2E | Every page in Chrome, navigation, 404s, EN/JA switch, refused demo writes, keyboard, phone/tablet/desktop | Playwright | 60 |
| Visual regression | Key screens vs. baselines | Playwright + pixelmatch | 10 |
| Non-functional | Accessibility (axe: 0 serious/critical, EN + JA), security headers, CSP, no secrets in bundle, `npm audit` / `pip-audit` clean | axe-core · node:test | 39 |

- **Coverage:** Python 21% → **98%** (CI gate 95%); UI 91% lines (`lib` 100%, API routes 98%).
- **Lighthouse:** performance 93–100, accessibility / best practices / SEO 100.
- **40 defects found and fixed** while testing, including path traversal in API routes, a dispatch crash and a delegation loop, and a mobile layout that was unusable.
- GitHub Actions (`.github/workflows/ci.yml`) runs all of it on each push and pull request.

```bash
python -X utf8 -m pytest -q --cov=agents --cov=company/agents --cov=scripts --cov-fail-under=95
cd ui && npm run lint && npm run test:coverage && npm run test:i18n
DEMO_MODE=true npm run build && npm run test:demo && npm run test:e2e && npm run test:a11y && npm run test:security
```

### Evaluation

`scripts/eval_board_meeting.py` runs the real board meeting on 3 fixed fictional instructions x 3 repeats and records success rate, latency, tokens, cost (from the SDK) and plan consistency across repeats, with a hard budget cap. Results go to `eval/REPORT.md`. It needs your own API key and has not been run for this README yet. Try it without cost: `python scripts/eval_board_meeting.py --dry-run`.

## What I'd do next

- **Better plan-consistency scoring:** the evaluation uses simple text similarity today; next is an LLM or human judge that compares the actual decisions (scope, price, owners), tracked per prompt version.
- Split `company/agents/company.py` into smaller modules (it is well covered now, but long).
- Add a per-agent timeout to the board meeting so one slow executive cannot stall it.
- Replace the file bus with a small queue (e.g. SQLite) to allow more than one worker safely.
- Refactor the sidebar to clear the remaining React Compiler lint warnings (currently set to warn).
- Add English department rules (the UI is already bilingual).
- Trace each agent call (tokens, cost, latency) into a simple dashboard.

## Project layout

```
agents/            Board meeting (COO / CTO / CMO / CFO personas, parallel debate)
company/agents/    Staff roster, PM routing, Agent SDK runner, standup, scheduler
company/<dept>/    CLAUDE.md (rules) and SKILL.md (playbooks) for each department
ui/                Next.js chat UI (channels, DMs, projects, roster, escalations)
projects/          Project template + fictional sample project
sample_data/       Fictional demo data copied in by scripts/seed_demo.py
ui/demo-data/      Read-only data served in demo mode (built by scripts/build_demo_data.py)
scripts/           Seeding, demo-data build and the board-meeting evaluation
tests/             pytest suite (API mocked)
```

All staff and clients in this repository are fictional.

## License

MIT — see [LICENSE](LICENSE).
