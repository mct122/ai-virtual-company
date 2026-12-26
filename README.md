# AI Virtual Company

**A multi-agent "virtual company" built on Claude: one CEO prompt is debated by AI executives, turned into a plan, and handed to 21 AI staff across 11 departments.**

[日本語版 README はこちら](README.ja.md)

**Live demo:** https://ai-virtual-company-kappa.vercel.app (demo mode: fictional data, read-only, no AI calls)

![Demo (fictional data, sped up): on Start here the board-meeting preview fills in next to the headline, then a board meeting replays as the CTO, CMO and CFO answer in parallel and the COO merges them into a final plan, then the maple-bakery channel opens with the PM delegating to the team](docs/images/demo.webp)

[![CI](https://github.com/mct122/ai-virtual-company/actions/workflows/ci.yml/badge.svg)](https://github.com/mct122/ai-virtual-company/actions/workflows/ci.yml)
![Tests](https://img.shields.io/badge/tests-1088%20passing-brightgreen)
![Coverage](https://img.shields.io/badge/coverage-98.9%25%20(Python)-brightgreen)
![Python](https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

---

## The problem

A solo founder doing client work needs a whole team: someone to plan, research, build, test, track money and check contracts. Hiring that team is not an option, and a single chat assistant forgets context, agrees too easily and never pushes back.

This project gives one person a small company of AI agents that **argue with each other before they act**, follow written department rules, and stop to ask a human before anything risky.

## How it works

1. **The CEO (a human) gives one instruction** — from the CLI (`python main.py`) or from the Slack-style web UI.
2. **Board meeting:** the COO agent sets the agenda, then the **CTO, CMO and CFO agents give their views in parallel** (`anyio` task group), and the COO merges them into one plan. It runs on Claude by default, or on a free local model through Ollama (`LLM_PROVIDER=ollama`).
3. **Dispatch:** chat messages and `@mentions` become task files in an inbox. The **PM agent** reads each task and routes it to the right staff member, limited to the members of that channel.
4. **Execution:** each staff agent runs through the **Claude Agent SDK** with tools, model and cost cap set by its department (e.g. Research gets web search; Finance gets no edit rights).
5. **Department rules as files:** every department has a `CLAUDE.md` (rules) and `SKILL.md` (playbooks) under `company/`, and the company-wide rules are in `company/CLAUDE.md`. Claude Code reads them when it works in those folders; the staff agents get the core rules through the prompt built in `company/agents/context.py` (see [Architecture](#architecture-harness-design)).
6. **Human in the loop:** production changes, client messages and spending need CEO approval; escalations go PM → Chief of Staff → CEO.

## Architecture: harness design

How the agents are wired together, what each one is given, how the work is checked, what is logged and what needs a human. Every point names the file that implements it.

```mermaid
flowchart TD
    CEO([CEO - human])

    subgraph PLAN[Planner - agents/board_meeting.py]
        COO1[COO: agenda] --> EXE[CTO, CMO, CFO in parallel]
        EXE --> COO2[COO: one plan]
        COO2 --> WBS[PM: WBS with owners]
    end

    CEO -->|python main.py| COO1
    CEO -->|message, @mention, DM| UI[Next.js UI - ui/]
    PLAN -.->|LLM_PROVIDER| LLM[Claude Agent SDK or local Ollama]
    WBS --> MEET[(memory/meetings/)]

    UI -->|task file with metadata lines| INBOX[(inbox/ task files)]
    INBOX --> ROUTE[PM routing - dispatch.py, routing.py<br/>channel members only]
    ROUTE --> EXEC[Executor: staff agent - agent_runner.py<br/>tools, model, budget per department]
    CTX[Context - context.py, messaging.py, storage.py] --> EXEC
    EXEC -->|reply| CH[(channels/ JSON)]
    CH -->|SSE| UI
    EXEC --> LOG[(task logs, agent_log, task_stack)]
    EXEC --> CHECK{Reply checks - escalation.py}
    CHECK -->|out of scope, or @mention| INBOX
    CHECK -->|approval needed, or info missing| ESC[(escalations/)]
    ESC -->|notification, board/status.md, /escalations page| CEO
    EXEC --> LEARN[learning.py: lessons, reflection] --> CTX
```

### Roles

| Role | Who | Code | What it does |
|---|---|---|---|
| Planner | COO | `agents/board_meeting.py` | Turns the CEO instruction into an agenda, then merges the three opinions into one execution plan |
| Advisers | CTO, CMO, CFO | `agents/board_meeting.py` | Answer the same agenda at the same time (`anyio` task group); no tools, at most 3 turns. Each has a time limit (`BOARD_AGENT_TIMEOUT_S`, 180 s by default on Claude, none by default on a local model): a late executive is replaced by a "No answer" note, the COO plans without that view, and the meeting log lists who timed out. While they work, an optional `on_state` listener (`StateLog`) hears each one go working -> done, no answer or error, so a stalled executive shows up before the step ends |
| Task planner and router | PM (Morgan) | `board_meeting.py` (WBS step), `company/agents/dispatch.py`, `routing.py` | Writes the WBS (owner, deadline, priority, dependencies); picks one assignee per inbox task, only from the channel's members |
| Executors | 21 staff in 11 departments | `company/agents/roster.py`, `agent_runner.py` | Do the work through the Claude Agent SDK, with the department's tools (`DEPT_TOOLS`), model (`DEPT_MODEL`), cost cap (`DEPT_MAX_BUDGET`) and 30 turns |
| Evaluator | QA agent as Checker | `agent_runner.run_checker_task` | Compares a deliverable with its spec and returns a fixed report (matches, mismatches, unrequested additions, missing items, verdict). It is a function the PM flow can call; `dispatch.py` does not call it automatically yet |

The board meeting's optional execution phase (`execute_tasks`) also has the secretary, engineer, researcher and QA describe their part, and QA drafts a test specification outline.

### How context is built and passed

- **Board meeting:** each executive gets its persona as the system prompt (`agents/personas.py`; `personas_ja.py` with `COMPANY_LANG=ja`). Only text passes between steps: agenda + CEO instruction to the advisers, their three opinions to the COO, the plan to the PM.
- **File-based message bus:** the UI writes each message as a `.txt` task file into `inbox/`, starting with metadata lines such as `【チャンネル: general】` (format defined in `company/agents/config.py`, `MARK_*`). `dispatch.py` reads `inbox/`, `company/agents/inbox/` and `projects/_inbox/`, and moves handled files to `company/agents/processed/`. Replies are appended to `channels/<id>/messages.json`, `company/agents/dm/<name>.json` or `projects/<name>/chat.json`, which the UI streams over SSE. An `@mention` in a reply becomes a new inbox file (one level deep, channel members only); a `依存タスク` line holds a task until the task it depends on is done.
- **Staff system prompt** (`context.build_agent_system`): persona (`roster.py`, or `roster_ja.py` with `COMPANY_LANG=ja`) + company code of conduct (`CORE_VALUES`: no guessing, Checker rules, escalation format) + staff roster + trusted colleagues (`company/agents/state/relationships.json`) + the 8 highest-scored feedback entries + the latest self-reflection + the CEO's preferences; the PM also gets the project's open RTM gaps (`rtm.py`).
- **Task prompt:** the last 10 messages of the conversation, the agent's recent exchanges in other channels (`company/agents/state/agent_log/`), the project's `brief.md`, `tasks.md`, `scope.md`, `wbs.md` and `notes.md` (trimmed), files from a linked workspace, and attachments (`messaging.py`, `storage.py`).
- **Rule files:** `company/CLAUDE.md` (company-wide rules) and `company/<dept>/CLAUDE.md` + `SKILL.md` are the written rules and playbooks for Claude Code sessions working in those folders. `agent_runner.py` does not set `setting_sources`, so the SDK runs do not load these files; staff agents get their rules from the prompt above.
- **Memory and learning** (`learning.py`): the CEO's corrections become per-agent feedback (`company/agents/feedback/`), stated preferences go to `company/agents/memory/ceo_preferences.md`, project facts to the project's `notes.md`, each finished SDK task can add a one-line lesson, and every 5 finished tasks the agent writes a reflection (`company/agents/reflection/`).

### Verification

| Check | What it proves | Where |
|---|---|---|
| pytest with a fake model | Routing, prompts, dispatch, escalation, learning, board meeting (parallel, errors, timeouts, bad output). `tests/fakes.py` replaces the Anthropic client and `tests/conftest.py` points every runtime folder at a temp dir, so no test calls a paid API | `tests/`, CI gate 95% line coverage |
| UI tests | Vitest unit + API integration with coverage thresholds, `test:i18n` (every UI string has JA and EN), `test:demo`, `test:e2e` in Chrome, `test:a11y` (axe), `test:security`, `test:visual` (Windows baselines) | `ui/tests/`, `.github/workflows/ci.yml` |
| Board-meeting evaluation (Claude) | Success rate, latency, tokens, cost and plan consistency on 3 fixed fictional instructions x 3 repeats, with a budget cap (default $3); `--dry-run` costs nothing | `scripts/eval_board_meeting.py` -> `eval/REPORT.md` |
| Local-model evaluation (Ollama) | One direct answer vs. the board meeting on the same local model, scored with [docs/eval-rubric.md](docs/eval-rubric.md) | `scripts/eval_local.py` -> `eval/LOCAL_REPORT.md` |
| In-product checks | Checker mode (above); RTM gap checks (`rtm.py`: design, implementation, test gaps, `is_ready_for_release`); deadlock guard (`escalation.check_deadlock`: urgent escalation after 3 send-backs). These are functions; only the RTM gap counts are wired in today (into the PM's prompt) | `company/agents/` |

The full merge checklist is in [DEFINITION_OF_DONE.md](DEFINITION_OF_DONE.md).

### Logs and traceability

| What | Where | Written by |
|---|---|---|
| Board meeting: instruction, agenda, three opinions, plan, WBS, execution phase | `memory/meetings/<timestamp>.md` | `board_meeting.save_meeting_log` |
| Each SDK task: task, result, tools used, changed files, cost, status | `company/agents/logs/tasks/` (also `projects/<project>/deliverables/` when a project name is passed) | `agent_runner._save_log` |
| Every exchange per agent, across channels and DMs | `company/agents/state/agent_log/<agent>.jsonl` | `storage.log_agent_exchange` |
| Task status (running / done / failed, agent, channel, times) | `company/agents/state/task_stack.json` | `storage.stack_register`, `stack_complete` |
| Handled inbox files | `company/agents/processed/` | `storage.mark_processed` |
| Escalations and question lists | `escalations/urgent/`, `escalations/normal/`, summary in `board/status.md` | `escalation.py` |
| Dispatch / proactive runs | `board/HEARTBEAT.md` (last 30 runs), `company/agents/state/proactive_log.json`, `pdca_log.json` | `storage.update_heartbeat`, `autonomy.py` |
| Requirements traceability (REQ-ID -> design -> code -> tests) | `projects/<project>/rtm.json` | `rtm.py` |
| Evaluation runs | `eval/results/`, `eval/local/<run-id>/` | `scripts/eval_*.py` |

All of these are runtime data and are git-ignored (`.gitignore`), except the reports and raw data of real (not dry-run) evaluations.

### Approval rules

**Limits enforced in code**
- Tools per department (`DEPT_TOOLS`): e.g. only Engineering and Infrastructure have `Edit`; web search only for Marketing, Research, Legal and Personal support. GitHub access (MCP) only for 5 departments and only when `GITHUB_TOKEN` is set.
- Cost cap per task (`DEPT_MAX_BUDGET`, $0.20–$2.00) and 30 turns; the SDK stops the run at the cap.
- Only channel members can be assigned or answer a mention; mention chains stop after one level; an agent cannot delegate to itself.
- Demo mode (`DEMO_MODE=true`) refuses every write and agent action with `403`.
- Staff agents run with `permission_mode="bypassPermissions"`: tool calls inside the allowlist are not confirmed one by one, and the working folder is not a sandbox.

**Raised to the CEO by code**
- A reply with urgent or approval keywords (e.g. "outage", "needs approval", "out of scope") writes a file to `escalations/urgent/` or `escalations/normal/` (`detect_escalation_in_reply`).
- A reply that says information is missing writes a question list with options A / B / C; the CEO answers by dropping a file in `inbox/` (`detect_info_shortage`).
- `python company/agents/company.py escalate` runs the ladder PM -> Chief of Staff -> CEO and records it in the company state.
- New escalations trigger a Windows notification and update `board/status.md`; the UI lists them at `/escalations`.

**Written rules** (`company/CLAUDE.md`, "CEO escalation criteria" and "Decision authority"): production operations (Railway, DB, deploys) need a design doc and CEO approval; client messages are drafted by agents and sent by the CEO; out-of-scope work, costs of ¥50,000 or more, legal risk and new hires go to the CEO; everything else is done without asking. These rules are instructions to the agents. The code does not block such actions; it detects them in replies as above.

## Screenshots

| Start here | Board meeting replay (CTO, CMO and CFO hand their answers to the COO, who is thinking) |
|---|---|
| ![Start here](docs/images/start.png) | ![Board meeting replay](docs/images/board-replay.png) |

| Project channel | Board meeting (sample) | Staff roster |
|---|---|---|
| ![Channel](docs/images/channel.png) | ![Board meeting](docs/images/board-meeting.png) | ![Roster](docs/images/roster.png) |

Screenshots were taken in **demo mode** (fictional data, no API key, no Python process).

### Design

Light grey with one indigo accent, after Microsoft Teams, kept calm and readable:

- **Type:** [Noto Sans](https://fonts.google.com/noto/specimen/Noto+Sans) for all Latin text, self-hosted through `next/font` (one preloaded Latin file, no request to Google at runtime). Japanese uses the system's Japanese font (Hiragino, Yu Gothic, Noto Sans CJK): a Japanese web font would cost 390–670 KiB per page. There is no monospace UI font: numbers that must line up (clock, tables, counts) use `font-variant-numeric: tabular-nums`, and only verbatim model output and code blocks use the system monospace.
- **Colour and shape:** the page is light grey (`#f5f5f5`), cards and panels are white with a soft shadow and a 22 px radius, the sidebar is a slightly darker grey (`#ebebeb`), text is near-black (`#242424`) with two greys for secondary text, and the one accent is indigo (`#5b5fc7`) for buttons, links, focus rings and the selected item. Buttons, chips and badges are fully rounded; inputs use 14 px.
- **Words:** labels are in sentence case (no all-caps, no letter-spaced mono labels). The demo is marked by one small **Demo** badge (sidebar, or the top bar on a phone) instead of a banner on every page; the start page says once that the data is fictional and read-only. Longer fine print (how the demo data was made, how a hint is computed) is folded behind a small "i" line, and the sidebar team list starts folded, with a pill when an agent needs you. Honest labels stay, short: "Real run" chips for recorded model runs, "qwen2.5:7b-instruct (Ollama, local, not Claude)" on the staff run.
- **Colour for alerts:** red is kept for things that need you. The sidebar's two escalation links (#escalations and Workspace › Escalations) are red with a count badge only while `/api/escalations` lists open escalations (the demo has one); with none they are neutral like every other link.
- **Checks:** text contrast meets WCAG AA (`npm run test:a11y`, axe 0 serious/critical in EN and JA), and every transition ends within 300 ms and is skipped with reduced motion.

The replay moves a little: each executive shows a thinking state (pulsing dots, shimmering lines) before their answer fades in, and the three answers are handed to the COO before the merged plan arrives. New chat messages slide in. Every transition ends within 300 ms; with "reduce motion" turned on in the OS, the finished state is shown at once.

**3D office.** [/board-meeting/office](https://ai-virtual-company-kappa.vercel.app/board-meeting/office) plays the same meeting in a 3D board room (Three.js): the staff sit at their department desks, the executives walk in as avatars with a status dot (walking in, talking, thinking, listening), a speaker strip over the scene shows who is saying what, and the COO's plan flies to the PM and on to the teams it names. Like a real office, three glass meeting rooms on the right host other meetings at the same time (fictional sprint planning, campaign review and contract check); the room list under the stage shows who is in each and what they are saying, and turns the camera to a room. Drag to turn the camera, scroll or pinch to zoom. On phones the speaker strip sits under the scene; the Motion switch or the OS "reduce motion" setting shows the finished meeting as a still picture, and without WebGL the page links back to the cards.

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

Other commands (`company/agents/company.py`, the CLI entry point): `status`, `dispatch`, `meeting`, `escalate`, `run <agent> "<task>"`, `pdca`.

The UI, the roster and the sample data work without an API key; only agent replies need one.

### Japanese / English switch

The UI has an **EN / 日本語** switch at the top of the sidebar. English is the default; the choice is saved in `localStorage` and `<html lang>` follows it. Agents still work in Japanese, so the demo data carries English versions (`*_en` fields and `*.en.md` files) that the UI shows in English mode.

| English | 日本語 |
|---|---|
| ![Project channel in English](docs/images/lang-en-channels-maple-bakery.png) | ![Project channel in Japanese](docs/images/lang-ja-channels-maple-bakery.png) |

Tests: `npm run test:i18n` parses every UI file and fails if Japanese text is shown without an English version; `npm run test:e2e` opens every demo page in Google Chrome, checks that English mode shows no Japanese, switches to 日本語, reloads, and checks the choice is kept. Both run in CI.

### Demo mode (Vercel)

`DEMO_MODE=true` runs the UI on its own: API routes read the read-only fictional data in `ui/demo-data/`, a pre-written sample board meeting is shown at `/board-meeting` (plus two meetings and one Finance staff task recorded from real local-model runs, see below), and every write or agent action returns `403` with a "demo mode" notice. No Python, no API key, no external calls.

```bash
cd ui
DEMO_MODE=true npm run build && DEMO_MODE=true npm start
```

To deploy on Vercel: import the repo, set **Root Directory = `ui`**, add the environment variable `DEMO_MODE=true`, and deploy. Regenerate the demo data after changing the sample data or roster with `python scripts/build_demo_data.py` (a test fails if it is stale).

## Run it on a free local model

The board meeting can run on a local open-weight model through [Ollama](https://ollama.com), with no API key and no cost. `agents/llm_provider.py` sends each executive's call to Ollama's OpenAI-compatible endpoint (`POST /v1/chat/completions`, persona as the system message) using only the Python standard library; the parallel meeting logic is unchanged. The default stays Claude.

```bash
# 1. Install Ollama (https://ollama.com/download), then download a model (about 4.7 GB)
ollama pull qwen2.5:7b-instruct

# 2. Run a board meeting on it
LLM_PROVIDER=ollama python main.py           # PowerShell: $env:LLM_PROVIDER="ollama"; python main.py

# 3. Compare "one model answers directly" with "board meeting" on the same model
python scripts/eval_local.py --dry-run       # checks the pipeline with canned replies (no server needed)
python scripts/eval_local.py                 # real run -> eval/LOCAL_REPORT.md + raw JSON in eval/local/
```

| Variable | Default | Meaning |
|---|---|---|
| `LLM_PROVIDER` | `claude` | `ollama` sends board-meeting calls to the local model |
| `OLLAMA_BASE_URL` | `http://localhost:11434/v1` | any OpenAI-compatible server |
| `OLLAMA_MODEL` | `qwen2.5:7b-instruct` | model tag (must be pulled first) |
| `OLLAMA_TIMEOUT` | `600` | seconds per call; a 7B model on a CPU is slow |
| `OLLAMA_MAX_TOKENS` | `700` | cap on output tokens per call |

If the server is not running or the model is missing, the error says so and gives the `ollama pull` command. The evaluation scores each plan with a written rubric ([docs/eval-rubric.md](docs/eval-rubric.md): concrete actions, owners, numbers, risks, fit to the instruction; 0–2 each) using both deterministic checks and the same model as judge, and records latency and tokens. Only the board meeting (`python main.py`) uses this switch; the staff agents run on the Claude Agent SDK, except one department that can opt in to the local model for text-only work (below).

**Results on a free local model** (2026-12-14, `qwen2.5:7b-instruct` 4-bit on a laptop CPU: Intel i7-1280P, 32 GB RAM, no GPU, Ollama 0.40.22; the same 3 fictional prompts × 1 run each, so n = 3). Full report: [eval/LOCAL_REPORT.md](eval/LOCAL_REPORT.md); every agent's raw output: [eval/local/2026-12-14T131922Z/](eval/local/2026-12-14T131922Z/).

Main run, output cap 1,500 tokens per call:

| Variant | Rule score (mean /10) | Judge score (mean /10) | Time per plan (mean) | Calls | Tokens (mean) |
|---|---:|---:|---:|---:|---:|
| Single answer | 6.33 | 1.67 | 127 s | 1 | 861 |
| Board meeting | 8.33 | 2.00 | 1,301 s | 6 | 13,071 |

What this shows, and what it doesn't:
- On the rule checks the board meeting scored higher on 2 of the 3 prompts (9 vs 6 each) and tied on the third (7 vs 7). The gap comes mostly from naming risks with a mitigation and fitting the instruction; the rule checks measure structure, not quality.
- The same small model, acting as judge, rated everything low (1–2 of 10) and slightly preferred the board's plans. A 7B judge scoring its own model is noisy, so this does not settle which plan is better; the plans are in a blind set at [eval/blind/plans.md](eval/blind/plans.md). They are still blind and ungraded; grading is open to anyone (score sheet: [eval/blind/score-sheet.md](eval/blind/score-sheet.md)), and no human grade is promised here.
- The board meeting took about 10× longer and used about 15× more tokens.
- No single answer reached the 1,500-token cap. One of the three board final plans did (the product-launch prompt ends mid-list), so that plan is still cut short.
- This is a small local model, not Claude. With n = 3 the result is indicative only.

Why there are two runs: the first run used the default cap of 700 tokens per call, and every single answer and every COO final plan stopped at that cap, so both sides were cut short. The run above repeats it with the same prompts, model and rubric and a 1,500-token cap; the rubric was not changed. First run, for the record ([report](eval/LOCAL_REPORT-cap700.md), [raw outputs](eval/local/2026-12-14T104955Z/)):

| Variant (700-token cap) | Rule /10 | Judge /10 | Time per plan | Tokens |
|---|---:|---:|---:|---:|
| Single answer | 6.67 | 2.00 | 150 s | 778 |
| Board meeting | 8.00 | 1.33 | 1,146 s | 10,773 |

**Watch one of these meetings:** the SaaS-cost prompt from the main run (1,500-token cap) is in the demo's board-meeting replay as an unedited recording, the chip **Real run · Cut SaaS costs by 20%** on [/board-meeting](https://ai-virtual-company-kappa.vercel.app/board-meeting). Its COO final plan is complete (rule score 7/10, the same as the single answer to this prompt). Every agent's text is shown exactly as the model wrote it (in English, Markdown marks included); the real meeting took 21 min 32 s (6 model calls, 13,094 tokens), the replay is sped up to 1 minute. The first run's recording of the same prompt is kept as a second chip, marked "first run, 700-token cap — some answers cut off" (17 min 18 s, 10,355 tokens). Both are built into the demo data from the raw JSON ([main run](eval/local/2026-12-14T131922Z/p1-r0-board.json), [first run](eval/local/2026-12-14T104955Z/p1-r0-board.json)) by `scripts/build_demo_data.py`.

### One staff department on the local model

The staff agents normally run on the Claude Agent SDK with tools. One department can opt in to the free local model for routine text-only work: `STAFF_LOCAL_DEPTS=finance` (or `経理`) sends Finance tasks (`cd company/agents && python -X utf8 company.py run Reese "..."`, and tasks picked up by `dispatch`) to the same OpenAI-compatible adapter as the board meeting. Finance was picked because its routine work (expense checks, cost summaries) needs no file writes or commands. On this path the agent gets **no tools**: one chat call, with the usual staff prompt plus the Finance rules (`company/finance/CLAUDE.md`) and a note that it cannot read or write files. Only departments listed in `LOCAL_TEXT_DEPTS` in `agent_runner.py` are allowed; any other value is refused. Unset means everyone runs on Claude, as before.

```bash
python scripts/run_local_staff.py --dry-run   # canned reply, no server
python scripts/run_local_staff.py             # one real run -> eval/local-staff/<run-id>/run.json
```

The script now runs the expense check described under "The model judges, code calculates" below; the first recording was made with the earlier free-text version of the same task.

**First real run, before the change** (2026-12-14, n = 1; **qwen2.5:7b-instruct, local, not Claude**; Intel i7-1280P, 32 GB RAM, no GPU, Ollama 0.40.22; output cap 1,500 tokens). Recording, unedited: [eval/local-staff/2026-12-14T140911Z/run.json](eval/local-staff/2026-12-14T140911Z/run.json) (the task, the exact system prompt, the output, latency, tokens, and a reference answer computed by the script).

- **Task** (fictional): Reese, the Finance Assistant, gets 12 expenses of the virtual company (¥2,400 to ¥22,000 each, ¥129,300 in all) and four monthly budgets (Software ¥30,000, Travel ¥40,000, Office supplies ¥15,000, Marketing ¥50,000), and is asked to categorise them, total each category and flag every category over budget.
- **Time and tokens:** 135.2 s for the single call; 2,762 prompt tokens (mostly the staff prompt and Finance rules), 340 output tokens. Cost: none (local).
- **Quality: wrong on the part that matters.** The 10 expenses it listed were all put in the right category, and the Marketing total and overrun (¥53,000, over by ¥3,000) are right. But it left out 2 of the 12 expenses (HostBay server ¥9,500, taxi ¥3,800), so the Software total is ¥23,800 instead of ¥33,300. Of the three categories that are over budget (reference: Software +¥3,300, Office supplies +¥1,100, Marketing +¥3,000) it flagged only Marketing. It wrote "Software: ¥23,800 (within budget)" and "Office Supplies: ¥16,100 (within budget)" (¥16,100 is over the ¥15,000 budget), and flagged a category that is not over: "Travel: ¥23,100 (over budget by ¥1,100)" against a ¥40,000 budget. It also wrapped the whole reply in a Markdown code fence.
- **What this means:** the plumbing works (opt-in switch, no tools, prompt, recording), but on this one run the 7B model's arithmetic and completeness are not good enough to trust an expense check without a person or a deterministic total next to it. n = 1, so this is one example, not a measured error rate.

#### The model judges, code calculates (round 10)

**Design change.** For the expense check the model now does only the judgement: it returns a JSON object with one category per expense id (`agent_runner.run_expense_check`); it never sees the amounts or budgets. The reply is checked against a schema, and invalid JSON or a schema error is sent back once with the error message; a second failure is recorded and every expense is listed as uncategorized. Python (`company/agents/finance_calc.py`) does all the arithmetic and writes the report: totals per category, **over budget = spent strictly greater than the budget** (exactly at the budget is "at", not an overrun), overrun amounts, and an "uncategorized" list for every expense the model omits, labels twice or puts in an unknown category, so the category totals plus uncategorized always equal the input total. The model may add a short note, shown below a rule and dropped if it contains digits; the free-text path for other Finance tasks is unchanged.

**Before / after on the same 12 fictional expenses** (n = 1 each; **qwen2.5:7b-instruct, local, not Claude**; same machine, 1,500-token cap; reference = the hidden labels in `scripts/run_local_staff.py`). After: [eval/local-staff/2026-12-14T144313Z/run.json](eval/local-staff/2026-12-14T144313Z/run.json) (unedited: the raw model reply, the parsed categories, the code-computed report, latency, tokens, and the comparison with the reference). The "before" counts were read by hand from the first recording above.

| | Before: model writes the whole report | After: model labels, code calculates |
|---|---:|---:|
| Expenses missing from the result | 2 of 12 | 0 of 12 |
| Over-budget categories called "within budget" | 2 (Software, Office supplies) | 0 |
| Categories flagged over budget that are not | 1 (Travel) | 0 |
| Category accuracy vs the reference | 10/12 (the 2 missing count as wrong) | 12/12 |
| Model time | 135.2 s (1 call) | 98.8 s (1 call, no retry needed) |
| Tokens (prompt + output) | 2,762 + 340 | 2,791 + 155 |

After the change the report shows all three overruns (Software +¥3,300, Office supplies +¥1,100, Marketing +¥3,000), because the sums are no longer the model's job. With one run each this shows the design removes the arithmetic and omission errors on this task; it does not measure how often the model picks a wrong category, which would now show up as a wrong total or an uncategorized line, never as a silently missing expense.

**The after run, expense by expense** (from the recording: the item and amount are the input, "Model's category" is the category the code read from the model's reply, "Category vs budget" is the code's verdict for that category, "Needs review" is the code's flag; this recording predates the confidence field, so no item can be flagged low confidence):

| # | Item | Amount | Model's category | Category vs budget | Needs review |
|---:|---|---:|---|---|---|
| 1 | CloudNote team plan, monthly | ¥4,800 | Software | Over budget | No |
| 2 | Train tickets, client visit to Maple Bakery | ¥8,600 | Travel | Within budget | No |
| 3 | Printer paper and toner | ¥6,200 | Office supplies | Over budget | No |
| 4 | Social ad boost for the spring campaign | ¥22,000 | Marketing | Over budget | No |
| 5 | Hotel, 1 night, design workshop | ¥14,500 | Travel | Within budget | No |
| 6 | PixelForge licence, 2 seats | ¥19,000 | Software | Over budget | No |
| 7 | Whiteboard markers and sticky notes | ¥2,400 | Office supplies | Over budget | No |
| 8 | Flyers printed for the local shop fair | ¥13,000 | Marketing | Over budget | No |
| 9 | Taxi from the station to a client office | ¥3,800 | Travel | Within budget | No |
| 10 | HostBay server, monthly | ¥9,500 | Software | Over budget | No |
| 11 | Desk lamp for a new hire | ¥7,500 | Office supplies | Over budget | No |
| 12 | Booth fee, small-business fair | ¥18,000 | Marketing | Over budget | No |

<details>
<summary>Model reply, verbatim JSON (1 call, no retry)</summary>

```json
{"assignments": [{"id": 1, "category": "Software"}, {"id": 2, "category": "Travel"}, {"id": 3, "category": "Office supplies"}, {"id": 4, "category": "Marketing"}, {"id": 5, "category": "Travel"}, {"id": 6, "category": "Software"}, {"id": 7, "category": "Office supplies"}, {"id": 8, "category": "Marketing"}, {"id": 9, "category": "Travel"}, {"id": 10, "category": "Software"}, {"id": 11, "category": "Office supplies"}, {"id": 12, "category": "Marketing"}]}
```

</details>

**See it in the demo:** the after run is shown under the board-meeting replay, [/board-meeting](https://ai-virtual-company-kappa.vercel.app/board-meeting), section **Real run · Staff task · finance expense check**: a table of the 12 expenses with the model's category, the category's budget verdict and the review flag, the model's reply verbatim (the JSON with one category per expense, behind a "Model reply (verbatim JSON)" button, collapsed at first), the table and report computed by code, and the timing (98.8 s, 1 call, 2,946 tokens). It is labelled as qwen2.5:7b-instruct running locally, not Claude. `scripts/build_demo_data.py` copies it from the recording into `ui/demo-data/board/staff-runs.json`; it sits below the replay, so the screens above it are unchanged.

#### Measured on 8 expense sets (round 11)

One run on 12 expenses says little about how often the model picks the wrong category, so the check was measured on **8 fictional expense sets** (8 to 20 expenses each, 113 in all; a different month and budget each) with deliberately ambiguous items: a software subscription charged to the travel card, client dinners on a business trip (Marketing or Travel?), laptops (Office supplies or Software?), refunds with negative amounts, duplicate charges, several lines from one vendor in different categories, and categories whose total is exactly at budget.

- **Rules first, labels second, runs last.** The category rules were written first ([docs/finance-eval-rules.md](docs/finance-eval-rules.md), [日本語](ja/docs/finance-eval-rules.md)); every expense was then labelled from them in [eval/finance-sets/labels.json](eval/finance-sets/labels.json), and both were committed before any model run. The model sees only id, vendor and description ([sets.json](eval/finance-sets/sets.json)); amounts, dates, budgets and labels stay in code.
- **How it is scored** (`scripts/eval_finance_sets.py`, one set at a time): category accuracy, uncategorized rate, and for each set and each of the 4 categories whether the "over / not over" call (code totals from the model's labels) matches the reference (code totals from the labels): 32 calls. Exactly at budget counts as not over.
- **No tuning before the first measurement.** The first run used the prompt as it was. After it, one change was made: the eight category rules were added to the prompt (`--rules-in-prompt`), and the same 8 sets were run again. **The "after" numbers are tuned on the same sets they are measured on**, so they are optimistic for new data.

**qwen2.5:7b-instruct, local (Ollama), not Claude**; n = 1 run per set and variant; same laptop CPU (Intel i7-1280P, no GPU); the model's default sampling, so a re-run can differ. Recordings (raw replies, code reports, scores): [before](eval/finance-sets/runs/2026-12-14T151646Z/summary.md), [after](eval/finance-sets/runs/2026-12-14T152405Z/summary.md).

| 113 expenses, 8 sets | Before: categories only | After: + category rules in the prompt (tuned on these sets) |
|---|---:|---:|
| Category accuracy | 89/113 (78.8%) | 103/113 (91.2%) |
| Uncategorized (omitted by the model) | 5 (4.4%) | 5 (4.4%) |
| Over / not-over calls right (8 sets × 4 categories) | 19/32 | 27/32 |
| Sets with every call right | 2 of 8 | 4 of 8 |
| Retries (invalid JSON, sent back once) | 0 | 1 (S7; the retry was valid) |
| Model time, all 8 sets | 422.7 s | 430.6 s |
| Tokens (prompt + output) | 22,901 + 1,471 | 28,883 + 1,658 |

Per set (category accuracy · over/not-over calls right):

| Set | Items | Before | After |
|---|---:|---|---|
| S1 2026-01 | 8 | 7/8 · 2/4 | 8/8 · 4/4 |
| S2 2026-02 | 10 | 8/10 · 3/4 | 9/10 · 3/4 |
| S3 2026-03 | 12 | 10/12 · 1/4 | 11/12 · 3/4 |
| S4 2026-04 | 14 | 10/14 · 0/4 | 14/14 · 4/4 |
| S5 2026-05 | 15 | 13/15 · 4/4 | 15/15 · 4/4 |
| S6 2026-06 | 16 | 13/16 · 2/4 | 14/16 · 2/4 |
| S7 2026-07 | 18 | 14/18 · 4/4 | 16/18 · 4/4 |
| S8 2026-08 | 20 | 14/20 · 3/4 | 16/20 · 3/4 |

What the errors were (from the recordings):

- **Before**, the misses followed the ambiguous items: laptops, a monitor and a laptop sleeve called Software (4); client meals called Travel (5); software charged to the travel card called Travel (2); refunds (2) and courier or postage (2) put in other categories; and a booth fee, a staff lunch on a trip, staff business cards and a software subscription for a laptop (1 each). Because one laptop is ¥89,000–¥145,000, a single wrong label moves two categories across their budgets, which is why the over/not-over calls (19/32) are much worse than the label accuracy.
- **After**, those rule-driven errors are gone; what is left is mostly refunds put in a different category than the original purchase (3) and an own meal or taxi on a trip put elsewhere (2).
- **Omissions did not change, and they are at the end of the list:** in both runs the model's reply had no entry for the last expense of S6 and of S7, and for 3 of the last 4 expenses of S8 (20 items), the longest set: 5 omissions each time, none before the 16th line. They show up as "uncategorized" with their amounts, so the totals still reconcile and a person sees them, but the over/not-over call for that set is made without them (S8 Travel is over in the reference and was called under after the change because the ¥27,000 flight was missing).
- **The time per set** is 27–60 s, except the first call of the first run (103 s, the model was loaded into memory) and the retry in the second run (109 s for S7). The rules add about 310 prompt tokens per call.
- **What this does not show:** with n = 1 per set and default sampling, part of the difference can be run-to-run variation; the sets and rules were written by the same person, so they test consistency with these rules, not with an accountant's judgement; and the after numbers are tuned on the test data. The demo still shows the round-10 run, not these.

**Which mistakes caused the 5 wrong over / not-over calls** in the tuned run ([2026-12-14T152405Z](eval/finance-sets/runs/2026-12-14T152405Z/summary.md)). Reference = code totals from the reference labels, run = the same code on the model's labels; "flagged" uses the needs-review rules below, applied to this recording afterwards ([rescore.md](eval/finance-sets/runs/2026-12-14T152405Z/rescore.md)).

| Set · category (budget) | Reference | Run | Expense(s) behind it (reference → model) | Flagged for review? |
|---|---|---|---|---|
| S2 · Travel (¥40,000) | over, ¥41,800 | at, ¥40,000 | #6 staff lunch on the trade-show day, ¥1,800: Travel → Office supplies | yes, near budget |
| S3 · Travel (¥50,000) | over, ¥50,100 | under, ¥48,900 | #11 Refund: returned USB-C adapter, -¥1,200: Office supplies → Travel | yes, near budget |
| S6 · Software (¥50,000) | over, ¥52,300 | under, ¥47,300 | #14 Refund: unused ad credit, -¥5,000: Marketing → Software | **no** (5.4% under) |
| S6 · Marketing (¥50,000) | under, ¥46,800 | over, ¥51,800 | the same #14: one wrong refund label, two wrong calls | yes, near budget |
| S8 · Travel (¥50,000) | over, ¥51,800 | under, ¥22,800 | #19 flight, ¥27,000: omitted (uncategorized), **and** #15 taxi, ¥2,000: Travel → Marketing. Either one alone still leaves Travel under (¥49,800 / ¥24,800) | yes, #19 is uncategorized |

So 4 of the 5 wrong calls come from one refund or one small item in the wrong category (a single refund causes two of them), and 1 from an omission plus a small mislabel. Except for S8, the run's total is within ¥2,700 of the budget each time.

#### Holdout: 4 new sets, untuned (round 12)

The round-11 "after" numbers are tuned on the sets they are measured on. To see how they hold up on new data, **4 new fictional sets** were written (H1–H4, 9–19 expenses, 56 in all; vendors and items that are not in the 8 tuning sets, again with refunds, cards that do not match the purchase, client meals and gifts on trips, hardware with preinstalled software, courier costs, categories at or near budget), labelled from the same [rules](docs/finance-eval-rules.md), and committed **before** any model run ([holdout-sets.json](eval/finance-sets/holdout-sets.json), [holdout-labels.json](eval/finance-sets/holdout-labels.json)). Then one run per set with the published configuration (rules in the prompt), with no change at all.

After that, the "needs review" flags below were added, which changes the prompt (an optional confidence field), so the holdout was run once more with the new prompt. That second run is reported as its own column; it is not untuned in the same sense, because the holdout results were known when the flags were designed (the prompt itself was not tuned on them).

Same model and machine as above; n = 1 run per set per column. Recordings: [holdout run 1](eval/finance-sets/runs/2026-12-14T161202Z/summary.md), [holdout run 2](eval/finance-sets/runs/2026-12-14T161921Z/summary.md).

| | Round 11 after (8 tuning sets, 113 expenses) | **Holdout (new sets, untuned)**, 56 expenses | Holdout, new prompt with confidence field |
|---|---:|---:|---:|
| Category accuracy | 103/113 (91.2%) | **45/56 (80.4%)** | 50/56 (89.3%) |
| Uncategorized (omitted by the model) | 5 (4.4%) | **3 (5.4%)** | 2 (3.6%) |
| Over / not-over calls right | 27/32 | **12/16** | 14/16 |
| Retries | 1 | **0** | 1 (H4; the retry was valid) |
| Model time | 430.6 s | **376.2 s** (H1 192.2 s incl. loading the model) | 432.0 s (H4 213.8 s incl. the retry) |
| Tokens (prompt + output) | 28,883 + 1,658 | **12,774 + 719** | 16,731 + 1,463 |

Per holdout set (category accuracy · calls right), run 1 → run 2: H1 6/9 · 3/4 → 7/9 · 3/4; H2 12/12 · 4/4 → 12/12 · 4/4; H3 12/16 · 2/4 → 15/16 · 4/4; H4 15/19 · 3/4 → 16/19 · 3/4.

- **On new data the tuned setup drops from 91.2% to 80.4%** label accuracy and from 27/32 to 12/16 (75%) right calls. The misses are the same kinds as before: refunds put in another category or left out (4), hardware with preinstalled software called Software (1), an app or add-on charged to another card put under that card (2), a client gift called Office supplies (1), an own meal and a rental car on a trip called Office supplies (2), a courier line left out (1).
- **The second run scored higher (89.3%, 14/16), but that does not show the confidence field helps.** n = 1 per set with default sampling. The 5 labels that went from wrong to right (none went the other way) are 3 refunds (H1 #9, H3 #14, H4 #18) and 2 trip costs in H3 (#9 breakfast, #10 rental car), only one of which (H1 #9) the model marked low confidence; this is as likely to be run-to-run variation. The other 6 mistakes are the same in both runs.

Wrong over / not-over calls on the holdout and what caused them:

| Run · set · category (budget) | Reference | Run | Expense(s) behind it (reference → model) | Flagged for review? |
|---|---|---|---|---|
| 1 · H1 · Travel (¥17,000) | at, ¥17,000 | over, ¥21,680 | #8 route-planner app on the travel card, ¥480: Software → Travel, **and** #9 Refund: cancelled return ferry, -¥4,200: omitted. Either one alone still leaves Travel over | yes, #9 is uncategorized |
| 1 · H3 · Software (¥60,000) | over, ¥60,800 | under, ¥58,800 | #14 Refund: chair delivery fee waived, -¥2,000: Office supplies → Software | yes, near budget |
| 1 · H3 · Travel (¥44,000) | over, ¥45,900 | under, ¥38,100 | #10 rental car, ¥7,800: Travel → Office supplies (enough on its own); also #9 hotel breakfast, ¥1,500: → Office supplies, and #16 Refund: room rate correction, -¥1,500: omitted | yes, #16 is uncategorized |
| 1 · H4 · Office supplies (¥30,000) | under, ¥28,400 | over, ¥45,600 | #6 year-end gift boxes for clients, ¥20,000: Marketing → Office supplies (enough on its own); also #16 courier, ¥2,800: omitted | yes, #16 is uncategorized |
| 2 · H1 · Travel (¥17,000) | at, ¥17,000 | over, ¥17,480 | #8 route-planner app, ¥480: Software → Travel | yes, near budget |
| 2 · H4 · Office supplies (¥30,000) | under, ¥28,400 | over, ¥45,600 | #6 client gift boxes, ¥20,000: Marketing → Office supplies; also #16 courier, ¥2,800: omitted | yes, #16 is uncategorized |

#### "Needs review" flags, computed by code (round 12)

The report built by `finance_calc` now ends with a **Needs review** list, so a person knows which parts of the check to look at by hand. All three flags are computed in code ([rules](docs/finance-eval-rules.md#needs-review-flags-computed-by-code-not-by-the-model)):

- **(a) near budget:** a category whose spending is within ±5% of its budget, `abs(spent - budget) * 100 <= 5 * budget` in whole yen. Exactly 5% over or under is flagged, exactly at the budget is flagged, a ¥0 budget is never flagged. Here one small mislabelled expense can flip the over / not-over call.
- **(b) uncategorized:** every expense the model omitted, labelled twice or put in an unknown category.
- **(c) low confidence:** the reply schema has an optional `"confidence": "high" | "low"` per entry and the prompt asks for "low" when the model is unsure. An entry without it is not flagged; any other value is a schema error (sent back once).

**Would a reviewer have caught the mistakes?** Counted by the scoring script; for the older recordings with `--rescore` (no model call; they have no confidence marks).

| | Round 11 after (rescored) | Holdout run 1 (rescored) | Holdout run 2 (with confidence) |
|---|---:|---:|---:|
| Wrong or missing labels that were flagged | 5/10 (all uncategorized) | 3/11 (all uncategorized) | 2/6 (both uncategorized) |
| … of them marked low confidence by the model | — (not asked) | — (not asked) | **0** |
| Low-confidence marks in total | — | — | 2, both on labels that were right (H1 #9 ferry refund, H4 #14 own lunch on a trip) |
| Wrong over / not-over calls a reviewer was pointed at (category near budget, or a cause flagged) | 4/5 (missed: S6 Software) | 4/4 | 2/2 |
| Categories flagged near budget | 21 of 32 | 4 of 16 | 7 of 16 |

- **The low-confidence mark caught nothing in this run:** the model marked 2 items low, both of which it had labelled right, and none of the 6 it got wrong. With one run this does not show it never helps, but it is not a safety net on this evidence.
- **What does the work is the code-side flags.** Every wrong label that was caught was an uncategorized one (already listed before this change). The ±5% flag pointed a reviewer at most wrong calls, but it is a wide net: in the tuning sets, which were built with budgets close to the spend, it flags 21 of 32 categories. On the holdout it flags 4 and 7 of 16. A wrong label far from any budget (S6 Software, 5.4% under) is not flagged at all.
- A wrong label that is not uncategorized (and not marked low) is not flagged as an item: 5 of 10 in the tuned run, 8 of 11 and 4 of 6 on the holdout. It is found only when its category happens to be near a budget.

**In the demo** the Finance staff run (round 10, 12 expenses) now shows a **Needs review (flagged by code)** box under its table, in English and Japanese. The recording is not re-recorded: the flags are computed by `scripts/build_demo_data.py` from the recorded reply with today's code (the categories must come out exactly as recorded). For that run nothing is flagged (every category is 6% or more from its budget, nothing is uncategorized), and the box says that this recording was made before the prompt asked for confidence.

### When to use the board meeting vs a single answer

A judgement from the numbers above only (3 prompts × 1 run, one small local model, rule checks plus a noisy 7B judge), not a measured rule. It stays provisional: the plans in [eval/blind/plans.md](eval/blind/plans.md) are still blind and ungraded, and grading is open.

- **Board meeting:** decisions that cross departments (for example engineering + sales + budget), where naming risks and trade-offs matters and the answer is not needed right away. On the rule checks it scored 8.33 vs 6.33 (judge 2.00 vs 1.67), mostly from risks with a mitigation and fit to the instruction, at about 10× the time and 15× the tokens.
- **Single answer:** a question one department can answer, or anything you need quickly. On the SaaS-cost prompt the two tied (7 vs 7), and the single answer took about a tenth of the time.

**Suggested route (rule-based).** `agents/meeting_router.py` puts this into explicit rules and returns `{route, reasons}`: **board** when the instruction mentions 2 or more functions (keyword lists in English and Japanese: engineering, marketing / sales, finance, legal, hiring / HR, research), or 1 function plus 2 or more signals (money, risk, client, launch, an instruction of 200+ characters); otherwise **single**. No model call. `python main.py` prints the suggestion before each meeting, and the demo's board-meeting page shows it above the replay, e.g. "Suggested: board meeting — mentions engineering and marketing / sales; client (shops); launch (start selling)". It only suggests: the meeting you asked for runs either way. The keyword lists and thresholds are in `ui/lib/route-rules.json`, shared by the Python and UI code and checked against the same examples (`tests/fixtures/routing_cases.json`). On the three eval prompts it gives: reservation-site package → board; SaaS costs → single (only finance is named); AI chatbot for three clients → board. The rules were not tuned to fit these results; the SaaS prompt is also the one where board and single tied, but with n = 3 that does not show the rules are right.

#### Where the router gets it wrong

Keyword rules see words, not meaning. The `limit-*` cases in [`tests/fixtures/routing_cases.json`](tests/fixtures/routing_cases.json) record what the rules return on instructions where a person would choose differently. Like every case in that file, the expected values are what the router actually returns; the rules were not changed to make these look right.

| Instruction | Router returns | Reasons it gives | Why that is wrong |
|---|---|---|---|
| "Sign the new supplier contract today, it has an unlimited liability clause." | single | mentions 1 function(s): legal | Unlimited liability is a large legal and money exposure, but "liability", "unlimited" and "today" are in no keyword list, so no signal fires. One function with no signal stays single. |
| "Thank the engineering and marketing teams for the party yesterday." | board | mentions 2 function(s): engineering, marketing | Two departments are only mentioned in passing; a thank-you note needs no meeting. The rules count department names, not whether a decision is asked for. |
| 「お客様の住所が外に漏れちゃったかもしれない。どうしよう」 ("A customer's address may have leaked. What do we do?") | single | no department or function named; client: お客 | A possible personal-data leak. The lists have 個人情報 (personal information) but not 住所 (address) or 漏れ (leak), and the casual phrasing names no department, so only the client signal fires. |

Why this is a limit of keyword rules and not a missing word: the rules have no synonyms or paraphrases (liability vs "legal", leak vs "privacy"), no sense of whether a word is the subject of the request or just mentioned, and Japanese keywords match as substrings, so they also fire inside other words (the fourth case, 「システム手帳と営業カレンダーを買っておいて」, a stationery errand, routes to board because システム counts as engineering and 営業 as sales). Adding words would fix these cases and break others. Reading meaning needs a model call per instruction, which is what these rules avoid. That is why the result is only a suggestion and the meeting you ask for runs either way.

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
- 1088 automated tests across unit, integration, system/E2E, visual, accessibility and security levels ([test report](docs/testing/TEST_REPORT.md)). CI (Ubuntu) runs 1078 of them on every push; the 10 visual-regression tests compare against Windows screenshots, so they run locally on Windows and are skipped in CI.
- Python line coverage 98.9% (was 21%), UI 98.9%; 0 serious accessibility issues; Lighthouse 93–100.
- Parallel executives cut the board meeting's critical path from 6 sequential model calls to 4 (agenda → 3 opinions at once → plan → WBS). With each call mocked at 0.2 s, the three opinions finish in about 0.2 s instead of 0.6 s (checked by a test).
- Board meeting cost: about $0.05–0.20 per meeting in API tokens. This is an estimate from the original project notes, not a measurement in this repo.
- CI needs no API key.
- Live-model quality (success rate, latency, cost per meeting, plan consistency) is not measured yet; the evaluation that measures it is ready (see [Evaluation](#evaluation-next-step)).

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

Every change must meet the [Definition of Done](DEFINITION_OF_DONE.md) before it is merged.

**Testing found and fixed 43 defects before release**, including path traversal in API routes, a dispatch crash and a delegation loop, and a mobile layout that was unusable ([test report](docs/testing/TEST_REPORT.md), [test plan](docs/testing/TEST_PLAN.md)). The model is always replaced by a fake, so **tests never call the paid API**.

1088 automated tests, 0 failures. Each test is counted once, by the runner that executes it:

| Suite | What it covers | Tool | Tests |
|---|---|---|---|
| Python backend | Unit: routing, prompts, state, scheduler, memory, RTM. Integration: board meeting with a fake model (parallel, error, timeout, bad output), dispatch end to end, inbox formats, evaluation metrics, board-or-single route suggestion, one staff department on a fake local model server, expense calculator (omissions, duplicates, unknown categories, exact budget, retry, refunds, needs-review flags incl. the exact 5% edge and the optional confidence field), Finance evaluation and holdout sets and scoring | pytest | 512 |
| UI unit + integration | Components, hooks, i18n, replay state machine; every API route in demo and local mode (validation, path traversal) | Vitest + Testing Library | 421 |
| Browser system tests | Every page in Chrome, navigation, EN/JA, refused demo writes, keyboard, phone/tablet/desktop, motion and reduced motion, the 3D office (86); visual regression (10); accessibility with axe, EN + JA (36); security headers, CSP, no secrets in the bundle (8) | Playwright | 140 |
| Static checks | No untranslated UI text (6); demo data is fictional and complete (9) | node:test | 15 |

- **Coverage:** Python **98.9%** (CI gate 95%); UI 98.9% lines.
- **Lighthouse:** performance 93–100, accessibility / best practices / SEO 100. `npm audit` and `pip-audit` clean.
- GitHub Actions (`.github/workflows/ci.yml`, Ubuntu) runs 1078 of the 1088 tests on each push and pull request. The 10 visual-regression tests run locally on Windows only, because their baseline screenshots are Windows renders; CI skips them.

```bash
python -X utf8 -m pytest -q --cov=agents --cov=company/agents --cov=scripts --cov-fail-under=95
cd ui && npm run lint && npm run test:coverage && npm run test:i18n
DEMO_MODE=true npm run build && npm run test:demo && npm run test:e2e && npm run test:a11y && npm run test:security
```

### Evaluation (next step)

The live evaluation is scoped but not run yet, because it bills an API key. `scripts/eval_board_meeting.py` runs the real board meeting on 3 fixed fictional instructions × 3 repeats and compares success rate, latency, tokens, cost (from the SDK) and how consistent the plan is across repeats, with a hard budget cap; results go to `eval/REPORT.md`. Until it runs, this README reports no live-model quality numbers. Dry run without cost: `python scripts/eval_board_meeting.py --dry-run`. A free alternative on a local model, `scripts/eval_local.py`, is described in [Run it on a free local model](#run-it-on-a-free-local-model).

## What I'd do next

- **Better plan-consistency scoring:** the evaluation uses simple text similarity today; next is an LLM or human judge that compares the actual decisions (scope, price, owners), tracked per prompt version.
- Replace the file bus with a small queue (e.g. SQLite) to allow more than one worker safely.
- Clear the remaining 8 React Compiler `set-state-in-effect` warnings (storage loads and first fetches in polling hooks), which needs small behaviour changes.
- Add English department rules (the UI is already bilingual).
- Trace each agent call (tokens, cost, latency) into a simple dashboard.

## Project layout

```
agents/            Board meeting (COO / CTO / CMO / CFO personas, parallel debate) and the model switch (llm_provider.py: Claude or local Ollama)
company/agents/    Staff roster, PM routing (routing.py, dispatch.py), Agent SDK runner, standup, scheduler; company.py is the CLI
company/CLAUDE.md  Company-wide rules for the agents (the Japanese original is ja/company/CLAUDE.md)
company/<dept>/    CLAUDE.md (rules) and SKILL.md (playbooks) for each department, in English
ja/                The original Japanese rules and docs (agents switch to Japanese with COMPANY_LANG=ja)
ui/                Next.js chat UI (channels, DMs, projects, roster, escalations)
projects/          Project template + fictional sample project
sample_data/       Fictional demo data copied in by scripts/seed_demo.py
ui/demo-data/      Read-only data served in demo mode (built by scripts/build_demo_data.py)
scripts/           Seeding, demo-data build and the board-meeting evaluations (eval_board_meeting.py: Claude API; eval_local.py: local model) run_local_staff.py (one Finance task on the local model) and eval_finance_sets.py (the Finance expense check over 8 tuning sets and 4 holdout sets)
tests/             pytest suite (API mocked)
CLAUDE.md          Instructions for agents working on this repository's code
DEFINITION_OF_DONE.md  What must be true before a change is merged
```

All staff and clients in this repository are fictional.

## License

MIT — see [LICENSE](LICENSE).
