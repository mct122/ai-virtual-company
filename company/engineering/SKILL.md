---
department: engineering
skills:
  - estimate
  - dx_proposal
  - code_review
  - automation_design
triggers:
  - "estimate this"
  - "give me the effort"
  - "implement this"
  - "design the automation"
  - "DX proposal"
---

# Engineering skills

## skill: estimate (effort estimate)

**Triggers:** "estimate this", "give me the effort", "how much will it cost?"

**Output format:**
```
## Effort estimate

[Project]
[Overview]
[Tech stack]

### Tasks and effort
| Task | Effort | Notes |
|------|--------|-------|
| Requirements & design | __h | |
| Implementation | __h | |
| Testing & fixes | __h | |
| Delivery prep | __h | |
| **Total** | **__h** | |

### Cost (at __ per hour)
- Range: __,000 – __,000

### Notes & risks
-

### Assumptions (the estimate changes if these change)
-
```

---

## skill: dx_proposal (DX proposal)

**Triggers:** "make a DX proposal", "I want to automate this work", "propose efficiency improvements"

**Output format:**
```
## DX proposal: [target workflow]

### Current problems
-

### Proposed solution
**Recommended approach:** [no-code / script / API integration / etc.]

### Impact (numbers)
- Work time: __h/month → __h/month (__% less)
- Cost:

### Implementation steps
1. [Week 1]
2. [Week 2]
3. [Week 3+]

### Tools & technologies
-

### Initial cost / running cost
-
```

---

## skill: automation_design (automation design)

**Triggers:** "design the automation", "build the flow"

**Output format:**
```
## Automation flow design

### Target
[Workflow name and current manual flow]

### Flow after automation
[Trigger] → [Step 1] → [Step 2] → [Output]

### Tools
| Step | Tool | Role |
|------|------|------|

### Error handling & exceptions
-

### Test items
- [ ]
```
