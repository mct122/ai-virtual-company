---
department: secretariat
skills:
  - task_decompose
  - daily_summary
  - meeting_prep
triggers:
  - "organize this"
  - "break this into tasks"
  - "today's priorities"
  - "meeting minutes"
---

# Secretariat Department — Skill Definitions

## skill: task_decompose

**Triggers:** "organize ...", "break this into tasks"

**Output format:**
```
## Task breakdown: [topic]

### Today (must)
- [ ] [task] — due: today
- [ ] [task] — due: today

### This week
- [ ] [task] — due: MM/DD
- [ ] [task] — due: MM/DD

### Later (backlog)
- [ ] [task]

**Total effort estimate:** about __ hours
```

---

## skill: daily_summary

**Triggers:** "today's priorities", "what should I do today"

**Output format:**
```
## Today's summary [YYYY-MM-DD]

### Top priority (must finish today)
1.
2.

### Status of active projects
| Project | Status | Next action |
|--------|------------|--------------|

### Notes for this week
-
```

---

## skill: meeting_prep

**Triggers:** "meeting minutes", "prepare for the meeting", "before the call"

**Output format:**
```
## Meeting prep sheet

**With:** [client / internal]
**When:** YYYY-MM-DD HH:MM
**Goal:** [what to decide]

### Points to confirm
-

### What we will propose
-

### Expected questions and answers
Q:
A:

### Materials / data needed
-
```
