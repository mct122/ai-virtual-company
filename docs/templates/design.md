# Issue #XX: [title] Design Document

**Created**: YYYY-MM-DD
**Last updated**: YYYY-MM-DD
**Department**: [秘書/PM/開発/インフラ/etc.]
**Related issue**: #XX

---

## 1. Background and goal

### Why is this needed?
(Describe the background / problem)

### What will it achieve?
(Describe the goal / definition of done)

---

## 2. Technology choices

### Technologies / approach
- XXX: chosen because YYY

### Rejected options and why
- ZZZ: rejected because CCC

---

## 3. Architecture and design

### System layout / flow
(Diagram or text)

```
[Client] → [API] → [DB]
```

### Directory layout (if adding files)
```
New files:
- path/to/file.py: purpose
```

---

## 4. Data design (if the DB changes)

### Table changes / new tables
```sql
CREATE TABLE xxx (
  id UUID PRIMARY KEY,
  ...
);
```

### Migration steps
1.
2.

---

## 5. API design (if endpoints change)

### Endpoints
- `POST /api/xxx`: runs XXX

### Request
```json
{
  "key": "value"
}
```

### Response
```json
{
  "ok": true
}
```

---

## 6. Security considerations
- Authentication / authorization
- Input validation
- Handling of sensitive data

---

## 7. Performance considerations
- Expected bottlenecks
- Caching strategy
- DB load

---

## 8. Test approach
- Unit tests: XXX
- Integration tests: YYY
- Manual verification steps: ZZZ

---

## 9. Risks and notes

| Risk | Impact | Mitigation |
|-------|--------|------|
| XXX   | High   | YYY  |

### Rollback steps (if production operations are involved)
1.
2.

---

## 10. References
- [Link 1](...)
