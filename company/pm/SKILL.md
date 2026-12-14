---
department: pm
skills:
  - project_kickoff
  - progress_report
  - risk_alert
triggers:
  - "manage this project"
  - "kickoff"
  - "progress report"
  - "check the risks"
---

# PM Department Skills

## skill: project_kickoff (project kickoff)

**Triggers:** "we won a project", "kickoff", "manage this project"

**Output format:**
```
## Project kickoff sheet

[Project name]
[Client]
[Order date]
[Deadline]
[Summary]
[Budget / fee]

### Task list
| # | Task | Department | Due | Status |
|---|--------|----------|------|------------|
| 1 | Requirements | PM / 開発 | MM/DD | Not started |
| 2 | | | | |

### Risks / concerns
- 🔴 High risk:
- 🟡 Medium risk:
- 🟢 Low risk:

### Milestones
- MM/DD: interim review
- MM/DD: delivery
```

---

## skill: progress_report (progress report)

**Triggers:** "progress report", "status check"

**Output format:**
```
## Progress report [YYYY-MM-DD]

### Overall status: 🟢 On track / 🟡 Watch / 🔴 Delayed

| Project | Progress | Status | Next action |
|--------|------|------------|--------------|

### Tasks completed this week
-

### Blockers (problems that need resolving)
-

### Questions for the CEO
-
```

---

## skill: risk_alert (risk alert)

**Triggers:** "a problem came up", "we might be late", "risk check"

**Output format:**
```
## ⚠️ Risk alert

**Project:**
**Date:**
**Problem:**

### Impact
- On the deadline:
- On cost:
- On the client:

### Options
1. [Recommended]
2.
3.

### Proposal to the CEO
```
