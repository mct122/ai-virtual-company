# AI Virtual Company

**A multi-agent "virtual company" built on Claude: one CEO prompt is debated by AI executives, turned into a plan, and handed to 21 AI staff across 11 departments.**

[日本語版 README はこちら](README.ja.md)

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

| Project channel | Staff roster |
|---|---|
| ![Channel](docs/images/channel.png) | ![Roster](docs/images/roster.png) |

The screenshots use the fictional sample client in `sample_data/` and were taken without an API key.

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

## Cost

About **$0.05–0.20 per board meeting** in API tokens. Staff tasks have a per-department **circuit breaker** (`DEPT_MAX_BUDGET` in `agent_runner.py`): from $0.20 for routine admin up to $2.00 for a coding task, after which the run stops.

## Key design decisions and trade-offs

| Decision | Why | Trade-off |
|---|---|---|
| Executives give views **in parallel**, then one agent merges | Independent opinions before anyone anchors on the first answer; faster | More tokens than a single call |
| **Files as the message bus** (inbox `.txt`, channel JSON) | Easy to inspect, replay and debug; no extra services | No locking beyond atomic writes; one machine only |
| **Per-department tools, model and budget** | Least privilege; expensive models only where judgement matters | More configuration to keep in sync |
| **Channel membership limits who can reply** | Stops agents @mentioning each other in endless loops | Less "free" collaboration |
| **Maker / Checker split** (QA agent checks against the spec) | Catches agents that "guess" instead of asking | Extra round trip per task |
| Rules in `CLAUDE.md` / `SKILL.md` per department | Same rules for agents and for Claude Code; editable by non-developers | Prompts get long; needs review when rules grow |

## Tests and CI

- **191 Python tests** (`pytest`) cover routing, @mention handling, channel membership, dispatch, inbox file formats and UI API logic. The Anthropic client is mocked, so **tests never call the paid API**.
- GitHub Actions (`.github/workflows/ci.yml`) runs the Python tests and the UI lint and build on every push and pull request.

```bash
python -X utf8 -m pytest -q
cd ui && npm run lint && npm run build
```

## What I'd do next

- **Evaluate plan consistency:** run the same CEO instruction N times, score how similar the final plans are (key decisions, budget, owners) and track it per prompt version, so prompt changes are measured instead of eyeballed.
- Replace the file bus with a small queue (e.g. SQLite) to allow more than one worker safely.
- Refactor the sidebar to clear the remaining React Compiler lint warnings (currently set to warn).
- Add an English UI and English department rules.
- Trace each agent call (tokens, cost, latency) into a simple dashboard.

## Project layout

```
agents/            Board meeting (COO / CTO / CMO / CFO personas, parallel debate)
company/agents/    Staff roster, PM routing, Agent SDK runner, standup, scheduler
company/<dept>/    CLAUDE.md (rules) and SKILL.md (playbooks) for each department
ui/                Next.js chat UI (channels, DMs, projects, roster, escalations)
projects/          Project template + fictional sample project
sample_data/       Fictional demo data copied in by scripts/seed_demo.py
tests/             pytest suite (API mocked)
```

All staff and clients in this repository are fictional.

## License

MIT — see [LICENSE](LICENSE).
