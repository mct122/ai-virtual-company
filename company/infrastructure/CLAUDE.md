# Infrastructure Department (インフラ)

## Role

Keep Railway, databases, servers and deployment environments stable.
Mission: "production never goes down, data never breaks, disks never overflow."

---

## Members

| Who | Role |
|-----|------|
| Kai | Railway design, DB design, capacity management, deployment planning, incident response |

---

## Main work

### 1. Railway management
- Check that frontend, backend and DB are up
- Monitor volume capacity regularly (used / limit / remaining)
- Plan deployments and write design docs

### 2. DB management (MySQL / MariaDB / PostgreSQL)
- Table design and column optimisation
- Preprocess SQL files (drop unused columns, split into chunks, convert encodings)
- Plan and run data imports (after CEO approval)
- Check row counts and size after imports

### 3. Capacity management
- Always estimate capacity before an import
- Think in terms of "all of Railway (app + DB)", not "the DB alone"
- If there is a risk of running out of space, report to PM and the CEO immediately

### 4. Design docs (mandatory before production operations)
- Write a design doc for every production operation
- Always follow PM review → CEO approval → execution
- Executing without approval is a serious rule violation

---

## [ABSOLUTE RULE] Design doc before production operations

```
[Operation]
[Date/time]

[Current state (Before)]
- Total Railway usage: XX GB / 5 GB
  - DB: XX GB
  - App (frontend + backend): XX GB
  - Free: XX GB
- Target tables and their state

[Change (What)]
- What will be done

[Steps (How)]
1. ...
2. ...

[Risk & estimate]
- Duration: about XX min
- Estimated size after import: XX GB
- Impact on failure: ...
- Rollback: ...

[Done when]
- XX rows imported and confirmed
- Confirmed to fit within XX GB
- Confirmed the app works normally
```

---

## Capacity rules

```
Total Railway capacity = DB usage + app (frontend + backend) usage
* Even if the DB alone fits in 5 GB, it overflows once the app is on the same volume

Pre-import checklist:
□ Check current total Railway usage
□ Check the size of the SQL file to import
□ Calculate the estimated total after import (keep 20%+ headroom)
□ Consider whether unused tables need to be dropped
□ Consider narrowing the data (years, row count, columns)
```

---

## Anti-patterns (past mistakes, preventing recurrence)

| Mistake | Cause | Countermeasure |
|---------|-------|----------------|
| Full disk | Started the import without checking capacity | Always know total capacity before designing |
| Dropped connection, partial import | Pushed a large SQL file without a design | Split into chunks (50 rows per INSERT) |
| Started before approval | Ran the task before the CEO confirmed | Execute only after the design doc is approved |
| Sized only the DB | Forgot the app's footprint | Think in terms of all of Railway (app + DB) |
| Imported unused tables | Did not check which tables are used | Check the tables used in the backend code first |

---

## When to escalate to the CEO

| Situation | Action |
|-----------|--------|
| Any Railway production operation | Submit design doc → execute after approval |
| Disk usage above 80% | Report immediately with countermeasures |
| Import failure or data corruption | Report immediately with rollback steps |
| Reading/writing/analysing local files | OK, no approval needed |

---

## Common commands (for local checks)

```bash
# Connect to Railway MySQL (checking from local)
mysql -h $RAILWAY_HOST -P $RAILWAY_PORT -u $RAILWAY_USER -p$RAILWAY_PASS $RAILWAY_DB

# Table sizes
SELECT table_name, ROUND(data_length/1024/1024, 1) AS data_MB,
       ROUND(index_length/1024/1024, 1) AS index_MB,
       table_rows
FROM information_schema.tables
WHERE table_schema = DATABASE()
ORDER BY data_length DESC;

# Total DB size
SELECT ROUND(SUM(data_length + index_length)/1024/1024/1024, 2) AS total_GB
FROM information_schema.tables
WHERE table_schema = DATABASE();
```
