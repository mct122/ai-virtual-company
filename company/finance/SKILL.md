---
department: finance
skills:
  - monthly_report
  - project_roi
  - cost_estimate
triggers:
  - "check income and expenses"
  - "calculate the ROI"
  - "value for money"
  - "monthly report"
  - "calculate the profit"
---

# Finance skills

## skill: monthly_report (monthly income/expense report)

**Triggers:** "monthly report", "check income and expenses", "this month's revenue"

**Output format:**
```
## Monthly income/expense report [YYYY-MM]

### Income
| Project | Amount | Paid on | Status |
|---------|--------|---------|--------|
| | | | |
| **Total** | **¥__,000** | | |

### Expenses
| Item | Amount | Notes |
|------|--------|-------|
| Claude API | ¥ | |
| Tools / SaaS | ¥ | |
| Other | ¥ | |
| **Total** | **¥__,000** | |

### Summary
- Revenue: ¥__,000
- Expenses: ¥__,000
- **Profit: ¥__,000 (margin __%)**

### Next month's outlook
-
```

---

## skill: project_roi (project ROI)

**Triggers:** "calculate the ROI", "show the value for money", "is this project worth it?"

**Output format:**
```
## Project ROI: [project]

### Revenue
- Contract amount: ¥__,000
- Expected effort: __h
- **Hourly equivalent: ¥__,000/h**

### Costs
- AI API cost: ¥__ (about ¥__/h)
- Tool cost: ¥__
- **Effective hourly rate: ¥__,000/h**

### Verdict
🟢 Take it (¥5,000/h or more)
🟡 Think it over (¥3,000–¥5,000)
🔴 Decline (¥3,000 or less)

**Verdict:** [🟢/🟡/🔴]

### Finance lead's view
[Whether to take it, or negotiate the price]
```

---

## skill: cost_estimate (cost estimate)

**Triggers:** "estimate the API cost", "what's the running cost?"

**Output format:**
```
## Cost estimate

### AI API cost (Claude)
- Expected tokens: input ___K / output ___K
- Unit price: $___/MTok (input) / $___/MTok (output)
- Monthly cost: about $__ (¥__,000)

### Tool / SaaS costs
| Tool | Monthly | Purpose |
|------|---------|---------|

### Total running cost
- Monthly: about ¥__,000
- Yearly: about ¥__,000

### Break-even
Profitable at __+ projects per month
```
