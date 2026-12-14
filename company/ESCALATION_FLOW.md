# AI Virtual Company — Escalation & Task Routing

## Task flow

```
CEO gives an instruction or drops a .txt file into the inbox
    ↓
PM (Morgan) reads the task and routes it to the right agent
    ↓
The owner in each department actually runs it with the Agent SDK
    ↓
Done → recorded in logs/tasks/ and projects/{project}/knowledge/
    ↓
Reported to the CEO at the next morning's standup (standup.py)
```

## Departments and task types

Department keys (second column) are identifiers used in code — keep them as-is.

| Task type | Department | Owners |
|-----------|------------|--------|
| Sales, marketing, proposal decks | マーケ (Marketing) | Sam, Jordan |
| Competitor research, information gathering | リサーチ (Research) | Riley, Quinn |
| Project management, task routing | PM | Morgan, Taylor |
| Data analysis, KPIs, reports | データ分析 (Analytics) | Casey, Avery |
| Implementation, development, technical work | 開発 (Engineering) | Alex, Drew |
| Scheduling, CEO support | 秘書 (Secretariat) | Robin, Jamie |
| Income/expenses, cost control | 経理 (Finance) | Parker, Reese |
| Contracts, legal, legal risk | 法務 (Legal) | Logan, Emery |
| CEO personal tasks, paperwork, daily errands | 個人サポート (Personal support) | Sky, Rowan |
| Testing, quality control, bugs | QA | Blake, Finley |

## Escalation path

```
Problem occurs
    ↓
Owner tries to solve it alone (level 1)
    ↓ if not solved
Report to PM (Morgan) → PM decides and coordinates (level 2)
    ↓ if PM cannot solve it either
Hand over to the secretariat (Robin) → ask for a CEO decision (level 3)
    ↓
CEO makes the final decision
```

## Inbox rules

- Put a `.txt` file in `company/agents/inbox/` or `projects/_inbox/`
- PM (Morgan) reads it with the LLM and picks the best owner
- It is executed with real tools via the Agent SDK
- Processed files are moved to the `processed/` folder
- Results are saved to `logs/tasks/` + `projects/{project}/knowledge/`

## When to create a new department or agent

- Three or more tasks in a row that no existing department can cover
- The work is too specialised for any existing agent's skill set
- The CEO explicitly says "create a new department"

→ After adding it to `roster.py`, also set its permissions in `DEPT_TOOLS`

## Autonomous schedule

| When | What runs |
|------|-----------|
| Immediately on startup | Inbox check & dispatch |
| Every 15 minutes | Inbox check & dispatch |
| Daily 09:00 | Standup (standup.py) + daily report to the CEO |
| On file detection | watchdog → dispatch immediately |
