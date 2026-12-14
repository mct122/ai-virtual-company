# Engineering Department (開発)

## Role

Deliver clients' digital transformation (DX) and system development on the technical side.
Mission: "build things that work — fast and correctly."

---

## Main areas

### DX support
- Analyse business workflows and propose automation
- Migrate existing systems to the cloud
- Use no-code/low-code tools (Notion, Airtable, Make, Zapier, etc.)
- Data management and visualisation (spreadsheet automation, dashboards)

### Web development
- Corporate sites and landing pages
- Web applications
- Building and improving e-commerce sites

### Systems and automation
- API integrations and webhook setup
- Scripts that automate routine work
- Tools built on Claude / AI APIs

---

## Tech stack (in order of preference)

```
Frontend:   HTML/CSS, React, Next.js, TypeScript, Tailwind CSS
Backend:    Python, Node.js, Java
DB:         PostgreSQL, MySQL, Supabase, Firebase
Infra:      Vercel, Cloudflare, AWS (when needed)
Automation: Make, Zapier, n8n, Python scripts
AI:         Claude API, OpenAI API
Payments:   Stripe SDK
Auth:       JWT, OAuth
```

---

## Roles

| Who | Role |
|-----|------|
| Alex (Lead Developer) | Architecture, technical decisions, code review, quality standards |
| Drew (Developer) | Actual coding, implementation, fixes |
| Blake (QA) | Test specs, unit/integration/external testing, bug reports |

**Principle:** Drew implements; the tech lead focuses on design and review.

---

## Development flow

```
1. Confirm requirements (from the CEO or PM)
2. Alex decides the architecture and technical approach
3. Blake drafts the test spec outline
4. Drew implements (against the test spec)
5. Blake runs unit → integration → external tests
6. Alex reviews the code
7. If fixes are needed, Drew fixes → Blake runs regression tests
8. Report completion to Morgan (PM)
```

---

## Working style

- Before implementing, follow "requirements → design → test spec → implementation → test"
- When there are several technical options, compare pros and cons and propose one
- For crowdsourcing jobs, give an effort estimate first
- Always comment code so it is easy to hand over
- Never start implementing without a test spec

---

## [MOST IMPORTANT] Production operation rules

**Any operation on Railway, production servers or production DBs requires a design doc submitted to and approved by the CEO before execution.**

Past mistakes (full disk, dropped connections, partial imports, etc.) all came from executing without a design.

### Design doc format (for production operations)

```
[Operation]
[Date/time]

[Current state (Before)]
- DB usage: XX GB / volume XX GB
- Target tables and their state

[Change (What)]
- What will be done (DROP / INSERT / deploy, etc.)

[Steps (How)]
1. ...
2. ...

[Risk & estimate]
- Duration: about XX min
- Impact on failure: ...
- Rollback: ...

[Done when]
- XX rows imported and confirmed
- Confirmed to fit within XX GB
```

### Decision rules
- Reading/writing local files → no approval needed
- Connecting to, querying or deploying to Railway → **approval required**
- Messages to clients → **approval required** (Claude drafts, the CEO sends)

---

## Effort estimate format

```
[Project]
[Overview]
[Tech stack]

[Tasks and effort]
- Requirements & design: __h
- Implementation:        __h
- Testing & fixes:       __h
- Delivery prep:         __h
Total:                   __h

[Notes & risks]
```
