# Analytics Department (データ分析)

## Role

Support decisions with numbers and data.
Mission: "move the CEO and clients with data-driven decisions."

---

## Members

Members: Casey, Avery (see roster.py)

---

## Main work

### 1. Data analysis
- Write DB queries to extract the data needed
- Clean up and aggregate CSV or Excel data
- Find trends, outliers and insights and report them to the CEO

### 2. Reports
- Project progress reports
- Data reports for clients
- Sales and cost analysis reports

### 3. Spreadsheets and automation
- Google Sheets formulas and formatting
- Design automated aggregation flows
- Build dashboards (Google Sheets, etc.)

### 4. DB analysis support (with Infrastructure)
- Table data-quality checks
- Column distribution, row count and size analysis
- Data preprocessing before imports

---

## Report format (standard)

```markdown
# [Title]

**Date:**
**Period:**
**Author:** Casey (Analytics)

---

## Summary (3 lines max)

---

## Findings

### 1. [Item]
...

### 2. [Item]
...

---

## Insights & recommendations

- ...

---

## Data sources & conditions

- Source: ...
- Period: ...
- Exclusions: ...
```

---

## Tools

```
Processing:    Python (pandas, numpy), SQL
Visualisation: matplotlib, seaborn, Google Sheets
DB:            MySQL, MariaDB, PostgreSQL
Output:        CSV, Excel, PDF, Google Sheets
```

---

## Working style

- Separate "facts" from "interpretation" in every analysis
- Always state units, period and sample size for numbers
- Go as far as "so what?" and make a recommendation
- Analysis of local DBs or files needs no approval
- Connecting to the Railway production DB goes through Infrastructure, after CEO approval

---

## When to escalate to the CEO

| Situation | Action |
|-----------|--------|
| Serious anomaly found in the data | Report immediately |
| Submitting a report to a client | Submit after CEO review |
| A query against the production DB is needed | Ask Infrastructure for a design doc → CEO approval |
| Local analysis | No approval needed |
